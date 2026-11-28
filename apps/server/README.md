# @catan-online/server

Autoritatieve spelserver (fase 3 uit de [studie](../../docs/studie-catan-online.md#18-stappenplan)). Eén Node-proces dat:

1. de gebouwde web-app serveert (`apps/web/dist`), met beveiligingsheaders en lange caching voor `/assets/*`;
2. spelkamers afhandelt via WebSockets op `/ws` (protocol: [`@catan-online/protocol`](../../packages/protocol));
3. `/health` aanbiedt voor de healthcheck van Railway.

Uitrollen: zie [docs/deploy-railway.md](../../docs/deploy-railway.md).

## Hoe het werkt

- **Kamers** hebben een code van 5 tekens zonder verwarrende letters (`K7M2P`). De maker is host; 2–4 spelers; de host start. Bij de start worden de beurtvolgorde en een geheime seed willekeurig gekozen (`node:crypto`).
- **Elke actie** gaat door `applyAction` van de engine. De server stuurt daarna iedere ontvanger zijn eigen `viewFor`-weergave, zijn eigen `legalActions` en de gefilterde events (`eventsFor`). Handen, ontwikkelingskaarten, de kaartenstapel en de RNG verlaten de server nooit.
- **Sessies**: bij binnenkomst krijg je een willekeurig token (192 bits). Na herladen of een weggevallen verbinding hervat de browser automatisch met `resume`. Opent iemand dezelfde plek in een tweede venster, dan wordt het eerste gesloten.
- **Toeschouwers**: wie met de link binnenkomt nadat het spel begonnen is, kijkt mee zonder handen te zien.
- **Chat** per kamer (laatste 100 berichten worden bewaard voor wie later binnenkomt).
- **Opruimen**: lobbyspelers die 2 minuten weg zijn verliezen hun plek; kamers zonder verbonden spelers verdwijnen na 30 minuten (lobby/afgelopen) of 6 uur (lopend spel).
- **Bescherming**: maximale berichtgrootte 8 KB, rate limiting per verbinding (token bucket), `Origin`-controle tegen verbindingen vanaf andere websites, hartslag (ping) om dode verbindingen op te ruimen.

## Structuur

| Bestand | Inhoud |
|---|---|
| `src/index.ts` | Opstarten, omgevingsvariabelen, netjes afsluiten bij `SIGTERM` |
| `src/app.ts` | HTTP-server, `/health`, beveiligingsheaders |
| `src/rooms.ts` | `RoomManager`: kamers, sessies, acties, chat — los van `ws`, dus zonder netwerk te testen |
| `src/sockets.ts` | WebSocket-koppeling, rate limiting, `Origin`-controle, hartslag |
| `src/static.ts` | Statische bestanden en SPA-fallback |

## Ontwikkelen

```bash
npm run dev          # vanuit de root: server (8080) + Vite (5173) met proxy voor /ws
npm test -w @catan-online/server
```

De tests omvatten volledige botspellen via de server (met controle dat gestolen kaarten en gekochte ontwikkelingskaarten alleen bij de juiste spelers aankomen) en een integratietest met echte HTTP- en WebSocket-verbindingen.
