#!/usr/bin/env python3
"""Read-only evidence parser, bound to Main bfcf45b7. Never launches application/tests.
Usage: python3 parse-release-package.py ARTIFACT.zip MATCHING_CHECKOUT [--job-success]
--job-success is an explicit attestation after independently checking exact-run terminal job success.
Without it, complete script-end witnesses are reported but no package acceptance is asserted.
"""
import argparse,json,re,subprocess,zipfile,hashlib
from pathlib import Path
COMMIT='bfcf45b738debffb78be35e23e11c8359b134bca'
p=argparse.ArgumentParser();p.add_argument('artifact');p.add_argument('checkout');p.add_argument('--job-success',action='store_true');a=p.parse_args()
def source(path):return subprocess.check_output(['git','show',COMMIT+':'+path],cwd=a.checkout,text=True)
w=source('.github/workflows/import.yml').split('  live-acceptance:',1)[1]
commands=re.findall(r'node (tests/[^\s]+\.mjs) 2>&1 \| tee artifacts/gates/(production-[^\s]+\.log)',w)
assert len(commands)==37 and len([1 for s,l in commands if l.endswith('-cross.log')])==18
quality=source('tests/browser-ui-quality.mjs');imports=re.findall(r" '(\./browser-[^']+\.mjs)'",quality.split('for(const check of [',1)[1].split(']){const finish=',1)[0])
assert len(imports)==24
kraken=['link-bridge','solana-bridge','ethereum-bridge','bitcoin-bridge','distinct-fee','cross-reference','same-asset-fee']
patterns={
 'browser-loading-pwa.mjs':r'{e} loading/PWA PASS',
 'browser-dialog-native-navigation.mjs':r'{e}: bounded D/P2 PASS;',
 'browser-ui-textscale.mjs':r'{e}: computed 200% text: lists at 320/768 and all five mobile headers at 320/390 PASS',
 'browser-price-csv-tools.mjs':r'{e}: Mehr price CSV .* PASS',
 'browser-cash-account-ux.mjs':r'{e}: CASH-UX267/ACCOUNT264 .* PASS',
 'browser-recovery-backup-limits.mjs':r'{e}: RECOVERY backup .* PASS',
 'browser-fin-e2e.mjs':r'FIN-E2E01 {e}: .* PASS',
 'browser-unified-bitcoin.mjs':r'UH02 {e}: .* PASS',
 'browser-bitpanda-import.mjs':r'UH03 Bitpanda {e}: .* PASS',
 'browser-flatex-net-settlement.mjs':r'{e}: NATIVE FLATEX NET ECONOMICS PASS',
 'browser-pchain-evidence.mjs':r'{e}: P-Chain synthetic .* PASS',
 'browser-sonic-staking-evidence.mjs':r'{e}: Sonic synthetic .* PASS',
 'browser-ui-quality.mjs':r'{e}: UI presentation,5pages/5widths/Axe,.* PASS',
 'browser-transfer-states.mjs':r'{e}: transfer empty/choose/missing/confirmed/split states,.* PASS',
}
blob=Path(a.artifact).read_bytes();z=zipfile.ZipFile(a.artifact);assert z.testzip() is None
names={}
for n in z.namelist():
 if n.endswith('/'):continue
 assert '..' not in Path(n).parts and not Path(n).is_absolute()
 # Artifact service may retain artifacts/gates prefix or strip it.
 key=n.split('artifacts/gates/',1)[-1];assert key not in names,'Ambiguous artifact path';names[key]=n
def read(n):return z.read(names[n]).decode()
def require_file(n):
 if n not in names:raise ValueError('Missing artifact file: '+n)
 return read(n)
def objects(text):
 rows=[]
 for line in text.splitlines():
  try:obj=json.loads(line)
  except (ValueError,TypeError):continue
  if isinstance(obj,dict):rows.append(obj)
 return rows
