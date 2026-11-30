// Browsers can match :focus-visible on text fields tapped with a pointer.
// Keep the keyboard indicator independent of whether the field accepts typing.
const root=document.documentElement;
const markPointerFocus=()=>root.setAttribute('data-focus-pointer','');
const clearPointerFocus=()=>root.removeAttribute('data-focus-pointer');
document.addEventListener('pointerdown',markPointerFocus,true);
document.addEventListener('mousedown',markPointerFocus,true);
document.addEventListener('keydown',event=>{
 if(/^(?:Tab|Arrow(?:Up|Down|Left|Right)|Home|End|Page(?:Up|Down)|Enter|Escape| )$/.test(event.key))clearPointerFocus();
},true);
document.addEventListener('click',event=>{
 if(event.isTrusted&&event.detail===0&&!event.pointerType)clearPointerFocus();
},true);

// Observe asynchronous initialization of the statically loaded application.
// Both references share the browser's single module evaluation.
try{
 await import('./app.js');
}catch{
 window.dispatchEvent(new Event('foliolab:startup-error'));
}
