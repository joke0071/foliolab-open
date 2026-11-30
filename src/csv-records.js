/** Shared CSV character machine. No header, financial, network or persistence assumptions. */
const separators=[';',',','\t'];
const maxCSVLength=2_000_000;

/** Decode generic CSV bytes before parsing. The native flatex decoder remains separate. */
export function readCSVText(input){
 const bytes=input instanceof ArrayBuffer?new Uint8Array(input):input;
 if(!(bytes instanceof Uint8Array))throw TypeError('CSV-Datei als Uint8Array oder ArrayBuffer erwartet.');
 if(!bytes.length||bytes.length>maxCSVLength)throw Error('CSV leer oder größer als 2 MB.');
 if((bytes[0]===0xff&&bytes[1]===0xfe)||(bytes[0]===0xfe&&bytes[1]===0xff))
  throw Error('CSV in UTF-16 wird nicht unterstützt. Bitte als UTF-8 exportieren.');
 const utf8BOM=bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf;
 let text;
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
 catch{
  if(utf8BOM)throw Error('CSV hat eine UTF-8-BOM, enthält aber ungültige UTF-8-Bytes.');
  if(bytes.some(byte=>byte>=0x80&&byte<=0x9f))
   throw Error('CSV-Kodierung unklar: C1-Bytes können zu Windows-1252 gehören. Bitte als UTF-8 exportieren.');
  // TextDecoder maps ISO-8859-1 to Windows-1252. Their text mappings match outside C1.
  text=new TextDecoder('iso-8859-1').decode(bytes);
 }
 if(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(text))
  throw Error('CSV enthält Binärdaten oder nicht unterstützte Steuerzeichen.');
 return text;
}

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
 if(!raw.trim()||raw.length>maxCSVLength)throw Error('CSV leer oder größer als 2 MB.');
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
