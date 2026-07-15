const { ethers } = require("hardhat");

function section(title)
{
    console.log("\n" + "=".repeat(70));
    console.log(title);
    console.log("=".repeat(70));
}

async function main()
{
    const [issuer, alice, bob, carol] = await ethers.getSigners();
    section("1. Issuer deploys the compliance registry + security token");
    const ComplianceRegistry = await ethers.getContractFactory("ComplianceRegistry");
    const compliance = await ComplianceRegistry.deploy(issuer.address);
    await compliance.waitForDeployment();

    const SecurityToken = await ethers.getContractFactory("SecurityToken");
    const token = await SecurityToken.deploy
    (
        "Acme Private Shares",
        "ACME",
        issuer.address,
        await compliance.getAddress()
    );
    await token.waitForDeployment();
    console.log("Issuer:                ", issuer.address);
    console.log("ComplianceRegistry:    ", await compliance.getAddress());
    console.log("SecurityToken:         ", await token.getAddress());

    section("2. Issuer whitelists investors after off-chain KYC/AML clears");
    await (await compliance.setStatus(alice.address, 1)).wait(); // Whitelisted
    await (await compliance.setStatus(bob.address, 1)).wait(); // Whitelisted

    console.log("Alice whitelisted:", await compliance.isWhitelisted(alice.address));
    console.log("Bob whitelisted:  ", await compliance.isWhitelisted(bob.address));
    console.log("Carol whitelisted:", await compliance.isWhitelisted(carol.address), "(not yet KYC'd)");

    section("3. Issuer mints shares to whitelisted investors (primary issuance)");
    await (await token.mint(alice.address, 7500)).wait();
    await (await token.mint(bob.address, 2500)).wait();
    console.log("Alice balance:" (await token.balanceOf(alice.address)).toString(), "ACME (75%)");
    console.log("Bob balance:  ", (await token.balanceOf(bob.address)).toString(), "ACME (25%)");

    section("4a. Restricted transfer demo: whitelisted -> whitelisted SUCCEEDS");
    const tx = await token.connect(alice).transfer(bob.address, 500);
    await tx.wait();
    console.log("Alice -> Bob (500 ACME): SUCCESS");
    console.log("Alice balance:", (await token.balanceOf(alice.address)).toString());
    console.log("Bob balance:  ", (await token.balanceOf(bob.address)).toString());

    section("4b. Restricted transfer demo: whitelisted -> NON-whitelisted REVERTS");
    try
    {
        await token.connect(alice).transfer(carol.address, 100);
        console.log("UNEXPECTED: transfer succeeded");
    }   catch (err)
    {
        console.log("Alice -> Carol (100 ACME): REVERTED as expected");
        console.log("Reason:", err.shortMessage || err.message);
    }

    section("5. Dividend distribution in stablecoin (snapshot-based, pull payments)");
    const MockStablecoin = await ethers.getContractFactory("MockStablecoin");
    const stablecoin = await MockStablecoin.deploy();
    await stablecoin.waitForDeployment();

    const DividendDistributor = await ethers.getContractFactory("DividendDistributor");
    const distributor = await DividendDistributor.deploy(await token.getAddress(), await stablecoin.getAddress());
    await distributor.waitForDeployment();
    await (await token.grantRole(await token.ISSUER_ROLE(), await distributor.getAddress())).wait();

    const payout = ethers.parseUnits("10000", 6); // 10,000 mUSDC
    await (await stablecoin.mint(issuer.address, payout)).wait();
    await (await stablecoin.approve(await distributor.getAddress(), payout)).wait();

    const createTx = await distributor.createDistribution(payout);
    await createTx.wait();
    console.log("Issuer deposited 10,000 mUSDC and took a cap-table snapshot for the record date.");

    const distributionId = 0;
    const aliceShare = await distributor.claimableAmount(distributionId, alice.address);
    const bobShare = await distributor.claimableAmount(distributionId, bob.address);
    console.log("Alice claimable", ethers.formatUnits(aliceShare, 6), "mUSDC");
    console.log("Bob claimable: ", ethers.formatUnits(bobShare, 6), "mUSDC");

    await (await distributor.connect(alice).claim(distributionId)).wait();
    await (await distributor.connect(bob).claim(distributionId)).wait();
    console.log("Alice mUSDC balance after claim:", ethers.formatUnits(await stablecoin.balanceOf(alice.address), 6));
    console.log("Bob mUSDC balance after claim:  ", ethers.formatUnits(await stablecoin.balanceOf(bob.address), 6));

    section("Demo complete");
    console.log("See README.md for the system design writeup and tradeoff discussion.");
}

main().catch((error) => 
{
    console.error(error);
    process.exitCode = 1;
});