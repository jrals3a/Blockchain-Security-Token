// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";
import "./ComplianceRegistry.sol";

/// @title SecurityToken
/// @notice Simplified ERC-1400-style security token representing equity in a private
///         company. Every transfer (except mint/burn) is routed through a
///         ComplianceRegistry that enforces KYC/AML whitelisting on-chain.
/// @dev This is a teaching/demo implementation, not a production-audited contract.
///      See README.md for the full threat model, tradeoffs, and what a real audit
///      would flag before this touched real securities.

contract SecurityToken is ERC20, AccessControl, Pauasable
{
    using EnumerableSet for EnumerableSet.AddressSet;
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    ComplianceRegistry public immutable compliance;

    // Cap-table style holder tracking. Private securities have a small, known set of investors
    // (unlike a public token with millions of holders), so O(n) iteration over holders for snapshotting/dividends is a deliberate, bounded tradeoff
    // see README "Gas vs Security Tradeoffs"

    EnumerableSet.AddressSet private _holders;

    // ---ERC-1400-style document registry (offering memorandum, cap table, etc.)---
    struct Document
    {
        string uri;
        bytes32 documentHash;
        uint256 lastUpdated;
    }
    mapping(bytes32 => Document) private _documents;

    // --- Snapshots, used by DividendDistributor for record-date pro-rata payouts ---
    uint256 private _currentSnapshotId;
    mapping(uint256 => mapping(address => uint256)) private _balanceAtSnapshot;
    mapping(uint256 => uint256) private _totalSupplyAtSnapshot;
    mapping(uint256 => bool) private _snapshotTaken;

    event ForcedTransfer(address indexed from, address indexed to, uint256 amount, string reason);
    event DocumentSet(bytes32 indexed name, string uri, bytes32 documentHash);
    event SnapshotTaken(uint256 indexed id, uint256 totalSupply, uint256 holderCount);

    constructor
    (
        string memory name_,
        string memory symbol_,
        address admin,
        address complianceRegistry
    ) ERC20(name_, symbol_)
    {
        compliance = ComplianceRegistry(complianceRegistry);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ROLE, admin);
    }

    // --- Issuance ---
    
    // @notice Issuer-only primary issuance. Recipient must alread be whitelisted --
    // minting does not bypass compliance, it's just not a "transfer" for _update purposes.

    function mint(address to, uint256 amount) external onlyRole(ISSUER_ROLE) whenNotPaused
    {
        require(compliance.canReceive(to), "SecurityToken: recipient not whitelisted");
        _mint(to, amount);
    }

    // @notice Regulatory forced transfer (lost keys, court order, exchange of shares in a corporate action.)
    // Deliberately restricted to ISSUER_ROLE and deliberately loud (separate event) so it can never be confused with a normal peer transfer on-chain.

    function forcedTransfer(address from, address to, uint256 amount, string calldata reason) external onlyRole(ISSUER_ROLE)
    {
        require(compliance.canReceive(to), "SecurityToken: recipient not whitelisted");
        _transfer(from, to, amount);
        emit ForcedTransfer(from, to, amount, reason);
    }

    function pause() external onlyRole(ISSUER_ROLE) 
    {
        _pause();
    }

    function unpause() external onlyRole(ISSUER_ROLE) 
    {
        _unpause();
    }

    // --- Compliance-gated transfer hook ---
    //
    // OZ v5 formula _transfer/_mint/_burn through _update. Enforcing the whitelist here 
    // (rather than in a UI, or as an off-chain check before submitting a tx) means
    // the restriction holds no matter which client, wallet, or contract calls transfer() --
    // see README "Why on-chain compliance > off-chain checks".

    function _update(address from, address to, uint256 value)internal override whenNotPaused
    {
        bool isMint = from == address(0);
        bool isBurn = to == address(0);

        if (!isMint && !isBurn)
        {
            require(compliance.canSend(from), "SecurityToken: sender not whitelisted");
            require(compliance.canReceive(to), "SecurityToken: recipient not whitelisted");
        }

        super._update(from, to, value);

        if (!isMint && balanceOf(from) == 0)
        {
            _holders.remove(from);
        }
        if (!isBurn && balanceOf(to) > 0)
        {
            _holders.add(to);
        }
    }
    // --- Documents (offering memorandum, subscription agreement, cap table hash, ...) ---

    function setDocument(bytes32 name, string calldata uri, bytes32 documentHash) external onlyRole(ISSUER_ROLE)
    {
        _documents[name] = Document(uri, documentHash, block.timestamp);
        emit DocumentSet(name, uri, documentHash);
    }

    function getDocument(bytes32 name) external view returns (string memory uri, bytes32 documentHash, uint256 lastUpdated)
    {
        Document storage doc = _documents[name];
        return (doc.uri, doc.documentHash, doc.lastUpdated);
    }

    // --- Snapshots (record-date balances for dividend distribution) ---

    function holderCount() external view returns (uint256)
    {
        return _holders.length();
    }

    function holderAt(uint256 index) external view returns (address)
    {
        return _holders.at(index);
    }

    // @notice Takes a record-date snapshot of every current holder's balance.
    // @dev O(n) in holder count by design -- see README for why this is acceptable for
    // a private cap table and how you'd swap in OZ-style lazy checkpoints at scale.

    function snapshot() external onlyRole(ISSUER_ROLE) returns (uint256 id) 
    {
        id = ++_currentSnapshotId;
        uint256 n = _holders.length();
        for (uint256 i = 0; i < n; i++)
        {
            address holder = _holders.at(i);
            _balanceAtSnapshot[id][holder] = balanceOf(holder);
        }
        _totalSupplyAtSnapshot[id] = totalSupply();
        _snapshotTaken[id] = true;
        emit SnapshotTaken(id, totalSupply(), n);
    }

    function balanceOfAt(uint256 snapshotId, address account) external view returns (uint256)
    {
        require(_snapshotTaken[snapshotId], "SecurityToken: unknown snapshot");
        return _balanceAtSnapshot[snapshotId][account];
    }

    function totalSupplyAt(uint256 snapshotId) external view returns (uint256)
    {
        require(_snapshotTaken[snapshotId], "SecurityToken: unknown snapshot");
        return _totalSupplyAtSnapshot[snapshotId];
    }

    function currentSnapshotId() external view returns (uint256)
    {
        return _currentSnapshotId;
    }
}