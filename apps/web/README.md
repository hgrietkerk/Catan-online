# @catan-online/web — "Eiland" (hot seat)

Browserversie waarin 3 of 4 spelers om de beurt aan één scherm spelen. Fase 2 uit de [studie](../../docs/studie-catan-online.md#18-stappenplan): de UI valideren zonder netwerk. Alle spelregels komen uit [`@catan-online/engine`](../../packages/engine); de app voegt geen eigen regels toe.

> Werktitel en vormgeving zijn eigen werk (eigen naam, kleuren en tekeningen), zodat het project later zonder merk- of auteursrechtproblemen openbaar kan.

## Starten

```bash
npm install          # in de root van de repository
npm run dev          # http://localhost:5173
```

`npm run build` (typecheck + productiebuild naar `dist/`) en `npm test` werken vanuit de root of deze map.

## Wat er in zit

- **SVG-bord** met terreinen, nummerfiches met kansstipjes (6 en 8 in rood), havens, rover, wegen, dorpen en steden. Legale plekken lichten op en zijn klikbaar (berekend met `legalActions`).
- **Actiepaneel per fase:** opbouw, dobbelen, afleggen bij een 7 (per speler), rover verplaatsen en stelen, bouwen, ontwikkelingskaarten kopen en spelen (ridder, stratenbouw, monopolie, uitvinding), bankhandel met je beste ratio en spelershandel (aanbod → accepteren/weigeren per speler → bevestigen).
- **Handen afschermen:** na de opbouw wordt het paneel afgedekt tot de volgende speler bevestigt dat hij/zij het apparaat heeft.
- Spelersoverzicht (zichtbare punten, kaarten, ridders, langste route/riddermacht), bankvoorraad, **dobbelstatistiek** (gegooid vs. verwacht) en een Nederlandstalig **logboek**.
- **Automatisch opslaan** in de browser (`localStorage`); bij herladen kun je doorgaan.
- Responsive (telefoon tot desktop) en lichte/donkere modus.
- Optionele **seed** (onder "Geavanceerd") om een bord en worpen te herhalen.

## Structuur

| Bestand | Inhoud |
|---|---|
| `src/game/useHotseatGame.ts` | Spelstatus, `dispatch` via `applyAction`, logboek, opslaan |
| `src/game/labels.ts` | Nederlandse namen en logboekteksten |
| `src/components/Board.tsx` | SVG-bord |
| `src/components/ActionPanel.tsx` | Acties per fase, handel, afleggen |
| `src/components/Panels.tsx` | Hand, spelers, bank, logboek |
| `src/components/DiceStats.tsx` | Staafdiagram van de worpen |
