/** Local read-only CLI. Detailed receipts may contain private data. */
import {readFileSync,statSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {safeImport} from '../../src/model.js';
import {planKrakenTransferLab} from './kraken-transfer-plan.mjs';

function read(path,limit){
 const info=statSync(path);
 if(!info.isFile()||info.size>limit)throw Error('Datei überschreitet das lokale Prüflimit.');
 return readFileSync(path,'utf8');
}

try{
 const {values,positionals}=parseArgs({allowPositionals:true,options:{
  start:{type:'string'},window:{type:'string'},portfolio:{type:'string'},details:{type:'boolean'},help:{type:'boolean'},
 }});
 if(values.help){
  process.stdout.write('node tools/lab/kraken-transfer-audit.mjs [--start ISO-STICHTAG] [--window FENSTER.json --portfolio BACKUP.json] [--details] LEDGER.csv […]\n');
 }else{
  if(positionals.length===0||positionals.length>20||Boolean(values.window)!==Boolean(values.portfolio))
   throw Error('Ledger-Dateien angeben. Fenster und Portfolio nur gemeinsam verwenden.');
  const inputs=positionals.map(path=>read(path,2_000_000));
  const options=values.window?JSON.parse(read(values.window,2_000_000)):{};
  const model=values.portfolio?safeImport(JSON.parse(read(values.portfolio,50_000_000))):null;
  const report=planKrakenTransferLab(inputs,{...options,start:values.start??options.start,model});
  const statuses=Object.create(null),reasons=Object.create(null);
  let sourcePairs=0,documentedCredits=0;
  for(const group of report.groups){
   statuses[group.status]=(statuses[group.status]??0)+1;
   if(group.reason)reasons[group.reason]=(reasons[group.reason]??0)+1;
   sourcePairs+=group.pairs.length;
   documentedCredits+=group.members.filter(member=>member.role==='fee-credit').length;
  }
  const output=values.details?report:{
   mode:report.mode,startUTC:report.startUTC,sourceRows:report.sourceRows,conflictingIdentities:report.conflictingIdentities,
   statuses,reasons,sourcePairs,documentedCredits,projectedTransfers:report.transfers.length,
   blockingStreams:report.blockingStreams.length,startEvidenceGaps:report.startEvidence.length,
   dependentGroups:report.dependentGroups.length,
   purchases:report.purchases,externalCashFlowExact:report.externalCashFlowExact,
  };
  process.stdout.write(JSON.stringify(output,null,2)+'\n');
 }
}catch{
 // Errors intentionally omit names, source values and paths.
 process.stderr.write('Kraken-Laborprüfung fehlgeschlagen. Eingabeformat, Dateigrenzen und belegtes UTC-Fenster prüfen. --help zeigt den Aufruf.\n');
 process.exitCode=1;
}
