import type { Database, SqlValue } from 'sql.js';

export type Params = SqlValue[];

/** Run a query with bound parameters and return rows as objects. */
export function all<T = Record<string, SqlValue>>(db: Database, sql: string, params: Params = []): T[] {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject() as T);
    return rows;
  } finally {
    stmt.free();
  }
}

export function one<T = Record<string, SqlValue>>(db: Database, sql: string, params: Params = []): T | undefined {
  return all<T>(db, sql, params)[0];
}

export function scalar(db: Database, sql: string, params: Params = []): SqlValue | undefined {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    return stmt.step() ? stmt.get()[0] : undefined;
  } finally {
    stmt.free();
  }
}

export function tableExists(db: Database, name: string): boolean {
  return scalar(db, `SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?`, [name]) === 1;
}

export function columnsOf(db: Database, table: string): Set<string> {
  // PRAGMA can't take bound params; table names here are internal constants, never user input.
  const res = db.exec(`PRAGMA table_xinfo(${table})`);
  return new Set((res[0]?.values ?? []).map((r) => String(r[1])));
}

/** `(?, ?, ?)` placeholder list for an IN clause. */
export const placeholders = (n: number) => `(${Array.from({ length: n }, () => '?').join(', ')})`;

export function transaction<T>(db: Database, fn: () => T): T {
  db.run('BEGIN');
  try {
    const result = fn();
    db.run('COMMIT');
    return result;
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
}
