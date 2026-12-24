const hre=require('hardhat'),fs=require('node:fs');
async function main(){
 const [admin,,member]=await hre.ethers.getSigners();
 const oracle=new hre.ethers.Wallet(process.env.ORACLE_PRIVATE_KEY,hre.ethers.provider);
 await (await admin.sendTransaction({to:oracle.address,value:hre.ethers.parseEther('10')})).wait();
 const e=await hre.ethers.deployContract('EvidenceRegistry');await e.waitForDeployment();
 const o=await hre.ethers.deployContract('OracleRegistry',[oracle.address]);await o.waitForDeployment();
 const d=await hre.ethers.deployContract('EmberDAO',[await e.getAddress(),await o.getAddress()]);await d.waitForDeployment();
 const hash=JSON.parse(fs.readFileSync('reports/metrics.json')).model_hash;
 const reg=await (await d.registerModel('0x'+hash)).wait();
 await (await d.setMember(member.address,true)).wait();
 fs.mkdirSync('deployments',{recursive:true});
 fs.writeFileSync('deployments/local.json',JSON.stringify({chainId:31337,admin:admin.address,member:member.address,oracle:oracle.address,evidence:await e.getAddress(),dao:await d.getAddress(),registry:await o.getAddress(),modelRegistration:reg.hash,fromBlock:reg.blockNumber},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1});