rows=[]
for script,log in commands:
 engines=['firefox','webkit'] if log.endswith('-cross.log') else ['chromium']
 text=require_file(log);text=re.sub(r'\x1b\[[0-9;]*m','',text)
 for e in engines:
  witnesses=[];missing=[];name=Path(script).name
  def check(label,ok):(witnesses if ok else missing).append(label)
  if name=='browser-live-acceptance.mjs':
   check('complete core marker',bool(re.search(r'LIVE acceptance PASS: \d+ groups, \d+ Axe scans, \d+ asset matches',text)))
   core=json.loads(require_file('live/report.json'));check('core SHA',core.get('sha')==COMMIT);check('loopback origin',core.get('base')=='http://127.0.0.1:4173/');check('core terminal PASS/no errors',core.get('result')=='PASS' and core.get('errors')==[])
   sw=source('sw.js');cache=re.search(r"const CACHE='([^']+)'",sw)[1];check('cache identity',core.get('cache')==cache)
   hashes=core.get('assetHashes',[]);check('unique nonempty assets',len(hashes)>100 and len({x['path'] for x in hashes})==len(hashes))
   bad=[]
   for x in hashes:
    path=x['path'].removeprefix('./').removeprefix('/');path='index.html' if path=='' else path
    try:b=subprocess.check_output(['git','show',COMMIT+':'+path],cwd=a.checkout,stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError:bad.append(path);continue
    if hashlib.sha256(b).hexdigest()!=x['sha256']:bad.append(path)
   check('each reported served asset matches exact Git object',not bad)
  elif name=='browser-restore-deposits.mjs':
   records=[x for x in objects(text) if x.get('engine')==e and x.get('status')=='PASS']
   for kind in ['FLH04ConcurrentImport','FLH04ReturnToOriginal']:check(kind,any(x.get('kind')==kind for x in records))
   for end in ['complete','vault-read-abort','portfolio-read-abort']+(['kill'] if e=='chromium' else []):check('postcommit '+end,any(x.get('kind')=='FLH04PostCommitDeposit' and x.get('end')==end for x in records))
   if e=='chromium':
    for stage in ['before-save','save-complete']:check('SIGKILL '+stage,any(x.get('kind')=='FLH04InterruptedImport' and x.get('stage')==stage and x.get('mechanism')=='SIGKILL' for x in records))
  elif name=='browser-ui-alltag10.mjs':
   matches=re.findall(r'^'+e+r' (\{.*\})$',text,re.M);results=[json.loads(x) for x in matches]
   check('long-press lists + Chromium touch',any(all(r.get(k)=='PASS' for k in ['positions','bookings','references']+(['realTouch'] if e=='chromium' else [])) for r in results))
  elif name=='browser-etf-source-recovery.mjs':
   for pattern in [r'{e}: retired provider physical .* PASS',r'{e}: ALPHA-266 .* PASS',r'{e}: MARKETSTACK \+ SECRET INPUTS: .* PASS',r'K2 {e} assertions PASS',r'FX age {e}: \d+ native refresh/reopen cases PASS',r'{e}: booking FX .* PASS']:
    check(pattern,bool(re.search(pattern.replace('{e}',e),text)))
  elif name=='browser-kraken-import.mjs':
   for scenario in kraken:check('Kraken '+scenario,bool(re.search(r'UH03 Kraken '+e+' '+scenario+r': .* PASS',text)))
  else:check('script terminal marker',bool(re.search(patterns[name].replace('{e}',e),text)))
  if name=='browser-ui-quality.mjs':
   for imp in imports:check('complete import '+imp,'BROWSER_GATE_PASS '+imp in text)
  check('no uncaught terminal error',not re.search(r'^(?:AssertionError(?: \[|:)|TimeoutError:|Error:|node:internal/)',text,re.M))
  rows.append({'script':script,'engine':e,'log':log,'witnesses':witnesses,'missing':missing,'passed':not missing})
assert len(rows)==55
out={'scope':'Runner release package on loopback; NOT authenticated production app','commit':COMMIT,'artifactSHA256':hashlib.sha256(blob).hexdigest(),'zipCRC':'PASS','expectedLogicalScriptEngineUnits':55,'expectedLogFiles':37,'terminalJobSuccessIndependentlyAttested':a.job_success,'witnessPassed':sum(r['passed'] for r in rows),'rows':rows}
out['packageEvidenceComplete']=all(r['passed'] for r in rows) and a.job_success
print(json.dumps(out,indent=2));raise SystemExit(0 if out['packageEvidenceComplete'] else 2)
