import {fitScreenshot} from './normalize.js';

export const cropStyle=`
.crop{contain:inline-size;padding:.75rem;border:1px solid #87999d;border-radius:1rem}
.crop .frame{display:block;margin:.75rem auto;max-height:42svh;touch-action:none;cursor:crosshair;background:white}
.crop .margins{display:grid;grid-template-columns:1fr 1fr;gap:.5rem}
.crop .zoom{overflow:auto;max-height:26svh;background:#83959d22}
.crop .zoom canvas{display:block;max-width:none;margin:auto}
.crop .primary{background:#09695e;color:white;border:0;border-radius:.6rem;font-weight:600}
.crop .primary:disabled{opacity:.55}
.crop button{cursor:pointer}
`;

function add(parent,tag,text){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 parent.append(node);
 return node;
}
function action(parent,label,run){
 const node=add(parent,'button',label);
 node.type='button';
 node.onclick=e=>{if(node.isConnected&&!node.disabled&&e.detail<2)run();};
 return node;
}
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));

// One local editor at a time. No transport, persistence or automatic acceptance.
export function chooseRegion(parent,bitmap,image,count,signal){
 signal.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const {width:w,height:h}=bitmap;
  const box=add(parent,'section');
  box.className='crop';
  const heading=add(box,'strong','Bild '+image+' von '+Math.min(count,16)+' · Bereich wählen');
  heading.tabIndex=-1;
  add(box,'p','Ziehe die Ränder um die gewünschten Positionen. Lass Spaltenüberschriften, Zahlen und Währungen sichtbar.');
  const frame=add(box,'canvas');
  frame.className='frame';
  frame.setAttribute('aria-label','Ausschnitt wählen oder die Ränder in Pixeln einstellen');
  const scale=Math.min(1,1200/Math.max(w,h));
  frame.width=Math.max(1,Math.round(w*scale));
  frame.height=Math.max(1,Math.round(h*scale));
  const ctx=frame.getContext('2d');
  if(!ctx){box.remove();reject(Error('media'));return;}
  const details=add(box,'details');
  add(details,'summary','Ränder in Pixeln einstellen');
  const fields=add(details,'div');
  fields.className='margins';
  let rect={x:0,y:0,width:w,height:h},drag=null,valid=null,ended=false,job=null,timer;
  const inputs=['Links','Oben','Rechts','Unten'].map(label=>{
   const field=add(add(fields,'label',label),'input');
   field.type='number';field.min='0';field.step='1';
   field.oninput=()=>{
    drag=null;
    const [l,t,r,b]=inputs.map(i=>i.valueAsNumber);
    if(![l,t,r,b].every(v=>Number.isSafeInteger(v)&&v>=0)||l+r>=w||t+b>=h){
     invalidate();
     info.textContent='Bitte ganze, nicht negative Ränder eingeben. Ein Bildbereich muss sichtbar bleiben.';
     return;
    }
    rect={x:l,y:t,width:w-l-r,height:h-t-b};
    refresh(false);
   };
   return field;
  });
  action(box,'Ganzes Bild',()=>{drag=null;rect={x:0,y:0,width:w,height:h};refresh();});
  const info=add(box,'p');
  info.setAttribute('role','status');
  const zoom=add(box,'div');
  zoom.className='zoom';zoom.tabIndex=0;
  zoom.setAttribute('aria-label','Vorschau in Ausgabegröße, zum Prüfen scrollen');
  const preview=add(zoom,'canvas');
  preview.setAttribute('aria-label','Vorbereiteter Bildbereich');
  add(box,'p','Sind alle Zahlen und Kommas lesbar? Falls nötig, wähle einen kleineren Bereich.');
  const accept=action(box,'Bereich übernehmen',()=>{if(valid)finish(valid);});
  accept.className='primary';
  action(box,'Bild weglassen',()=>finish(null));

  function invalidate(){
   clearTimeout(timer);
   job?.abort();job=null;
   valid=null;accept.disabled=true;
   preview.width=preview.height=0;
  }
  function abort(){finish(null,true);}
  function finish(result,aborted=false){
   if(ended)return;
   ended=true;
   signal.removeEventListener('abort',abort);
   invalidate();
   frame.width=frame.height=0;
   box.remove();
   if(aborted)reject(signal.reason);
   else resolve(result);
  }
  function refresh(sync=true){
   if(ended)return;
   invalidate();
   const {x,y,width,height}=rect;
   if(sync)[x,y,w-x-width,h-y-height].forEach((value,i)=>{inputs[i].value=String(value);});
   const W=frame.width,H=frame.height,X=x*W/w,Y=y*H/h,A=width*W/w,B=height*H/h;
   ctx.clearRect(0,0,W,H);
   ctx.drawImage(bitmap,0,0,W,H);
   ctx.fillStyle='rgba(8,21,38,.68)';
   ctx.fillRect(0,0,W,Y);ctx.fillRect(0,Y+B,W,H-Y-B);
   ctx.fillRect(0,Y,X,B);ctx.fillRect(X+A,Y,W-X-A,B);
   ctx.strokeStyle='#08ae94';
   ctx.lineWidth=Math.max(2,Math.max(W,H)/220);
   ctx.strokeRect(X,Y,A,B);
   ctx.fillStyle='#fff';
   const length=Math.min(Math.min(A,B)/4,ctx.lineWidth*12);
   for(const a of [X,X+A])ctx.fillRect(a-ctx.lineWidth,Y+(B-length)/2,ctx.lineWidth*2,length);
   for(const b of [Y,Y+B])ctx.fillRect(X+(A-length)/2,b-ctx.lineWidth,length,ctx.lineWidth*2);
   for(const a of [X,X+A])for(const b of [Y,Y+B]){
    ctx.beginPath();ctx.arc(a,b,ctx.lineWidth*4,0,Math.PI*2);ctx.fill();ctx.stroke();
   }
   info.textContent=width+' × '+height+' px · '+(drag?'Ausschnitt':'Vorschau wird erstellt …');
   if(!drag)timer=setTimeout(()=>prepare(rect),150);
  }
  async function prepare(selection){
   if(ended)return;
   const controller=job=new AbortController();
   try{
    const result=await fitScreenshot(bitmap,selection,controller.signal,async bytes=>{
     const actual=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
     try{
      controller.signal.throwIfAborted();
      preview.width=actual.width;preview.height=actual.height;
      preview.getContext('2d').drawImage(actual,0,0);
      zoom.scrollTop=zoom.scrollLeft=0;
     }finally{actual.close();}
    });
    if(ended||controller!==job)return;
    const percent=Math.round(100*result.width/selection.width);
    info.textContent='Vorschau 1:1 · '+result.width+' × '+result.height+' px · '+
     Math.ceil(result.bytes/1024)+' KiB'+(percent<50?' · Stark verkleinert. Bitte genau prüfen.':'');
    valid=result;accept.disabled=false;
   }catch{
    if(!ended&&controller===job)info.textContent='Vorschau fehlgeschlagen. Bereich ändern oder Bild weglassen.';
   }
  }
  function point(e){
   const b=frame.getBoundingClientRect();
   return [Math.round((e.clientX-b.left)*w/b.width),Math.round((e.clientY-b.top)*h/b.height)];
  }
  frame.onpointerdown=e=>{
   if(ended||drag||e.button!==0)return;
   const [px,py]=point(e),{x,y,width,height}=rect;
   const b=frame.getBoundingClientRect();
   const edgeX=Math.min(Math.abs(px-x),Math.abs(px-x-width))*b.width/w<=24;
   const edgeY=Math.min(Math.abs(py-y),Math.abs(py-y-height))*b.height/h<=24;
   const inside=px>x&&px<x+width&&py>y&&py<y+height;
   const move=inside&&!edgeX&&!edgeY;
   if(move&&width===w&&height===h)return;
   frame.setPointerCapture(e.pointerId);
   drag={id:e.pointerId,px,py,initial:rect,move,left:px<x+width/2,top:py<y+height/2,
    horizontal:edgeX||px<x||px>x+width,vertical:edgeY||py<y||py>y+height};
   refresh();
  };
  frame.onpointermove=e=>{
   if(ended||drag?.id!==e.pointerId)return;
   const [px,py]=point(e),{x,y,width,height}=drag.initial;
   const dx=drag.move||drag.horizontal?px-drag.px:0,dy=drag.move||drag.vertical?py-drag.py:0;
   if(drag.move){
    rect={x:clamp(x+dx,0,w-width),y:clamp(y+dy,0,h-height),width,height};
   }else{
    const left=drag.left?clamp(x+dx,0,x+width-1):x;
    const top=drag.top?clamp(y+dy,0,y+height-1):y;
    const right=drag.left?x+width:clamp(x+width+dx,x+1,w);
    const bottom=drag.top?y+height:clamp(y+height+dy,y+1,h);
    rect={x:left,y:top,width:right-left,height:bottom-top};
   }
   refresh();
  };
  frame.onpointerup=frame.onpointercancel=frame.onlostpointercapture=e=>{
   if(ended||drag?.id!==e.pointerId)return;
   if(e.type==='pointercancel')rect=drag.initial;
   drag=null;refresh();
  };
  signal.addEventListener('abort',abort,{once:true});
  refresh();
  heading.focus();
 });
}
