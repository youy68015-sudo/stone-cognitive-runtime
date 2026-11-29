import {fork} from 'node:child_process';
export function runGuestChild(task,{wallMs=2000,childUrl=new URL('./guest-child.mjs',import.meta.url)}={}){
 if(!Number.isInteger(wallMs)||wallMs<100||wallMs>5000)throw Error('invalid child deadline');
 return new Promise(resolve=>{
  const began=performance.now();let reply=null,timedOut=false;
  const child=fork(childUrl,[],{execArgv:['--max-old-space-size=64'],env:{NODE_ENV:'production'},stdio:['ignore','ignore','ignore','ipc']});
  const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},wallMs);
  child.once('message',message=>{if(message?.result&&typeof message.result.ok==='boolean')reply=message;child.kill('SIGKILL');});
  child.once('error',()=>{reply=null;});
  child.once('close',()=>{
   clearTimeout(timer);
   resolve(timedOut?{result:{ok:false,error:{name:'ResourceLimit',message:'child-wall-timeout'}},telemetry:{elapsedWallMs:performance.now()-began,rssAtEnd:null}}:reply?{...reply,telemetry:{elapsedWallMs:performance.now()-began,rssAtEnd:reply.rssAtEnd??null}}:{result:{ok:false,error:{name:'NodeFailure',message:'guest-child-exited'}},telemetry:{elapsedWallMs:performance.now()-began,rssAtEnd:null}});
  });
  child.send({source:task.source,input:task.input,wallMs},error=>{if(error)child.kill('SIGKILL');});
 });
}
