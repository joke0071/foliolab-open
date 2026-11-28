// Observe asynchronous initialization of the statically loaded application.
// Both references share the browser's single module evaluation.
try{
 await import('./app.js');
}catch{
 window.dispatchEvent(new Event('foliolab:startup-error'));
}
