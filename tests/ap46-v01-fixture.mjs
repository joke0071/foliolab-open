import {blankModel,createProvider,createPosition} from '../src/model.js';

export function v01Model(){
 const model=blankModel();
 model.providers.push(createProvider({id:'broker',name:'Synthetic',type:'broker'}));
 model.positions.push(createPosition({
  id:'usd',providerId:'broker',kind:'stock',name:'Synthetic USD',symbol:'SYN',isin:'US0000000001',
  mic:'XNYS',currency:'USD',quantity:2,price:10,fxRate:'0.90',
  quoteSource:'Synthetic quote',quoteQuality:'verified-listing',quoteAsOf:'2026-12-01',
  fxSource:'Frankfurter',fxRateDate:'2026-11-30',listingSource:'Lokaler Testkatalog',
 },model));
 return model;
}
const rates={date:'2026-12-01',referenceDate:'2026-11-30',currency:'USD',source:'Frankfurter',rate:'0.90'};
export function v01History(overrides={}){
 return {currency:'USD',source:'EODHD',points:[{date:'2026-11-30',total:11},{date:'2026-12-01',total:10}],
  fxPoints:[{...rates,...overrides}]};
}
export const v01Cases=[
 {name:'andere Rate',overrides:{rate:'0.80'},conflict:true},
 {name:'anderes Referenzdatum',overrides:{referenceDate:'2026-12-01'},conflict:true},
 {name:'identische Wiederholung',overrides:{},conflict:false},
];
