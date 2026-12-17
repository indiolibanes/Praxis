import { DurableObject } from 'cloudflare:workers';

// One object per grant, and no credentials persisted here.
export class PraxisOAuthReplay extends DurableObject {
  async claimCode() {
    // Schedule cleanup before writing the marker. The following synchronous
    // SQLite statement yields exactly one winner, regardless of KV visibility.
    await this.ctx.storage.setAlarm(Date.now() + 24 * 3600 * 1000);
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS replay (used INTEGER PRIMARY KEY)');
    return this.ctx.storage.sql.exec('INSERT OR IGNORE INTO replay VALUES (1) RETURNING used').toArray().length === 1;
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
