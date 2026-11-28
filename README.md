# Catan online

Onderzoek en implementatie van een online multiplayer-versie van het bordspel Catan.

## Documentatie

- [Studie: Catan online spelen met meerdere deelnemers](docs/studie-catan-online.md) — regels, kansberekening, bestaande platformen, juridische aandachtspunten, architectuur, datamodel, netwerkprotocol en stappenplan.

## Structuur

| Pakket | Inhoud | Status |
|---|---|---|
| [`packages/engine`](packages/engine) | Pure TypeScript-regelengine (basisspel), random-bot en simulator | Fase 1 ✔ |
| [`apps/web`](apps/web) | Browserversie "Eiland": hot seat aan één scherm (daarna online) | Fase 2 ✔ |
| `apps/server` | WebSocket-server met rooms | Fase 3 |

## Ontwikkelen

Vereist Node.js 22+.

```bash
npm install
npm run dev          # hot-seat-spel op http://localhost:5173
npm test
npm run typecheck
npm run build
```
