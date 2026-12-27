// Source only. Deliberately outside the deployed functions/ tree.
import { forwardWeb } from '../offline/pages.js';
import { boundedJson, reply, requireThat } from '../src/http.js';
import { only, validate } from '../src/proposals.js';
import { webConfig } from './config.js';

// Keep the RPC response inside forwardWeb's timeout. Rebuild the v1 reply
// instead of exposing arbitrary bodies, cookies, redirects or CORS headers.
async function relay(binding, input, waitForStop) {
  let response;
  try {
    response = await binding.analyze(input, waitForStop);
    const { headers, status } = response;
    requireThat(response instanceof Response && !response.redirected && !response.url &&
      !headers.has('location') && !headers.has('set-cookie') &&
      headers.get('cache-control') === 'no-store' && headers.get('referrer-policy') === 'no-referrer' &&
      headers.get('x-content-type-options') === 'nosniff');
    const value = await boundedJson(response, input.signal, true);
    if (status === 200) {
      requireThat(Number.isInteger(value.image) && value.image >= 1 && value.image <= 16);
      return reply(validate(value, value.image));
    }
    requireThat(only(value, ['version', 'error']) && value.version === 1 && typeof value.error === 'string');
    const failure = reply(value.error);
    requireThat(failure.status === status);
    return failure;
  } catch {
    if (response instanceof Response && response.body && !response.bodyUsed && !response.body.locked) {
      response.body.cancel().catch(() => {});
    }
    return reply('unavailable');
  }
}

export async function onRequest({ request, env } = {}) {
  try {
    const { policy } = webConfig();
    const binding = env?.SCREENSHOT_WEB;
    requireThat(typeof binding?.analyze === 'function');
    return await forwardWeb(request, policy, {
      analyze: (input, waitForStop) => relay(binding, input, waitForStop)
    });
  } catch {
    return reply('unavailable');
  }
}
