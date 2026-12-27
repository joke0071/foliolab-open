// Source only. No public analysis fetch handler and no change to wrangler.toml.
import { WorkerEntrypoint } from 'cloudflare:workers';
import { analyzeWeb } from '../offline/web-entry.js';
import { reply, requireThat } from '../src/http.js';
import { webConfig } from './config.js';

export { default } from '../src/index.js';
export { Gate } from '../src/gate.js';

function transport(url, options) {
  requireThat(url === 'https://api.openai.com/v1/responses' && options.method === 'POST' &&
    options.redirect === 'error' && options.cache === 'no-store');
  options.signal.throwIfAborted();
  // workerd only supports manual or follow. Never follow. The core rejects
  // every non-200 result and cancels the unused body without retrying.
  return fetch(url, { ...options, redirect: 'manual' });
}

export class WebEntry extends WorkerEntrypoint {
  async analyze(request, waitForStop) {
    try {
      const { policy, ceiling } = webConfig();
      const { SCREENSHOT_GATE: gate, OPENAI_API_KEY: apiKey } = this.env;
      requireThat(typeof waitForStop === 'function' && typeof gate?.getByName === 'function' && apiKey);
      // bindServer validates the secret and price, reserves in the shared Gate
      // and adds the operator credential only at the single dispatch boundary.
      return await analyzeWeb(request, policy, {
        gate, apiKey, upperBound: () => ceiling, transport
      }, waitForStop);
    } catch {
      return reply('unavailable');
    }
  }
}
