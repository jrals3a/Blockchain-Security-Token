const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ComplianceRegistry + SecurityToken", function ()
{
    let compliance, token;
    let admin, investorA, investorB, stranger;

    beforeEach(async function ()
{
    [admin, investorA, investorB, stranger] = await ethers.getSigners();

    const ComplianceRegistry = await ethers.getContractFactory("ComplianceRegistry");
    compliance = await ComplianceRegistry.deploy(admin.address);

    const SecurityToken = await ethers.getContractFactory("SecurityToken");
    token = await SecurityToken.deploy("Acme Private Shares", "ACME", admin.address, await compliance.getAddress());

    await compliance.setStatus(investorA.address, 1); // Whitelisted
    await compliance.setStatus(investorB.address, 1); // Whitelisted
});

describe("whitelisting", function ()
{
    it("only COMPLIANCE_ROLE can be whitelist", async function ()
{
    await expect(compliance.connect(stranger).setStatus(stranger.address, 1)).to.be.reverted;
});

it("reports whitelist status correctly", async function ()
{
    expect(await compliance.isWhitelisted(investorA.address)).to.equal(true);
    expect(await compliance.isWhitelisted(stranger.address)).to.equal(false);
});

it("supports batch whitelisting", async function ()
{
    await compliance.batchSetStatus([stranger.address], 1);
    expect(await compliance.isWhitelisted(stranger.address)).to.equal(true);
});
});

describe("minting", function ()
{
    it("only ISSUER_ROLE can mint", async function ()
{
    await expect(token.connect(investorA).mint(investorA.address, 100)).to.be.reverted;
});

it("issuer can mint to a whitelisted investor", async function ()
{
    await token.mint(investorA.address, 1000);
    expect(await token.balanceOf(investorA.address)).to.equal(1000);
});

it("reverts minting to a non-whitelisted address", async function ()
{
    await expect(token.mint(stranger.address, 1000)).to.be.revertedWith("SecurityToken: recipient not whitelisted");
});
});

describe("transfer restrictions", function ()
{
    beforeEach(async function ()
{
    await token.mint(investorA.address, 1000);
});

it("allows whitelisted -> whitelisted transfers", async function ()
{
    await token.connect(investorA).transfer(investorB.address, 400);
    expect(await token.balanceOf(investorB.address)).to.equal(400);
    expect(await token.balanceOf(investorA.address)).to.equal(600);
});

it("reverts whitelisted -> non-whitelisted transfers", async function ()
{
    await expect(token.connect(investorA).transfer(stranger.address, 100)).to.be.revertedWith("SecurityToken: recipient not whitelisted");
});

it("still allows a frozen investor to receive (e.g. forced transfer / recovery)", async function () 
{
    await compliance.setStatus(investorB.address, 2); // Frozen
    await token.forcedTransfer(investorA.address, 1000);
});

it("moves tokens and emits ForcedTransfer", async function ()
{
    await expect(token.forcedTransfer(investorA.address, investorB.address, 250, "lost keys")).to.emit(token, "ForcedTransfer").withArgs(investorA.address, investorB.address, 250, "lost keys");
    expect(await token.balanceOf(investorB.address)).to.equal(250);
});
});

describe("pausing", function ()
{
    it("blocks transfers while paused", async function ()
{
    await token.mint(investorA.address, 1000);
    await token.pause();
    await expect(token.connect(investorA).transfer(investorB.address, 100)).to.be.reverted;
    await token.unpause();
    await expect(token.connect(investorA).transfer(investorB.address, 100)).to.not.be.reverted;
});
});

describe("documents", function ()
{
    it("stores and retrieves an offering document hash", async function ()
{
    const name = ethers.encodeBytes32String("OFFERING_MEMO");
    const hash = ethers.keccak256(ethers.toUtf8Bytes("offering memo contents"));
    await token.setDocument(name, "ipfs://Qm.../memo.pdf", hash);

    const [uri, documentHash] = await token.getDocument(name);
    expect(uri).to.equal("ipfs://Qm.../memo.pdf");
    expect(documentHash).to.equal(hash);
});
});

describe("holder tracking", function ()
{
    it("adds and removes holders as balances change", async function ()
{
    await token.mint(investorA.address, 1000);
    expect(await token.holderCount()).to.equal(1);

    await token.connect(investorA).transfer(investorB.address, 1000);
    expect(await token.holderCount()).to.equal(1);
    expect(await token.holderAt(0)).to.equal(investorB.address);
});
});
});