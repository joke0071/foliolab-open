import test from 'node:test';
import assert from 'node:assert/strict';
import {blankModel,createProvider,createAccount,createPosition,backup,safeImport} from '../src/model.js';
import {buildAssetWizardDraft} from '../src/asset-wizard-core.js';
const init=()=>({...blankModel()});
const base={kind:'etf',name:'Synthetic ETF',symbol:'SYN',isin:'IE0000000001',currency:'EUR',quantity:'1.25',date:'2026-10-21',mode:'opening',currentPrice:'0'};
test('Opening creates one in-kind journal event with unknown basis and market value',()=>{
 const initial=init();
 const result=buildAssetWizardDraft(initial,{...base,providerId:'__new__',providerName:'Example Broker',providerType:'broker',accountId:'__new__',accountName:'Depot',accountType:'securities'});
 assert.equal(initial.providers.length,0);
 assert.equal(result.draft.positions[0].quantityExact,'1.25');
 assert.equal(result.draft.positions[0].priceExact,'0');
 assert.equal(result.draft.positions[0].costBasisEUR,null);
 assert.equal(result.draft.bookings[0].type,'deliver_in');
 assert.equal(result.draft.journalEntries.length,1);
 assert.equal(result.draft.externalCashFlows[0].amountEUR,null);
 assert.equal(result.draft.snapshots.length,0);
 const restored=safeImport(JSON.parse(backup(result.draft)));
 assert.equal(restored.positions[0].quantityExact,'1.25');
});
test('Buy creates a balanced real ledger entry with exact quantity and costs',()=>{
 const result=buildAssetWizardDraft(init(),{...base,mode:'buy',quantity:'3',unitPrice:'100',feeEUR:'5',providerId:'__new__',providerName:'New Broker',accountId:'__new__',accountName:'Depot',accountType:'securities'});
 assert.equal(result.draft.positions[0].quantityExact,'3');
 assert.equal(result.draft.positions[0].costBasisExact,'305');
 assert.equal(result.draft.bookings.length,1);
 assert.equal(result.draft.journalEntries.length,1);
 assert.equal(result.draft.externalCashFlows.length,0);
 assert.equal(result.draft.positions[0].price,0,'Purchase price must not be invented as a live market quote');
 assert.equal(result.draft.journalEntries[0].postings.reduce((n,p)=>n+Number(p.amountBookEURExact),0),0);
});
test('Duplicate account position rejected without modifying source',()=>{
 const model=init(),provider=createProvider({name:'Broker'});model.providers.push(provider);
 const acc=createAccount({providerId:provider.id,name:'Depot'},model);model.accounts.push(acc);
 model.positions.push(createPosition({providerId:provider.id,accountId:acc.id,kind:'etf',name:'ETF',isin:base.isin,symbol:base.symbol,quantity:2,price:50},model));
 const before=JSON.stringify(model);
 assert.throws(()=>buildAssetWizardDraft(model,{...base,providerId:provider.id,accountId:acc.id}),/bereits vorhanden/);
 assert.equal(JSON.stringify(model),before);
});
test('An identical ISIN in a second depot and distinct coin IDs with the same symbol stay separate',()=>{
 const first=buildAssetWizardDraft(init(),{...base,providerId:'__new__',providerName:'Synthetic Broker',
  accountId:'__new__',accountName:'Depot North',accountType:'securities'}).draft;
 const {id:providerId}=first.providers[0];
 const second=buildAssetWizardDraft(first,{...base,providerId,accountId:'__new__',accountName:'Depot North 2',accountType:'securities'}).draft;
 assert.equal(second.providers.length,1);
 assert.deepEqual(second.positions.map(position=>position.isin),[base.isin,base.isin]);
 assert.notEqual(second.positions[0].accountId,second.positions[1].accountId);
 const coin={...base,kind:'crypto',isin:'',symbol:'SYN',providerId,accountId:second.accounts[1].id};
 const firstCoin=buildAssetWizardDraft(second,{...coin,name:'Synthetic Coin',coinId:'synthetic-coin'}).draft;
 const secondCoin=buildAssetWizardDraft(firstCoin,{...coin,name:'Synthetic Token',coinId:'synthetic-token'}).draft;
 assert.deepEqual(secondCoin.positions.slice(-2).map(position=>[position.symbol,position.coinId]),
  [['SYN','synthetic-coin'],['SYN','synthetic-token']]);
});
test('Foreign currency requires explicit rate and no automatic 1:1 assumption',()=>{
 const input={...base,currency:'USD',providerId:'__new__',providerName:'Broker',accountId:'__new__',accountName:'Depot'};
 const unvalued=buildAssetWizardDraft(init(),input);
 assert.equal(unvalued.draft.positions[0].fxRate,null);
 assert.equal(unvalued.draft.externalCashFlows[0].amountEUR,null);
 const good=buildAssetWizardDraft(init(),{...input,fxRate:'0.9'});
 assert.equal(good.draft.positions[0].fxRate,0.9);
 assert.throws(()=>buildAssetWizardDraft(init(),{...input,currency:'HKD'}),/unterstützte Handels- oder Kontowährung/);
});
test('Reject future dates, empty names and unsafe cash purchases',()=>{
 const required={...base,providerId:'__new__',providerName:'Broker',accountId:'__new__',accountName:'Depot'};
 assert.throws(()=>buildAssetWizardDraft(init(),{...required,date:'2099-01-01'}),/Datum/);
 assert.throws(()=>buildAssetWizardDraft(init(),{...required,name:''}),/Anlagenbezeichnung/);
 assert.throws(()=>buildAssetWizardDraft(init(),{...required,kind:'cash',mode:'buy',currency:'EUR'}),/Guthaben/);
});


