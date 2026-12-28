import {combinedQualityWorkflow} from './ci-stage-quality-jobs.mjs';
import {historicalCrossEngineLayout} from './ci-cross-engine-layout.mjs';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const source = combinedQualityWorkflow(readFileSync(new URL('../.github/workflows/import.yml', import.meta.url), 'utf8'));
const uiSuite = readFileSync(new URL('./browser-ui-quality.mjs', import.meta.url), 'utf8');
const liveUiFlatexModules = ['./browser-flatex-native-ui.mjs', './browser-flatex-native-commit.mjs'];
const hashes = {
  test: 'ff07928ba1afb9b46963a14c07070f667bf11656e3b5d015791371c6c660329c',
  'cross-engine': '968e44c353136e18f3e108d30ab40a00b54acc4a58ef4e3758704160e44070d9',
  'cloudflare-access': 'b89452badaf997b9e4d67fe00aee51840442c4a294bafd8cc6f4719c1f1c6ce4',
  'live-acceptance-chromium': '0724935fa1ed5da1f2ff3a88eedcc5a3197a654a40b0350167285b7629517ce4',
  'live-acceptance-cross': 'f4466f8bf21a16ccf26b57e4168a9f25befccd89d677b5ec551caab86e65dd7f',
};
const releaseJobs = ['live-acceptance-chromium', 'live-acceptance-firefox', 'live-acceptance-webkit'];
const marketCacheGate = '          node tests/browser-market-cache.mjs\n';
const cnnPreviewGate = '          node tests/browser-card30-cnn-zero.mjs\n';
const finWizardGate = '          node tests/browser-fin-wizard.mjs\n';
const historyCoverageGate = '          node tests/browser-history-coverage-csv.mjs\n';
const dataStatusGates = [
  '          node tests/browser-data-status.mjs\n',
  '          node tests/browser-data-status-csv.mjs\n',
];
const checkDateGates = [
  '          node tests/browser-check-dates.mjs\n',
  '          node tests/browser-check-dates-concurrency.mjs\n',
];
const screenshotHostGate = '          node tests/browser-screenshot-host.mjs\n';
// Verify the new local blocks before recovering the exact historical job hashes.
const screenshotGates = {
  test: `          node tests/browser-screenshot-normalize.mjs
          node tests/browser-screenshot-transport.mjs
          node tests/browser-screenshot-web.mjs
          npm install --prefix screenshot-worker --no-save --ignore-scripts --no-audit --no-fund jose@6.3.1 miniflare@4.20260730.0
          node --test screenshot-worker/tests/wizard.mjs
`,
  'cross-engine': `            npm install --prefix screenshot-worker --no-save --ignore-scripts --no-audit --no-fund jose@6.3.1 miniflare@4.20260730.0
            for engine in firefox webkit; do
              SETUP_ENGINE="$engine" node tests/browser-screenshot-normalize.mjs
              SETUP_ENGINE="$engine" node tests/browser-screenshot-transport.mjs
              SETUP_ENGINE="$engine" node tests/browser-screenshot-web.mjs
              SETUP_ENGINE="$engine" node tests/browser-screenshot-host.mjs
              SETUP_ENGINE="$engine" node tests/browser-fin-wizard.mjs
              SETUP_ENGINE="$engine" node --test screenshot-worker/tests/wizard.mjs
            done
`,
};
const etfLocalGates = {
  test: `          (
            source tests/ci-etf-sw663.sh
            export ETF_SOURCE_BASE=http://127.0.0.1:4173/
            ETF_ENGINE=chromium node tests/browser-etf-plan.mjs
            ETF_ENGINE=chromium node tests/browser-etf-storage.mjs
          )
`,
  'cross-engine': `            (
              source tests/ci-etf-sw663.sh
              export ETF_SOURCE_BASE=http://127.0.0.1:4173/
              for engine in firefox webkit; do
                ETF_ENGINE="$engine" node tests/browser-etf-plan.mjs
                ETF_ENGINE="$engine" node tests/browser-etf-storage.mjs
              done
            )
`,
};
const annualReleaseGates = {
  'live-acceptance-chromium': '          ANNUAL_BASE="$ACCEPTANCE_BASE" node tests/browser-annual-overview.mjs 2>&1 | tee artifacts/gates/production-annual-chromium.log\n',
  'live-acceptance-cross': '          ANNUAL_BASE="$ACCEPTANCE_BASE" ANNUAL_ENGINES=firefox,webkit node tests/browser-annual-overview.mjs 2>&1 | tee artifacts/gates/production-annual-cross.log\n',
};

