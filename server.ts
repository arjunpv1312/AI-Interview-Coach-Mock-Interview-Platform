import dns from 'node:dns';
import express from 'express';
import path from 'path';
import {
  apiErrorMiddleware,
  apiSecurityMiddleware,
  httpsEnforcementMiddleware,
  registerDiagnosticsRoutes,
  securityHeadersMiddleware,
} from './src/server/securityMiddleware';
import { registerResumeRoutes } from './src/server/routes/resumeRoutes';
import { registerInterviewRoutes } from './src/server/routes/interviewRoutes';
import { registerCoachingRoutes } from './src/server/routes/coachingRoutes';

dns.setDefaultResultOrder('ipv4first');

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(httpsEnforcementMiddleware);
  app.use(securityHeadersMiddleware);

  // Resume uploads allow up to 12 MB JSON envelopes (~8 MB binary base64);
  // all standard JSON API routes are strictly capped at 2 MB (returning 413 if exceeded).
  app.use('/api/parse-resume', express.json({ limit: '12mb' }));
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', apiSecurityMiddleware);

  registerDiagnosticsRoutes(app);
  registerResumeRoutes(app);
  registerInterviewRoutes(app);
  registerCoachingRoutes(app);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(apiErrorMiddleware);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
  server.requestTimeout = 60_000;
}

process.on('unhandledRejection', (reason) => {
  console.warn(
    '[Server] Unhandled promise rejection intercepted:',
    String(reason).slice(0, 200)
  );
});

startServer();
