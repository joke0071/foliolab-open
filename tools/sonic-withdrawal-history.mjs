import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {replaySonicWithdrawal} from '../src/sonic-withdrawal-history.js';

const ARCHIVE = new URL('../docs/release-evidence/card25-sonic-archive.json', import.meta.url);
const OWNER = '0xe5da20f15420ad15de0fa650600afc998bbe3955';

function requireEvidence(condition, message) {
  if (!condition) throw Error('Sonic-Historie: ' + message);
}

/** The CLI stays limited to the published Beets projection. */
export function sonicWithdrawalHistory(evidence) {
  requireEvidence(evidence?.delegator === OWNER && evidence.validatorId === '45' &&
    evidence.requestId === '9139' && evidence.decimals === 18, 'Öffentlicher Beets-Antrag außerhalb des belegten Umfangs.');
  const receipts = Object.fromEntries(Object.entries(evidence.receipts ?? {}).map(([key, receipt]) =>
    [key, {...receipt, payerIsDelegator: receipt?.payerIsProtocolContract}]));
  return replaySonicWithdrawal({...evidence, receipts});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    requireEvidence(process.argv.length === 2, 'Aufruf ohne Argumente: node tools/sonic-withdrawal-history.mjs');
    const history = sonicWithdrawalHistory(JSON.parse(readFileSync(ARCHIVE, 'utf8')));
    process.stdout.write(JSON.stringify(history, null, 2) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
