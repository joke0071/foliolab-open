// Apply before the stylesheet paints. This browser preference never enters a portfolio.
(()=>{
 // Resolve a direct tab URL before the first frame, including offline launches.
 const initial=new URLSearchParams(location.search).get('page');
 document.documentElement.dataset.tab=['history','positions','bookings','more'].includes(initial)?initial:'dashboard';
 const key='foliolab-device-theme',media=matchMedia('(prefers-color-scheme: dark)');
 const meta=document.querySelector('meta[name="theme-color"]');
 const valid=value=>['light','dark'].includes(value)?value:'system';
 let mode='system';
 try{mode=valid(localStorage.getItem(key));}catch{/* Storage can be disabled. */}
 function render(){
  const theme=mode==='system'?(media.matches?'dark':'light'):mode;
  document.documentElement.dataset.theme=theme;
  meta.content=theme==='dark'?'#101319':'#f4f6fb';
  const radio=document.querySelector('#deviceDisplay input[value="'+mode+'"]');
  if(radio)radio.checked=true;
 }
 render();
 media.addEventListener('change',()=>{if(mode==='system')render();});
 window.addEventListener('storage',event=>{
  if(event.key===key||event.key===null){mode=valid(event.newValue);render();}
 });
 window.addEventListener('pageshow',render);
 document.addEventListener('DOMContentLoaded',()=>{
  render();
  document.getElementById('deviceDisplay').addEventListener('change',event=>{
   if(event.target.name!=='deviceTheme')return;
   mode=valid(event.target.value);
   render();
   const hint=document.getElementById('deviceDisplayHint');
   try{
    localStorage.setItem(key,mode);
    hint.textContent='';
   }catch{hint.textContent='Die Auswahl gilt nur für diese Sitzung.';}
  });
 });
})();
