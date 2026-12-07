# @catan-online/protocol

Berichten tussen browser en server, gedeeld door [`apps/server`](../../apps/server) en [`apps/web`](../../apps/web). Alles is JSON over één WebSocket op `/ws`.

| Richting | Berichten |
|---|---|
| client → server | `create`, `join`, `resume`, `leave`, `start`, `action`, `chat`, `review` (terugblik na afloop), `banner` / `bannerDown` (spandoek achter het vliegtuigje) |
| server → client | `welcome` (code + sessietoken; `botChat`: bots praten mee in de chat), `room` (lobby/spelers; `banners`: spandoeken die nu rondvliegen), `game` (gefilterde `PlayerView` + legale acties), `events` (gefilterd; `replay` na hervatten), `rejected` (regelfout bij een actie), `chat`, `review` (je eigen `PlayerReview` of `null`, plus `luck` van iedereen), `error` |

`parseClientMessage` controleert de vorm van binnenkomende berichten (grootte, types, kamercode, token, naam- en chatlengte). De spelregels en alle actieparameters worden door de engine gecontroleerd.
