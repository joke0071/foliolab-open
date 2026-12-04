import assert from 'node:assert/strict';
import {createServer,request as requestHTTP} from 'node:http';
import {request as requestHTTPS} from 'node:https';

// WebKit's offline emulation blocks navigation before dispatch to the service
// worker. Close this local origin's socket to exercise genuine cache fallback.
export async function stoppableOrigin(base){
 const upstream=new URL(base);
 const request=upstream.protocol==='https:'?requestHTTPS:requestHTTP;
 const server=createServer((incoming,outgoing)=>{
  const headers={...incoming.headers,host:upstream.host};
  request(new URL(incoming.url,upstream),{headers},response=>{
   outgoing.writeHead(response.statusCode,response.headers);response.pipe(outgoing);
  }).on('error',()=>{outgoing.writeHead(502);outgoing.end();}).end();
 });
 const listen=port=>new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});
 });
 await listen(0);
 const {port}=server.address(),url='http://127.0.0.1:'+port+upstream.pathname;
 const stop=async()=>{
  if(!server.listening)return;
  await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections();});
 };
 return {url,stop,async setOffline(offline){
  if(offline){await stop();await assert.rejects(fetch(url),/fetch failed/);}
  else if(!server.listening)await listen(port);
 }};
}
