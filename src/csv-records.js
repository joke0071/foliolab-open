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

export function readCSVRecords(input,{delimiter,maxRecords=5001,offset=0,startLine=1,scan=false}={}){
 const raw=String(input||'').replace(/^\uFEFF/,'');
 if(!raw.trim()||raw.length>maxCSVLength)throw Error('CSV leer oder größer als 2 MB.');
 if(!Number.isSafeInteger(maxRecords)||maxRecords<1||maxRecords>5021)throw Error('CSV-Zeilengrenze ungültig.');
 const sep=delimiter||detectDelimiter(raw);
 if(!separators.includes(sep))throw Error('CSV-Trennzeichen ungültig.');
 const records=[];let row=[],cell='',quoted=false,closedQuote=false,started=false,line=startLine,recordLine=startLine,recordOffset=offset,malformed=false,firstBreak=-1;
 const retain=()=>{
  if(row.some(x=>x.trim())){
   records.push(scan?{line:recordLine,cells:row,offset:recordOffset}:{line:recordLine,cells:row});
   if(records.length>maxRecords)throw Error('CSV benötigt Kopfzeile und maximal 5.000 Datenzeilen.');
  }
 };
 const syntax=message=>Object.assign(Error(message),{line:recordLine});
 const recover=(end)=>{
  row=[raw.slice(recordOffset,firstBreak)];retain();
  recordOffset=end+1;recordLine++;line=recordLine;
  row=[];cell='';quoted=false;closedQuote=false;started=false;malformed=false;firstBreak=-1;
 };
 for(let i=offset;i<raw.length;i++){
  const c=raw[i];
  if(c==='\r'||(c==='\n'&&raw[i-1]!=='\r')){
   line++;
   if(firstBreak<0)firstBreak=i;
  }
  if(c==='"'){
   if(quoted&&raw[i+1]==='"'){cell+='"';i++;}
   else if(quoted){quoted=false;closedQuote=true;}
   else if(!started){quoted=true;started=true;}
   else if(!scan)throw syntax('CSV enthält ein ungültiges Anführungszeichen.');
   else{malformed=true;cell+=c;}
  }else if(!quoted&&(c===sep||c==='\n'||c==='\r')){
   row.push(cell);cell='';started=false;closedQuote=false;
   if(c!==sep){
    if(c==='\r'&&raw[i+1]==='\n')i++;
    retain();
    if(scan&&records.length===maxRecords)return {delimiter:sep,records};
    row=[];recordLine=line;recordOffset=i+1;firstBreak=-1;malformed=false;
   }
  }else{
   if(closedQuote){
    if(!scan)throw syntax('CSV enthält Zeichen nach einem schließenden Anführungszeichen.');
    malformed=true;
   }
   cell+=c;started=true;
  }
  // A preamble can use different quoting. Resume at its first physical
  // break only after a syntax violation or an unterminated quote.
  if(scan&&firstBreak>=0&&(malformed&&line>recordLine||quoted&&i===raw.length-1)){
   i=firstBreak+(raw[firstBreak]==='\r'&&raw[firstBreak+1]==='\n'?1:0);
   recover(i);
   if(records.length===maxRecords)return {delimiter:sep,records};
  }
 }
 if(quoted&&!scan)throw syntax('CSV enthält ein nicht geschlossenes Anführungszeichen.');
 row.push(cell);retain();return {delimiter:sep,records};
}

export const csvHeaderKey=value=>value.trim().replace(/^[\uFEFF]/,'').trim().normalize('NFC').replace(/[\u00a0\u202f]/g,' ').toLowerCase();

export function indexCSVHeader(cells){
 const indexes=new Map(),duplicates=new Set();
 for(const [i,cell] of cells.entries()){
  const key=csvHeaderKey(cell);
  if(!key)continue;
  if(indexes.has(key))duplicates.add(key);
  else indexes.set(key,i);
 }
 return {indexes,duplicates};
}

// Header positions are bound once. Provider readers receive records and exact
// source lines, while retaining their existing value validation and projection.
export function projectCSVHeader({record,records,delimiter},fields,label){
 const {indexes,duplicates}=indexCSVHeader(record.cells);
 const keys=fields.map(csvHeaderKey);
 if(keys.some(key=>duplicates.has(key)))throw Error(label+': doppelte Pflichtspalte.');
 if(keys.some(key=>!indexes.has(key)))throw Error(label+': benötigte Spalten fehlen.');
 return {
  headers:fields,delimiter,
  rows:records.map(({cells,line})=>{
   if(cells.length!==record.cells.length)throw Object.assign(Error(label+': abweichende Spaltenanzahl.'),{line});
   if(keys.every((key,i)=>csvHeaderKey(cells[indexes.get(key)])===csvHeaderKey(fields[i])))throw Object.assign(Error(label+': wiederholter Header.'),{line});
   return Object.fromEntries(fields.map((field,i)=>[field,cells[indexes.get(keys[i])].trim()]));
  }),
  lines:records.map(row=>row.line)
 };
}
