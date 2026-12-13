# Uitrollen op Railway

Het hele spel draait als **één Railway-service**: een Node-server die de web-app serveert én de spelkamers via WebSockets afhandelt. De repository bevat alles wat Railway nodig heeft:

| Bestand | Doel |
|---|---|
| [`Dockerfile`](../Dockerfile) | Bouwt engine, protocol, server en web-app, en maakt een klein productie-image (Node 22, Alpine). |
| [`railway.json`](../railway.json) | Vertelt Railway de Dockerfile te gebruiken, het startcommando, de healthcheck op `/health` en herstart bij een crash. |
| [`apps/web/railway.json`](../apps/web/railway.json) | Dezelfde configuratie. Railway herkent de repository als monorepo en maakt dan een service `@catan-online/web` die zijn configuratie in `apps/web/` zoekt; dit bestand zorgt dat die service tóch de Dockerfile met de spelserver bouwt. |

Zonder extra instellingen werkt alles; Railway geeft zelf `PORT` door en de server luistert daarop. Voeg wel een **Postgres-database** toe (zie hieronder), anders gaan lopende spellen verloren bij elke nieuwe uitrol.

## Eenmalig instellen

1. Log in op [railway.com](https://railway.com) en maak een **nieuw project** aan via **Deploy from GitHub repo**. Kies `hgrietkerk/Catan-online`. Geef Railway zo nodig toegang tot de repository via de GitHub-koppeling.
2. Kies in de service-instellingen de **branch** waarvan je wilt uitrollen (nu `claude/catan-online-multiplayer-3sapn2`; later bijv. `main`). Elke push naar die branch rolt automatisch een nieuwe versie uit.
3. Railway vindt `railway.json` en bouwt met de Dockerfile. De eerste build duurt een paar minuten.
4. Ga naar **Settings → Networking** en kies **Generate Domain**. Je krijgt een adres als `https://eiland-production.up.railway.app`.
5. Open dat adres, vul je naam in, kies **Nieuwe kamer maken** en stuur de uitnodigingslink naar je medespelers.

Controle: `https://<jouw-domein>/health` geeft iets als `{"ok":true,"uptime":42,"rooms":1,"connections":3}`.

## Postgres toevoegen (aanbevolen)

Met een database overleven kamers en lopende spellen een herstart of nieuwe uitrol: de server slaat na elke zet de spelstatus, de events (voor het logboek) en het actielog op, en zet bij het opstarten alles terug. Spelers verbinden automatisch opnieuw en spelen verder.

1. Klik in het project op **+ New** (of `Ctrl/Cmd + K`) en kies **Database → PostgreSQL**.
2. Open de spelservice → **Variables** → **New Variable**: naam `DATABASE_URL`, waarde `${{Postgres.DATABASE_URL}}` (gebruik de naam van je database-service als die anders heet). Dit is een verwijzing; Railway vult de echte verbindingsgegevens in.
3. Railway rolt de service opnieuw uit. In de deploy-logs staat dan `verbonden met Postgres`, en `/health` toont `"store":"postgres"` en `"databaseConfig":"set"`.

De tabellen (`rooms`, `room_events`, `room_actions`, `app_config`) maakt de server zelf aan.

## Goed om te weten

- **Eén instantie.** Actieve kamers staan in het geheugen van de server (en, met Postgres, ook in de database). Houd het aantal replicas op 1 (de standaard).
- **Een nieuwe uitrol herstart de server.** Spelers zien even "Verbinding verbroken" en de browser verbindt vanzelf opnieuw. Met Postgres gaat het spel daarna gewoon door; zonder database is het spel weg.
- **Slaapstand.** Railway kan inactieve services laten slapen (instelling "Serverless" / app sleeping). Dat mag: de eerste bezoeker wekt de server, en zolang er verbindingen open zijn blijft hij wakker.
- **Eigen domein.** Kan via **Settings → Networking → Custom Domain**. WebSockets werken daar ook zonder extra instellingen.
- **Kosten.** Railway rekent naar gebruik (geheugen/CPU/netwerk). Deze server is klein (enkele tientallen MB geheugen); kijk voor actuele prijzen op de site van Railway.

### Optionele omgevingsvariabelen

| Variabele | Standaard | Doel |
|---|---|---|
| `PORT` | `8080` | Wordt door Railway gezet. |
| `DATABASE_URL` | leeg | Postgres-verbinding; zonder deze variabele staat alles alleen in het geheugen. |
| `ALLOWED_ORIGINS` | leeg | Kommagescheiden lijst van extra websites die mogen verbinden, alleen nodig als je de web-app ergens anders host (bijv. Vercel). |
| `WEB_DIST` | `apps/web/dist` | Andere map met de gebouwde web-app. |
| `STUN_URLS` | Google STUN | Kommagescheiden STUN-servers voor spraak/video (standaard `stun:stun.l.google.com:19302`). |
| `TURN_URLS` | leeg | Kommagescheiden TURN-servers, bijv. `turn:turn.example.com:3478,turns:turn.example.com:5349`. |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | leeg | Inloggegevens voor de TURN-server. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | automatisch | Sleutels voor seintjes (Web Push). Niet nodig: zonder deze variabelen maakt de server ze zelf en bewaart ze in Postgres. |
| `VAPID_SUBJECT` | `https://<RAILWAY_PUBLIC_DOMAIN>` | Contactadres voor de pushdiensten (`https://…` of `mailto:…`). |
| `PUSH_NOTIFICATIONS` | aan | `off` zet seintjes uit. |
| `TELNYX_API_KEY` | leeg | API-sleutel van Telnyx voor sms-seintjes. Zie [Sms-seintjes (Telnyx)](#sms-seintjes-telnyx). |
| `TELNYX_MESSAGING_PROFILE_ID` | leeg | Het messaging profile bij Telnyx waarmee de sms'jes gaan (met de afzender "Eiland"). |
| `SMS_FROM` | `Eiland` | Afzender van de sms (1–11 letters, cijfers of spaties). Het messaging profile moet deze naam toestaan. |
| `SMS_PER_DAY` | `100` | Zoveel sms'jes mag de server per dag sturen, codes meegeteld (begrenst de kosten). |
| `PUBLIC_URL` | `https://<RAILWAY_PUBLIC_DOMAIN>` | Webadres van Eiland voor de link in een sms (alleen nodig met een eigen domein). |
| `ANTHROPIC_API_KEY` | leeg | Laat bots meepraten in de chat (via Claude). Zonder sleutel zwijgen ze. Zie [Pratende bots](#pratende-bots-claude). |
| `BOT_CHAT_MODEL` | `claude-opus-5-5` | Het model dat de bots laat praten. |
| `BOT_CHAT_PER_DAY` | `300` | Zoveel chatberichten mogen alle bots samen per dag sturen (begrenst de kosten). |
| `BOT_CHAT_PER_HOUR` | `30` | Zoveel chatberichten mogen de bots per kamer per uur sturen. |
| `ADMIN_KEY` | leeg | Beheersleutel (minstens 8 tekens). Daarmee zie je op `/?beheer` alle kamers en kun je ze hard stoppen. Zonder sleutel staat beheer uit. Zie [Beheer](#beheer-kamers-hard-stoppen). |
| `LIVE_GAMES_KEY` | leeg | Wachtwoord voor *Nu bezig* (minstens 8 tekens). Dan is dat blok ingeklapt en ziet alleen wie het wachtwoord invult de lopende spellen. Zonder wachtwoord ziet iedereen ze. Zie [Nu bezig afschermen](#nu-bezig-afschermen). |

### Seintjes (pushmeldingen)

Bij spellen *op je gemak* (10 minuten tot 24 uur per beurt) krijgt wie aan de beurt is een melding op telefoon of computer. Dat gaat via Web Push: gratis, zonder telefoonnummers of e-mailadressen, en zonder account bij een externe dienst. De browser van de speler geeft een abonnement bij de pushdienst van zijn maker (Google, Apple of Mozilla); de server stuurt daar een versleuteld bericht naartoe.

- Er hoeft niets ingesteld te worden. De server maakt bij de eerste start een sleutelpaar (VAPID) en bewaart dat in de tabel `app_config`. **Met Postgres** blijven de sleutels (en dus alle abonnementen) geldig na een nieuwe uitrol. **Zonder database** komt er bij elke herstart een nieuw sleutelpaar en moeten spelers seintjes opnieuw aanzetten.
- Liever vaste sleutels buiten de database? Maak ze met `npx web-push generate-vapid-keys` en zet ze in `VAPID_PUBLIC_KEY` en `VAPID_PRIVATE_KEY`. Wissel ze niet zomaar: oude abonnementen werken dan niet meer.
- `/health` toont `"push": true` als seintjes aan staan.
- Seintjes werken alleen via https (Railway-domeinen zijn https). Op iPhone en iPad moet de speler Eiland eerst via Safari → Delen → **Zet op beginscherm** installeren (iOS 16.4 of nieuwer).

### Sms-seintjes (Telnyx)

Naast pushmeldingen kan een speler een sms krijgen als hij of zij in een spel *op je gemak* iets moet doen. Dat is handig voor wie geen pushmeldingen kan krijgen (bijvoorbeeld op een iPhone zonder Eiland op het beginscherm). De sms komt van de afzender **Eiland**; terugsturen kan niet.

**Instellen bij Telnyx** (eenmalig):
1. Je account moet *Level 2* geverifieerd zijn; dat is nodig voor een afzender met een naam in plaats van een nummer.
2. Ga naar **Messaging → Messaging Profiles**. Open het profiel en vul bij de alfanumerieke afzender (*Alphanumeric Sender ID*) **Eiland** in. Sla op.
3. Maak onder **API Keys** een sleutel.

**Instellen bij Railway** (bij de spelservice, onder *Variables*):
- `TELNYX_API_KEY`: de sleutel uit stap 3.
- `TELNYX_MESSAGING_PROFILE_ID`: het ID van het profiel uit stap 2.

Na de herstart staat in de log "sms-seintjes via Telnyx (afzender Eiland, …)" en toont `/health` `"sms": true`. In het seintjespaneel (*Menu → Gesprek*, en in de wachtkamer) staat dan **📱 Seintje per sms**.

**Zo werkt het:**
- Een speler vult een Nederlands mobiel nummer (06…) in en krijgt een sms met een code van 6 cijfers. Pas met de goede code staat de sms aan. Zo kan niemand andermans nummer opgeven. Eén keer bevestigen geldt voor al je spellen in die browser.
- De sms komt **3 minuten** nadat je iets moet doen (je beurt, afleggen bij een 7, de rover, een ruilvoorstel of een vraag, de reacties op je voorstel, of als host: iedereen is er). Heb je ook pushmeldingen aan, dan pas na **20 minuten**. Heb je Eiland in die tijd even open gehad, of is de situatie voorbij, dan komt er geen sms.
- Hooguit één sms per situatie, **nooit tussen 23 en 8 uur** (die schuift door naar 8 uur, als het dan nog nodig is), en niet voor spellen samen online of voor de uitslag.
- Elke sms past in één sms-bericht (160 tekens, zonder emoji). Er staat een link naar het spel in.
- **Kosten.** Je betaalt Telnyx per sms; het tarief voor Nederland zie je in het Telnyx-portaal. `SMS_PER_DAY` (standaard 100, codes meegeteld) en een vaste grens van 20 per nummer per dag begrenzen dat.
- **Privacy.** Het nummer staat alleen op de server (bij de spelersplek, ook in Postgres) en gaat nooit naar andere spelers. Het verdwijnt met de kamer, bij uitzetten, en als je uit het spel stapt. In de log staat alleen een afgeschermd nummer (06 •• •• •• 78).
- Gaat een sms mis (verkeerd nummer, saldo op, afzender niet toegestaan), dan staat de reden in de log (`sms mislukt …`).

### Pratende bots (Claude)

Met een API-sleutel van Anthropic praten de bots mee in de chat: noem een bot bij naam ("Hoi Ada") en hij antwoordt met een kort berichtje, in zijn eigen karakter. Speel je als enige mens tegen bots, dan antwoordt er altijd een. Hoe de bots spelen, verandert niet: dat blijft de spelcomputer.

- Maak een sleutel in de Claude Console (platform.claude.com → **API keys**; dat is een apart account met eigen betaling, los van een Claude-abonnement) en zet hem bij de spelservice in `ANTHROPIC_API_KEY`. Na de herstart staat in de log "bots praten mee in de chat" en toont `/health` `"botChat": true`.
- **Kosten.** Een antwoord kost met het standaardmodel ongeveer 1 à 2 cent (de bot leest de stand, de laatste gebeurtenissen en de laatste 20 chatberichten). Met `BOT_CHAT_PER_DAY` (standaard 300 berichten per dag, dus hooguit een paar euro) en `BOT_CHAT_PER_HOUR` (30 per kamer) begrens je dat; daarboven zwijgen de bots tot de volgende dag (of het volgende uur). Stel in de Console ook een bestedingslimiet in.
- **Wat de bot weet**: wat iedereen op tafel ziet (punten, aantal kaarten, gespeelde ridders, de laatste gebeurtenissen), zijn eigen kaarten (die hij niet precies verklapt) en de chat. Kaarten van anderen en wat er bij een diefstal tussen anderen gestolen werd, ziet hij niet.
- Gaat er iets mis (sleutel ongeldig, limiet bij Anthropic, storing), dan zegt de bot niets en staat de reden in de log (`bot-chat: …`).

### Beheer: kamers hard stoppen

Voor de eigenaar van de server: alle kamers zien (ook wachtkamers en vergeten spellen van vóór de pincodes) en ze voor iedereen stoppen.

1. Bedenk een geheime sleutel van minstens 8 tekens, die niemand raadt (dus geen gewoon woord of je naam; een paar woorden achter elkaar of letters met cijfers gaat prima). Zet hem bij de spelservice → **Variables** → **New Variable**: naam `ADMIN_KEY`, waarde je sleutel. Sla op en rol uit. In de log staat daarna "beheer staat aan (ADMIN_KEY)".
2. Open `https://<jouw-domein>/?beheer`, vul de sleutel in en tik op **Inloggen**. De sleutel blijft op dat apparaat bewaard; op het startscherm staat dan het blok **Beheer**.
3. Per kamer zie je de naam en code, de stand, wanneer er voor het laatst iets gebeurde, wie er online is, of er pincodes zijn en wie er meedoen. **Stoppen** (na een bevestiging) haalt de kamer weg, ook uit de database. Wie verbonden is ziet "De beheerder heeft het spel gestopt.", wie weg is en seintjes aan heeft krijgt dat als melding. Bij de spelers verdwijnt de kamer ook uit *Verder spelen*.
4. **Uitloggen** haalt de sleutel van het apparaat. Een andere sleutel instellen in Railway logt overal uit.

Na 20 foute pogingen gaat beheer even dicht (daarna één poging per 30 seconden), ook voor de goede sleutel. Zonder `ADMIN_KEY`, of met een kortere sleutel, staat beheer uit en antwoordt `/api/beheer/…` met 404.

### Nu bezig afschermen

Op het startscherm staat bij *Nu bezig* een lijst met alle spellen die lopen (naam, spelers, punten), met een knop om mee te kijken. Wil je dat niet iedereen die de site opent dat ziet, zet er dan een wachtwoord op:

1. Bedenk een wachtwoord van minstens 8 tekens. Zet het bij de spelservice → **Variables** → **New Variable**: naam `LIVE_GAMES_KEY`, waarde het wachtwoord. Sla op en rol uit. In de log staat daarna "Nu bezig alleen met wachtwoord (LIVE_GAMES_KEY)".
2. *Nu bezig* is nu voor iedereen ingeklapt, met een slotje. Wie erop tikt en het wachtwoord invult, ziet de lijst. Het wachtwoord blijft op dat apparaat bewaard tot je op **Op slot** tikt.
3. Een ander wachtwoord instellen in Railway doet *Nu bezig* overal weer op slot; wie het nieuwe wachtwoord heeft, vult het opnieuw in.

Ook de server zelf geeft de lijst (`/api/spellen`) alleen met het wachtwoord, dus om het blok heen werken kan niet. Meekijken met de link van een spel en *Verder spelen* met je eigen spellen werken gewoon. Na 20 foute pogingen gaat het even dicht (daarna één poging per 30 seconden), ook voor het goede wachtwoord; dat staat los van beheer. Is het wachtwoord korter dan 8 tekens, dan staat *Nu bezig* voor iedereen uit (nooit per ongeluk open). Haal je `LIVE_GAMES_KEY` weg, dan ziet iedereen de lijst weer.

### Spraak en video: wanneer heb je een TURN-server nodig?

Spraak en video gaan rechtstreeks tussen de browsers (WebRTC); de spelserver geeft alleen de "signalering" door. Thuis en op de meeste mobiele netwerken werkt dat met alleen STUN. Achter strenge netwerken (bedrijven, scholen, sommige openbare wifi) lukt een directe verbinding niet; dan blijft het gesprek op "verbinden…" of "geen verbinding" staan. Een TURN-server geeft het verkeer dan door.

- Railway is daar niet geschikt voor (TURN heeft UDP-poorten nodig). Gebruik een dienst met TURN-servers (vaak met een gratis tegoed) of een eigen `coturn` op een VPS.
- Zet de gegevens in `TURN_URLS`, `TURN_USERNAME` en `TURN_CREDENTIAL` bij de spelservice. `/health` toont `"turn": true` als er een TURN-server is ingesteld.
- Let op: deze gegevens gaan naar elke browser die de kamer opent (zo werkt TURN). Gebruik dus gegevens die je kunt vervangen, met een limiet op verbruik.

## Lokaal hetzelfde draaien

Zonder Docker:

```bash
npm ci
npm run build
npm start            # http://localhost:8080
```

Met Docker (identiek aan Railway):

```bash
docker build -t eiland .
docker run --rm -p 8080:8080 eiland
# Bij een rate limit van Docker Hub:
docker build --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-alpine -t eiland .
```

## Problemen oplossen

| Symptoom | Oorzaak / oplossing |
|---|---|
| Build faalt bij `npm ci` | Controleer of `package-lock.json` is meegecommit en overeenkomt met de `package.json`-bestanden (`npm install` lokaal en opnieuw committen). |
| "Application failed to respond" (502), service heet `@catan-online/web`, draait op een andere Node-versie dan 22 | Railway heeft de monorepo automatisch opgesplitst en negeert dan de `railway.json` in de root. `apps/web/railway.json` vangt dit op. Werkt het nog niet: zet bij de service onder **Settings** de **Railway Config File** op `/railway.json`, maak **Build Command**, **Start Command** en **Watch Paths** leeg, en rol opnieuw uit. |
| Healthcheck faalt | Bekijk de deploy-logs; de server meldt `Eiland-server luistert op …`. Controleer dat er geen eigen `PORT` met een vaste waarde is ingesteld. |
| Pagina laadt, maar "Verbinden met de server…" blijft staan | Een proxy of extensie blokkeert WebSockets, of je gebruikt een ander domein: zet dat domein in `ALLOWED_ORIGINS`. |
| `/health` toont `"databaseConfig":"empty"`, of de log meldt "DATABASE_URL is ingesteld maar LEEG" | De verwijzing `${{…}}` wordt niet opgelost, meestal omdat de naam niet precies gelijk is aan de naam van de Postgres-service. Verwijder de variabele en maak hem opnieuw aan via **New Variable → Add Reference** (kies de database en `DATABASE_URL`), en rol opnieuw uit. |
| `/health` toont `"databaseConfig":"missing"` | De variabele staat niet op deze service of is niet uitgerold: sla hem op (✓) en klik op **Deploy** bij de klaargezette wijzigingen. |
| "Kamer bestaat niet (meer)" na een uitrol | Er is geen database gekoppeld (`/health` toont `"store":"memory"`). Voeg Postgres toe zoals hierboven. |
| Seintjes komen niet aan | Controleer `/health` (`"push": true`), of de speler seintjes in de browser heeft toegestaan (slotje in de adresbalk) en, op iPhone, Eiland vanaf het beginscherm opent. Er komt geen seintje als de speler Eiland open heeft; dan ziet hij of zij de beurt al. Na een herstart zonder Postgres moeten seintjes opnieuw aangezet worden. |
| `/health` geeft 503 met `"ok":false` | De database is niet bereikbaar. Controleer `DATABASE_URL` en of de Postgres-service draait. |
| Healthcheck faalt direct na het toevoegen van Postgres | De server probeert de database 10 keer (oplopend wachten); bekijk de deploy-logs op `Postgres nog niet bereikbaar`. |
