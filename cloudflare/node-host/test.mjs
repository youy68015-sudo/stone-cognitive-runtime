import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPoolNode} from './service.mjs';
import {runGuestChild} from './child-runner.mjs';
const token='test_node_token_01234567890123456789';
const digest=s=>createHash('sha256').update(s).digest('hex');
const task=(source='return {state:{tick:input.state.tick+1}};',extra={})=>({jobId:'job-one',sourceId:'unit-one',source,sourceHash:digest(source),input:{state:{tick:0}},...extra});
const request=(value,key=token)=>new Request('http://node.test/v1/run',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(value)});
test('health is public but execution requires valid token and pin before spawning',async()=>{
 let calls=0;const node=createPoolNode({token,execute:async()=>{calls++;}});
 assert.equal((await node(new Request('http://node.test/healthz'))).status,200);
 assert.equal((await node(request(task(),'wrong'))).status,401);
 assert.equal((await node(request(task(undefined,{sourceHash:'0'.repeat(64)})))).status,400);
 assert.equal((await node(request(task(undefined,{jobId:'../../x'})))).status,400);
 assert.equal((await node(request(task(undefined,{input:{large:'x'.repeat(1001)}})))).status,400);
 assert.equal(calls,0);
 const renderToken=Buffer.alloc(32,255).toString('base64');
 const generated=createPoolNode({token:renderToken,execute:async()=>({result:{ok:true,value:1}})});
 assert.equal((await generated(request(task(),renderToken))).status,200);
});
test('real QuickJS execution cannot access host env/network/files and returns checkpoint',async()=>{
 const source='return {state:{tick:input.state.tick+1},host:[typeof fetch,typeof process,typeof require,typeof env]};';
 const node=createPoolNode({token}),response=await node(request(task(source)));assert.equal(response.status,200);const r=await response.json();
 assert.equal(r.result.ok,true,JSON.stringify(r));assert.deepEqual(r.result.value.host,['undefined','undefined','undefined','undefined']);assert.equal(r.result.value.state.tick,1);
 assert.equal(r.checkpoint.schema,'snow-checkpoint-v1');assert.equal(r.telemetry.providerQuotaRemaining,null);assert.ok(r.telemetry.rssAtEnd>0);assert.equal(r.durable,false);
});
test('same job replay is cached locally and changed payload conflicts',async()=>{
 let calls=0;const node=createPoolNode({token,execute:async()=>{calls++;return {result:{ok:true,value:{state:{tick:1}}}};}});
 const a=await(await node(request(task()))).json(),b=await(await node(request(task()))).json();assert.equal(calls,1);assert.equal(a.replayed,false);assert.equal(b.replayed,true);
 assert.equal((await node(request(task(undefined,{input:{state:{tick:99}}})))).status,409);
});
test('busy requests are held; no retry/background work is queued',async()=>{
 let release;const node=createPoolNode({token,execute:()=>new Promise(r=>release=r)}),pending=node(request(task()));
 while(!release)await new Promise(r=>setImmediate(r));
 assert.equal((await node(request(task(undefined,{jobId:'job-two'})))).status,429);
 release({result:{ok:true,value:1}});assert.equal((await pending).status,200);
});
test('unbounded guest loop is interrupted and oversized state gets no checkpoint',async()=>{
 const node=createPoolNode({token});const r=await(await node(request(task('while(true){}')))).json();assert.equal(r.result.ok,false);assert.equal(r.checkpoint,null);assert.equal(r.result.error.message,'execution-interrupted');
 const large=await(await node(request(task('return {state:"x".repeat(601)};',{jobId:'large-state'})))).json();assert.equal(large.result.ok,false);assert.equal(large.result.error.message,'checkpoint-state-budget');assert.equal(large.checkpoint,null);
});
test('external child deadline kills a stuck host fixture',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'stone-child-test-'));try{
  const file=path.join(dir,'stuck.mjs');await fs.writeFile(file,'process.on("message",()=>{while(true){}});');
  const r=await runGuestChild({source:'return 1;',input:null},{childUrl:pathToFileURL(file),wallMs:150});assert.equal(r.result.error.message,'child-wall-timeout');assert.ok(r.telemetry.elapsedWallMs<5000);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('module references are refused rather than silently resolved from host',async()=>{
 let calls=0;const node=createPoolNode({token,execute:async()=>{calls++;}});const source='/*snow-modules-v1 {"version":1,"imports":[{"as":"lib","id":"lib","sha256":"'+'a'.repeat(64)+'"}]} */ return imports.lib;';
 const r=await node(request(task(source)));assert.equal(r.status,400);assert.equal((await r.json()).error,'modules-not-supported');assert.equal(calls,0);
});
