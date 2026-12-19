// One SQLite-backed Durable Object per instance. The object receives only a
// pseudonymous slot and a random UUID. Never expose this interface over HTTP.
const day = 86_400_000;
export const micros = 50_000;

export class Ledger {
  constructor(storage, now = Date.now) {
    this.storage = storage;
    this.now = now;
    storage.sql.exec(`CREATE TABLE IF NOT EXISTS attempts (
      subject TEXT NOT NULL, attempt TEXT NOT NULL, at INTEGER NOT NULL,
      cost INTEGER NOT NULL, active INTEGER NOT NULL, PRIMARY KEY(subject, attempt)
    )`);
  }

  async scheduleExpiry() {
    const { at } = this.storage.sql.exec('SELECT min(at) AS at FROM attempts').one();
    if (at !== null) await this.storage.setAlarm(at + day);
  }

  async alarm() {
    // Cleanup only. No payload, outbound service, or retry path.
    this.storage.sql.exec('DELETE FROM attempts WHERE at <= ?', this.now() - day);
    await this.scheduleExpiry();
  }

  async reserve(subject, attempt) {
    const { storage } = this;
    const sql = storage.sql;
    const receipt = storage.transactionSync(() => {
      const now = this.now();
      if (!Number.isSafeInteger(now) || now < day) throw new Error();
      const midnight = now - now % day;
      sql.exec('DELETE FROM attempts WHERE at <= ?', now - day);
      if (sql.exec('SELECT 1 FROM attempts WHERE subject=? AND attempt=?', subject, attempt).toArray().length) {
        return { error: 'duplicate' };
      }
      const totals = sql.exec(`SELECT max(at) AS latest, max(active) AS busy,
        count(*) FILTER (WHERE at > ?) AS starts,
        coalesce(sum(cost) FILTER (WHERE at >= ?), 0) AS spent FROM attempts`,
        now - 60_000, midnight).one();
      if (totals.latest > now) throw new Error();
      if (totals.busy || totals.starts >= 16 || totals.spent + micros > 1_000_000) {
        return { error: 'limited' };
      }
      return sql.exec(`INSERT INTO attempts VALUES (?, ?, ?, ?, 1)
        RETURNING subject, attempt, at, cost, active`, subject, attempt, now, micros).one();
    });
    if (!receipt.error) await this.scheduleExpiry();
    await storage.sync();
    return receipt;
  }

  async finish({ subject, attempt, at }) {
    // Fenced completion never deletes the lock or refunds the daily cost.
    this.storage.sql.exec('UPDATE attempts SET active=0 WHERE subject=? AND attempt=? AND at=?',
      subject, attempt, at);
    await this.storage.sync();
  }
}
