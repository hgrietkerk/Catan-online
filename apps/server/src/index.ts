import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';
const webDist = process.env.WEB_DIST ?? fileURLToPath(new URL('../../web/dist', import.meta.url));
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const app = createApp({ webDist, allowedOrigins });

app.server.listen(port, host, () => {
  console.log(`Eiland-server luistert op http://${host}:${port} (web-app: ${webDist})`);
});

// Railway stuurt SIGTERM bij een nieuwe uitrol: netjes afsluiten zodat clients opnieuw verbinden.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    console.log(`${signal} ontvangen, server stopt…`);
    void app.close().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
