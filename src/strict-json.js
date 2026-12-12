/** Parse captured JSON without letting duplicate member names hide earlier values. */
export function parseUnambiguousJSON(text,onAmbiguous){
 const value=JSON.parse(text),stack=[];
 const tokens=/"(?:\\[\s\S]|[^"\\])*"(\s*:)?|[{}\[\]]/g;
 for(const [token,member] of text.matchAll(tokens)){
  if(token==='{'||token==='['){
   if(stack.length>=128)throw onAmbiguous();
   stack.push(token==='{'?new Set():null);
  }else if(token==='}'||token===']'){
   stack.pop();
  }else if(member){
   const key=JSON.parse(token.slice(0,-member.length)),keys=stack.at(-1);
   if(!keys||keys.has(key))throw onAmbiguous();
   keys.add(key);
  }
 }
 return value;
}
