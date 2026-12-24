import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { costText, GUIDE_TOPICS, GuideButton, GuideDialog, modeNote } from '../src/components/Guide';
import { COSTS } from '@catan-online/engine';

const noop = () => {};
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");

describe('uitleg', () => {
  it('heeft vier onderwerpen in tabbladen', () => {
    expect(GUIDE_TOPICS.map((t) => t.label)).toEqual(['Spelregels', 'Online spelen', 'Op je gemak', 'Weg of stoppen']);
    const html = renderToStaticMarkup(<GuideDialog onClose={noop} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Zo werkt Eiland');
    expect(html.match(/role="tab"/g)).toHaveLength(4);
    expect(html).toContain('aria-label="Uitleg sluiten"');
  });

  it('spelregels: bouwkosten uit de engine en de huisregels van dit spel', () => {
    expect(costText(COSTS.road)).toBe('🌲 1 hout + 🧱 1 baksteen');
    expect(costText(COSTS.city)).toBe('🌾 2 graan + ⛰️ 3 erts');
    const standard = text(renderToStaticMarkup(<GuideDialog topic="rules" onClose={noop} />));
    expect(standard).toContain('Wie als eerste 10 punten heeft, wint.');
    expect(standard).toContain('Wie meer dan 7 kaarten heeft, legt de helft af');
    expect(standard).not.toContain('Vriendelijke rover');
    expect(standard).toContain('Eerlijk gegooid.');
    expect(standard).toContain('valt niets af te leiden over de volgende worp');
    const house = text(renderToStaticMarkup(<GuideDialog topic="rules" context={{ victoryPoints: 12, discardLimit: 9 }} onClose={noop} />));
    expect(house).toContain('Wie als eerste 12 punten heeft, wint.');
    expect(house).toContain('Wie meer dan 9 kaarten heeft');
    expect(house).not.toContain('Vriendelijke rover');
    expect(house).not.toContain('vriendelijke rover');
  });

  it('spelregels: wat de icoontjes bij de spelers betekenen', () => {
    const rules = text(renderToStaticMarkup(<GuideDialog topic="rules" onClose={noop} />));
    expect(rules).toContain('Bij de spelers');
    expect(rules).toContain('🂠 3Grondstofkaarten in de hand');
    expect(rules).toContain('🃏 0Ontwikkelingskaarten die nog niet gespeeld zijn');
    expect(rules).toContain('⚔️ 0Gespeelde ridders. Vanaf 3 kan iemand de grootste riddermacht krijgen.');
    expect(rules).toContain('🛤️ 2De langste aaneengesloten route, in wegen. Vanaf 5 telt die mee');
    expect(rules).toContain('offlineHeeft Eiland nu niet open.');
    expect(rules).toContain('🔈Dempen: de chat, reacties en spraak van deze speler');
  });

  it('spelregels: training en de terugblik na afloop', () => {
    const rules = text(renderToStaticMarkup(<GuideDialog topic="rules" onClose={noop} />));
    expect(rules).toContain('Leren met de ultra-bot (training)');
    expect(rules).toContain('Terugblik: pech of eigen keuzes?');
    expect(rules).toContain('ook zonder training');
    expect(rules).toContain('Online zie je alleen je eigen terugblik');
  });

  it('spelregels: hoe bots ruilen en de rover zetten', () => {
    const rules = text(renderToStaticMarkup(<GuideDialog topic="rules" onClose={noop} />));
    expect(rules).toContain('dan staat er bij hun antwoord Nee: je staat bijna te winnen');
    expect(rules).toContain('Krijg je een tegenbod, dan kies je Akkoord of Nee. Bij Nee blijft je eigen voorstel staan');
    expect(rules).toContain('wie bijna wint krijgt hem altijd als dat kan');
    expect(rules).toContain('Ze stelen van wie de meeste punten heeft; staan de spelers aan die tegel gelijk, dan kiezen ze willekeurig.');
    expect(rules).toContain('Online wordt de volgorde bij de start geloot; die staat bovenaan in het logboek.');
    expect(rules).toContain('Bots weten niet wie een mens is, en van jouw kaarten zien ze alleen hoeveel het er zijn');
  });

  it('spelregels: de tijd per beurt, met de tijd van dit spel', () => {
    const live = text(renderToStaticMarkup(<GuideDialog topic="rules" context={{ turnSeconds: 120 }} onClose={noop} />));
    expect(live).toContain('In dit spel heb je 2 minuten per beurt.');
    expect(live).toContain('De tijd geldt voor je hele beurt');
    expect(live).toContain('Wacht je op anderen, dan staat jouw klok stil.');
    expect(live).toContain('Zij krijgen daarvoor elk 2 minuten.');
    expect(live).toContain('Wie niet op tijd op een ruilvoorstel antwoordt, zegt nee.');
    expect(live).toContain('heeft elke bouwer hooguit 30 seconden');
    expect(live).toContain('samen hooguit 2 minuten stil');
    expect(live).toContain('Dan maakt een bot je beurt af');
    expect(live).toContain('twee beurten achter elkaar');
    const async = text(renderToStaticMarkup(<GuideDialog topic="rules" context={{ turnSeconds: 86400 }} onClose={noop} />));
    expect(async).toContain('In dit spel heb je 24 uur per beurt.');
    expect(async).not.toContain('elke bouwer');
    const none = text(renderToStaticMarkup(<GuideDialog topic="rules" context={{ turnSeconds: null }} onClose={noop} />));
    expect(none).toContain('In dit spel is er geen tijdslimiet');
    expect(none).not.toContain('Tijd om?');
    const table = text(renderToStaticMarkup(<GuideDialog topic="rules" onClose={noop} />));
    expect(table).toContain('Aan één scherm is er geen klok.');
    expect(table).toContain('Zij krijgen daarvoor elk net zoveel tijd als een beurt.');
    expect(table).toContain('hooguit één beurttijd stil');
  });

  it('op je gemak: wat er anders is en waar je op let', () => {
    const html = text(renderToStaticMarkup(<GuideDialog topic="async" context={{ turnSeconds: 86400 }} onClose={noop} />));
    expect(html).toContain('Dit spel: 24 uur per beurt, dus je speelt op je gemak.');
    expect(html).toContain('Wat is er anders?');
    expect(html).toContain('Zet seintjes aan.');
    expect(html).toContain('afleggen bij een 7, de rover na het afleggen');
    expect(html).toContain('niet in beeld');
    expect(html).toContain('Zet op beginscherm');
    expect(html).toContain('De tijd geldt voor je hele beurt.');
    expect(html).toContain('jouw klok staat stil tot ze antwoorden');
    expect(html).toContain('Vergeet Beurt beëindigen niet.');
    expect(html).toContain('dan krijg je een seintje bij elke reactie');
    expect(html).toContain('Seintje aan … via WhatsApp');
  });

  it('online spelen en weggaan of stoppen', () => {
    const online = text(renderToStaticMarkup(<GuideDialog topic="online" context={{ turnSeconds: 120 }} onClose={noop} />));
    expect(online).toContain('Dit spel: 2 minuten per beurt, dus jullie spelen samen online.');
    expect(online).toContain('Vanaf 10 minuten: jullie spelen op je gemak');
    expect(online).toContain('Ben je 30 seconden de verbinding kwijt');
    expect(online).toContain('Wacht je op anderen, dan staat jouw klok stil');
    expect(online).toContain('Laat je twee beurten achter elkaar de tijd verlopen');
    // Leven op zee: wat er gebeurt (altijd aan, behalve met minder beweging); geen Sfeer of Zeeleven in het menu.
    expect(online).toContain('Ook op zee gebeurt af en toe iets: een vliegtuigje met een spandoek');
    expect(online).toContain('Komt het vliegtuigje over, dan hoor je zijn motor aanzwellen en weer wegsterven');
    expect(online).toContain('springende dolfijnen en flessenpost');
    expect(online).toContain('met minder beweging blijft het weg');
    expect(online).not.toContain('Menu → Zeeleven');
    expect(online).not.toContain('Menu → Sfeer');
    expect(online).toContain('Zelf iets op het spandoek? Tik op ✈️ in de kopbalk');
    expect(online).toContain('1, 2, 4 of 8 uur');
    expect(online).toContain('Het bericht staat ook in de chat.');
    // Oogst: de teller gaat omhoog als de kaart landt.
    expect(online).toContain('de teller in je hand (of bij de stoel) gaat omhoog als de kaart landt');
    // Het bouwfilmpje: wanneer, overslaan, uitzetten en minder beweging.
    expect(online).toContain('dan speelt bij iedereen een bouwfilmpje van een paar seconden');
    expect(online).toContain('ook als een bot of een ander bouwt, niet in de opbouwronde');
    expect(online).toContain('Tik erop om over te slaan');
    expect(online).toContain('Menu → Bouwfilmpjes');
    expect(online).toContain('alleen een kaartje met het huis, zonder zoom');
    const leave = text(renderToStaticMarkup(<GuideDialog topic="leave" onClose={noop} />));
    expect(leave).toContain('Tik tijdens het spel op Eiland linksboven of op Menu → Naar startscherm.');
    expect(leave).toContain('Naar het startscherm — plek bewaren');
    expect(leave).toContain('Menu → Spel stoppen voor iedereen');
    expect(leave).not.toContain('Verlaten');
    expect(leave).toContain('Alleen de host kan dat:');
    expect(leave).toContain('21 dagen bij een spel op je gemak');
    expect(leave).toContain('24 uur in de wachtkamer');
    expect(leave).toContain('houdt zijn plek, ook met het scherm dicht');
    expect(leave).toContain('Bot voor mij op Alles');
    expect(leave).toContain('Kies Ruilen: je speelt zelf, en de bot beantwoordt de ruilvoorstellen van de anderen.');
    expect(leave).toContain('Anders zegt hij na een minuut nee');
    // Uitstappen (geen host) en meekijken; geen Pincode-knop meer.
    expect(leave).toContain('Menu → Uit dit spel stappen');
    // Uit de wachtkamer: logo, Kamer verlaten, en Annuleren voor de host.
    expect(leave).toContain('Uit de wachtkamer');
    expect(leave).toContain('Tik onderin op Kamer verlaten: je plek komt vrij.');
    expect(leave).toContain('De host tikt onderin op Annuleren: de wachtkamer verdwijnt.');
    expect(leave).toContain('of dat alleen jij weggaat; de volgende aan tafel wordt dan host.');
    expect(leave).toContain('neemt een bot je plek voorgoed over');
    expect(leave).toContain('Meekijken kan wel, met de link van het spel of via Nu bezig op het startscherm.');
    expect(leave).toContain('Is een kamer intussen opgeheven (of ben je eruit gestapt), dan verdwijnt hij daar meteen.');
    expect(leave).not.toContain('🔑');
    expect(leave).toContain('Vergeten? Ga verder op het apparaat waarop je meedeed');
    expect(online).toContain('Op het startscherm staan bij Nu bezig alle spellen die lopen, met wanneer er voor het laatst iets gebeurde');
    expect(online).toContain('Meepraten in de chat mag; achter je naam staat dan kijker');
    expect(online).toContain('Staat er een slotje bij Nu bezig, dan heeft de beheerder het afgeschermd');
    expect(online).toContain('tot je op Op slot tikt');
    expect(online).toContain('Op het startscherm staat ook de Ranglijst: wie het best speelt, los van hoe vaak.');
    expect(online).toContain('Vaak spelen levert dus niets extra op.');
    expect(online).toContain('Alleen spelers tegen spelers tellen: bots staan er niet op, en een potje tegen alleen bots telt niet mee.');
  });

  it('zegt alleen iets over "dit spel" als er een online spel is', () => {
    expect(modeNote(undefined)).toBeNull();
    expect(modeNote(null)).toContain('geen tijdslimiet');
    expect(modeNote(600)).toContain('op je gemak');
    expect(modeNote(540)).toContain('samen online');
  });

  it('de knop opent de uitleg pas na een tik', () => {
    const html = renderToStaticMarkup(<GuideButton />);
    expect(html).toContain('Uitleg');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain('role="dialog"');
  });
});
