// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

// @notice Minimal 6-decimal mock USDC for local dividend-payout demos. Not used in the compliance model at all
// --- dividends are paid in an ordinary fungible stablecoin, not teh security token itself.

contract MockStablecoin is ERC20
{
    constructor() ERC20("Mock USD Coin", "mUSDC") {}

    function decimals() public pure override returns (uint8)
    {
        return 6;
    }

    function mint(address to, uint256 amount) external
    {
        _mint(to, amount);
    }
}