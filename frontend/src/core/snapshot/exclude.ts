/**
 * Leave people out of a Wrapped as if they had never been in the chat: their messages, the reactions they
 * gave or got, mentions of them, events they did or were the target of, and quotes of their messages all
 * disappear before any metric runs. Done inside a savepoint that is always rolled back, so the loaded data
 * itself never changes.
 *
 * What this can't catch: their name typed inside someone else's message text (quotes and signature words).
 * The builder reviews those.
 */
import type { Database } from 'sql.js';
import { placeholders } from '../sql';

export function withoutPeople<T>(db: Database, personIds: readonly string[] | undefined, fn: () => T): T {
  const ids = [...new Set(personIds ?? [])];
  if (!ids.length) return fn();
  const p = placeholders(ids.length);
  db.run('SAVEPOINT without_people');
  try {
    const theirs = `SELECT id FROM message WHERE author_id IN ${p}`;
    db.run(`DELETE FROM reaction WHERE reactor_id IN ${p} OR message_id IN (${theirs})`, [...ids, ...ids]);
    db.run(`DELETE FROM mention WHERE person_id IN ${p} OR message_id IN (${theirs})`, [...ids, ...ids]);
    db.run(`DELETE FROM event WHERE person_id IN ${p} OR target_id IN ${p}`, [...ids, ...ids]);
    // Others' replies stay, but no longer point at them (the "most quoted" award reads this column).
    db.run(`UPDATE message SET quote_author_id = NULL, quote_sent_at = NULL WHERE quote_author_id IN ${p}`, ids);
    db.run(`DELETE FROM message WHERE author_id IN ${p}`, ids);
    db.run(`DELETE FROM conversation_member WHERE person_id IN ${p}`, ids);
    return fn();
  } finally {
    db.run('ROLLBACK TO without_people');
    db.run('RELEASE without_people');
  }
}
