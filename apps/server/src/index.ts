import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { MemoryStore, PostgresStore, type RoomStore } from './store.js';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';
const webDist = process.env.WEB_DIST ?? fileURLToPath(new URL('../../web/dist', import.meta.url));
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
const log = (message: string) => console.log(`[eiland] ${message}`);

/**
 * Is er een database ingesteld? "empty" betekent: de variabele bestaat, maar is
 * leeg. Bij Railway gebeurt dat als een verwijzing zoals `${{Postgres.DATABASE_URL}}`
 * niet opgelost kan worden (bijv. een andere servicenaam).
 */
type DatabaseConfig = 'missing' | 'empty' | 'set';
const rawUrl = process.env.DATABASE_URL;
const databaseConfig: DatabaseConfig = rawUrl === undefined ? 'missing' : rawUrl.trim() === '' ? 'empty' : 'set';

/** Met `DATABASE_URL` (bijv. Railway Postgres) overleven spellen een herstart; anders alles in het geheugen. */
async function openStore(): Promise<RoomStore> {
  const url = rawUrl?.trim();
  if (databaseConfig === 'missing') {
    log('geen DATABASE_URL: kamers staan alleen in het geheugen');
    return new MemoryStore();
  }
  if (databaseConfig === 'empty' || !url) {
    log(
      'DATABASE_URL is ingesteld maar LEEG: de verwijzing naar de database wordt niet opgelost. ' +
        'Controleer bij Railway of de naam in ${{…}} precies gelijk is aan de naam van de Postgres-service ' +
        '(of maak de variabele opnieuw aan via "Add Reference"). Kamers staan nu alleen in het geheugen.',
    );
    return new MemoryStore();
  }
  const store = new PostgresStore(url, log);
  for (let attempt = 1; ; attempt++) {
    try {
      await store.init();
      log('verbonden met Postgres');
      return store;
    } catch (err) {
      if (attempt >= 10) throw err;
      log(`Postgres nog niet bereikbaar (${(err as Error).message}); opnieuw proberen…`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

const store = await openStore();
const app = createApp({ webDist, allowedOrigins, rooms: { store, log }, health: { databaseConfig } });
const restored = app.manager.restore(await store.load());
if (restored > 0) log(`${restored} kamer(s) hersteld uit de opslag`);

app.server.listen(port, host, () => {
  log(`server luistert op http://${host}:${port} (web-app: ${webDist}, opslag: ${store.kind})`);
});

// Railway stuurt SIGTERM bij een nieuwe uitrol: verbindingen sluiten (clients verbinden
// automatisch opnieuw) en wachten tot alles in de database staat.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    log(`${signal} ontvangen, server stopt…`);
    setTimeout(() => process.exit(0), 8000).unref();
    void app
      .close()
      .then(() => store.close())
      .then(() => process.exit(0));
  });
}
