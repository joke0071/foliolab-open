import {blankModel, createAccount, createPosition, createProvider} from '../src/model.js';
import {executeTransaction} from '../src/transactions.js';

export const aid = 'security:isin:ie00bk5bqt80';
export const bid = 'security:isin:ie00b4l5y983';
export const cid = 'security:isin:ie00b3rbwm25';
export const halfPlan = {kind: 'instrument', accountId: '', targets: [
  {id: aid, weight: 5000}, {id: bid, weight: 5000}
]};
export const allocationOracle = {
  basis: '1000',
  rows: [
    {id: aid, value: '600', actual: '60', points: '10', euros: '100', deposit: 0n, after: '600', afterPercent: '50'},
    {id: bid, value: '400', actual: '40', points: '-10', euros: '-100', deposit: 20000n, after: '600', afterPercent: '50'}
  ],
  budget: 20000n
};
export const centPlan = {kind: 'instrument', accountId: '', targets: [
  {id: aid, weight: 4000}, {id: bid, weight: 3000}, {id: cid, weight: 3000}
]};
export const centOracle = {budget: 2n, recipients: [cid, bid]};

export function allocationPortfolio({tie = false} = {}) {
  const model = blankModel();
  model.settings.autoRefresh = 'off';
  model.providers.push(createProvider({id: 'synthetic-broker', name: 'Testbroker', type: 'broker'}));
  for (const [id, name] of [['depot-1', 'Depot 1'], ['depot-2', 'Depot 2']]) {
    model.accounts.push(createAccount({id, name, providerId: 'synthetic-broker', type: 'securities', currency: 'EUR'}, model));
  }
  const holdings = tie
    ? [[aid, 'A', 'depot-1', '0.07'], [bid, 'B', 'depot-1', '0.05'], [cid, 'C', 'depot-2', '0.05'], ['security:isin:us0378331005', 'D', 'depot-2', '0.01']]
    : [[aid, 'A', 'depot-1', '550'], [bid, 'B', 'depot-2', '400'], [aid, 'A im zweiten Depot', 'depot-2', '50']];
  for (const [key, name, accountId, price] of holdings) {
    const id = key === aid && accountId === 'depot-2' ? 'a-second' : name.toLowerCase();
    model.positions.push(createPosition({id, name, accountId, providerId: 'synthetic-broker',
      kind: key === bid ? 'fund' : 'etf', isin: key.split(':').at(-1), currency: 'EUR', quantity: 0, price,
      archived: id === 'a-second'}, model));
    executeTransaction(model, {type: 'deliver_in', positionId: id, date: '2026-11-27', quantity: '1', unitPrice: price});
  }
  return model;
}
