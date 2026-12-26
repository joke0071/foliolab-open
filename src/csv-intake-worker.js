import {inspectCSVBytes} from './csv-intake.js';

self.onmessage=async({data})=>{
 const documents=[];
 for(const {file,category,profileChoice} of data.files??data){
  const options={name:file.name,category,profileChoice};
  let result;
  try{result=inspectCSVBytes(await file.arrayBuffer(),options);}
  catch{result={...options,kind:'unknown',rows:null,findings:[{line:null,message:'Datei konnte nicht gelesen werden.'}],failed:true};}
  documents.push(result);
  self.postMessage(result);
 }
 if(data.model){
  try{
   const {planBookingFileSelection,mixedReviewTargets}=await import('./shared-import.js');
   // Dispatch before drafting any journal groups. Never pass a larger set to
   // the six-file planner or silently book the readable subset of a joint set.
   if(mixedReviewTargets(data.model,documents)){
    self.postMessage({planned:true,shared:true});return;
   }
   if(documents.length>6)throw Error('Wähle höchstens sechs CSV-Dateien zugleich. Bis zu 20 sind nur für gemeinsam zuordenbare Originalexporte verschiedener Anbieter möglich.');
   const plan=planBookingFileSelection(data.model,documents,{});
   self.postMessage({planned:true,plan,changed:plan.draft!==data.model});
  }catch(error){self.postMessage({planned:true,error:error.message});}
 }
};
