"""Reproduce the IMP03c mutation experiment with one disposable clone per edit."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
BASE = '2b9f921af8cbfab5a2a2eec21a5d7ccdb0fa502e'
TREE = '88c2198e6a808359a9ffd2b0908e44a314eefdb6'
MANIFEST = json.loads((HERE / 'mutations.json').read_text())
TARGETS = {'src/' + s + '.js' for s in ('shared-import', 'model', 'native-wallet-import', 'asset-registry', 'import-identity')}
# Check the first divergent semantic observation, not just a nonzero process status.
WITNESSES = {
    'M01': ('M01', ['EUR'], ['RESERVE']),
    'M03': ('M03', 'Bitte einen Positionsnamen eingeben.', 'createImportedEURCash'),
    'M07': ('C1', 'manual', 'manual'),
    'M08': ('C2', ['coin', 'ethereum'], ['coin', 'evm:1']),
    'M09': ('C2', 'provisional', ['coin', 'evm:1']),
    'M17': ('M17', 1, 0), 'M23': ('M23', 1, 0),
    'M29': ('M29', ['spot'], []), 'M30': ('M30', 'position-open', 'new'),
    'M31': ('M31', ['earn'], []), 'M34': ('M34', 1, 0),
    'M36': ('M36', "reading 'rows'", 'ambiguousBitpandaSymbols'),
}

def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)

def witness(mid, records):
    prefix, actual, expected = WITNESSES[mid]
    [row] = [r for r in records if r['name'].split()[0] == prefix]
    err = row['failure']
    require(row['status'] == 'NEW' and err['code'] == 'ERR_ASSERTION', row)
    value = err['actual']
    if mid in ('M03', 'M36'):
        require(err['operator'] == 'doesNotThrow' and actual in value and 'at '+expected+' ' in value, row)
    elif mid == 'M09':
        require(value[:2] == [actual, 'ledger'] and value[-1] == 'ETH' and err['expected'] == expected, row)
    else:
        require(value == actual and err['expected'] == expected, row)
    return row['name']

def digest(data):
    return hashlib.sha256(data).hexdigest()

def evaluate(spec, directory):
    mid, path, number, before, after, prior = spec
    require(path in TARGETS and re.fullmatch(r'M\d\d', mid), spec)
    log = directory / mid
    log.mkdir()
    with tempfile.TemporaryDirectory(prefix=mid+'-', dir=directory) as tmp:
        cwd = Path(tmp)
        def run(label, *cmd, codes=(0,)):
            result = subprocess.run(cmd, cwd=cwd, text=True, capture_output=True, timeout=360,
                                    env={**os.environ, 'NO_COLOR':'1'})
            (log / (label+'.log')).write_text(result.stdout+result.stderr)
            require(result.returncode in codes, f'{mid} {label}: exit {result.returncode} (see {log})')
            return result.stdout
        run('clone', 'git', 'clone', '--quiet', '--no-local', '--no-checkout', str(ROOT), '.')
        run('checkout', 'git', 'checkout', '--quiet', '--detach', BASE)
        require(run('tree', 'git', 'rev-parse', 'HEAD^{tree}').strip() == TREE, 'wrong base')
        shutil.copytree(HERE, cwd/'tests/imp03c', dirs_exist_ok=True, ignore=shutil.ignore_patterns('__pycache__'))
        shutil.copy2(ROOT/'tests/imp03c.test.mjs', cwd/'tests')
        def controls(stage):
            rows = list(map(json.loads, run(stage, 'node', 'tests/imp03c/run.mjs', 'guards').splitlines()))
            require(rows[-1]['counts']['PASS'] == len(rows)-1 >= 14, stage)
            return len(rows)-1
        original_count = controls('before')
        target = cwd / path
        original = target.read_bytes()
        lines = original.decode().splitlines(True)
        index = int(number)-1
        require(lines[index].count(before) == 1, 'source drift: '+mid)
        lines[index] = lines[index].replace(before, after, 1)
        mutated = ''.join(lines).encode()
        require(mutated != original, 'empty mutation')
        target.write_bytes(mutated)
        try:
            require(target.read_bytes() == mutated, 'failed write')
            require(run('changed', 'git', 'diff', '--name-only').strip() == path, 'unrelated change')
            run('diff', 'git', 'diff', '--', path)
            run('syntax', 'node', '--check', path)
            # All new controls and all open cases run on every mutant.
            rows = list(map(json.loads, run('audit', 'node', 'tests/imp03c/run.mjs', 'all', codes=(1,2)).splitlines()))
            counts = rows.pop()['counts']
            require(len(rows) == sum(counts.values()), 'incomplete run')
            failures = [r for r in rows if r['status']=='NEW']
            reason = witness(mid, rows) if mid in WITNESSES else ''
            imp = run('imp', 'node', '--test', '--test-reporter=tap',
                      *sorted(str(p.relative_to(cwd)) for p in (cwd/'tests').glob('imp0[13]*.test.mjs')
                              if p.name!='imp03c.test.mjs'), codes=(0,1))
            require('# tests 30\n' in imp, 'missing IMP tests')
            failed_imp = re.findall(r'^not ok \d+ - (.+)$', imp, re.M)
            tier = 'IMP03c' if failures else 'IMP' if failed_imp else 'survived'
            if not reason and failures:
                reason = failures[0]['name']
            if not reason and failed_imp:
                reason = failed_imp[0]
            # Like the audit, run the remaining project tests for every survivor.
            if tier == 'survived':
                output = run('project', 'npm', 'test', codes=(0,1))
                require('ℹ tests '+str(2232+counts['PASS'])+'\n' in output, 'incomplete project run')
                if 'ℹ fail 0\n' not in output:
                    tier = 'project'
                    reason = next(l for l in output.splitlines() if l.startswith('✖ '))
                    require('ERR_ASSERTION' in output or 'AssertionError' in output, 'inspect project failure')
        finally:
            target.write_bytes(original)
        require(digest(target.read_bytes())==digest(original), 'restoration failed')
        run('restored', 'git', 'diff', '--exit-code', '--', 'src')
        restored_count = controls('after')
        result = dict(id=mid, prior=prior, result=tier, reason=reason, before=original_count,
                      sha256=digest(original), mutated=digest(mutated), syntax='ok', counts=counts,
                      impFailures=failed_imp, restored=digest(target.read_bytes()), after=restored_count)
        (log/'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n')
        return result

if __name__ == '__main__':
    dest = Path(sys.argv[1]).resolve()
    require(not dest.is_relative_to(HERE), 'keep logs outside tests/imp03c')
    dest.mkdir(parents=True, exist_ok=False)
    require([x[0] for x in MANIFEST]==[f'M{i:02}' for i in range(1,37)], 'manifest')
    with (dest/'results.jsonl').open('w') as stream:
        for spec in MANIFEST:
            result = evaluate(spec, dest)
            print(json.dumps(result,ensure_ascii=False), file=stream,flush=True)
            print(result['id'],result['result'],result['reason'],flush=True)
