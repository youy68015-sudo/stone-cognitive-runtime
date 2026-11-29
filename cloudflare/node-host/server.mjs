import http from 'node:http';
import {Readable} from 'node:stream';
import {createPoolNode} from './service.mjs';
const port=Number(process.env.PORT??7860);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('invalid port');
const handle=createPoolNode({token:process.env.STONE_POOL_TOKEN,nodeId:process.env.STONE_POOL_NODE_ID??'stone-portable-01'});
const server=http.createServer(async(req,res)=>{
 try{
  const request=new Request('http://localhost'+req.url,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Readable.toWeb(req),duplex:'half'})});
  const response=await handle(request);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch{if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'});res.end('{"error":"node-request-failed"}');}
});
server.requestTimeout=5000;server.headersTimeout=5000;server.maxConnections=8;
server.listen(port,'0.0.0.0',()=>console.log('Stone portable node ready'));
process.once('SIGTERM',()=>server.close(()=>process.exit(0)));