function jobBody(workflow, name) {
  const block = workflow.match(new RegExp('^  ' + name + ':\\n[\\s\\S]*?(?=^  [a-z][a-z-]+:\\n|(?![\\s\\S]))', 'm'));
  assert.ok(block, 'Missing required job ' + name);
  return block[0];
}
const originalUbuntuMirrorSetup = "          # Keep Ubuntu signatures/TLS verification; avoid the observed stalling Azure mirror.\n          if [[ -f /etc/apt/apt-mirrors.txt ]]; then\n            printf '%s\\n' 'https://archive.ubuntu.com/ubuntu/' | sudo tee /etc/apt/apt-mirrors.txt >/dev/null\n          fi\n          if [[ -f /etc/apt/apt-mirrors-security.txt ]]; then\n            printf '%s\\n' 'https://security.ubuntu.com/ubuntu/' | sudo tee /etc/apt/apt-mirrors-security.txt >/dev/null\n          fi\n";
const boundedUbuntuMirrorSetup = "          # Probe bounded HTTPS Ubuntu alternatives before changing either mirror list.\n          archive_mirror=''\n          security_mirror=''\n          if [[ -f /etc/apt/apt-mirrors.txt ]]; then\n            archive_mirror=\"$(bash tools/select-ubuntu-mirror.sh archive noble)\"\n          fi\n          if [[ -f /etc/apt/apt-mirrors-security.txt ]]; then\n            security_mirror=\"$(bash tools/select-ubuntu-mirror.sh security noble)\"\n          fi\n          if [[ -f /etc/apt/apt-mirrors.txt ]]; then\n            printf '%s\\n' \"$archive_mirror\" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null\n          fi\n          if [[ -f /etc/apt/apt-mirrors-security.txt ]]; then\n            printf '%s\\n' \"$security_mirror\" | sudo tee /etc/apt/apt-mirrors-security.txt >/dev/null\n          fi\n";
const nobleSetup='          bash tools/playwright-noble-apt.sh\n';
function normalizeUbuntuMirrorSetup(source) {
 assert.equal(source.split(boundedUbuntuMirrorSetup+nobleSetup).length,3,'Both browser installs need the exact Noble preparation');
 source=source.replaceAll(boundedUbuntuMirrorSetup+nobleSetup,boundedUbuntuMirrorSetup);
 assert.equal(source.split(boundedUbuntuMirrorSetup).length,3,'Both exact bounded mirror selections required');
 assert.equal(source.split(originalUbuntuMirrorSetup).length,1,'Old forced single mirror must be replaced in both paths');
 return source.split(boundedUbuntuMirrorSetup).join(originalUbuntuMirrorSetup);
}
const pinnedCacheSteps = [
 [
  "      - name: Restore pinned Chromium shell cache (FAST)",
  "        if: needs.plan.outputs.css == 'true' || needs.plan.outputs.ci_contract == 'true'",
  "        uses: actions/cache@v4",
  "        with:",
  "          path: ~/.cache/ms-playwright",
  "          key: foliolab-pw1.56.1-chromium-shell-v1-${{ runner.os }}-${{ runner.arch }}"
 ],
 [
  "      - name: Restore pinned Chromium shell cache (integration)",
  "        uses: actions/cache@v4",
  "        with:",
  "          path: ~/.cache/ms-playwright",
  "          key: foliolab-pw1.56.1-chromium-shell-v1-${{ runner.os }}-${{ runner.arch }}"
 ],
 [
  "      - name: Restore pinned Firefox/WebKit cache (integration)",
  "        uses: actions/cache@v4",
  "        with:",
  "          path: ~/.cache/ms-playwright",
  "          key: foliolab-pw1.66.1-firefox-webkit-v1-${{ runner.os }}-${{ runner.arch }}"
 ]
].map(lines=>lines.join('\n')+'\n');

/** Preserve every sealed historical command; strip only the three pinned cache
 * stanzas and mandatory additional recovery/finance/ETF suites.
 * The integration and Cloudflare baseline hashes stay unchanged. */
