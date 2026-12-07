import assert from 'node:assert/strict';
import {replayJournalQuantities} from '../src/transactions.js';
import {portfolioExternalFlows} from '../src/performance.js';
import {confirmBitpandaImport,prepareBitpandaSourcePlan} from '../src/bitpanda-import.js';
import {blankModel,createProvider,createAccount,createPosition} from '../src/model.js';
import {bitpandaCSV} from './bitpanda-fixture.mjs';

const movement=(id,day,type,side,asset,amount,fields={})=>({
 'Transaction ID':'RD4-LAB-'+id,Timestamp:'2017-02-'+day+'T08:38:12Z',
 'Transaction Type':type,'In/Out':side,'Asset class':asset==='EUR'?'Fiat':'Cryptocurrency',
 Asset:asset,'Product ID':'RD4-'+asset,'Amount Asset':amount,'Amount Fiat':'-',Fiat:'-',
 Fee:'0','Fee asset':'-','Fee percent':'-',Spread:'-','Spread Currency':'-',
 'Asset market price':'-','Asset market price currency':'-','Tax Fiat':'0',...fields,
});

export const credit=movement('CASH','02','deposit','incoming','EUR','-',{'Amount Fiat':'250.625',Fiat:'EUR',Asset:'-'});
export const purchase=movement('BUY','03','buy','outgoing','ETH','4',{'Amount Fiat':'100.625',Fiat:'EUR',
 Fee:'0.625','Fee asset':'EUR','Asset market price':'734.1','Asset market price currency':'',Spread:'0.01','Spread Currency':'EUR'});
export const stake=movement('MOVE','04','transfer(stake)','outgoing','ETH','1.5',{
 'Amount Fiat':'513',Fiat:'CHF','Asset market price':'0','Asset market price currency':'EUR',omitTax:true});
export const reward=movement('YIELD','05','reward','incoming','DOT','0.375',{'Amount Fiat':'67',Fiat:'GBP',Fee:'-',omitTax:true});
const sale=movement('SELL','07','sell','incoming','ETH','0.5',{'Amount Fiat':'40.125',Fiat:'EUR',Fee:'0.125','Fee asset':'EUR'});
const sameTimePurchase=movement('OTHER','07','buy','outgoing','SOL','2',{'Amount Fiat':'40.125',Fiat:'EUR',Fee:'0.125','Fee asset':'SOL'});
export const swapOut=movement('EXCHANGE','09','swap','outgoing','ETH','0.75',{Fee:'0.0625','Fee asset':'ETH'});
export const swapIn=movement('EXCHANGE','09','swap','incoming','BTC','0.03125');
const unstake=movement('RETURN','11','transfer (unstake)','incoming','ETH','0.5',{Fee:'-',omitTax:true});
export const independentReward=movement('INDEPENDENT','14','reward','incoming','DOT','0.187500000000000001',{omitTax:true});
export const completeRows=[credit,purchase,stake,reward,sale,sameTimePurchase,swapOut,swapIn,unstake,independentReward];
const feeOpening=movement('BEFORE-FEE','06','buy','outgoing','BNB','0.5',{'Amount Fiat':'5',Fiat:'EUR'});
export const missingFee=movement('FEE','07','transfer (stake)','outgoing','BNB','0.25',{Fee:'0.125','Fee asset':'',omitTax:true});
const feeFollowup=movement('AFTER-FEE','12','sell','incoming','BNB','0.125',{'Amount Fiat':'8',Fiat:'EUR'});
export const unrelatedSwapLegs=[
 movement('UNPAIRED-A','15','swap','outgoing','DOT','0.1',{'Amount Fiat':'22',Fiat:'EUR'}),
 movement('UNPAIRED-B','15','swap','incoming','SOL','0.25',{'Amount Fiat':'22',Fiat:'EUR'}),
];
export const partialRows=[...completeRows,feeOpening,missingFee,feeFollowup,...unrelatedSwapLegs];
export const csv=rows=>bitpandaCSV(rows,{preamble:['RD4 synthetischer Beleg']});

export function corroboratedFunding(text=csv([credit]),closing='250.625',model=null){
 if(!model){
  model=blankModel();
  const providerId='rd4-test-bitpanda',accountId='rd4-test-eur';
  model.providers.push(createProvider({id:providerId,name:'Bitpanda',type:'exchange'}));
  model.accounts.push(createAccount({id:accountId,providerId,name:'Fiatkonto',type:'checking'},model));
  model.positions.push(createPosition({id:'rd4-test-cash',name:'EUR',providerId,accountId,kind:'cash',symbol:'EUR',currency:'EUR'},model));
 }
 const cash=model.positions.find(p=>p.kind==='cash');
 const rows=prepareBitpandaSourcePlan([text]).groups;
 return confirmBitpandaImport(model,[text],Object.fromEntries(rows.map(r=>[r.streamId,cash.id])),{
  baseline:JSON.stringify(model),confirmed:true,netConfirmed:true,openingConfirmed:true,
  externalReferences:rows.map(r=>r.id),expectedClosing:{[cash.id]:closing},
 });
}

