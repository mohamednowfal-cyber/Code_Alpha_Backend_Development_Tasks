import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { createAuth } from './auth.js';
import { createEvents } from './events.js';
import { apiError, requireSameOriginWrites } from './http.js';

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp(pool, { production = process.env.NODE_ENV === 'production' } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({
    strictTransportSecurity: production,
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'"],
        upgradeInsecureRequests: production ? [] : null,
      },
    },
  }));

  const auth = createAuth(pool, production);
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', requireSameOriginWrites, express.json({ limit: '16kb' }));
  app.get('/api/health', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  });
  app.use('/api/auth', auth.router);
  app.use('/api', createEvents(pool, auth.requireUser));
  app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
  app.use(express.static(publicDirectory));
  app.use(apiError);
  return app;
}
