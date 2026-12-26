// The offline browser resolves only screenshot-service.js to this transport.
// No access to the wizard, local IDs, comparison or receipt.
export default async function fetchMock(path,init){
 const {version,image,png,...extra}=JSON.parse(init.body);
 const bytes=Uint8Array.fromBase64(png);
 if(path!=='/api/v1/screenshots'||init.method!=='POST'||version!==1||Object.keys(extra).length||
    init.credentials!=='omit'||init.cache!=='no-store'||bytes.length>2097152||bytes[0]!==137)
  throw Error('Unexpected request');
 const {probe}=window;
 probe.calls.push([image,init.headers['X-FolioLab-Attempt']]);
 const answer=probe.answers?.[image-1]??probe.answer;
 const text=answer.text??JSON.stringify(answer.error?answer:{...answer,image});
 if(probe.delay)await new Promise(resolve=>{probe.resume=resolve;});
 probe.replies++;
 return new Response(text,{status:answer.error?502:200,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
}
