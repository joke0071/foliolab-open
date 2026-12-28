// Explicit private staging only. No environment switches, network or deploy commands.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importJWK } from 'jose';
import { parseUnambiguousJSON } from '../../src/strict-json.js';
import { route } from '../src/auth.js';
import { checkPrice } from '../src/index.js';
import { payload } from '../src/provider.js';
import { only } from '../src/proposals.js';
import { requireThat } from '../src/http.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(path, 'utf8');
const assert = ok => requireThat(ok, 'invalid');

export async function prepare(file) {
  const input = realpathSync(file);
  assert(!input.startsWith(root));
  const config = parseUnambiguousJSON(read(input), () => Error('Ambiguous private configuration'));
  assert(only(config, ['worker', 'approval']));
  const { worker, approval } = config;
  assert(typeof worker === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(worker));
  assert(only(approval, ['access', 'validUntil', 'ceiling']));
  const { access, validUntil, ceiling } = approval;
  assert(Number.isSafeInteger(validUntil) && validUntil > Date.now() + 30_000);
  assert(only(access, ['host', 'issuer', 'audience', 'owner', 'jwks']));
  const origin = 'https://' + access.host;
  route(new Request(origin + '/api/v1/screenshots', { method: 'POST' }), access);
  assert(only(access.jwks, ['keys']) && Array.isArray(access.jwks.keys) && access.jwks.keys.length);
  const seen = new Set();
  for (const key of access.jwks.keys) {
    assert(key.kty === 'RSA' && (!('alg' in key) || key.alg === 'RS256') && (!('use' in key) || key.use === 'sig'));
    assert(Object.keys(key).every(k => ['kty', 'kid', 'n', 'e', 'alg', 'use'].includes(k)));
    assert(typeof key.kid === 'string' && /^[!-~]{1,512}$/.test(key.kid) && !seen.has(key.kid));
    seen.add(key.kid);
    const pub = await importJWK(key, 'RS256');
    assert(pub.type === 'public' && pub.algorithm.modulusLength >= 2048);
  }
  assert(only(ceiling, ['model', 'detail', 'complete', 'inputTokens', 'outputTokens', 'inputNanoUSD', 'outputNanoUSD']));
  checkPrice(ceiling, payload('', 1));

  // Only _site is static. Never point the asset directory at the staging root.
  const out = mkdtempSync(join(dirname(input), 'foliolab-'));
  const write = (name, text) => {
    const path = join(out, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { mode: 0o600 });
  };
  const json = (path, value) => write(path, JSON.stringify(value, null, 2) + '\n');
  try {
    const pkg = 'screenshot-worker/';
    for (const path of ['functions/api/market.js', 'worker/src/us-equity-sentiment.js',
      'src/market-indicators.js', 'src/strict-json.js', pkg + 'src', pkg + 'offline',
      ...['config', 'pages', 'worker'].map(n => pkg + 'platform/' + n + '.js')]) {
      cpSync(root + path, join(out, path), { recursive: true });
    }
    const jose = fileURLToPath(new URL('../../', import.meta.resolve('jose')));
    assert(JSON.parse(read(jose + 'package.json')).version === '6.3.1');
    cpSync(jose, join(out, 'node_modules/jose'), { recursive: true });
    json('package.json', { private: true, type: 'module', dependencies: { jose: '6.3.1' } });
    write(pkg + 'platform/approval.js', 'export default ' + JSON.stringify(approval) + ';\n');
    write('functions/api/v1/screenshots.js', "export { onRequest } from '../../../screenshot-worker/platform/pages.js';\n");
    const runtime = { compatibility_date: '2026-07-01',
      compatibility_flags: ['nodejs_compat', 'enable_request_signal', 'enable_abortsignal_rpc'] };
    json(pkg + 'wrangler.jsonc', {
      ...runtime, name: worker, main: 'platform/worker.js', workers_dev: false, preview_urls: false,
      observability: { enabled: false }, durable_objects: { bindings: [{ name: 'SCREENSHOT_GATE', class_name: 'Gate' }] },
      migrations: [{ tag: 'screenshot-gate-v1', new_sqlite_classes: ['Gate'] }]
    });
    // Review and merge into the existing production settings only. Never bind previews.
    json('pages-settings.json', { deployment_configs: { production: { ...runtime, fail_open: false,
      services: { SCREENSHOT_WEB: { service: worker, entrypoint: 'WebEntry' } } } } });

    const sw = read(root + 'sw.js');
    const assets = JSON.parse(sw.match(/const ASSETS=(\[[^\n]+\]);/)[1].replaceAll("'", '"'));
    for (const name of [...assets, './LICENSE', './src/ocr/LICENSE', './src/ocr/NOTICE.txt', './src/ocr/README.md']) {
      if (name === './') continue;
      assert(name.startsWith('./') && !name.includes('..') && realpathSync(root + name) === join(root, name));
      cpSync(root + name, join(out, '_site', name));
    }
    for (const name of ['_headers', 'x10.html']) cpSync(root + '_site/' + name, join(out, '_site', name));
    const routes = JSON.parse(read(root + '_site/_routes.json'));
    assert(routes.version === 1 && routes.include.includes('/api/market') && !routes.exclude.length);
    routes.include.push('/api/v1/screenshots');
    json('_site/_routes.json', routes);

    // Reuse the checked exchange in the existing, precached service module.
    const template = read(root + 'offline/screenshot-web.js');
    const pin = "const origin='https://folio.example.invalid';";
    assert(template.startsWith('//') && template.includes('import {bindWebExchange}') && template.split(pin).length === 2);
    const service = template.slice(template.indexOf('import {bindWebExchange}'))
      .replace(pin, 'const origin=' + JSON.stringify(origin) + ';')
      .replaceAll('../src/screenshot-preview/', './').replaceAll('export function ', 'function ') +
      'const current = () => Date.now() + 30000 < ' + validUntil + ';\n' +
      'export default current() ? createWebService(request => {\n' +
      '  if (!current()) throw Error("unavailable");\n  return fetch(request);\n}) : null;\n';
    write('_site/src/screenshot-preview/service.js', service);
    const suffix = createHash('sha256').update(service).digest('hex').slice(0, 16);
    const revised = sw.replace(/^(const CACHE='foliolab-open-v\d+)'/u, "$1-web-" + suffix + "'");
    assert(revised !== sw && sw.includes("'./src/screenshot-preview/service.js'"));
    write('_site/sw.js', revised);
    return out;
  } catch (error) {
    rmSync(out, { recursive: true, force: true });
    throw error;
  }
}

if (import.meta.main) {
  try { console.log(await prepare(process.argv[2])); }
  catch { console.error('Private build rejected'); process.exitCode = 1; }
}
