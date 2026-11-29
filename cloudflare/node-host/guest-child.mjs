import variant from '@jitl/quickjs-wasmfile-release-sync';
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core';
import {createCodeRunner} from '../src/code-runner.js';
process.once('message',async task=>{
 let response;
 try{
  const q=await newQuickJSWASMModuleFromVariant(variant);
  // This separate Node host uses the parent process deadline, so OS scheduling
  // cannot consume the Cloudflare runner's short cooperative wall allowance.
  // The original 64 interrupt checks, heap, stack and output ceilings remain.
  response=await createCodeRunner(()=>q)(task.source,task.input,{budget:{checks:0,outputBytes:0,deadline:Infinity}});
  response.limits={...response.limits,wallDeadlineMs:null,childWallDeadlineMs:task.wallMs};
 }catch{response={ok:false,error:{name:'NodeFailure',message:'guest-start-failed'}};}
 process.send?.({result:response,rssAtEnd:process.memoryUsage().rss},()=>process.exit(0));
});
