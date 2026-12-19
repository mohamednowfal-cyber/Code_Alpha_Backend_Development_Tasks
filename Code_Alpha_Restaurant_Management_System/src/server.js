import { createApp } from './app.js';
import { openDatabase } from './db.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const db = openDatabase();
const app = createApp(db, process.env.ADMIN_TOKEN);
const server = app.listen(port, host, (error) => {
  if (error) {
    console.error(`Could not listen on ${host}:${port}. ${error.message}`);
    db.close();
    process.exitCode = 1;
    return;
  }
  console.log(`Restaurant Management System is listening at http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => {
    if (db.isOpen) db.close();
  }));
}
