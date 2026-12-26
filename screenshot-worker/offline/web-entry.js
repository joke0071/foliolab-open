// Only the local test binds a named RPC method. No fetch export or environment lookup.
import { bindServer } from '../src/index.js';
import { Failure, reply } from '../src/http.js';
import { webChecks } from './pages.js';

export async function analyzeWeb(request, config, services) {
  try {
    const { policy, verifyAccess } = webChecks(request, config, true);
    const { gate, apiKey, upperBound, transport } = services;
    // bindServer revalidates the assertion and owner before touching the shared analysis path.
    return await bindServer({ ...policy, verifyAccess, verifyDevice: () => false,
      gate, apiKey, upperBound, transport }).fetch(request);
  } catch (error) {
    return reply(error instanceof Failure ? error.message : 'unavailable');
  }
}
