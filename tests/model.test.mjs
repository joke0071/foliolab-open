import test from 'node:test';import assert from 'node:assert/strict';import {blankModel,createProvider,createPosition,valueEUR,totalEUR,snapshot,addBooking,backup,safeImport,validateWallet} from '../src/model.js';
function sample(){const m=blankModel();const p=createProvider({name:'Beliebiger Broker',type:'broker'});m.providers.push(p);m.positions.push(createPosition({providerId:p.id,name:'Globaler ETF',kind:'etf',symbol:'VWCE',isin:'IE00BK5BQT80',quantity:4,price:100,currency:'EUR'},m));return m;}
test('unabhängige freie Anbieter und beliebige ETFs',()=>{const m=sample();assert.equal(m.providers[0].name,'Beliebiger Broker');assert.equal(totalEUR(m),400);assert.equal(m.positions[0].isin,'IE00BK5BQT80');});
test('Buchungen ändern den Bestand über das Journal',()=>{const m=sample();addBooking(m,{positionId:m.positions[0].id,date:new Date().toISOString().slice(0,10),type:'buy',quantity:2,unitPrice:110});assert.equal(m.positions[0].quantity,6);assert.equal(m.bookings.length,1);assert.equal(m.snapshots.length,0);assert.equal(m.journalEntries.length,1);assert.throws(()=>addBooking(m,{positionId:m.positions[0].id,date:new Date().toISOString().slice(0,10),type:'sell',quantity:9,unitPrice:110}),/übersteigt/);});
test('Fremdwährungen werden explizit in EUR umgerechnet',()=>{const m=sample();const p=createPosition({providerId:m.providers[0].id,name:'ETF USD',kind:'etf',quantity:10,price:50,currency:'USD',fxRate:.9},m);assert.equal(valueEUR(p),450);});
test('Sicherheitsregel: Keine geheimen Wallet-Keys',()=>{assert.throws(()=>validateWallet({enabled:true,chain:'btc',address:'xprvblabla'}));assert.throws(()=>validateWallet({enabled:true,chain:'erc20',address:'0x'+'a'.repeat(40),contract:'invalid'}));assert.equal(validateWallet({enabled:true,chain:'evm',address:'0x'+'a'.repeat(40),chainId:1}).decimals,18);assert.equal(validateWallet({enabled:true,chain:'btc',address:'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'}).chain,'btc');});
test('Backup verwirft API Keys, Wiederherstellung rein datenbasiert',()=>{const m=sample();m.settings.etherscanKey='SECRET_TWELVE';m.settings.etherscanKey='SECRET_ETH';m.settings.coinGeckoKey='SECRET_COIN';snapshot(m,'2026-10-20','',{manualTotalEUR:'400'});const dump=backup(m);assert.ok(!dump.includes('SECRET'));const restored=safeImport(JSON.parse(dump));assert.equal(restored.positions.length,1);assert.equal(restored.providers.length,1);assert.equal(restored.snapshots.length,1);assert.equal(restored.settings.etherscanKey,'');});
test('Ungültiger Portfolioimport wird abgelehnt',()=>{assert.throws(()=>safeImport({foo:'bar'}));});

test('Einstandswerte bleiben unbekannt statt Verluste oder Gewinne zu erfinden',()=>{const m=sample(),p=m.positions[0];addBooking(m,{positionId:p.id,date:'2026-10-21',type:'sell',quantity:1,unitPrice:120});assert.equal(p.costBasisEUR,null);assert.equal(p.realizedPnLEUR,null);});
test('FIFO-Teilverkäufe berücksichtigen Gebühren und Steuern',()=>{
 const m=sample(),p=m.positions[0];
 p.costBasisEUR=400;
 addBooking(m,{positionId:p.id,date:'2026-10-21',type:'buy',quantity:1,unitPrice:110,feeEUR:2});
 assert.equal(p.costBasisExact,'512');
 addBooking(m,{positionId:p.id,date:'2026-10-21',type:'sell',quantity:2,unitPrice:150,feeEUR:3,taxEUR:2});
 assert.equal(p.quantity,3);
 assert.equal(p.costBasisExact,'312');
 assert.equal(p.realizedPnLExact,'95');
 assert.equal(p.price,100);
});
test('Historische Fremdwährungsbuchungen benötigen expliziten EUR-FX',()=>{const m=sample(),p=m.positions[0];p.currency='USD';p.fxRate=.91;assert.throws(()=>addBooking(m,{positionId:p.id,date:'2025-04-01',quantity:1,unitPrice:100}),/Zahl/);addBooking(m,{positionId:p.id,date:'2025-04-01',quantity:1,unitPrice:100,fxRate:.87});assert.equal(m.bookings[0].fxRate,.87);});
