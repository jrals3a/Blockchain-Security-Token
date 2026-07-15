// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./SecurityToken.sol";

// @notice Pull-based, record-date dividend distribution paid in a stablecoin.
// @dev Deliberately a separate contract from SecurityToken: dividend policy can be swapped,
// paused independently, or removed entirely without touching the token's transfer/compliance logic. 
// Reads ISSUER_ROLE directly off SecurityToken instead of keeping its own role set, so there is one source of truth for "who is the issuer".

contract DividendDistributor
{
    using SafeERC20 for IERC20;

    SecurityToken public immutable token;
    IERC20 public immutable stablecoin;

    struct Distribution
    {
        uint256 snapshotId;
        uint256 totalAmount;
        uint256 totalSupplyAtSnapshot;
    }

    Distribution[] private _distributions;
    mapping(uint256 => mapping(address => bool)) private _claimed;

    event DistributionCreated(uint256 indexed distributionId, uint256 snapshotId, uint256 totalAmount);
    event DividendClaimed(uint256 indexed distributionId, address indexed investor, uint256 amount);

    constructor(SecurityToken token_, IERC20 stablecoin_)
    {
        token = token_;
        stablecoin = stablecoin_;
    }

    modifier onlyIssuer()
    {
        require(token.hasRole(token.ISSUER_ROLE(), msg.sender), "DividendDistributor: not the issuer");
        _;
    }

    // @notice Issuer deposits 'amount' of stablecoin (must have approved this contract first)
    // and takes a fresh cap-table snapshot as the dividend's record date.

    function createDistribution(uint256 amount) external onlyIssuer returns (uint256 distributionId)
    {
        require(amount > 0, "DividendDistributor: zero amount");
        uint256 snapshotId = token.snapshot();
        uint256 supply = token.totalSupplyAt(snapshotId);
        require(supply > 0, "DividendDistributor: no supply at snapshot");

        stablecoin.safeTransferFrom(msg.sender, address(this), amount);

        distributionId = _distributions.length;
        _distributions.push(Distribution({snapshotId: snapshotId, totalAmount: amount, totalSupplyAtSnapshot: supply}));
        emit DistributionCreated(distributionId, snapshotId, amount);
    }

    // @notice Investor claims their pro-rata share based on the balance they had held at the distribution's snapshot
    // -- not their current (possibly zero) balance. This is what stops "buy in after the record date, claim the dividend anyway" attacks.

    function claim(uint256 distributionId) external
    {
        require(!_claimed[distributionId][msg.sender], "DividendDistributor: already claimed");
        uint256 amount = claimableAmount(distributionId, msg.sender);
        require(amount > 0, "DividednDistributor: nothing to claim");
        _claimed[distributionId][msg.sender] = true;
        stablecoin.safeTransfer(msg.sender, amount);
        emit DividendClaimed(distributionId, msg.sender, amount);
    }

    function claimableAmount(uint256 distributionId, address investor) public view returns (uint256)
    {
        Distribution storage d = _distributions[distributionId];
        uint256 balance = token.balanceOfAt(d.snapshotId, investor);
        return (d.totalAmount * balance) / d.totalSupplyAtSnapshot;
    }

    function hasClaimed(uint256 distributionId, address investor) external view returns (bool)
    {
        return _claimed[distributionId][investor];
    }

    function distributionCount() external view returns (uint256 distributionId)
    {
        return _distributions.length;
    }

    function getDistribution(uint256, distributionId) external view returns (uint256 snapshotId, uint256 totalAmount, uint256 totalSupplyAtSnapshot)
    {
        Distribution storage d = _distributions[distributionId];
        return (d.snapshotId, d.totalAmount, d.totalSupplyAtSnapshot);
    }
}