function originalContractWithOnlyPinnedCaches(source) {
 const diagnostics="          LIVE_WORKER_DIAGNOSTICS: '1'\n          NODE_OPTIONS: '--import ./tests/live-worker-diagnostics.mjs'\n";
 for(const name of ['Verify release package bytes, core flows and targeted UI in Chromium','Verify release package UI in Firefox and WebKit']){
  const original='      - name: '+name+'\n        env:\n';
  const observed=original+diagnostics;
  assert.equal(source.split(observed).length,2,'Exact worker observation required once in each live engine path');
  source=source.replace(observed,original);
 }
 // WebKit 2413 includes WebKit 324283@main. Verify both pins before reconstructing the sealed jobs.
 const install='          npm install --no-save playwright@1.66.1 axe-core@4.10.3 2>&1 | tee artifacts/gates/flh03-browser-install.log\n';
 assert.equal(source.split(install).length,3,'Require both cross-engine installs at the exact reviewed version');
 source=source.replaceAll(install,install.replace('1.66.1','1.64.1'));
 let reduced=normalizeUbuntuMirrorSetup(source);
 for(const [job,block] of Object.entries(etfLocalGates)){
  assert.ok(jobBody(reduced,job).includes('node tests/browser-etf-source-recovery.mjs\n'+block),
    'Both local ETF gates required after source recovery in '+job);
  assert.equal(reduced.split(block).length,2);
  reduced=reduced.replace(block,'');
 }
 assert.doesNotMatch(reduced,/browser-etf-(plan|storage)\.mjs/,'No other ETF plan or storage invocation');
 const additions=[
  '          node tests/browser-portfolio-analysis.mjs\n',
  '          node tests/browser-card25-sonic.mjs\n',
  '            UI_QUALITY_ENGINES=firefox,webkit node tests/browser-card25-sonic.mjs\n',
  '          node tests/browser-card26-wallet.mjs\n',
  '            HISTORY_ENGINES=firefox,webkit node tests/browser-card26-wallet.mjs\n',
  '          node tests/browser-restore-deposits.mjs\n',
  '            RESTORE_ENGINES=firefox,webkit node tests/browser-restore-deposits.mjs\n',
  '          RESTORE_TEST_ORIGIN="$ACCEPTANCE_BASE" node tests/browser-restore-deposits.mjs 2>&1 | tee artifacts/gates/production-restore-deposits-chromium.log\n',
  '          RESTORE_TEST_ORIGIN="$ACCEPTANCE_BASE" RESTORE_ENGINES=firefox,webkit node tests/browser-restore-deposits.mjs 2>&1 | tee artifacts/gates/production-restore-deposits-cross.log\n',
  '          node tests/browser-dialog-native-navigation.mjs\n',
  '            DIALOG_NATIVE_ENGINES=firefox,webkit node tests/browser-dialog-native-navigation.mjs\n',
  '          DIALOG_NATIVE_BASE="$ACCEPTANCE_BASE" node tests/browser-dialog-native-navigation.mjs 2>&1 | tee artifacts/gates/production-dialog-native-chromium.log\n',
  '          DIALOG_NATIVE_BASE="$ACCEPTANCE_BASE" DIALOG_NATIVE_ENGINES=firefox,webkit node tests/browser-dialog-native-navigation.mjs 2>&1 | tee artifacts/gates/production-dialog-native-cross.log\n',
  "          node tests/browser-flatex-net-settlement.mjs\n",
  "            UI_QUALITY_ENGINES=firefox,webkit node tests/browser-flatex-net-settlement.mjs\n",
  '          UI_QUALITY_BASE="$ACCEPTANCE_BASE" node tests/browser-flatex-net-settlement.mjs 2>&1 | tee artifacts/gates/production-flatex-net-chromium.log\n',
  '          UI_QUALITY_BASE="$ACCEPTANCE_BASE" UI_QUALITY_ENGINES=firefox,webkit node tests/browser-flatex-net-settlement.mjs 2>&1 | tee artifacts/gates/production-flatex-net-cross.log\n',
  "          node tests/browser-flatex-native-ui.mjs\n",
  "          node tests/browser-flatex-native-commit.mjs\n",
  "            UI_QUALITY_ENGINES=firefox,webkit node tests/browser-flatex-native-ui.mjs\n",
  "            UI_QUALITY_ENGINES=firefox,webkit node tests/browser-flatex-native-commit.mjs\n",
  "          node tests/browser-price-csv-tools.mjs\n",
  historyCoverageGate,
  ...dataStatusGates,
  ...checkDateGates,
  "            UI_ENGINES=firefox,webkit node tests/browser-price-csv-tools.mjs\n",
  "          UI_BASE=\"$ACCEPTANCE_BASE\" node tests/browser-price-csv-tools.mjs 2>&1 | tee artifacts/gates/production-price-csv-tools-chromium.log\n",
  "          UI_BASE=\"$ACCEPTANCE_BASE\" UI_ENGINES=firefox,webkit node tests/browser-price-csv-tools.mjs 2>&1 | tee artifacts/gates/production-price-csv-tools-cross.log\n",
  "          node tests/browser-ui-alltag10.mjs\n",
  "            UI_ENGINES=firefox,webkit node tests/browser-ui-alltag10.mjs\n",
  "          UI_BASE=\"$ACCEPTANCE_BASE\" node tests/browser-ui-alltag10.mjs 2>&1 | tee artifacts/gates/production-ui-alltag10-chromium.log\n",
  "          UI_BASE=\"$ACCEPTANCE_BASE\" UI_ENGINES=firefox,webkit node tests/browser-ui-alltag10.mjs 2>&1 | tee artifacts/gates/production-ui-alltag10-cross.log\n",
  "          node tests/browser-ui-textscale.mjs\n",
  "            UI_ENGINES=firefox,webkit node tests/browser-ui-textscale.mjs\n",
  "          UI_BASE=\"$ACCEPTANCE_BASE\" node tests/browser-ui-textscale.mjs 2>&1 | tee artifacts/gates/production-ui-textscale-chromium.log\n",
  "          UI_BASE=\"$ACCEPTANCE_BASE\" UI_ENGINES=firefox,webkit node tests/browser-ui-textscale.mjs 2>&1 | tee artifacts/gates/production-ui-textscale-cross.log\n",
  '          node tests/browser-bitpanda-import.mjs\n',
  '            HISTORY_ENGINES=firefox,webkit node tests/browser-bitpanda-import.mjs\n',
  '          UH03_BASE="$ACCEPTANCE_BASE" node tests/browser-bitpanda-import.mjs 2>&1 | tee artifacts/gates/production-uh03-bitpanda-chromium.log\n',
  '          UH03_BASE="$ACCEPTANCE_BASE" HISTORY_ENGINES=firefox,webkit node tests/browser-bitpanda-import.mjs 2>&1 | tee artifacts/gates/production-uh03-bitpanda-cross.log\n',
  '          node tests/browser-kraken-import.mjs\n',
  '            HISTORY_ENGINES=firefox,webkit node tests/browser-kraken-import.mjs\n',
  '          UH03_BASE="$ACCEPTANCE_BASE" node tests/browser-kraken-import.mjs 2>&1 | tee artifacts/gates/production-uh03-kraken-chromium.log\n',
  '          UH03_BASE="$ACCEPTANCE_BASE" HISTORY_ENGINES=firefox,webkit node tests/browser-kraken-import.mjs 2>&1 | tee artifacts/gates/production-uh03-kraken-cross.log\n',
  '          LOADING_BASE="$ACCEPTANCE_BASE" node tests/browser-loading-pwa.mjs 2>&1 | tee artifacts/gates/production-loading-chromium.log\n',
  '          LOADING_BASE="$ACCEPTANCE_BASE" LOADING_ENGINES=firefox,webkit node tests/browser-loading-pwa.mjs 2>&1 | tee artifacts/gates/production-loading-cross.log\n',
  '          node tests/browser-loading-pwa.mjs\n',
  '            LOADING_ENGINES=firefox,webkit node tests/browser-loading-pwa.mjs\n',
  '          node tests/browser-unified-bitcoin.mjs\n',
  '            HISTORY_ENGINES=firefox,webkit node tests/browser-unified-bitcoin.mjs\n',
  '          UH02_BASE="$ACCEPTANCE_BASE" node tests/browser-unified-bitcoin.mjs 2>&1 | tee artifacts/gates/production-uh02-chromium.log\n',
  '          UH02_BASE="$ACCEPTANCE_BASE" HISTORY_ENGINES=firefox,webkit node tests/browser-unified-bitcoin.mjs 2>&1 | tee artifacts/gates/production-uh02-cross.log\n',
  '          node tests/browser-ap48-onboarding.mjs\n',
  '          node tests/browser-setup-holdings.mjs\n',
  '          node tests/browser-setup-images.mjs\n',
  screenshotHostGate,
  ...Object.values(screenshotGates),
  '            AP48_ENGINES=firefox,webkit node tests/browser-ap48-onboarding.mjs\n',
  '            SETUP_ENGINES=firefox,webkit node tests/browser-setup-holdings.mjs\n',
  '            SETUP_ENGINES=firefox,webkit node tests/browser-setup-images.mjs\n',
  '          node tests/browser-cash-account-ux.mjs\n',
  '            CASH_UX_ENGINES=firefox,webkit node tests/browser-cash-account-ux.mjs\n',
  '          CASH_UX_BASE="$ACCEPTANCE_BASE" node tests/browser-cash-account-ux.mjs 2>&1 | tee artifacts/gates/production-cash-ux-chromium.log\n',
  '          CASH_UX_BASE="$ACCEPTANCE_BASE" CASH_UX_ENGINES=firefox,webkit node tests/browser-cash-account-ux.mjs 2>&1 | tee artifacts/gates/production-cash-ux-cross.log\n',
  '          node tests/browser-market-diagnostic-export.mjs\n',
  cnnPreviewGate,
  marketCacheGate,
  '            MARKET_REPORT_ENGINES=firefox,webkit node tests/browser-market-diagnostic-export.mjs\n',
  '          node tests/browser-etf-source-recovery.mjs\n',
  '            ETF_SOURCE_ENGINES=firefox,webkit node tests/browser-etf-source-recovery.mjs\n',
  '          ETF_SOURCE_BASE="$ACCEPTANCE_BASE" node tests/browser-etf-source-recovery.mjs 2>&1 | tee artifacts/gates/production-etf-source-chromium.log\n',
  '          ETF_SOURCE_BASE="$ACCEPTANCE_BASE" ETF_SOURCE_ENGINES=firefox,webkit node tests/browser-etf-source-recovery.mjs 2>&1 | tee artifacts/gates/production-etf-source-cross.log\n',
  '          node tests/browser-fin-e2e.mjs\n',
  finWizardGate,
  '            FIN_E2E_ENGINES=firefox,webkit node tests/browser-fin-e2e.mjs\n',
  '          FIN_E2E_BASE="$ACCEPTANCE_BASE" node tests/browser-fin-e2e.mjs 2>&1 | tee artifacts/gates/production-fin-e2e-chromium.log\n',
  '          FIN_E2E_BASE="$ACCEPTANCE_BASE" FIN_E2E_ENGINES=firefox,webkit node tests/browser-fin-e2e.mjs 2>&1 | tee artifacts/gates/production-fin-e2e-cross.log\n',
  ...Object.values(annualReleaseGates),
  '          node tests/browser-kraken-order.mjs\n',
  '            KRAKEN_ORDER_ENGINES=firefox,webkit node tests/browser-kraken-order.mjs\n',
  '          KRAKEN_ORDER_BASE="$ACCEPTANCE_BASE" node tests/browser-kraken-order.mjs 2>&1 | tee artifacts/gates/production-kraken-order-chromium.log\n',
  '          KRAKEN_ORDER_BASE="$ACCEPTANCE_BASE" KRAKEN_ORDER_ENGINES=firefox,webkit node tests/browser-kraken-order.mjs 2>&1 | tee artifacts/gates/production-kraken-order-cross.log\n',
  '          P0_CSV_ENGINES=chromium node tests/browser-p0-multi-csv.mjs\n',
  '            P0_CSV_ENGINES=firefox,webkit node tests/browser-p0-multi-csv.mjs\n',
  '          P0_CSV_BASE="$ACCEPTANCE_BASE" P0_CSV_ENGINES=chromium node tests/browser-p0-multi-csv.mjs 2>&1 | tee artifacts/gates/production-p0-multi-csv-chromium.log\n',
  '          P0_CSV_BASE="$ACCEPTANCE_BASE" P0_CSV_ENGINES=firefox,webkit node tests/browser-p0-multi-csv.mjs 2>&1 | tee artifacts/gates/production-p0-multi-csv-cross.log\n',
  '          node tests/browser-saved-booking-filter.mjs\n',
  '            SAVED_FILTER_ENGINES=firefox,webkit node tests/browser-saved-booking-filter.mjs\n',
  '          SAVED_FILTER_BASE="$ACCEPTANCE_BASE" node tests/browser-saved-booking-filter.mjs 2>&1 | tee artifacts/gates/production-saved-filter-chromium.log\n',
  '          SAVED_FILTER_BASE="$ACCEPTANCE_BASE" SAVED_FILTER_ENGINES=firefox,webkit node tests/browser-saved-booking-filter.mjs 2>&1 | tee artifacts/gates/production-saved-filter-cross.log\n',
  '          node tests/browser-csv-template.mjs\n',
  '            CSV_TEMPLATE_ENGINES=firefox,webkit node tests/browser-csv-template.mjs\n',
  '          CSV_TEMPLATE_BASE="$ACCEPTANCE_BASE" node tests/browser-csv-template.mjs 2>&1 | tee artifacts/gates/production-csv-template-chromium.log\n',
  '          CSV_TEMPLATE_BASE="$ACCEPTANCE_BASE" CSV_TEMPLATE_ENGINES=firefox,webkit node tests/browser-csv-template.mjs 2>&1 | tee artifacts/gates/production-csv-template-cross.log\n',
  '          node tests/browser-recovery-backup-limits.mjs\n',
  '            RECOVERY_ENGINES=firefox,webkit node tests/browser-recovery-backup-limits.mjs\n',
  '          RECOVERY_BASE="$ACCEPTANCE_BASE" node tests/browser-recovery-backup-limits.mjs 2>&1 | tee artifacts/gates/production-recovery-chromium.log\n',
  '          RECOVERY_BASE="$ACCEPTANCE_BASE" RECOVERY_ENGINES=firefox,webkit node tests/browser-recovery-backup-limits.mjs 2>&1 | tee artifacts/gates/production-recovery-cross.log\n'
 ];
 for(const line of additions){assert.equal(reduced.split(line).length,2,'Each additional gate is mandatory exactly once');reduced=reduced.replace(line,'');}
 for(const block of pinnedCacheSteps){
  assert.equal(reduced.split(block).length,2,'Every exact cache stanza must appear once');
  reduced=reduced.replace(block,'');
 }
 assert.doesNotMatch(reduced,/uses: actions\/cache@v4/,'No other unreviewed cache steps');
 return reduced;
}
// Reconstruct the sealed two-engine baseline only after proving that both
// independent jobs execute the same steps, with every selector bound to one engine.
function combinedReleaseContract(workflow) {
  const chromium = jobBody(workflow, releaseJobs[0]);
  const header = chromium.slice(0, chromium.indexOf('    steps:\n'));
  function engineHeader(engine, title) {
    return header.replace('acceptance-chromium', 'acceptance-'+engine)
      .replace('(Chromium)', '('+title+')').replace('env: &release-browser-env','env:')+
      '      RELEASE_ENGINE: '+engine+'\n';
  }
  const firefox = jobBody(workflow, releaseJobs[1]);
  const webkit = jobBody(workflow, releaseJobs[2]);
  const prefix = engineHeader('firefox','Firefox')+'    steps: &release-engine-steps\n';
  assert.ok(firefox.startsWith(prefix));
  assert.equal(webkit,engineHeader('webkit','WebKit')+'    steps: *release-engine-steps\n\n');
  assert.equal(workflow.split('&release-engine-steps').length,2);
  const body = firefox.slice(prefix.length);
  assert.equal(body.split('_ENGINES="$RELEASE_ENGINE"').length-1,21);
  assert.equal(body.split('_ENGINES: ${{ env.RELEASE_ENGINE }}').length-1,2);
  assert.doesNotMatch(body,/firefox,webkit|--with-deps firefox webkit/);
  assert.ok(body.includes('          name: release-package-acceptance-${{ env.RELEASE_ENGINE }}-${{ github.sha }}-${{ github.run_attempt }}\n'));
  const historical = header.replace('acceptance-chromium','acceptance-cross')
    .replace('(Chromium)','(Firefox/WebKit)').split('    env:')[0]+
    '    env: *release-browser-env\n    steps:\n'+body
      .replace('Install the release browser','Install Firefox and WebKit for cross-engine regression')
      .replace('--with-deps "$RELEASE_ENGINE"','--with-deps firefox webkit')
      .replace('Verify release package UI in the selected browser','Verify release package UI in Firefox and WebKit')
      .replaceAll('_ENGINES="$RELEASE_ENGINE"','_ENGINES=firefox,webkit')
      .replaceAll('_ENGINES: ${{ env.RELEASE_ENGINE }}','_ENGINES: firefox,webkit')
      .replace('release-package-acceptance-${{ env.RELEASE_ENGINE }}-', 'release-package-acceptance-cross-');
  return workflow.replace(firefox,()=>historical).replace(webkit,'');
}
function validate(s) {
  s=combinedReleaseContract(s);
  assert.ok(jobBody(s, 'test').includes(marketCacheGate), 'The market cache regression requires the checkout browser gate');
  assert.ok(jobBody(s, 'test').includes(cnnPreviewGate), 'The synthetic CNN preview requires the checkout browser gate');
  for(const [job,line] of Object.entries(annualReleaseGates))
    assert.ok(jobBody(s,job).includes(line),'The annual portfolio gate is required in '+job);
  const sealed=originalContractWithOnlyPinnedCaches(historicalCrossEngineLayout(s));
  assert.ok(jobBody(s,'test').includes('\n          node tests/browser-setup-images.mjs\n'+screenshotHostGate), 'Screenshot host must follow setup images in checkout Chromium');
  assert.ok(jobBody(s,'test').includes(screenshotHostGate+screenshotGates.test));
  assert.ok(jobBody(s,'cross-engine').includes('            SETUP_ENGINES=firefox,webkit node tests/browser-setup-images.mjs\n'+screenshotGates['cross-engine']));
  assert.ok(jobBody(s,'test').includes('\n          node tests/browser-price-csv-tools.mjs\n'+historyCoverageGate), 'History coverage must follow price CSV tools in checkout Chromium');
  assert.ok(jobBody(s,'test').includes(historyCoverageGate+dataStatusGates.join('')+'          node tests/browser-pwa-update.mjs\n'), 'Data status gates must precede PWA update in checkout Chromium');
  assert.ok(jobBody(s,'test').includes('          node tests/browser-pwa-update.mjs\n'+checkDateGates.join('')+'          node tests/browser-extended.mjs\n'), 'Check date gates must follow PWA update in checkout Chromium');
  assert.ok(jobBody(s,'test').includes('          node tests/browser-fin-e2e.mjs\n'+finWizardGate), 'FIN wizard must follow FIN E2E in Chromium');
  assert.match(s, /types: \[opened, synchronize, reopened, ready_for_review, converted_to_draft, edited\]/);
  assert.ok(jobBody(s,'test').includes("    if: needs.plan.outputs.full == 'true'\n"));
  assert.ok(jobBody(s,'cross-engine').includes("    if: needs.plan.outputs.full == 'true' && (github.event_name != 'pull_request' || contains(github.event.pull_request.body, '[ci:compatibility]'))\n"));
  assert.ok(s.includes('    if: needs.plan.outputs.stage == '+"'FAST'"+" || needs.plan.outputs.ci_contract == 'true'"));
  assert.match(s, /run: node tests\/ci-stage-plan.mjs/);
  assert.match(s, /fetch-depth: 0/);
  assert.match(s, /needs: \[test, cross-engine\]/);
  for (const [name, digest] of Object.entries(hashes)) {
    let part = jobBody(sealed, name);
    if (['test','cross-engine'].includes(name)) part = part.slice(part.indexOf(name === 'test' ? '    runs-on:' : '    strategy:'));
    assert.equal(createHash('sha256').update(part).digest('hex'), digest, name+' full regression/deployment body must remain byte-identical');
  }
  for (const name of ['browser-ui07-audit','browser-responsive-actions','browser-dialog-a11y-mobile']) assert.ok(s.includes('node tests/'+name+'.mjs 2>&1 | tee artifacts/fast/'));
  assert.match(s, /name: fast-only-not-integration-/);
}
function validateReleaseGate(workflow) {
  const gate = jobBody(workflow, 'live-acceptance');
  assert.match(gate, /^    name: Release package browser acceptance$/m);
  assert.match(gate, /^    if: always\(\) && github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'$/m);
  assert.ok(gate.includes('    needs: [' + releaseJobs.join(', ') + ']\n'));
  assert.ok(gate.includes('          CHROMIUM_RESULT: ${{ needs.live-acceptance-chromium.result }}\n'));
  assert.ok(gate.includes('          FIREFOX_RESULT: ${{ needs.live-acceptance-firefox.result }}\n'));
  assert.ok(gate.includes('          WEBKIT_RESULT: ${{ needs.live-acceptance-webkit.result }}\n'));
  const commands = gate.split('        run: |\n')[1];
  assert.ok(commands, 'Release gate must execute a result check');
  return commands.replace(/^ {10}/gm, '');
}

test('stage workflow preserves the full regression, Cloudflare and release browser bodies', () => validate(source));
test('ETF checkout gates reject omissions, extra invocations, remote targets and reduced engines',()=>{
 for(const block of Object.values(etfLocalGates)){
  for(const change of [ '',block+block,block.replace('127.0.0.1','example.invalid'),
    block.replace('source tests/ci-etf-sw663.sh','true'),block.replace(/.*browser-etf-plan.mjs/,''),
    block.replace(/.*browser-etf-storage.mjs/,''),block.replace(/chromium|firefox webkit/,'firefox')]){
   assert.throws(()=>validate(source.replace(block,change)));
  }
 }
});
test('Screenshot host runs exactly once after setup images in checkout Chromium',()=>{
 for(const replacement of ['',screenshotHostGate+screenshotHostGate,screenshotHostGate.replace('node ','echo node ')]){
  assert.throws(()=>validate(source.replace(screenshotHostGate,replacement)),/mandatory exactly once/);
 }
 const fast='          node tests/browser-ui07-audit.mjs 2>&1';
 const moved=source.replace(screenshotHostGate,'').replace(fast,screenshotHostGate+fast);
 assert.throws(()=>validate(moved),/Screenshot host must follow setup images in checkout Chromium/);
});
test('History coverage runs exactly once after price CSV tools in checkout Chromium',()=>{
 for(const replacement of ['',historyCoverageGate+historyCoverageGate,historyCoverageGate.replace('node ','echo node ')]){
  assert.throws(()=>validate(source.replace(historyCoverageGate,replacement)),/mandatory exactly once/);
 }
 const fast='          node tests/browser-ui07-audit.mjs 2>&1';
 const moved=source.replace(historyCoverageGate,'').replace(fast,historyCoverageGate+fast);
 assert.throws(()=>validate(moved),/History coverage must follow price CSV tools in checkout Chromium/);
});
test('Both data status gates run exactly once in checkout Chromium before PWA update',()=>{
 const fast='          node tests/browser-ui07-audit.mjs 2>&1';
 for(const gate of dataStatusGates){
  for(const replacement of ['',gate+gate,gate.replace('node ','echo node ')]){
   assert.throws(()=>validate(source.replace(gate,replacement)),/mandatory exactly once/);
  }
  const moved=source.replace(gate,'').replace(fast,gate+fast);
  assert.throws(()=>validate(moved),/Data status gates must precede PWA update/);
 }
});
test('Check dates and two-tab conflicts run exactly once in checkout Chromium after PWA update',()=>{
 const fast='          node tests/browser-ui07-audit.mjs 2>&1';
 for(const gate of checkDateGates){
  for(const replacement of ['',gate+gate,gate.replace('node ','echo node ')]){
   assert.throws(()=>validate(source.replace(gate,replacement)),/mandatory exactly once/);
  }
  const moved=source.replace(gate,'').replace(fast,gate+fast);
  assert.throws(()=>validate(moved),/Check date gates must follow PWA update/);
 }
});
test('FIN-E2E01 requires exactly one executable offline wizard gate in Chromium',()=>{
 for(const replacement of ['',finWizardGate+finWizardGate,finWizardGate.replace('node ','echo node ')]){
  assert.throws(()=>validate(source.replace(finWizardGate,replacement)),/mandatory exactly once/);
 }
});
test('Portfolioanalyse läuft im regulären Browser-Gate zusätzlich zu den versiegelten Prüfungen',()=>{
 const command='          node tests/browser-portfolio-analysis.mjs\n';
 assert.ok(jobBody(source,'test').includes(command));
 assert.throws(()=>validate(source.replace(command,'')),/mandatory exactly once/);
});
function validateLiveFlatexImports(suite) {
 const orderedImports = suite.match(/for\(const check of \[([\s\S]*?)\]\)\{[\s\S]*?await import\(check\)[\s\S]*?BROWSER_GATE_PASS/);
 assert.ok(orderedImports, 'Live UI suite must await and log its ordered browser modules');
 for (const module of liveUiFlatexModules) {
  assert.equal(orderedImports[1].split("'"+module+"'").length, 2, module+' is required exactly once in the live UI suite');
 }
}
test('live UI suite runs both Flatex contracts exactly once per configured engine', () => {
 validateLiveFlatexImports(uiSuite);
 for (const module of liveUiFlatexModules) {
  const entry = " '"+module+"'";
  assert.throws(() => validateLiveFlatexImports(uiSuite.replace(entry, " './different-contract.mjs'")));
  assert.throws(() => validateLiveFlatexImports(uiSuite.replace(entry, entry+','+entry)));
 }
});
test('worker observation is mandatory in Chromium and both shared release steps and cannot change sealed commands',()=>{
 const block="          LIVE_WORKER_DIAGNOSTICS: '1'\n          NODE_OPTIONS: '--import ./tests/live-worker-diagnostics.mjs'\n";
 for(const changed of [source.replace(block,''),source.replace(block,block+block),source.replace("LIVE_WORKER_DIAGNOSTICS: '1'","LIVE_WORKER_DIAGNOSTICS: '0'"),source.replace('--import ./tests/live-worker-diagnostics.mjs','--import ./tests/other.mjs'),source.replace('node tests/browser-kraken-import.mjs 2>&1','echo skipped tests/browser-kraken-import.mjs 2>&1')])assert.throws(()=>validate(changed));
});
test('release browser jobs depend independently on Cloudflare and always publish distinct commit evidence', () => {
  for (const job of releaseJobs) {
    const body = jobBody(source, job);
    const engine = job===releaseJobs[0]?'chromium':'${{ env.RELEASE_ENGINE }}';
    assert.match(body, /^    needs: \[cloudflare-access\]$/m);
    assert.match(body, /^    timeout-minutes: 55$/m);
    assert.doesNotMatch(body, /continue-on-error/);
    const steps=job===releaseJobs[2]?jobBody(source,releaseJobs[1]):body;
    const upload = steps.slice(steps.indexOf('      - name: Preserve release package acceptance evidence'));
    assert.match(upload, /^        if: always\(\)$/m);
    assert.match(upload, /^        uses: actions\/upload-artifact@v4$/m);
    assert.ok(upload.includes('          name: release-package-acceptance-' + engine + '-${{ github.sha }}-${{ github.run_attempt }}\n'));
    assert.match(upload, /^          path: artifacts\/gates\/$/m);
    for (const changed of [
      body.replace('    needs: [cloudflare-access]', '    needs: [cloudflare-access, live-acceptance-chromium]'),
      ...(body===steps?[body.replace('        if: always()', '        if: success()'),
        body.replace('-${{ github.sha }}-${{ github.run_attempt }}', '')]:[body.replace('*release-engine-steps','[]')]),
      body.replace('    timeout-minutes: 55', '    timeout-minutes: 25')
    ]) assert.throws(() => validate(source.replace(body, changed)));
  }
  assert.throws(() => validate(source.replace('node tests/browser-live-acceptance.mjs 2>&1', 'timeout 60 node tests/browser-live-acceptance.mjs 2>&1')));
});

test('each packaged engine owns all selectors and a distinct artifact',()=>{
  for(const [before,after] of [
    ['RELEASE_ENGINE: webkit','RELEASE_ENGINE: firefox'],
    ['--with-deps "$RELEASE_ENGINE"','--with-deps webkit'],
    ['ANNUAL_ENGINES="$RELEASE_ENGINE"','ANNUAL_ENGINES=firefox'],
    ['TRANSFER_STATE_ENGINES: ${{ env.RELEASE_ENGINE }}','TRANSFER_STATE_ENGINES: webkit'],
    ['release-package-acceptance-${{ env.RELEASE_ENGINE }}-', 'release-package-acceptance-cross-']
  ]){
    const changed=source.replace(before,after);
    assert.notEqual(changed,source);
    assert.throws(()=>validate(changed));
  }
});

test('release gate rejects failed, skipped or cancelled jobs even when the other engines succeed', () => {
  const commands = validateReleaseGate(source);
  const outcomes = ['success', 'failure', 'skipped', 'cancelled', ''];
  for (const chromium of outcomes) {
    for (const firefox of outcomes) for (const webkit of outcomes) {
      const result = spawnSync('bash', ['-c', commands], {
        env: {...process.env, CHROMIUM_RESULT: chromium, FIREFOX_RESULT: firefox, WEBKIT_RESULT: webkit},
        encoding: 'utf8'
      });
      assert.ifError(result.error);
      assert.equal(result.stdout, 'Chromium: ' + chromium + '\nFirefox: ' + firefox + '\nWebKit: ' + webkit + '\n');
      assert.equal(result.status, chromium === 'success' && firefox === 'success' && webkit === 'success' ? 0 : 1);
    }
  }
  const gate = jobBody(source, 'live-acceptance');
  assert.throws(() => validateReleaseGate(source.replace(gate, gate.replace('always()', 'success()'))));
  assert.throws(() => validateReleaseGate(source.replace(gate, gate.replace(releaseJobs.join(', '), releaseJobs[0]))));
});

test('stage policy rejects missing review event, unsafe gate, reduced deploy dependency or dropped FAST audit', () => {
  for (const broken of [source.replace('ready_for_review, ', ''), source.replace("if: needs.plan.outputs.full == 'true'", "if: always()"), source.replace('needs: [test, cross-engine]', 'needs: [test]'), source.replace('node tests/browser-ui07-audit.mjs 2>&1 | tee artifacts/fast/', 'echo removed '), source.replace('playwright@1.66.1', 'playwright@1.64.1'), source.replace('foliolab-pw1.66.1-firefox-webkit-v1-', 'unversioned-unsafe-'), source.replace('DEBUG=pw:install npx playwright install --with-deps firefox webkit', 'echo skipped-browser-install')]) {
    assert.notEqual(broken, source); assert.throws(() => validate(broken));
  }
});

test('superseded PR runs share one concurrency group while main remains separate', () => {
  assert.ok(source.includes("group: foliolab-open-pages-"+'$'+"{{ github.event_name == 'pull_request' && github.event.pull_request.number || format('run-{0}', github.run_id) }}"));
  assert.ok(source.includes("cancel-in-progress: ${{ github.event_name == 'pull_request' }}"));
});

test('release checks keep GitHub Pages disabled and verify Cloudflare before package acceptance',()=>{
 assert.doesNotMatch(source, /actions\/(?:configure-pages|deploy-pages|upload-pages-artifact)@|pages: write|foliolab\.unperfekt\.at/);
 assert.match(source,/needs: \[cloudflare-access\]/);
 assert.match(source,/run: python3 tools\/check-cloudflare-access\.py/);
 assert.match(source,/cp -R index\.html styles\.css manifest\.webmanifest sw\.js LICENSE src icons _site\//);
});

test('UH03 Kraken additions are mandatory without changing any sealed earlier gate',()=>{
 for(const line of source.split('\n').filter(line=>line.includes('node tests/browser-kraken-import.mjs'))){
  assert.throws(()=>validate(source.replace(line+'\n','')));
 }
 assert.equal(source.split('node tests/browser-kraken-import.mjs').length,5);
});

test('UH03 Bitpanda is mandatory in all four integration and production paths',()=>{
 const lines=source.split('\n').filter(line=>line.includes('node tests/browser-bitpanda-import.mjs'));
 assert.equal(lines.length,4);
 for(const line of lines)for(const changed of [source.replace(line+'\n',''),source.replace(line+'\n',line+'\n'+line+'\n')])assert.throws(()=>validate(changed));
 assert.throws(()=>validate(source.replace('HISTORY_ENGINES=firefox,webkit node tests/browser-bitpanda-import.mjs','HISTORY_ENGINES=firefox node tests/browser-bitpanda-import.mjs')));
});

test('UI289 gesture and text scaling gates are additive and mandatory on all four integration/live paths',()=>{
 for(const suite of ['ui-alltag10','ui-textscale','price-csv-tools']){const lines=source.split('\n').filter(line=>line.includes('node tests/browser-'+suite+'.mjs'));assert.equal(lines.length,4);for(const line of lines)for(const changed of [source.replace(line+'\n',''),source.replace(line+'\n',line+'\n'+line+'\n')])assert.throws(()=>validate(changed));assert.throws(()=>validate(source.replace('UI_ENGINES=firefox,webkit node tests/browser-'+suite+'.mjs','UI_ENGINES=firefox node tests/browser-'+suite+'.mjs')));}
});

test('UH04 net economics is additive and mandatory in all four integration/production paths',()=>{
 const lines=source.split('\n').filter(line=>line.includes('node tests/browser-flatex-net-settlement.mjs'));assert.equal(lines.length,4);
 for(const line of lines)for(const changed of [source.replace(line+'\n',''),source.replace(line+'\n',line+'\n'+line+'\n')])assert.throws(()=>validate(changed));
 assert.throws(()=>validate(source.replace('UI_QUALITY_ENGINES=firefox,webkit node tests/browser-flatex-net-settlement.mjs','UI_QUALITY_ENGINES=firefox node tests/browser-flatex-net-settlement.mjs')));
});

test('Ubuntu mirror amendment rejects removed probes, non-HTTPS alternatives and skipped dependency installation',()=>{
 for(const changed of [
  source.replace(nobleSetup,''),
  source.replace(nobleSetup,nobleSetup+nobleSetup),
  source.replace('bash tools/select-ubuntu-mirror.sh archive noble','echo https://archive.ubuntu.com/ubuntu/'),
  source.replace('bash tools/select-ubuntu-mirror.sh security noble','echo http://security.ubuntu.com/ubuntu/'),
  source.replace('archive_mirror=\'\'','archive_mirror=\'https://unknown.invalid/\''),
  source.replace('timeout-minutes: 8','timeout-minutes: 9'),
  source.replace('--with-deps firefox webkit','firefox webkit')
 ]) { assert.notEqual(changed,source);assert.throws(()=>validate(changed)); }
});

test('Ubuntu mirror selector succeeds and fails safely under isolated reachability and throughput simulations',()=>{
 const result=spawnSync('python3',[new URL('./ubuntu-mirror-helper.test.py',import.meta.url).pathname],{encoding:'utf8'});
 assert.equal(result.status,0,result.stdout+result.stderr);
});


test('local cross-browser UI omissions have dedicated mandatory Firefox/WebKit jobs',()=>{
 const matched=uiSuite.match(/const dedicatedCrossChecks=new Set\(\[([^\]]+)\]\)/);
 assert.ok(matched);
 const checks=[...matched[1].matchAll(/'\.\/(browser-[a-z-]+\.mjs)'/g)].map(match=>match[1]);
 assert.deepEqual(checks,['browser-flatex-native-ui.mjs','browser-flatex-native-commit.mjs']);
 for(const file of checks)assert.ok(jobBody(source,'cross-engine').includes('UI_QUALITY_ENGINES=firefox,webkit node tests/'+file+'\n'));
});
