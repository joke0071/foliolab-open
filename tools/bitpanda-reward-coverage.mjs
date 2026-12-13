/** Offline RD.4 diagnostic. Never passes the independent evidence to the importer. */
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {inspectCSVBytes} from '../src/csv-intake.js';
import {prepareBitpandaSourcePlan,bitpandaTime,BITPANDA_SOURCE} from '../src/bitpanda-import.js';
import {bitpandaBookingIssues,isBitpandaAssetCode} from '../src/bitpanda-preview.js';
import {units,exact} from '../src/decimal.js';
import {blankModel,safeImport} from '../src/model.js';
import {planBookingFileSelection} from '../src/shared-import.js';

const cutoff=Date.parse('2021-01-01T00:00:00+01:00');
const label=s=>typeof s==='string'&&s.trim()!==''&&s.trim()===s&&s!=='-';
const amount=s=>typeof s==='string'&&/^-?\d{1,32}(?:\.\d{1,18})?$/.test(s)?units(s):null;
function instant(s){
 if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s))return NaN;
 const at=Date.parse(s);
 return Number.isFinite(at)&&new Date(at).toISOString().replace('.000Z','Z')===s.replace('.000Z','Z')?at:NaN;
}
function snapshot(record,at){
 const q=amount(record?.quantity);
 return label(record?.source)&&instant(record.at)===at&&q!==null&&q>=0n?q:null;
}
function walletWindow(window,account){
 const from=instant(window.from),to=instant(window.to);
 const result={asset:window.asset,from,to,controls:[],movements:[],reason:'independent-wallet-source-missing'};
 if(window.account!==account||window.source?.kind!=='account-wallet-records'||
    window.source.independentOfCsv!==true||!label(window.source.reference))return result;
 result.reason='invalid-window';
 if(!(from<to)||!Array.isArray(window.wallets)||!Array.isArray(window.movements))return result;
 const wallets=new Map();
 for(const wallet of window.wallets){
  if(wallet?.account!==account||!label(wallet.id)||!label(wallet.identitySource)||wallets.has(wallet.id)||
     !['spot','earn'].includes(wallet.role))return {...result,reason:'wallet-identity-unproven'};
  wallets.set(wallet.id,{role:wallet.role,opening:snapshot(wallet.opening,from),closing:snapshot(wallet.closing,to),net:0n});
 }
 const movementIds=new Set(),movements=[];
 let unprovedMovement=false;
 for(const movement of window.movements){
  const wallet=wallets.get(movement?.wallet),at=instant(movement?.at),delta=amount(movement?.delta);
  if(!wallet||!label(movement.id)||movementIds.has(movement.id)||!(from<at&&at<to)||delta===null||delta===0n)
   return {...result,reason:'invalid-or-duplicate-wallet-movement'};
  movementIds.add(movement.id);
  if(movement.balanceChanged!==true){unprovedMovement=true;continue;}
  wallet.net+=delta;
  movements.push({movement,at,delta,role:wallet.role});
 }
 result.movements=movements;
 let missing=false,mismatch=false;
 for(const {role,opening,closing,net} of wallets.values()){
  if(opening===null||closing===null){missing=true;continue;}
  const observed=closing-opening;
  result.controls.push({role,observedDelta:exact(observed),listedDelta:exact(net)});
  if(observed!==net)mismatch=true;
 }
 if(unprovedMovement)result.reason='wallet-movement-not-proven-booked';
 else if(window.movementsComplete===true&&mismatch)result.reason='wallet-balances-disagree';
 else if(window.walletInventoryComplete!==true||!['spot','earn'].every(role=>[...wallets.values()].some(w=>w.role===role)))
  result.reason='competing-wallets-unproven';
 else if(missing)result.reason='historical-wallet-balance-missing';
 else if(window.movementsComplete!==true)result.reason='wallet-history-incomplete';
 else result.reason=null;
 return result;
}

function rewardEvidence(row,windows,claims){
 const time=bitpandaTime(row),quantity=row.numbers['Amount Asset'];
 const unknown={status:'missing-evidence'};
 if(row.conflict||row.unpairedSwap||bitpandaBookingIssues(row).length||!isBitpandaAssetCode(row.asset)||
    !label(row.values['Product ID'])||quantity===null||units(quantity)<=0n)
  return {...unknown,reason:'source-row-conflict-or-invalid'};
 const candidates=windows.filter(window=>window.asset===row.asset&&window.from<time&&time<window.to);
 if(candidates.length!==1)return {...unknown,reason:candidates.length?'overlapping-wallet-windows':'historical-window-missing'};
 const [window]=candidates,controls=window.controls,[claim]=claims;
 // The full interval supports the opening-to-closing control, including
 // movements outside the reward instant. Adjacent intervals may share a cutoff.
 if(windows.some(other=>other!==window&&other.asset===window.asset&&
    other.from<window.to&&window.from<other.to))return {...unknown,reason:'overlapping-wallet-windows'};
 if(window.reason==='wallet-balances-disagree')return {...unknown,reason:window.reason,controls};
 if(claim&&(claims.length!==1||claim.window!==window||claim.at!==time||claim.delta!==units(quantity)))
  return {...unknown,reason:'wallet-operation-conflict',controls};
 const partial=reason=>({status:controls.length||claim?'quantities-only':unknown.status,reason,controls,
  ...(claim?{linkedMovementQuantity:exact(claim.delta)}:{})});
 if(window.reason)return partial(window.reason);
 if(!claim)return partial('operation-reference-missing');
 if(claim.movement.kind!=='reward')return partial('reward-role-unproven');
 if((row.numbers.Fee!==null&&row.numbers.Fee!=='0')||(row.numbers['Tax Fiat']!==null&&row.numbers['Tax Fiat']!=='0')||
    amount(claim.movement.fee)!==0n||amount(claim.movement.tax)!==0n)return partial('fee-or-tax-open');
 return {status:'firm-booking',reason:'linked-wallet-reward',role:claim.role,controls};
}

