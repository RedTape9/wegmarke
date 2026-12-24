import { migrations } from './schema.ts';

export type Row = Record<string, any>;
export interface Db {
  q<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<unknown>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

export async function connect(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  pool.on('error', e => console.error('Datenbankverbindung verloren:', e.message));
  type Conn = { query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }> };
  const wrap = (c: Conn): Omit<Db, 'tx'> => ({ q: async <T extends Row>(s: string, p: unknown[] = []) => (await c.query(s, p)).rows as T[], exec: s => c.query(s) });
  return {
    ...wrap(pool as unknown as Conn),
    async tx(fn) {
      const c = await pool.connect(), base = wrap(c as unknown as Conn);
      const inner: Db = { ...base, tx: f => f(inner) };
      try { await c.query('BEGIN'); const r = await fn(inner); await c.query('COMMIT'); return r; }
      catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
      finally { c.release(); }
    },
  };
}

export async function migrate(db: Db) {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_version (version int PRIMARY KEY)');
  const done = (await db.q<{ v: number | null }>('SELECT max(version) AS v FROM schema_version'))[0]?.v ?? 0;
  for (let i = done; i < migrations.length; i++) await db.tx(async t => { await t.exec(migrations[i]!); await t.q('INSERT INTO schema_version VALUES ($1)', [i + 1]); });
}
