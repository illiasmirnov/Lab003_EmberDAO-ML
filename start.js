require('dotenv').config();
const {spawn}=require('node:child_process'),{Wallet}=require('ethers'),fs=require('node:fs');
const env={...process.env,ORACLE_PRIVATE_KEY:process.env.ORACLE_PRIVATE_KEY||Wallet.createRandom().privateKey};
const hh=require.resolve('hardhat/internal/cli/cli');
const children=[];
function launch(args){const p=spawn(process.execPath,args,{stdio:'inherit',env});children.push(p);return p;}
async function run(args){return new Promise((resolve,reject)=>{const p=launch(args);p.on('exit',c=>c===0?resolve():reject(Error('Exit '+c)));p.on('error',reject)})}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 if(!fs.existsSync('ml/model.joblib'))throw Error('Run npm run train first.');
 await run([hh,'compile']);
 const chain=launch([hh,'node','--hostname','127.0.0.1']);let ready=false;
 for(let i=0;i<50;i++){if(chain.exitCode!==null)throw Error('Local node exited');try{const r=await fetch('http://127.0.0.1:8545',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',method:'eth_chainId',params:[],id:1})});if((await r.json()).result==='0x7a69'){ready=true;break}}catch{}await pause(300)}
 if(!ready)throw Error('Local node not ready');
 await run([hh,'run','scripts/deploy.js','--network','localhost']);
 const p=launch(['server.js']);p.on('exit',()=>process.exit(1));
}
function stop(){for(const c of children)if(c.exitCode===null)c.kill();}process.on('exit',stop);process.on('SIGINT',()=>process.exit(0));process.on('SIGTERM',()=>process.exit(0));main().catch(e=>{console.error(e.message);process.exit(1)});
