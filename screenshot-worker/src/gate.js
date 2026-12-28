import { DurableObject } from 'cloudflare:workers';
import { Ledger } from './ledger.js';

export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ledger = new Ledger(ctx.storage);
  }
  reserve(...args) { return this.ledger.reserve(...args); }
  finish(receipt, outcome) { return this.ledger.finish(receipt, outcome); }
  alarm() { return this.ledger.alarm(); }
}