export function checkBitpandaRewardCoverage(documents,manifest,model=blankModel()){
 if(!Array.isArray(documents)||!documents.length||documents.some(file=>file.failed||file.kind!=='bitpanda'))
  throw Error('Use intact standard Bitpanda CSVs only.');
 if(manifest?.version!==1||!label(manifest.account)||manifest.csvAccountVerified!==true||
    !Array.isArray(manifest.windows)||manifest.windows.some(window=>!window||!isBitpandaAssetCode(window.asset)))
  throw Error('Invalid evidence manifest or unverified CSV account.');
 const source=prepareBitpandaSourcePlan(documents.map(file=>file.document));
 const windows=manifest.windows.map(window=>walletWindow(window,manifest.account));
 const claims=new Map();
 for(const window of windows)for(const posting of window.movements){
  const {reference}=posting.movement;
  if(!label(reference))continue;
  if(!claims.has(reference))claims.set(reference,[]);
  claims.get(reference).push({...posting,window});
 }
 const rows=[];
 let older=0,invalidTime=0;
 for(const row of source.groups){
  const variants=[row,...(row.alternatives??[])];
  if(!variants.some(leg=>leg.kind==='reward'&&leg.values['Asset class']==='Cryptocurrency'&&leg.values['In/Out']==='incoming'))continue;
  const times=variants.map(bitpandaTime);
  if(times.every(time=>Number.isFinite(time)&&time<cutoff)){older++;continue;}
  if(times.some(time=>!Number.isFinite(time)))invalidTime++;
  const evidence=rewardEvidence(row,windows,claims.get(row.values['Transaction ID'])??[]);
  rows.push({id:row.id,occurrences:row.occurrences,...evidence});
 }
 // The evidence classification is set before calling the normal, read-only Picker planner.
 const plan=planBookingFileSelection(model,documents,{accounts:{},transfers:{}});
 const findings=new Map(plan.findings.map(finding=>[finding.id,finding]));
 const postedIds=state=>new Set(state.bookings.filter(b=>b.importSource?.sourceId===BITPANDA_SOURCE)
  .map(b=>b.importSource.fileId));
 const prior=postedIds(model),proposed=postedIds(plan.draft);
 const summary={operations:rows.length,sourceRows:0,older,invalidTime,firmBooking:0,quantitiesOnly:0,missingEvidence:0,
  softwareGap:0,pickerDestinationOpen:0,reasons:{}};
 const operations=rows.map(({id,...row})=>{
  const finding=findings.get(id);
  const existing=prior.has(id);
  const picker=existing?'existing-target-unverified':finding?.code??(proposed.has(id)?'proposed-target-unverified':'not-compared');
  const gap=row.status==='firm-booking'&&picker==='reward-destination-open';
  summary.sourceRows+=row.occurrences.length;
  summary[{'firm-booking':'firmBooking','quantities-only':'quantitiesOnly','missing-evidence':'missingEvidence'}[row.status]]++;
  if(finding?.code==='reward-destination-open')summary.pickerDestinationOpen++;
  if(gap)summary.softwareGap++;
  summary.reasons[row.reason]=(summary.reasons[row.reason]??0)+1;
  return {...row,picker,softwareGap:gap,...(existing&&finding?.code?{existingPickerFinding:finding.code}:{}),
   ...(finding?.dependsOn?{connectedPickerBlock:true}:{})};
 });
 return {summary,operations,pickerPackageBlocked:plan.reports.some(report=>Boolean(report.blocked))};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2),modelIndex=args.indexOf('--model'),details=args.includes('--details');
 try{
  const [manifestPath,...csvPaths]=args.filter((arg,index)=>arg!=='--details'&&
   (modelIndex<0||index!==modelIndex&&index!==modelIndex+1));
  if(!manifestPath||!csvPaths.length||csvPaths.some(path=>path.startsWith('--'))||modelIndex===args.length-1&&modelIndex>=0)
   throw Error();
  const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
  const model=modelIndex<0?blankModel():safeImport(JSON.parse(readFileSync(args[modelIndex+1],'utf8')));
  const documents=csvPaths.map((path,i)=>inspectCSVBytes(readFileSync(path),{name:`file-${i+1}.csv`}));
  const {operations,...result}=checkBitpandaRewardCoverage(documents,manifest,model);
  console.log(JSON.stringify(details?{...result,operations}:result,null,2));
 }catch{
  console.error('Check failed. Usage: node tools/bitpanda-reward-coverage.mjs [--details] [--model backup.json] evidence.json original.csv [...]');
  process.exitCode=1;
 }
}
