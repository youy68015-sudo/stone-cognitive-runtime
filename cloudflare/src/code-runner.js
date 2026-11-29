// Guest JavaScript runs only inside QuickJS/WASM. No env, fetch, filesystem or
// host function references are installed in the guest except bounded text output.
export const CODE_LIMITS=Object.freeze({sourceBytes:3000,inputBytes:1000,outputBytes:2000,resultBytes:3000,guestHeapBytes:8*1024*1024,guestStackBytes:256*1024,interruptChecks:64,wallDeadlineMs:20});
const encoder=new TextEncoder();
export function validateCode(source,input=null){
 if(typeof source!=='string'||!source.trim()||encoder.encode(source).length>CODE_LIMITS.sourceBytes)throw Error('invalid-code-source');
 let text;try{text=JSON.stringify(input);}catch{throw Error('invalid-code-input');}
 if(text===undefined||encoder.encode(text).length>CODE_LIMITS.inputBytes)throw Error('invalid-code-input');return text;
}
export function createCodeRunner(getModule){
 return async function run(source,input=null,configuration={}){
  const inputText=validateCode(source,input),qjs=await getModule(),runtime=qjs.newRuntime();
  runtime.setMemoryLimit(CODE_LIMITS.guestHeapBytes);runtime.setMaxStackSize(CODE_LIMITS.guestStackBytes);
  const budget=configuration.budget??{checks:0,outputBytes:0};
  let checks=0,interrupted=false,outputExceeded=false,deadline=Infinity;const logs=[];
  runtime.setInterruptHandler(()=>{checks++;if(++budget.checks>CODE_LIMITS.interruptChecks||performance.now()>deadline){interrupted=true;return true;}return false;});
  const vm=runtime.newContext();let emittedBytes=0;
  try{
   const emit=vm.newFunction('__emit',handle=>{
    if(outputExceeded)return {error:vm.newError('output-limit')};
    if(!handle||vm.typeof(handle)!=='string')return {error:vm.newError('print-expects-string')};
    const text=vm.getString(handle),bytes=encoder.encode(text).length;
    if(budget.outputBytes+bytes+1>CODE_LIMITS.outputBytes){outputExceeded=true;return {error:vm.newError('output-limit')};}
    emittedBytes+=bytes+1;budget.outputBytes+=bytes+1;logs.push(text);return vm.undefined;
   });vm.setProp(vm.global,'__emit',emit);emit.dispose();
   const factory=m=>`function(${m.imports?.length?'input,imports':'input'}){'use strict';\n${m.source}\n}`;
   const modules=configuration.modules??[],bindings=refs=>JSON.stringify((refs??[]).map(r=>({as:r.as,id:r.id})));
   const moduleSetup=modules.map(m=>`__modules[${JSON.stringify(m.id)}]=(${factory(m)})(null,__bindings(${bindings(m.imports)})); if(__modules[${JSON.stringify(m.id)}]&&typeof __modules[${JSON.stringify(m.id)}].then==='function')throw new Error('async-module-not-supported');`).join('\n');
   const wrapped=`(()=>{ 'use strict';
     globalThis.Date=undefined;globalThis.performance=undefined;
     Math.random=()=>{throw new Error('random-unavailable')};
     globalThis.console=Object.freeze({log:(...args)=>__emit(args.map(x=>typeof x==='string'?x:JSON.stringify(x)).join(' '))});
     const serialize=JSON.stringify;
     try {
       const __modules=Object.create(null);
       const __bindings=refs=>Object.freeze(Object.fromEntries(refs.map(r=>[r.as,__modules[r.id]])));
       ${moduleSetup}
       const value=(function(${configuration.rootImports?.length?'input,imports':'input'}){'use strict';\n${source}\n})(JSON.parse(${JSON.stringify(inputText)}),__bindings(${bindings(configuration.rootImports)}));
       if(value&&typeof value.then==='function')throw new Error('async-not-supported');
       return serialize({ok:true,value:value===undefined?null:value});
     } catch(e) {return serialize({ok:false,error:{name:String(e?.name??'Error').slice(0,80),message:String(e?.message??e).slice(0,512)}});}
   })()`;
   if(budget.deadline===undefined)budget.deadline=performance.now()+CODE_LIMITS.wallDeadlineMs;
   deadline=budget.deadline;
   const result=vm.evalCode(wrapped,'snow-program.js');let payload;
   if(result.error){
    let details={name:interrupted?'ResourceLimit':'GuestError',message:interrupted?'execution-interrupted':'guest-runtime-error'};
    if(!interrupted)try{for(const [key,limit] of [['name',80],['message',512],['stack',800]]){const handle=vm.getProp(result.error,key);try{if(vm.typeof(handle)==='string')details[key]=vm.getString(handle).slice(0,limit);}finally{handle.dispose();}}}catch{}
    result.error.dispose();payload={ok:false,error:details};
   }
   else{
    try{const text=vm.getString(result.value);payload=encoder.encode(text).length>CODE_LIMITS.resultBytes?{ok:false,error:{name:'ResourceLimit',message:'result-limit'}}:JSON.parse(text);}catch{payload={ok:false,error:{name:'GuestError',message:'invalid-result'}};}finally{result.value.dispose();}
   }
   if(!payload||typeof payload!=='object'||Array.isArray(payload)||typeof payload.ok!=='boolean')payload={ok:false,error:{name:'GuestError',message:'invalid-result'}};
   if(interrupted)payload={ok:false,error:{name:'ResourceLimit',message:'execution-interrupted'}};
   if(outputExceeded)payload={ok:false,error:{name:'ResourceLimit',message:'output-limit'}};
   return {...payload,logs,interruptChecks:checks,limits:CODE_LIMITS,execution:'fresh-quickjs-runtime',network:false,filesystem:false,async:false,executesAutomatically:false,contentIsUntrustedData:true};
  }finally{vm.dispose();runtime.dispose();}
 };
}
