const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DividendDistributor", function ()
{
    let compliance, token, stablecoin, distributor;
    let admin, investorA, investorB, investorC;

    beforeEach(async function ()
{
    [admin, investorA, investorB, investorC] = await ethers.getSigners();

    const ComplianceRegistry = await ethers.getContractFactory("ComplianceRegistry");
    compliance = await ComplianceRegistry.deploy(admin.address);

    const SecurityToken = await ethers.getContractFactory("SecurityToken");
    token = await SecurityToken.deploy("Acme Private Shares", "ACME", admin.address, await compliance.getAddress());

    const MockStablecoin = await ethers.getContractFactory("MockStablecoin");
    stablecoin = await MockStablecoin.deploy();

    const DividendDistributor = await ethers.getContractFactory("DividendDistributor");
    distributor = await DividendDistributor.deploy(await token.getAddress(), await stablecoin.getAddress());

    // Issuer authorizes this specific, audited distributor module to snapshot the cap.
    // table on its behalf -- see README "Why the distributor holds ISSUER_ROLE".

    await token.grantRole(await token.ISSUER_ROLE(), await distributor.getAddress());

    await compliance.batchSetStatus([investorA.address, investorB.address], 1);

    // investorA: 750 shares, investorB: 250 shares -> 75% / 25% split
    await token.mint(investorA.address, 750);
    await token.mint(investorB.address, 250);

    // Fund the issuer with mUSDC and approve the distributor to pull it.
    await stablecoin.mint(admin.address, ethers.parseUnits("1000", 6));
    await stablecoin.approve(await distributor.getAddress(), ethers.parseUnits("1000", 6));
});

it("distributes pro-rata based on snapshot balances, pull-based", async function ()
{
    const amount = ethers.parseUnits("1000", 6);
    await expect(distributor.createDistribution(amount)).to.emit(distributor, "DistributorCreated");

    const distributionId = 0;
    expect(await distributor.claimableAmount(distributionId, investorA.address)).to.equal(ethers.parseUnits("750", 6)
);

expect(await distributor.claimableAmount(distributionId, investorA.address)).to.equal(ethers.parseUnits("250", 6)
);

await distributor.connect(investorA).claim(distributionId);
expect(await stablecoin.balanceOf(investorA.address)).to.equal(ethers.parseUnits("750", 6));

await distributor.connect(investorB).claim(distributionId);
expect(await stablecoin.balanceOf(investorB.address)).to.equal(ethers.parseUnits("250", 6));
});

it("reverts double claims", async function () 
{
    await distributor.createDistribution(ethers.parseUnits("1000", 6));
    await distributor.connect(investorA).claim(0);
    await expect(distributor.connect(investorA).claim(0)).to.be.revertedWith("DividendDistributor: already claimed");
});

it("only ISSUER_ROLE can create a contribution", async function ()
{
    await expect(distributor.connect(investorA).createDistribution(100)).to.be.revertedWith("DividendDistributor: not issuer");
});

it("pays based on record-date balance, not balance at claim time", async function ()
{
    await distributor.createDistribution(ethers.parseUnits("1000", 6));

    // investorA sells their entire post-snapshot position to investorC (newly whitelisted)
    // after the record date -- investorC should NOT be entitled to this dividend.
    await compliance.setStatus(investorC.address, 1);
    await token.connect(investorA).transfer(investorC.address, 750);

    expect(await distributor.claimableAmount(0, investorA.address)).to.equal(ethers.parseUnits("750", 6));
    expect(await distributor.claimableAmount(0, investorC.address)).to.equal(0);

    // investorA cans till claim even though their live balance is now 0.
    await distributor.connect(investorA).claim(0);
    expect(await stablecoin.balanceOf(investorA.address)).to.equal(ethers.parseUnits("750", 6));
});

it("supports multiple sequential distribution with independent snapshots", async function ()
{
    await distributor.createDistribution(ethers.parseUnits("1000", 6));
    await distributor.connect(investorA).claim(0);

    // Cap table changes between distributions.
    await token.connect(investorA).transfer(investorB.address, 250); // now 50/50

    await stablecoin.mint(admin.address, ethers.parseUnits("500", 6));
    await stablecoin.approve(await distributor.getAddress(), ethers.parseUnits("500", 6));
    await distributor.createDistribution(ethers.parseUnits("500", 6));

    expect(await distributor.claimableAmount(1, investorA.address)).to.equal(ethers.parseUnits("250", 6));
    expect(await distributor.claimableAmount(1, investorB.address)).to.equal(ethers.parseUnits("250", 6));
});
});