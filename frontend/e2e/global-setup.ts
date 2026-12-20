import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE_DB = path.join(here, '..', 'test-fixtures', 'synthetic-signal.sqlite');

export default function globalSetup() {
  if (!existsSync(path.join(here, '..', 'build', 'index.html'))) {
    throw new Error('No production build found. Run `npm run build` before `npm run test:e2e`.');
  }
  if (!existsSync(FIXTURE_DB)) {
    execFileSync(process.execPath, [path.join(here, '..', 'scripts', 'make-fixture-db.cjs'), FIXTURE_DB], { stdio: 'inherit' });
  }
}
