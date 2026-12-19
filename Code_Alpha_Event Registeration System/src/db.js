import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Pool } from 'pg';

export async function transaction(pool, run) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function localPassword(dataDirectory) {
  const file = join(dataDirectory, 'postgres-password');
  const password = randomBytes(24).toString('base64url');
  try {
    await writeFile(file, password, { flag: 'wx', mode: 0o600 });
    return password;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return readFile(file, 'utf8');
  }
}

export async function openDatabase({
  connectionString = process.env.DATABASE_URL,
  dataDirectory = resolve('.data'),
  port = Number(process.env.LOCAL_DB_PORT ?? 54329),
  seed = process.env.SEED_DEMO_EVENTS === 'true' ||
    (process.env.SEED_DEMO_EVENTS !== 'false' && process.env.NODE_ENV !== 'production'),
} = {}) {
  let local;
  let pool;
  let localStarted = false;

  async function close() {
    try {
      await pool?.end();
    } finally {
      if (localStarted) await local.stop();
    }
  }

  try {
    if (connectionString) {
      pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
    } else {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('DATABASE_URL is required in production.');
      }

      let EmbeddedPostgres;
      try {
        ({ default: EmbeddedPostgres } = await import('embedded-postgres'));
      } catch (error) {
        throw new Error('Local PostgreSQL is unavailable. Install optional dependencies or set DATABASE_URL.', { cause: error });
      }
      await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
      const databaseDir = join(dataDirectory, 'postgres');
      const password = await localPassword(dataDirectory);
      let lastLog = '';
      local = new EmbeddedPostgres({
        databaseDir, port, password, user: 'postgres', persistent: true,
        initdbFlags: ['--locale=C', '--encoding=UTF8', '--auth=scram-sha-256'],
        postgresFlags: ['-h', '127.0.0.1'],
        onLog: (message) => { lastLog = message.trim(); },
        onError: (message) => console.error(message),
      });
      const initialized = await readFile(join(databaseDir, 'PG_VERSION'), 'utf8')
        .then(() => true, (error) => {
          if (error.code === 'ENOENT') return false;
          throw error;
        });
      if (!initialized) await local.initialise();
      try {
        await local.start();
      } catch (error) {
        throw new Error(`Local PostgreSQL could not start on port ${port}. ${lastLog}`, { cause: error });
      }
      localStarted = true;
      pool = new Pool({
        host: '127.0.0.1', port, user: 'postgres', password,
        database: 'postgres', connectionTimeoutMillis: 5000,
      });
    }

    pool.on('error', (error) => console.error('Idle PostgreSQL connection failed:', error.message));
    await transaction(pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(513202601)');
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version integer PRIMARY KEY
        )
      `);
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version = 1');
      if (applied.rowCount === 0) {
        await client.query(await readFile(new URL('../db/001_initial.sql', import.meta.url), 'utf8'));
        await client.query('INSERT INTO schema_migrations (version) VALUES (1)');
      }
      if (seed) {
        await client.query(await readFile(new URL('../db/demo-events.sql', import.meta.url), 'utf8'));
      }
    });
    return { pool, close };
  } catch (error) {
    await close().catch((closeError) => console.error('PostgreSQL shutdown failed:', closeError.message));
    throw error;
  }
}