// Independent fixture controls for an empty test portfolio at 2017-02-15 close.
// Spot ETH 4 - 1.5 - .5 - .75 - .0625 + .5; Earn 1.5 - .5. DOT .375 + .187500000000000001.
// EUR 250.625 - 100.625 + 40.125 - 40.125. SOL 2 - .125.
export const controls=[
 ['Earn','ETH','1'],['Fiatkonto','EUR','150'],['Spot','BTC','0.03125'],
 ['Spot','DOT','0.562500000000000001'],['Spot','ETH','1.6875'],['Spot','SOL','1.875'],
];
export function assertClosing(model,{partial=false}={}){
 const {timeline,costs,ok}=replayJournalQuantities(model,{includeTimeline:true,includeCosts:true});
 assert.equal(ok,true);
 const label=p=>model.accounts.find(account=>account.id===p.accountId).name;
 const expected=partial?[...controls.map(control=>control[1]==='EUR'?['Fiatkonto','EUR','145']:control),['Spot','BNB','0.5']].sort():controls;
 assert.deepEqual(model.positions.map(p=>[label(p),p.symbol,timeline.get(p.id).days.at(-1).quantityExact]).sort(),expected);
 assert.deepEqual(model.positions.map(p=>[label(p),p.symbol,p.quantityExact]).sort(),expected);
 const position=(symbol,account)=>model.positions.find(p=>p.symbol===symbol&&label(p)===account);
 const spot=costs.get(position('ETH','Spot').id),earn=costs.get(position('ETH','Earn').id);
 const lots=state=>state.lots.map(lot=>[lot.date,lot.quantityExact,lot.costBasisExact]);
 assert.deepEqual(lots(spot),[
  ['2017-02-03','1.1875','29.873046875'],['2017-02-03','0.5','12.578125'],
 ]);
 assert.equal(spot.costBasisExact,'42.451171875');
 assert.equal(spot.realizedPnLExact,'27.546875');
 assert.deepEqual(lots(earn),[['2017-02-03','1','25.15625']]);
 assert.equal(earn.lots[0].origin,spot.lots[0].origin);
 assert.equal(earn.lots[0].origin,spot.lots[1].origin);
 assert.deepEqual(lots(costs.get(position('BTC','Spot').id)),[['2017-02-09','0.03125',null]]);
 assert.deepEqual(lots(costs.get(position('SOL','Spot').id)),[['2017-02-07','1.875',null]]);
 const swap=model.journalEntries.filter(entry=>entry.postings.some(post=>post.positionId===position('BTC','Spot').id));
 assert.deepEqual(swap.map(entry=>[entry.type,entry.cashPositionId,entry.importTransfer]),[['deliver_in',null,undefined]]);
 const swapGroup=model.bookings.filter(booking=>booking.importSource.fileId===swap[0].id.split(':')[1]);
 assert.deepEqual(swapGroup.map(b=>[b.type,b.quantityExact,b.amountExactEUR]).sort(),[
  ['deliver_in','0.03125',null],['deliver_out','0.75',null],['fee','0.0625',null],
 ]);
 const trade=model.bookings.find(b=>b.type==='buy'&&b.positionId===position('ETH','Spot').id);
 assert.deepEqual([trade.quantityExact,trade.feeEUR,trade.taxEUR,trade.amountExactEUR],['4',0.625,0,'100']);
 const settlement=model.journalEntries.find(entry=>entry.id===trade.journalEntryId);
 assert.equal(settlement.postings.find(post=>post.role==='cash').quantityDeltaExact,'-100.625');
 assert.deepEqual(model.bookings.filter(b=>b.type==='fee').map(b=>[b.quantityExact,model.positions.find(p=>p.id===b.positionId).symbol]).sort(),
  [['0.0625','ETH'],['0.125','SOL']]);
 assert.equal(model.bookings.find(b=>b.type==='reward'&&b.date==='2017-02-05').feeEUR,null);
 assert.deepEqual(model.externalCashFlows.map(flow=>flow.amountExactEUR),['250.625']);
 assert.deepEqual(portfolioExternalFlows(model).map(flow=>flow.amountExactEUR),['250.625']);
}