test('Optional opening basis, notes and DeFi relationship are saved atomically',()=>{
 const model=init(),provider=createProvider({name:'Walletprovider',type:'wallet'});model.providers.push(provider);
 const account=createAccount({providerId:provider.id,name:'Wallet',type:'wallet'},model);model.accounts.push(account);
 const original=createPosition({providerId:provider.id,accountId:account.id,kind:'crypto',name:'ETH',symbol:'ETH',coinId:'ethereum',quantity:'2',price:100},model);
 model.positions.push(original);
 const before=JSON.stringify(model);
 const result=buildAssetWizardDraft(model,{kind:'crypto',name:'stETH',symbol:'stETH',coinId:'staked-ether',quantity:'1',
  date:'2026-10-21',mode:'opening',currentPrice:'90',providerId:provider.id,accountId:account.id,
  costBasisEUR:'88.75',notes:'Liquid Staking',economicRole:'liquid-staking',valuationMode:'excluded',representedByPositionId:original.id});
 const created=result.draft.positions.at(-1);
 assert.equal(created.costBasisExact,'88.75');
 assert.equal(created.notes,'Liquid Staking');
 assert.equal(created.economicRole,'liquid-staking');
 assert.equal(created.valuationMode,'excluded');
 assert.equal(created.representedByPositionId,original.id);
 assert.equal(JSON.stringify(model),before);
});
test('An excluded position requires a real representation reference',()=>{
 const input={...base,providerId:'__new__',providerName:'Broker',accountId:'__new__',accountName:'Depot',
  economicRole:'wrapped',valuationMode:'excluded'};
 assert.throws(()=>buildAssetWizardDraft(init(),input),/Referenz|angerechneten/);
});
test('Optional watch-only wallet is validated and not silently converted to a purchase',()=>{
 const baseWallet={kind:'crypto',name:'Ethereum',symbol:'ETH',coinId:'ethereum',currency:'EUR',quantity:'1',date:'2026-10-21',
  providerId:'__new__',providerName:'Walletprovider',providerType:'wallet',accountId:'__new__',accountName:'Wallet',accountType:'wallet',
  walletEnabled:true,walletChain:'evm',walletAddress:'0x1234567890123456789012345678901234567890',walletChainId:'1'};
 const original=init();
 const result=buildAssetWizardDraft(original,{...baseWallet,mode:'opening'});
 assert.equal(result.draft.positions[0].wallet.enabled,true);
 assert.equal(result.draft.positions[0].wallet.chain,'evm');
 assert.equal(result.draft.bookings.length,0);
 assert.equal(original.positions.length,0);
 assert.throws(()=>buildAssetWizardDraft(init(),{...baseWallet,mode:'buy',unitPrice:'100'}),/Wallet-Bestände/);
 assert.throws(()=>buildAssetWizardDraft(init(),{...baseWallet,walletAddress:'xprv-secret'}),/Wallet-Adresse|privaten/);
});

