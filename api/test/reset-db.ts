import { execSync } from 'child_process';
import { join } from 'path';
/** Each test file starts from a freshly migrated and seeded test database. */
export function resetDb() {
  execSync('bash ' + join(__dirname, 'setup-db.sh'), { stdio: 'inherit', env: { ...process.env, TEST_DATABASE_URL: process.env.DATABASE_URL } });
}
