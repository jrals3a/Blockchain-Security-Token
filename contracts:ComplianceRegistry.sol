// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";

/// @notice On-chain KYC/AML whitelist shared by one or more SecurityToken contracts.
/// @dev Kept separate from the token so the transfer-agent / compliance officer role
///      can be rotated, upgraded, or shared across multiple token deployments without
///      touching token logic or state. Mirrors the "Controller/Compliance module" split
///      used by production security-token frameworks (ERC-1400, Polymath, Securitize).
contract ComplianceRegistry is AccessControl {
    bytes32 public constant COMPLIANCE_ROLE = keccak256("COMPLIANCE_ROLE");

    /// @dev Investor status. `Whitelisted` can send and receive. `Frozen` can receive
    ///      (e.g. still owns shares of record) but cannot send — used for court orders,
    ///      sanctions holds, or a pending KYC re-verification without wiping the position.
    enum Status {
        None,
        Whitelisted,
        Frozen
    }

    mapping(address => Status) private _status;

    event InvestorStatusChanged(address indexed investor, Status status);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(COMPLIANCE_ROLE, admin);
    }

    function setStatus(address investor, Status status) public onlyRole(COMPLIANCE_ROLE) {
        _status[investor] = status;
        emit InvestorStatusChanged(investor, status);
    }

    function batchSetStatus(address[] calldata investors, Status status) external onlyRole(COMPLIANCE_ROLE) {
        for (uint256 i = 0; i < investors.length; i++) {
            setStatus(investors[i], status);
        }
    }

    function isWhitelisted(address investor) external view returns (bool) {
        return _status[investor] == Status.Whitelisted;
    }

    function canReceive(address investor) external view returns (bool) {
        Status s = _status[investor];
        return s == Status.Whitelisted || s == Status.Frozen;
    }

    function canSend(address investor) external view returns (bool) {
        return _status[investor] == Status.Whitelisted;
    }

    function statusOf(address investor) external view returns (Status) {
        return _status[investor];
    }
}