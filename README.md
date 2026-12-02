# Catan online

Onderzoek en implementatie van een online multiplayer-versie van het bordspel Catan.

## Documentatie

- [Studie: Catan online spelen met meerdere deelnemers](docs/studie-catan-online.md) — regels, kansberekening, bestaande platformen, juridische aandachtspunten, architectuur, datamodel, netwerkprotocol en stappenplan.
- [Uitrollen op Railway](docs/deploy-railway.md) — stap voor stap online zetten.

## Structuur

| Pakket | Inhoud | Status |
|---|---|---|
| [`packages/engine`](packages/engine) | Pure TypeScript-regelengine (basisspel), heuristische bot, random-bot en simulator | Fase 1 ✔ (bot: fase 4) |
| [`packages/protocol`](packages/protocol) | Berichten tussen browser en server, met validatie | Fase 3 ✔ |
| [`apps/web`](apps/web) | Browserversie "Eiland": online spelen en hot seat; huisregels, statistieken, animaties, geluid | Fase 2–3, 5 ✔ |
| [`apps/server`](apps/server) | Spelserver: serveert de web-app, kamers via WebSockets (2–6 spelers); opslag in Postgres, beurttimers, bots | Fase 3–4 ✔ |

## Ontwikkelen

Vereist Node.js 22+.

```bash
npm install
npm run dev          # server (8080) + web-app op http://localhost:5173
npm test
npm run typecheck
npm run build
npm start            # productieserver op http://localhost:8080
```

Online spelen: open de app, kies **Nieuwe kamer maken** en stuur de uitnodigingslink door. In ontwikkeling kun je meerdere spelers nabootsen met verschillende browserprofielen of een privévenster (elke speler bewaart zijn sessie in de browser).