test('AP48 prefers an explicit account and never falls through an invalid context',async()=>{
 const {resolveOnboardingAccount,onboardingAccountFits}=await import('../src/asset-wizard-core.js');
 const model={providers:[{id:'p'}],accounts:[
  {id:'depot',providerId:'p',type:'securities',currency:'EUR'},
  {id:'wallet',providerId:'p',type:'wallet',currency:'EUR'}
 ],settings:{lastAccountId:'wallet'}};
 assert.equal(resolveOnboardingAccount(model,{kind:'crypto',accountId:'depot'}).id,'depot');
 assert.equal(resolveOnboardingAccount(model,{kind:'crypto',accountId:'missing'}),null);
 assert.equal(resolveOnboardingAccount(model,{kind:'crypto'}).id,'wallet');
 assert.equal(resolveOnboardingAccount(model,{kind:'cash'}),null,'One eligible account among multiple is not a default');
 assert.equal(onboardingAccountFits(model.accounts[0],'cash',false,'EUR'),true);
 assert.equal(onboardingAccountFits(model.accounts[0],'cash',false,'USD'),false);
 model.accounts.pop();
 assert.equal(resolveOnboardingAccount(model,{kind:'cash'}).id,'depot');
});

test('AP48 creates the explicitly requested cash booking without an opening or provider duplicate',()=>{
 const first=buildAssetWizardDraft(init(),{...base,kind:'cash',name:'Startkonto',providerId:'__new__',
  providerName:'Flatex',providerType:'broker',accountId:'__new__',accountName:'Startkonto',
  accountType:'checking',quantity:'100'}).draft;
 const providerId=first.providers[0].id;
 const next={...base,kind:'cash',name:'Reserve',providerId,accountId:'__new__',accountName:'Reserve',accountType:'savings',quantity:'25'};
 const result=buildAssetWizardDraft(first,{...next,mode:'deposit',booking:true}).draft;
 assert.equal(result.providers.length,1);
 assert.equal(result.accounts[1].providerId,providerId);
 assert.equal(result.bookings.length,2);
 assert.equal(result.bookings[1].type,'deposit');
 assert.ok(!result.journalEntries[1].opening);
 assert.equal(result.positions[1].costBasisEUR,null);
 assert.throws(()=>buildAssetWizardDraft(first,{...next,providerId:'__new__',providerName:'flatex.at'}),/Anbieter existiert bereits/);
 const moved=buildAssetWizardDraft(first,{...next,sourceCashPositionId:first.positions[0].id}).draft;
 assert.deepEqual(moved.positions.map(x=>x.quantityExact),['75','25']);
 assert.deepEqual(moved.externalCashFlows,first.externalCashFlows);
 assert.equal(moved.bookings.filter(booking=>booking.type==='transfer').length,1);
 assert.throws(()=>buildAssetWizardDraft(first,{...next,currency:'USD',fxRate:'0.92',sourceCashPositionId:first.positions[0].id}),/Währung/);
});
