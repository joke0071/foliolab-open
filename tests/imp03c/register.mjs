import {basename} from 'node:path';
import {fileURLToPath} from 'node:url';

// One definition per case. The regular suite and the diagnostic runner share it.
export const cases=new Map();
export function register(url){
 const file=basename(fileURLToPath(url));
 return (name,check)=>{
  if(cases.has(name)||typeof check!=='function')throw Error('Invalid or duplicate test: '+name);
  cases.set(name,{name,file,check});
 };
}
