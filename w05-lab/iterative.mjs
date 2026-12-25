// Laboratory only. Keep the existing size gates at the original encoding layer.
import {assertLocalBackupFileSize,assertDriveBackupTextSize} from '../src/backup-limits.js';
import {decryptPasswordBackup} from '../src/backup-vault.js';

export async function readLocal(file) {
  if (!(file instanceof Blob)) throw new TypeError('Expected a local Blob');
  assertLocalBackupFileSize(file.size);
  return checked(await file.text());
}

export function readDrive(text) {
  assertDriveBackupTextSize(text);
  return checked(text);
}

// Only after readLocal/readDrive. The vault checks the decoded ciphertext size.
// The plain character limit is for new exports, never for this reader.
export async function readV2Payload(envelope, password) {
  return checked(await decryptPasswordBackup(envelope, password));
}

function decode(token) {
  try { return JSON.parse(token); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new SyntaxError('Invalid JSON'); // Do not echo backup fragments.
  }
}

// Pre-scan the source, before JSON.parse can collapse duplicate object members.
// In valid JSON only a member name can precede JSON whitespace and a colon.
function checked(text) {
  const frames = [];
  for (let i = 0; i < text.length;) {
    const ch = text[i++];
    if (ch === '{' || ch === '[') {
      if (frames.length >= 128) throw new SyntaxError('JSON depth exceeded');
      frames.push(ch === '{' ? new Set() : null);
    } else if (ch === '}' || ch === ']') {
      if (!frames.length || (frames.pop() === null) !== (ch === ']'))
        throw new SyntaxError('Invalid JSON');
    } else if (ch === '"') {
      const start = i - 1;
      // Skip one code unit after each backslash. In a valid Unicode escape
      // the four remaining hexadecimal digits cannot terminate the string.
      while (i < text.length && text[i] !== '"') {
        if (text[i++] === '\\') i++;
      }
      if (i >= text.length) throw new SyntaxError('Invalid JSON');
      const end = ++i;
      while (text[i] === ' ' || text[i] === '\r' || text[i] === '\n' || text[i] === '\t') i++;
      if (text[i] !== ':') continue;
      const keys = frames.at(-1);
      if (!keys) throw new SyntaxError('Invalid JSON');
      const key = decode(text.slice(start,end));
      if (keys.has(key)) throw new SyntaxError('Duplicate JSON member');
      keys.add(key);
    }
  }
  return decode(text); // Native grammar validation remains mandatory for every success.
}
