import {Fault,exactObject,utf8} from './common.js';
const TAG='/*snow-modules-v1';
const ID=/^[a-z][a-z0-9-]{0,39}$/;
const HASH=/^[a-f0-9]{64}$/;
const ALIAS=/^[a-z][a-z0-9_]{0,23}$/;
export const MODULE_LIMITS=Object.freeze({count:3,depth:3,bundleBytes:9000,testCases:2,guestExecutions:4});
export function moduleImports(source){
 const text=source.trimStart();if(!text.startsWith('/*snow-modules-'))return [];
 if(!text.startsWith(TAG))throw new Fault('unsupported-module-manifest');
 const end=text.indexOf('*/');if(end<0)throw new Fault('invalid-module-manifest');let data;
 try{data=JSON.parse(text.slice(TAG.length,end));}catch{throw new Fault('invalid-module-manifest');}
 exactObject(data,['version','imports']);if(data.version!==1||!Array.isArray(data.imports)||data.imports.length>MODULE_LIMITS.count)throw new Fault('invalid-module-manifest');
 const seen=new Set();return data.imports.map(ref=>{exactObject(ref,['as','id','sha256']);if(typeof ref.as!=='string'||typeof ref.id!=='string'||typeof ref.sha256!=='string'||!ALIAS.test(ref.as)||['constructor','prototype'].includes(ref.as)||!ID.test(ref.id)||!HASH.test(ref.sha256)||seen.has(ref.as))throw new Fault('invalid-module-reference');seen.add(ref.as);return {as:ref.as,id:ref.id,sha256:ref.sha256};});
}
export async function resolveModules(root,load){
 const active=new Set([root.id]),loaded=new Map(),pins=new Map(),ordered=[];let bytes=utf8.encode(root.source).length;
 async function visit(ref,depth){
  if(depth>MODULE_LIMITS.depth)throw new Fault('module-depth-budget');
  if(active.has(ref.id))throw new Fault('module-cycle');
  if(pins.has(ref.id)&&pins.get(ref.id)!==ref.sha256)throw new Fault('module-pin-conflict');pins.set(ref.id,ref.sha256);
  if(loaded.has(ref.id))return;
  if(pins.size>MODULE_LIMITS.count)throw new Fault('module-count-budget');
  const record=await load(ref.id);if(record.kind!=='source')throw new Fault('code-source-required');if(record.sourceHash!==ref.sha256)throw new Fault('module-hash-mismatch');
  bytes+=utf8.encode(record.source).length;if(bytes>MODULE_LIMITS.bundleBytes)throw new Fault('module-source-budget');
  active.add(ref.id);const imports=moduleImports(record.source);for(const child of imports)await visit(child,depth+1);active.delete(ref.id);
  const item={id:record.id,sourceHash:record.sourceHash,source:record.source,imports};loaded.set(ref.id,item);ordered.push(item);
 }
 const rootImports=moduleImports(root.source);for(const ref of rootImports)await visit(ref,1);
 return {modules:ordered,rootImports,provenance:ordered.map(m=>({id:m.id,sourceHash:m.sourceHash})),bundleBytes:bytes};
}
export function executionRequest(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||!Object.hasOwn(input,'$snow'))return {action:'run',input};
 const spec=input.$snow;
 if(Object.keys(input).length!==1||!spec||typeof spec!=='object'||spec.version!==1||!['test','compare'].includes(spec.action))return {action:'run',input};
 exactObject(spec,['version','action','cases','baselineId','baselineHash']);
 if(spec.version!==1||!['test','compare'].includes(spec.action)||!Array.isArray(spec.cases)||!spec.cases.length||spec.cases.length>MODULE_LIMITS.testCases)throw new Fault('invalid-test-suite');
 if(spec.action==='compare'){if(typeof spec.baselineId!=='string'||typeof spec.baselineHash!=='string'||!ID.test(spec.baselineId)||!HASH.test(spec.baselineHash))throw new Fault('invalid-comparison-pin');}
 else if(spec.baselineId!==undefined||spec.baselineHash!==undefined)throw new Fault('invalid-test-suite');
 const names=new Set();const cases=spec.cases.map((c,index)=>{exactObject(c,['name','input','expected']);if(!Object.hasOwn(c,'input')||(spec.action==='test'&&!Object.hasOwn(c,'expected'))||(c.name!==undefined&&(typeof c.name!=='string'||!c.name.length||c.name.length>40)))throw new Fault('invalid-test-case');const name=c.name??`case-${index+1}`;if(names.has(name))throw new Fault('duplicate-test-name');names.add(name);return {...c,name};});
 return {...spec,cases};
}
export function canonicalJson(value){
 const stack=[{value}],output=[];let count=0;
 while(stack.length){
  if(++count>16384)throw new Fault('comparison-json-budget');const item=stack.pop();if(Object.hasOwn(item,'text')){output.push(item.text);continue;}
  const v=item.value;if(Array.isArray(v)){output.push('[');stack.push({text:']'});for(let i=v.length-1;i>=0;i--){stack.push({value:v[i]});if(i>0)stack.push({text:','});}}
  else if(v&&typeof v==='object'){output.push('{');stack.push({text:'}'});const keys=Object.keys(v).sort();for(let i=keys.length-1;i>=0;i--){const key=keys[i];stack.push({value:v[key]},{text:':'},{text:JSON.stringify(key)});if(i>0)stack.push({text:','});}}
  else output.push(JSON.stringify(v));
 }
 return output.join('');
}
