import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { openDatabase } from './db.js';

let app;
let database;
let address;
const server = createServer((req, res) => {
  if (app) return app(req, res);
  res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end('Gather is starting. Try again in a moment.');
});

async function close() {
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await database?.close();
}

function reportShutdownError(error) {
  console.error('Shutdown failed:', error.message);
  process.exitCode = 1;
}

try {
  if (existsSync('.env')) process.loadEnvFile();
  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? 3000);
  const baseUrl = `http://${host.includes(':') ? `[${host}]` : host}`;
  address = `${baseUrl}:${port}`;
  await once(server.listen(port, host), 'listening');
  database = await openDatabase();
  app = createApp(database.pool);
  console.log(`Gather is running at ${baseUrl}:${server.address().port}`);

  function shutdown() {
    close().catch(reportShutdownError);
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  if (error.code === 'EADDRINUSE') {
    console.error(`The web port is already in use. If Gather is running, open ${address}.`);
  } else {
    console.error('Unable to start Gather:', error);
  }
  await close().catch(reportShutdownError);
  process.exitCode = 1;
}
