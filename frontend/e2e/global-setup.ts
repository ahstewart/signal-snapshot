import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';

export const FIXTURE_DB = path.join(__dirname, '..', 'test-fixtures', 'synthetic-signal.sqlite');

export default function globalSetup() {
  if (!existsSync(path.join(__dirname, '..', 'build', 'index.html'))) {
    throw new Error('No production build found. Run `npm run build` before `npm run test:e2e`.');
  }
  if (!existsSync(FIXTURE_DB)) {
    execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'make-fixture-db.js'), FIXTURE_DB], { stdio: 'inherit' });
  }
}
