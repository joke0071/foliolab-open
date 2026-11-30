/** Shared CSV character machine. No header, financial, network or persistence assumptions. */
const separators=[';',',','\t'];

function detectDelimiter(raw){
 // Candidate order is also the preference for ties and single-column files.
 const counts={';':0,',':0,'\t':0};
 let quoted=false,fieldStart=true,hasContent=false;
 for(let i=0;i<raw.length;i++){
  const char=raw[i];
  if(quoted){
   if(char==='"'){
    if(raw[i+1]==='"'){hasContent=true;i++;}
    else quoted=false;
   }else if(char.trim())hasContent=true;
  }else if(char==='"'&&fieldStart){
   quoted=true;fieldStart=false;
  }else if(Object.hasOwn(counts,char)){
   counts[char]++;fieldStart=true;
  }else if(char==='\r'||char==='\n'){
   if(hasContent)break;
   for(const separator of separators)counts[separator]=0;
   fieldStart=true;
  }else{
   if(char.trim())hasContent=true;
   fieldStart=false;
  }
 }
 return separators.reduce((best,separator)=>counts[separator]>counts[best]?separator:best);
}

export function readCSVRecords(input,{delimiter,maxRecords=5001}={}){
 const raw=String(input||'').replace(/^\uFEFF/,'');
 if(!raw.trim()||raw.length>2_000_000)throw Error('CSV leer oder größer als 2 MB.');
 if(!Number.isSafeInteger(maxRecords)||maxRecords<1||maxRecords>5021)throw Error('CSV-Zeilengrenze ungültig.');
 const sep=delimiter||detectDelimiter(raw);
 if(!separators.includes(sep))throw Error('CSV-Trennzeichen ungültig.');
 const records=[];let row=[],cell='',quoted=false,closedQuote=false,started=false,line=1,startLine=1;
 const retain=()=>{if(row.some(x=>x.trim())){records.push({line:startLine,cells:row});if(records.length>maxRecords)throw Error('CSV benötigt Kopfzeile und maximal 5.000 Datenzeilen.');}};
 for(let i=0;i<raw.length;i++){
  const c=raw[i];
  if(c==='\r'||(c==='\n'&&raw[i-1]!=='\r'))line++;
  if(c==='"'){
   if(quoted&&raw[i+1]==='"'){cell+='"';i++;}
   else if(quoted){quoted=false;closedQuote=true;}
   else if(!started){quoted=true;started=true;}
   else throw Error('CSV enthält ein ungültiges Anführungszeichen.');
  }else if(!quoted&&(c===sep||c==='\n'||c==='\r')){
   row.push(cell);cell='';started=false;closedQuote=false;
   if(c!==sep){if(c==='\r'&&raw[i+1]==='\n')i++;retain();row=[];startLine=line;}
  }else{if(closedQuote)throw Error('CSV enthält Zeichen nach einem schließenden Anführungszeichen.');cell+=c;started=true;}
 }
 if(quoted)throw Error('CSV enthält ein nicht geschlossenes Anführungszeichen.');
 row.push(cell);retain();return {delimiter:sep,records};
}
