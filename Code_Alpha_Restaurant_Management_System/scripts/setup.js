import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const content = `ADMIN_TOKEN=${randomBytes(24).toString('hex')}
HOST=127.0.0.1
PORT=3000
DATABASE_PATH=data/restaurant.sqlite
`;

try {
  writeFileSync('.env', content, { flag: 'wx', mode: 0o600 });
  console.log('Created .env. Use its ADMIN_TOKEN to sign in to the dashboard.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('.env already exists. Use its ADMIN_TOKEN to sign in to the dashboard.');
}
