import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE_DB = path.join(here, '..', 'test-fixtures', 'synthetic-signal.sqlite');
export const FIXTURE_EXPORT_DIR = path.join(here, '..', 'test-fixtures', 'synthetic-export');
export const FIXTURE_EXPORT = path.join(FIXTURE_EXPORT_DIR, 'main.jsonl');

export default function globalSetup() {
  if (!existsSync(path.join(here, '..', 'build', 'index.html'))) {
    throw new Error('No production build found. Run `npm run build` before `npm run test:e2e`.');
  }
  if (!existsSync(FIXTURE_DB)) {
    execFileSync(process.execPath, [path.join(here, '..', 'scripts', 'make-fixture-db.cjs'), FIXTURE_DB], { stdio: 'inherit' });
  }
  if (!existsSync(FIXTURE_EXPORT)) {
    execFileSync(process.execPath, [path.join(here, '..', 'scripts', 'make-fixture-export.cjs'), FIXTURE_DB, FIXTURE_EXPORT_DIR], { stdio: 'inherit' });
  }
}
