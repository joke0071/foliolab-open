try{
 await import('./app.js');
}catch(error){
 window.dispatchEvent(new Event('foliolab:startup-error'));
 throw error;
}
