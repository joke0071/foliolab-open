const CACHE='foliolab-open-v630';
const ASSETS=['./src/setup-holdings.js','./src/setup-ui.js','./src/setup-images.js','./src/flatex-depot-preview.js','./src/flatex-depot-ui.js','./src/csv-plan-audit.js','./src/csv-daily.js','./src/asset-registry.js','./src/csv-valuation.js','./src/csv-holdings.js','./src/device-theme.js','./src/avax-principal-proof.js','./src/avax-principal-journal.js','./src/sonic-principal-range.js','./src/kraken-trades-api.js','./src/strict-json.js','./src/kraken-ledger-api.js','./src/import-batch-undo.js','./src/cash-transfer.js','./src/flatex-journal-import.js','./src/import-transfer-matching.js','./src/native-wallet-import.js','./src/portfolio-removal.js','./src/kraken-trades.js','./src/csv-template.js','./src/allocation-plan.js','./src/allocation-plan-ui.js','./src/annual-attribution.js','./src/journal-migration.js','./src/booking-csv.js','./src/csv-intake.js','./src/csv-intake-worker.js','./src/local-market-index.js','./src/market-header.js','./src/market-indicators.js','./src/tab-summaries.js','./src/section-views.js','./src/fonts/roboto-latin-variable.woff2','./src/fonts/OFL-Roboto.txt','./src/portfolio-projection.js','./src/portfolio-projection-ui.js','./src/install-hint-preference.js','./src/wallet-identity.js','./src/flatex-net-reconciliation.js','./src/shared-flatex-reconciliation-ui.js','./src/shared-import.js','./src/shared-import-ui.js','./src/shared-flatex-ui.js','./','./src/link-explorer-evidence.js','./src/kraken-link-bridge.js','./src/flatex-net-settlement.js','./src/app-entry.js','./src/startup.js','./src/loading-ui.js','./icons/flask-180.png','./icons/flask-192.png','./icons/flask-512.png','./icons/flask-maskable-512.png','./src/unified-bitcoin.js','./src/unified-bitcoin-ui.js','./src/retired-providers.js','./src/marketstack.js','./src/alpha-vantage.js','./src/backup-limits.js','./src/header-status.js','./src/blocked-reasons-ui.js','./src/flatex-native-ui.js','./src/flatex-native.js','./src/bitpanda-preview-ui.js','./src/csv-records.js','./src/bitpanda-preview.js','./src/bitpanda-import.js','./src/bitpanda-withdrawal-evidence.js','./src/bitpanda-import-ui.js','./src/kraken-ledger.js','./src/kraken-ledger-ui.js','./src/kraken-source-plan.js','./src/kraken-bitcoin-bridge.js','./src/kraken-ethereum-bridge.js','./src/kraken-solana-bridge.js','./src/kraken-group-review.js','./src/kraken-import.js','./src/kraken-withdrawal-evidence.js','./src/kraken-import-ui.js','./src/pchain-identity.js','./src/reference-management.js','./src/sonic-staking-evidence.js','./src/sonic-withdrawal-history.js','./src/special-chain-history.js','./src/sonic-principal-journal.js','./src/special-chain-history-ui.js','./src/pchain-evidence.js','./src/avalanche-delegation-evidence.js','./src/avalanche-atomic-evidence.js','./src/ledger-live.js','./src/ledger-live-ui.js','./src/account-evidence.js','./src/booking-management.js','./src/csv-batch.js','./src/history-evidence-cache.js','./src/security-trading-calendar.js','./src/history-gap-recovery.js','./src/wealth-model-history.js','./src/history-display-estimates.js','./src/historical-portfolio-value.js','./src/historical-position-value.js','./src/purchase-evidence.js','./src/purchase-evidence-ui.js','./src/interest-ui.js','./src/interest-account.js','./src/interest-scenario.js','./src/cash-reconciliation.js','./src/cash-terms.js','./src/cash-terms-ui.js','./src/wallet-history-calculation.js','./src/wallet-history-days-worker.js','./src/wallet-history-valuation.js','./src/solana-history.js','./src/wallet-history-days.js','./src/wallet-history-ui.js','./src/wallet-history-state.js','./src/cosmos-reward-evidence.js','./src/ethereum-history.js','./src/bitcoin-history.js','./src/wallet-history-core.js','./src/import-identity.js','./index.html','./styles.css','./src/credential-visibility.js','./src/economic-form-ui.js','./src/dialog-discard.js','./src/modal.js','./src/app.js','./src/drive-backup.js','./src/backup-vault.js','./src/complete-backup.js','./src/saved-booking-filter.js','./src/account-opening.js','./src/portfolio-edit-actions.js','./src/position-selection.js','./src/coin-identity.js','./src/position-search.js','./src/asset-wizard.js','./src/asset-wizard-core.js','./src/public-instruments-client.js','./src/refresh-ui.js','./src/refresh-frequency.js','./src/market-diagnostics.js','./src/quote-quality.js','./src/dashboard-ui.js','./src/chart-periods.js','./src/position-history.js','./src/eodhd-transport.js','./src/eodhd-worker-client.js','./src/security-sources.js','./src/security-discovery.js','./src/onboarding-suggestions.js','./src/reference-listings.js','./src/instrument-catalog.js','./src/security-catalog.js','./src/crypto-fallbacks.js','./src/historical-csv.js','./src/position-detail-ui.js','./src/position-bookings.js','./src/flatex-review-export.js','./src/allocation-ui.js','./src/position-quality-review.js','./src/valuation-status.js','./src/legacy-quote-audit.js','./src/atomic-storage.js','./src/browser-portfolio-storage.js','./src/model.js','./src/fx-state.js','./src/assets.js','./src/decimal.js','./src/transfer-matching-ui.js','./src/transactions.js','./src/blockchain-adapters.js','./src/performance.js','./src/market.js','./src/staking-discovery.js','./src/bnb-token-scanner.js','./src/solana-rpc.js','./src/wallet-scan-update.js','./src/ethereum-fallback.js','./src/native-staking-networks.js','./src/staking-catalog.js','./src/wallet-visibility.js','./src/request-cache.js','./src/csv-import.js','./src/flatex-import.js','./src/flatex-reconciliation.js','./src/flatex-backfill.js','./src/flatex-cost-basis.js','./src/flatex-settlements.js','./src/flatex-settlement-audit.js','./src/flatex-cash-audit.js','./src/booking-history.js','./src/booking-history-ui.js','./src/booking-insights-ui.js','./src/booking-insights.js','./src/capital-flows.js','./src/xrpl-assets.js','./src/bitcoin-hd.js','./src/defi.js','./src/position-icons.js','./src/format.js','./src/crypto-backup.js','./icons/flask.svg','./icons/flask-clear.svg','./icons/LICENSE-Lucide.txt','./manifest.webmanifest'];
// Optional OCR files must not delay or prevent installation of the app shell.
const javascript=['text/javascript','application/javascript'];
const OCR=new Map([
  ['src/ocr/read-image.js',javascript],
  ['src/ocr/tesseract-core-lstm.js',javascript],
  ['src/ocr/tesseract-core-lstm.wasm',['application/wasm']],
  ['src/ocr/deu.traineddata',['application/octet-stream']]
]);
// Cache Storage ignores HTTP cache directives. A login page can also return 200.
function cacheableOCR(response,target,types){
  const header=name=>response.headers.get(name)||'';
  return response.status===200&&response.type==='basic'&&!response.redirected&&response.url===target&&
    types.includes(header('Content-Type').split(';',1)[0].trim().toLowerCase())&&
    !/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(header('Cache-Control'))&&
    !/(?:^|,)\s*(?:cookie|authorization|\*)\s*(?:,|$)/i.test(header('Vary'));
}
self.addEventListener('install',event=>{
  // A new version must not inherit still-fresh HTTP-cache bytes from the old
  // deployment. Cache API requests otherwise use the browser's HTTP cache.
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(asset=>new Request(asset,{cache:'reload'})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('foliolab-open-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
// Cache the complete matching app shell per revision; never cache third-party API responses or secret-bearing URLs.
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url),scope=new URL(self.registration.scope);
  if(request.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
  const file=url.pathname.slice(scope.pathname.length);
  if(url.pathname==='/api/market')return;
  const key=request.mode==='navigate'?'./index.html':'./'+file;
  const ocr=request.mode!=='navigate'&&!url.search&&OCR.get(file);
  if(!ASSETS.includes(key)&&!ocr)return;
  event.respondWith(caches.open(CACHE).then(async cache=>{
    const target=new URL(key,scope).toString();
    const cached=await cache.match(target);
    // Pages redirects index.html to the scope root. A navigation with manual
    // redirect handling can only reuse a response that was fetched directly.
    if(request.mode==='navigate'&&cached?.redirected){
      const root=await cache.match(scope.href);
      return root&&!root.redirected?root:fetch(request);
    }
    if(cached&&(!ocr||cacheableOCR(cached,target,ocr)))return cached;
    if(ocr){
      if(cached)await cache.delete(target);
      // Revalidate on first use per revision, even if the previous worker is HTTP-fresh.
      const response=await fetch(request,{cache:'no-cache',redirect:'error'});
      if(cacheableOCR(response,target,ocr))
        await cache.put(target,response.clone()).catch(()=>{});
      return response;
    }
    return fetch(request);
  }));
});

