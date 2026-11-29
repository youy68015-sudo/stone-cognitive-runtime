import {createHash,timingSafeEqual} from 'node:crypto';
import {CODE_LIMITS,validateCode} from '../src/code-runner.js';
import {canonicalJson,moduleImports} from '../src/code-modules.js';
import {runGuestChild} from './child-runner.mjs';
const hash=text=>createHash('sha256').update(text).digest('hex');
const ID=/^[a-z][a-z0-9-]{0,39}$/;
const TOKEN=/^[A-Za-z0-9_+\/=-]{32,128}$/;
export function createPoolNode({token,nodeId='stone-portable-01',execute=runGuestChild,wallMs=2000}){
 if(typeof token!=='string'||!TOKEN.test(token)||!ID.test(nodeId)||!Number.isInteger(wallMs)||wallMs<100||wallMs>5000)throw Error('invalid node configuration');
 const credential=hash(token),cache=new Map();let active=false;
 const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 return async function handle(request){
  const path=new URL(request.url).pathname;
  if(path==='/healthz'&&request.method==='GET')return response({schema:'stone-portable-node-v1',nodeId,protocol:'stateless-pinned-guest-v1',status:active?'busy':'ready',persistentState:false,automaticExecution:false});
  const header=request.headers.get('Authorization'),candidate=header?.startsWith('Bearer ')?header.slice(7):null;
  const supplied=candidate&&TOKEN.test(candidate)?candidate:null;
  if(!supplied||!timingSafeEqual(Buffer.from(hash(supplied)),Buffer.from(credential)))return response({error:'unauthorized'},401);
  if(path!=='/v1/run'||request.method!=='POST')return response({error:'not-found'},404);
  if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return response({error:'json-required'},415);
  let raw,task;
  try{
   if(Number(request.headers.get('Content-Length')??0)>12000)throw Error('request-too-large');
   const reader=request.body?.getReader();if(!reader)throw Error('invalid-request');const chunks=[];let bytes=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>12000)throw Error('request-too-large');chunks.push(Buffer.from(value));}}
   finally{await reader.cancel().catch(()=>{});}
   raw=Buffer.concat(chunks).toString('utf8');task=JSON.parse(raw);
   if(!task||typeof task!=='object'||Array.isArray(task)||Object.keys(task).some(k=>!['jobId','sourceId','source','sourceHash','input'].includes(k))||!ID.test(task.jobId??'')||typeof task.jobId!=='string'||!ID.test(task.sourceId??'')||typeof task.sourceId!=='string'||typeof task.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(task.sourceHash))throw Error('invalid-request');
   validateCode(task.source,task.input??null);if(hash(task.source)!==task.sourceHash)throw Error('source-hash-mismatch');
   if(moduleImports(task.source).length)throw Error('modules-not-supported');
  }catch(e){return response({error:e.message==='request-too-large'?'request-too-large':['source-hash-mismatch','modules-not-supported'].includes(e.message)?e.message:'invalid-request'},e.message==='request-too-large'?413:400);}
  const requestHash=hash(canonicalJson(task));
  if(cache.has(task.jobId)){const old=cache.get(task.jobId);return old.requestHash===requestHash?response({...old.value,replayed:true}):response({error:'job-id-conflict'},409);}
  if(active)return response({error:'node-busy',retryAutomatically:false},429);
  active=true;let result;
  try{
   const reply=await execute({source:task.source,input:task.input??null},{wallMs});let checkpoint=null;
   result=reply.result;
   if(!result||typeof result.ok!=='boolean')throw Error('invalid-child-result');
   if(result.ok&&result.value&&typeof result.value==='object'&&Object.hasOwn(result.value,'state')){
    const text=canonicalJson(result.value.state),size=Buffer.byteLength(text);
    if(size>600)result={ok:false,error:{name:'ResourceLimit',message:'checkpoint-state-budget'}};
    else checkpoint={schema:'snow-checkpoint-v1',digest:hash(canonicalJson({sourceId:task.sourceId,sourceHash:task.sourceHash,modules:[],state:result.value.state})),stateBytes:size};
   }
   if(Buffer.byteLength(JSON.stringify(result))>CODE_LIMITS.resultBytes)result={ok:false,error:{name:'ResourceLimit',message:'node-result-budget'}};
   const value={schema:'stone-portable-result-v1',nodeId,jobId:task.jobId,sourceId:task.sourceId,sourceHash:task.sourceHash,result,checkpoint:result.ok?checkpoint:null,telemetry:{scope:'isolated-node-child-process',elapsedWallMs:reply.telemetry?.elapsedWallMs??null,rssAtEnd:reply.telemetry?.rssAtEnd??null,peakRssBytes:null,cpuTimeMs:null,providerQuotaRemaining:null},replayed:false,durable:false,executesAutomatically:false};
   cache.set(task.jobId,{requestHash,value});if(cache.size>64)cache.delete(cache.keys().next().value);
   return response(value);
  }catch{return response({error:'node-execution-failed',retryAutomatically:false},500);}
  finally{active=false;}
 };
}
