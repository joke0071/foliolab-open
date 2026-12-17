import {blankModel,backup,safeImport} from '../../src/model.js';
import {inspectCSVBytes} from '../../src/csv-intake.js';
import {planBookingFileSelection} from '../../src/shared-import.js';
import {ledgerCSV} from '../ledger-live-fixture.mjs';

const r=(s,t,h,a='3',x='A',f='0',d=h)=>({'Account xpub':x,'Currency Ticker':s,'Operation Type':t,'Operation Date':'2025-01-0'+d+'T10:00:00Z','Operation Amount':a,'Operation Fees':f,'Operation Hash':String(h).repeat(64)});
const run = (rows,model=blankModel(),extras=[])=>planBookingFileSelection(model,[...extras,...(rows.length?[{name:'Ledger.csv',buffer:Buffer.from(ledgerCSV(rows))}]:[])].map(({name,buffer})=>inspectCSVBytes(buffer,{name})),{});
const restore = model=>safeImport(JSON.parse(backup(model)));
const summary=p=>({c:p.count,f:p.findings.map(f=>f.reason),ps:p.draft.positions.map(q=>[q.symbol,q.coinId,q.quantityExact]),b:p.draft.bookings.map(b=>b.type)});
export {r,run,restore,summary};
