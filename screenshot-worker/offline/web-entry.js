// Only the local test binds a named RPC method. No fetch export or environment lookup.
import { bindServer } from '../src/index.js';
import { Failure, reply } from '../src/http.js';
import { webChecks } from './pages.js';

export async function analyzeWeb(request, config, services, waitForStop) {
  try {
    const { policy, verifyAccess, verifyDevice } = webChecks(request, config, true);
    const { gate, apiKey, upperBound, transport } = services;
    // The local binding can only shorten the handler lifetime. Loss of the
    // callback also cancels work. Keep the original signal and the core deadline.
    if (waitForStop !== undefined) {
      const controller = new AbortController();
      const abort = () => controller.abort();
      waitForStop().then(abort, abort);
      request = new Request(request.url, { method: request.method, headers: request.headers,
        body: request.body, duplex: 'half', redirect: 'manual',
        signal: AbortSignal.any([controller.signal, request.signal]) });
    }
    // bindServer revalidates the credential and owner before touching the shared analysis path.
    return await bindServer({ ...policy, verifyAccess, verifyDevice,
      gate, apiKey, upperBound, transport }).fetch(request);
  } catch (error) {
    return reply(error instanceof Failure ? error.message : 'unavailable');
  }
}
