require('dotenv').config();
const express=require('express'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util'),{ethers}=require('ethers');
const run=promisify(execFile),root=__dirname,dir=path.join(root,'data');fs.mkdirSync(dir,{recursive:true});
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const write=(p,o)=>{const f=path.join(root,p);fs.writeFileSync(f+'.tmp',JSON.stringify(o,null,2));fs.renameSync(f+'.tmp',f)};
const sha=s=>'0x'+crypto.createHash('sha256').update(s).digest('hex');
const isHash=x=>typeof x==='string'&&/^0x[a-f0-9]{64}$/.test(x);
const rules={completeness:[0,100],feasibility:[0,100],risk:[0,100],experience:[0,20],budget:[100,100000]};
function validate(x){if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Некоректні дані');for(const [k,[a,b]] of Object.entries(rules))if(typeof x[k]!=='number'||!Number.isFinite(x[k])||x[k]<a||x[k]>b)throw Error('Некоректне поле: '+k);if(!['education','technology','community'].includes(x.category))throw Error('Некоректна категорія');if(Object.keys(x).some(k=>!Object.hasOwn(rules,k)&&k!=='category'))throw Error('Невідоме поле');return x}
function makeApp({manifest,dao,evidence,provider,status}){
 const app=express();app.use(express.json({limit:'64kb'}));
 app.use(express.static(path.join(root,'public')));app.use('/reports',express.static(path.join(root,'reports'),{index:false,extensions:['png']}));
 app.get('/vendor/ethers.js',(_,res)=>res.sendFile(path.join(root,'node_modules/ethers/dist/ethers.umd.min.js')));
 app.get('/api/config',(_,res)=>res.json(manifest));app.get('/api/metrics',(_,res)=>res.json(read('reports/metrics.json')));
 app.get('/api/status',(_,res)=>res.json(status()));
 app.get('/api/openapi',(_,res)=>res.json(read('openapi.json')));
 app.post('/api/evidence',(req,res)=>{const {raw}=req.body||{};if(typeof raw!=='string')throw Error('Потрібен JSON-документ');validate(JSON.parse(raw));const hash=sha(raw);fs.writeFileSync(path.join(dir,hash+'.json'),raw);res.json({hash})});
 app.post('/api/verify',(req,res)=>{const {raw,hash}=req.body||{};if(typeof raw!=='string'||!isHash(hash))throw Error('Некоректний запит');res.json({valid:sha(raw)===hash,actual:sha(raw)})});
 app.get('/api/decision/:id',(req,res)=>{if(!/^\d+$/.test(req.params.id))throw Error('Некоректний ID');const f=path.join(dir,'decision-'+manifest.oracle+'-'+manifest.dao+'-'+req.params.id+'.json');if(!fs.existsSync(f))return res.status(404).json({error:'Результат ще не готовий'});res.json(JSON.parse(fs.readFileSync(f)))});
 app.get('/api/tx/:hash',async(req,res,next)=>{try{if(!isHash(req.params.hash))throw Error('Некоректний хеш');const r=await provider.getTransactionReceipt(req.params.hash);if(!r)return res.status(404).json({error:'Не знайдено'});res.json({hash:r.hash,block:r.blockNumber,from:r.from,to:r.to,status:r.status,gas:String(r.gasUsed)})}catch(e){next(e)}});
 // Local development wallet transport only; bind HTTP to loopback.
 app.post('/rpc',async(req,res,next)=>{try{const r=await fetch('http://127.0.0.1:8545',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(req.body)});res.status(r.status).json(await r.json())}catch(e){next(e)}});
 app.use((err,req,res,next)=>res.status(400).json({error:String(err.message||err)}));
 return app;
}
async function main(){
 const manifest=read('deployments/local.json'),provider=new ethers.JsonRpcProvider('http://127.0.0.1:8545');if(!process.env.ORACLE_PRIVATE_KEY)throw Error('ORACLE_PRIVATE_KEY required');
 const wallet=new ethers.Wallet(process.env.ORACLE_PRIVATE_KEY,provider);if(wallet.address!==manifest.oracle)throw Error('Oracle key mismatch');
 const abi=n=>read('artifacts/contracts/Ember.sol/'+n+'.json').abi;
 const dao=new ethers.Contract(manifest.dao,abi('EmberDAO'),wallet),evidence=new ethers.Contract(manifest.evidence,abi('EvidenceRegistry'),provider);
 const version=read('reports/metrics.json').model_hash;
 if(sha(fs.readFileSync('ml/model.joblib'))!=='0x'+version||!await dao.registeredModels('0x'+version))throw Error('Model version mismatch');
 let busy=false,last='Очікування',processed=0;const history=[];
 const log=(message)=>{last=message;const entry={time:new Date().toISOString(),message};history.unshift(entry);if(history.length>30)history.pop();fs.appendFileSync(path.join(dir,'oracle.log'),JSON.stringify(entry)+'\n')};
 async function tick(){if(busy)return;busy=true;try{
 const count=Number(await dao.count());
 for(let i=1;i<=count;i++){try{
 const p=await dao.get(i),file='data/decision-'+manifest.oracle+'-'+manifest.dao+'-'+i+'.json';
 if(Number(p.state)!==0){
   if(fs.existsSync(path.join(root,file))){const saved=read(file);if(!saved.tx&&p.modelVersion===saved.version){const logs=await dao.queryFilter(dao.filters.ModelRecorded(i),manifest.fromBlock);if(logs.length){saved.tx=logs.at(-1).transactionHash;write(file,saved);}}}
   continue;
 }
 const f=path.join(dir,p.evidence+'.json');if(!fs.existsSync(f))continue;
 const raw=fs.readFileSync(f,'utf8');if(sha(raw)!==p.evidence)throw Error('Хеш документа не збігається');validate(JSON.parse(raw));
 let result;
 if(fs.existsSync(path.join(root,file))){result=read(file);if(result.version!==version||result.inputHash!==p.evidence)throw Error('Збережене рішення не відповідає заявці');}
 else{let output=await new Promise((resolve,reject)=>{const child=execFile(process.env.PYTHON||'python',['ml/predict.py'],{timeout:30000},(err,stdout)=>err?reject(err):resolve(stdout));child.stdin.end(raw)});result={...JSON.parse(output),inputHash:p.evidence,id:i};if(result.version!==version)throw Error('Версія моделі не збігається');write(file,result);}
 const tx=await dao.review(i,result.recommendation,result.version,result.inputHash);await tx.wait();result.tx=tx.hash;write(file,result);processed++;log('Заявка '+i+' перевірена: '+tx.hash);
 }catch(e){log('Повтор наступного циклу, заявка '+i+': '+(e.shortMessage||e.message));}}
 }catch(e){log('RPC недоступний; повтор: '+e.message);}finally{busy=false}}
 const app=makeApp({manifest:{...manifest,daoAbi:abi('EmberDAO'),evidenceAbi:abi('EvidenceRegistry')},dao,evidence,provider,status:()=>({last,processed,history,busy,version})});
 app.listen(3000,'127.0.0.1',()=>console.log('EmberDAO ML: http://127.0.0.1:3000'));setInterval(tick,4000);tick();
}
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1)});
module.exports={makeApp,validate,sha};
