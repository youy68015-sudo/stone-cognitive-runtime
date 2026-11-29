import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import net from 'node:net';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
const source="if(input.fail)throw Error('fixture failure');if(!Number.isSafeInteger(input.increment))throw Error('invalid increment');return {state:{tick:input.state.tick+1,value:input.state.value+input.increment}};";
const sourceHash=createHash('sha256').update(source).digest('hex');
test('HTTP node executes pinned source, checks cloud-compatible digest and resumes explicit state after restart',{timeout:20000},async()=>{
 const listener=net.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 const token=randomBytes(32).toString('hex');let child;
 const start=async()=>{
  child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env:{PATH:process.env.PATH,PORT:String(port),STONE_POOL_TOKEN:token,STONE_POOL_NODE_ID:'stone-local-acceptance'},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('server startup timeout')),5000);child.once('exit',()=>{clearTimeout(timer);reject(Error('server exited'));});child.stdout.once('data',()=>{clearTimeout(timer);resolve();});});
 };
 const stop=async()=>{if(child&&child.exitCode===null&&child.signalCode===null){const closed=once(child,'exit');child.kill('SIGTERM');await closed;}child=null;};
 const run=async(state,jobId)=>{const r=await fetch('http://127.0.0.1:'+port+'/v1/run',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({jobId,sourceId:'p0-20261129-unit-v1',source,sourceHash,input:{state,increment:1}})});assert.equal(r.status,200);return r.json();};
 try{
  assert.equal(sourceHash,'17fdfc3e8adb2a95f5da6c36bc82637cc707203eac17589f05dc08215c911d52');
  await start();assert.equal((await fetch('http://127.0.0.1:'+port+'/healthz')).status,200);
  const first=await run({tick:0,value:0},'first');assert.equal(first.result.ok,true,JSON.stringify(first));assert.deepEqual(first.result.value.state,{tick:1,value:1});
  assert.equal(first.checkpoint.digest,'adbf96d5e3bbba43aab33fbcee9aff0303608587e044e5b321518db117624bf4');
  const replay=await run({tick:0,value:0},'first');assert.equal(replay.replayed,true);
  await stop();await start();
  const next=await run(JSON.parse(JSON.stringify(first.result.value.state)),'resumed');assert.equal(next.result.ok,true);assert.deepEqual(next.result.value.state,{tick:2,value:2});
  // Restart clears only the local replay cache. Global job deduplication needs an external ledger.
  const afterRestart=await run({tick:0,value:0},'first');assert.equal(afterRestart.replayed,false);
 }finally{await stop();}
});
