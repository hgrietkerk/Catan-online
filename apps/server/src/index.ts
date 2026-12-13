import { fileURLToPath } from 'node:url';
import { ADMIN_KEY_MIN_LENGTH, type IceServerConfig } from '@catan-online/protocol';
import { createApp } from './app.js';
import { BOT_CHAT_MODEL, claudeChatter } from './botchat.js';
import { createPushNotifier } from './push.js';
import { smsSecretFrom, telnyxSender, validSender } from './sms.js';
import { MemoryStore, PostgresStore, type RoomStore } from './store.js';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';
const webDist = process.env.WEB_DIST ?? fileURLToPath(new URL('../../web/dist', import.meta.url));
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
const log = (message: string) => console.log(`[eiland] ${message}`);
const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

/**
 * Spraak en video: STUN laat browsers hun eigen adres ontdekken (standaard de
 * gratis servers van Google). Een TURN-server (TURN_URLS, TURN_USERNAME,
 * TURN_CREDENTIAL) geeft verkeer door voor spelers achter strenge netwerken.
 */
const stunUrls = list(process.env.STUN_URLS ?? 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302');
const turnUrls = list(process.env.TURN_URLS);
const iceServers: IceServerConfig[] = [
  ...(stunUrls.length > 0 ? [{ urls: stunUrls }] : []),
  ...(turnUrls.length > 0
    ? [{ urls: turnUrls, username: process.env.TURN_USERNAME ?? '', credential: process.env.TURN_CREDENTIAL ?? '' }]
    : []),
];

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

/**
 * Pratende bots: met `ANTHROPIC_API_KEY` antwoorden bots in de chat (via Claude). `BOT_CHAT_MODEL` kiest het
 * model; `BOT_CHAT_PER_DAY` en `BOT_CHAT_PER_HOUR` begrenzen het aantal berichten (alle kamers per dag, per kamer per uur).
 */
const positive = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};
const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
const botChatModel = process.env.BOT_CHAT_MODEL?.trim() || BOT_CHAT_MODEL;
const botChat = anthropicKey ? claudeChatter({ apiKey: anthropicKey, model: botChatModel, log }) : null;
const botChatPerDay = positive(process.env.BOT_CHAT_PER_DAY, 300);
const botChatPerHour = positive(process.env.BOT_CHAT_PER_HOUR, 30);
log(
  botChat
    ? `bots praten mee in de chat (${botChatModel}, hooguit ${botChatPerDay} berichten per dag)`
    : 'geen ANTHROPIC_API_KEY: bots zwijgen in de chat',
);

/** Beheer: met `ADMIN_KEY` (minstens 8 tekens) zie je op `/?beheer` alle kamers en kun je ze hard stoppen. */
const adminKey = process.env.ADMIN_KEY?.trim() || null;
log(
  !adminKey
    ? 'geen ADMIN_KEY: beheer staat uit'
    : adminKey.length < ADMIN_KEY_MIN_LENGTH
      ? `ADMIN_KEY is korter dan ${ADMIN_KEY_MIN_LENGTH} tekens: beheer staat uit`
      : 'beheer staat aan (ADMIN_KEY)',
);

/** Nu bezig: met `LIVE_GAMES_KEY` (minstens 8 tekens) ziet alleen wie het wachtwoord heeft de lopende spellen. */
const liveGamesKey = process.env.LIVE_GAMES_KEY?.trim() || null;
log(
  !liveGamesKey
    ? 'geen LIVE_GAMES_KEY: Nu bezig is voor iedereen te zien'
    : liveGamesKey.length < ADMIN_KEY_MIN_LENGTH
      ? `LIVE_GAMES_KEY is korter dan ${ADMIN_KEY_MIN_LENGTH} tekens: Nu bezig staat voor iedereen uit`
      : 'Nu bezig alleen met wachtwoord (LIVE_GAMES_KEY)',
);

/**
 * Sms-seintjes via Telnyx: met `TELNYX_API_KEY` en `TELNYX_MESSAGING_PROFILE_ID` kunnen spelers een mobiel nummer
 * opgeven. `SMS_FROM` is de afzender (standaard "Eiland"; het messaging profile moet die naam toestaan),
 * `SMS_PER_DAY` begrenst het aantal sms'jes per dag (alle kamers samen). `PUBLIC_URL` (of het Railway-domein)
 * geeft de link in de sms.
 */
const telnyxKey = process.env.TELNYX_API_KEY?.trim() || null;
const telnyxProfile = process.env.TELNYX_MESSAGING_PROFILE_ID?.trim() || null;
const smsFrom = process.env.SMS_FROM?.trim() || 'Eiland';
const smsPerDay = positive(process.env.SMS_PER_DAY, 100);
const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
const publicUrl = process.env.PUBLIC_URL?.trim().replace(/\/+$/, '') || (railwayDomain ? `https://${railwayDomain}` : null);
const sms =
  telnyxKey && telnyxProfile && validSender(smsFrom)
    ? telnyxSender({ apiKey: telnyxKey, profileId: telnyxProfile, from: smsFrom, log })
    : null;
log(
  sms
    ? `sms-seintjes via Telnyx (afzender ${smsFrom}, hooguit ${smsPerDay} per dag${publicUrl ? '' : ', zonder link: zet PUBLIC_URL'})`
    : !telnyxKey || !telnyxProfile
      ? 'geen TELNYX_API_KEY en TELNYX_MESSAGING_PROFILE_ID: geen sms-seintjes'
      : `SMS_FROM "${smsFrom}" kan niet (1-11 letters, cijfers of spaties): geen sms-seintjes`,
);

const store = await openStore();
const push = await createPushNotifier(store, process.env, log);
const app = createApp({
  webDist,
  allowedOrigins,
  rooms: {
    store,
    log,
    iceServers,
    notify: push?.notify ?? null,
    pushKey: push?.publicKey ?? null,
    botChat,
    botChatPerDay,
    botChatPerHour,
    sms,
    ...(telnyxKey ? { smsSecret: smsSecretFrom(telnyxKey) } : {}),
    smsPerDay,
    publicUrl,
  },
  adminKey,
  liveGamesKey,
  health: { databaseConfig, turn: turnUrls.length > 0, push: push !== null, botChat: botChat !== null, sms: sms !== null },
});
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
