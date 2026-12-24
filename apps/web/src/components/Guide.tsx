import {
  COSTS,
  LARGEST_ARMY_MINIMUM,
  LONGEST_ROAD_MINIMUM,
  RESOURCES,
  type DevCardType,
  type ResourceCount,
} from '@catan-online/engine';
import { ASYNC_TURN_SECONDS, BUILD_ROUND_SECONDS, DEFAULT_SETTINGS, formatTurnTime, isAsyncGame } from '@catan-online/protocol';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DEV_CARD_HELP, DEV_CARD_LABEL, PLAYER_COLORS, RESOURCE_ICON, RESOURCE_LABEL } from '../game/labels';

export type GuideTopic = 'rules' | 'online' | 'async' | 'leave';

export const GUIDE_TOPICS: { id: GuideTopic; label: string }[] = [
  { id: 'rules', label: 'Spelregels' },
  { id: 'online', label: 'Online spelen' },
  { id: 'async', label: 'Op je gemak' },
  { id: 'leave', label: 'Weg of stoppen' },
];

/** Wat de uitleg over het huidige spel weet (alles optioneel: op het beginscherm is er nog geen spel). */
export interface GuideContext {
  /** Tijd per beurt van dit online spel; `undefined` = geen online spel (beginscherm, aan één scherm). */
  turnSeconds?: number | null;
  victoryPoints?: number;
  discardLimit?: number;
}

/** "🌲 1 hout + 🧱 1 baksteen" — direct uit de bouwkosten van de engine. */
export function costText(cost: Partial<ResourceCount>): string {
  return RESOURCES.filter((r) => (cost[r] ?? 0) > 0)
    .map((r) => `${RESOURCE_ICON[r]} ${cost[r]} ${RESOURCE_LABEL[r]}`)
    .join(' + ');
}

/** Eén zin over de stand van dit spel: samen online, op je gemak of zonder limiet. */
export function modeNote(turnSeconds: number | null | undefined): string | null {
  if (turnSeconds === undefined) return null;
  if (turnSeconds === null) return 'In dit spel is er geen tijdslimiet: het spel wacht op wie aan de beurt is, en er valt nooit een bot in.';
  return isAsyncGame({ turnSeconds })
    ? `Dit spel: ${formatTurnTime(turnSeconds)} per beurt, dus je speelt op je gemak.`
    : `Dit spel: ${formatTurnTime(turnSeconds)} per beurt, dus jullie spelen samen online.`;
}

const DEV_CARD_ORDER: DevCardType[] = ['knight', 'roadBuilding', 'yearOfPlenty', 'monopoly', 'victoryPoint'];

/** Spelregels over de tijd per beurt; met de tijd van dit spel als die er is. */
function TimeRules({ turnSeconds }: { turnSeconds: number | null | undefined }) {
  if (turnSeconds === null) {
    return (
      <>
        <h3>Tijd per beurt</h3>
        <p>
          In dit spel is er geen tijdslimiet: iedereen neemt de tijd die hij of zij nodig heeft. Er valt nooit een bot voor je in,
          ook niet als je Eiland sluit; het spel wacht tot je terug bent. Met seintjes aan hoor je wanneer je aan de beurt bent.
        </p>
      </>
    );
  }
  // Aan één scherm (geen online spel) leggen we de regels algemeen uit.
  const time = turnSeconds === undefined ? null : formatTurnTime(turnSeconds);
  const async = turnSeconds !== undefined && isAsyncGame({ turnSeconds });
  return (
    <>
      <h3>Tijd per beurt</h3>
      <p>
        {time === null ? (
          'Aan één scherm is er geen klok. Online kiest de host een tijd per beurt (of geen limiet). Dan geldt:'
        ) : (
          <>
            In dit spel heb je <strong>{time} per beurt</strong>.
          </>
        )}
      </p>
      <ul>
        <li>
          De tijd geldt voor je <strong>hele beurt</strong>: dobbelen, de rover, ruilen, bouwen en beëindigen. In de opbouw zijn
          je dorp en de weg eraan samen één beurt.
        </li>
        <li>
          <strong>Wacht je op anderen, dan staat jouw klok stil.</strong> Dat is zo bij een 7, tot iedereen met te veel kaarten
          heeft afgelegd, en bij een ruilvoorstel, tot de anderen hebben geantwoord. Zij krijgen daarvoor elk{' '}
          {time ?? 'net zoveel tijd als een beurt'}.
        </li>
        <li>
          Legt iemand niet op tijd af, dan doet een bot dat. Wie niet op tijd op een ruilvoorstel antwoordt, zegt nee.
        </li>
        <li>
          Voor ruilvoorstellen staat je klok per beurt samen hooguit {time ?? 'één beurttijd'} stil. Daarna loopt hij ook door terwijl je op
          antwoord wacht.
        </li>
        {!async && (
          <li>
            In de bouwronde (5 of 6 spelers) heeft elke bouwer hooguit {BUILD_ROUND_SECONDS} seconden.
          </li>
        )}
        <li>
          <strong>Tijd om?</strong> Dan maakt een bot je beurt af: dobbelen als dat nog moest, zo nodig de rover zetten, een open
          ruilvoorstel intrekken en de beurt beëindigen. Bouwen doet hij niet.
        </li>
        <li>
          Laat je <strong>twee beurten achter elkaar</strong> de tijd verlopen, dan speelt de bot voor je tot je op{' '}
          <strong>Zelf verder spelen</strong> tikt.
        </li>
      </ul>
    </>
  );
}

/** Wat de icoontjes bij de spelers betekenen (in de zijlade en op de plekken rond het bord). */
function PlayerIcons() {
  const row = (icon: ReactNode, text: ReactNode) => (
    <li>
      <span className="guide-icon">{icon}</span>
      <span>{text}</span>
    </li>
  );
  return (
    <>
      <h3>Bij de spelers</h3>
      <p>
        Dit staat bij elke speler, in de zijlade onder <strong>Spelers</strong> en op de kaartjes rond het bord:
      </p>
      <ul className="guide-icons">
        {row(
          <span className="player-dot" style={{ background: PLAYER_COLORS[1] }} />,
          'De kleur van de speler: zijn of haar wegen, dorpen en steden op het bord.',
        )}
        {row('★ 2', 'Punten die iedereen kan zien. Een overwinningspuntkaart blijft geheim en telt pas zichtbaar mee als iemand wint.')}
        {row(
          '🂠 3',
          'Grondstofkaarten in de hand (op de kaartjes rond het bord: het getal naast het kaartje). Welke het zijn, zie je niet.',
        )}
        {row('🃏 0', 'Ontwikkelingskaarten die nog niet gespeeld zijn. Die blijven geheim.')}
        {row('⚔️ 0', <>Gespeelde ridders. Vanaf {LARGEST_ARMY_MINIMUM} kan iemand de grootste riddermacht krijgen.</>)}
        {row('🛤️ 2', <>De langste aaneengesloten route, in wegen. Vanaf {LONGEST_ROAD_MINIMUM} telt die mee voor de langste handelsroute.</>)}
        {row(
          <>
            <span className="badge">Langste route</span> <span className="badge">Riddermacht</span>
          </>,
          'Wie die 2 punten nu heeft.',
        )}
      </ul>
      <p>Online kun je ook dit zien:</p>
      <ul className="guide-icons">
        {row(<span className="seat-turn-sample">aan zet</span>, 'Deze speler is aan de beurt (of "bouwt" in de bouwronde bij 5 of 6 spelers).')}
        {row(<span className="offline small">offline</span>, 'Heeft Eiland nu niet open.')}
        {row(<span className="badge muted-badge">bot speelt</span>, 'Een bot speelt even voor deze speler, bijvoorbeeld omdat de tijd op was of de verbinding weg is.')}
        {row('🎙️', 'Doet mee met spraak en video. Op de kaartjes rond het bord betekent 🔇 dat de microfoon uit staat.')}
        {row('👉 Por', 'Geef iemand die lang nadenkt een seintje.')}
        {row(
          '🔈',
          'Dempen: de chat, reacties en spraak van deze speler zie en hoor je niet meer. Alleen voor jou; de knop wordt dan 🔇. Tik nog een keer om het terug te zetten.',
        )}
      </ul>
    </>
  );
}

function Rules({ context }: { context: GuideContext }) {
  const points = context.victoryPoints ?? DEFAULT_SETTINGS.victoryPoints;
  const limit = context.discardLimit ?? DEFAULT_SETTINGS.discardLimit;
  return (
    <>
      <p className="guide-lead">
        Je bouwt wegen, dorpen en steden op een eiland. Wie als eerste <strong>{points} punten</strong> heeft, wint.
      </p>

      <h3>Punten</h3>
      <ul>
        <li>Dorp: 1 punt. Stad: 2 punten.</li>
        <li>
          <strong>Langste handelsroute</strong>: 2 punten voor wie de langste aaneengesloten weg heeft (minstens{' '}
          {LONGEST_ROAD_MINIMUM} stukken).
        </li>
        <li>
          <strong>Grootste riddermacht</strong>: 2 punten voor wie de meeste ridders heeft gespeeld (minstens {LARGEST_ARMY_MINIMUM}).
        </li>
        <li>Een overwinningspuntkaart is 1 punt; die blijft geheim tot je wint.</li>
      </ul>

      <h3>Opbouw</h3>
      <p>
        Om de beurt zet iedereen een dorp met een weg eraan; daarna gaat het in omgekeerde volgorde nog een keer. Je tweede dorp
        levert meteen een kaart op van elk land eromheen. Online wordt de volgorde bij de start geloot; die staat bovenaan in
        het logboek. Wie als laatste kiest, zet zijn twee dorpen direct na elkaar.
      </p>

      <h3>Je beurt</h3>
      <ol>
        <li>
          <strong>Dobbelen.</strong> Elk land met het gegooide getal levert op, voor iedereen: 1 kaart per dorp en 2 per stad op
          een hoek van dat land.
        </li>
        <li>
          <strong>Ruilen en bouwen</strong>, zo vaak als je wilt.
        </li>
        <li>
          <strong>Beurt beëindigen.</strong>
        </li>
      </ol>
      <p>
        <strong>Eerlijk gegooid.</strong> De dobbelstenen draaien op dezelfde soort versleuteling als beveiligde websites,
        met een geheime sleutel per spel. Elk getal is even waarschijnlijk, en uit het bord of eerdere worpen valt niets af te
        leiden over de volgende worp.
      </p>

      <h3>Bouwen</h3>
      <ul className="guide-costs">
        <li>
          <strong>Weg</strong> <span>{costText(COSTS.road)}</span>
        </li>
        <li>
          <strong>Dorp</strong> <span>{costText(COSTS.settlement)}</span>
        </li>
        <li>
          <strong>Stad</strong> <span>{costText(COSTS.city)}</span>
        </li>
        <li>
          <strong>Ontwikkelingskaart</strong> <span>{costText(COSTS.devCard)}</span>
        </li>
      </ul>
      <p>Een dorp komt aan je eigen weg en nooit direct naast een ander dorp of een stad. Een stad vervangt een dorp van jezelf.</p>

      <h3>Ruilen</h3>
      <ul>
        <li>
          <strong>Met de bank</strong>: 4 dezelfde kaarten voor 1 naar keuze. Heb je een dorp of stad aan een haven, dan 3 voor
          1, of 2 voor 1 met de grondstof van die haven. Een haven ligt aan het eind van twee houten steigers; de hoeken waar
          die steigers de kust raken, zijn de plekken die bij de haven horen. Ligt er een bootje bij (om en om), dan heeft zijn
          wimpeltje de kleur van de grondstof (wit bij 3:1).
        </li>
        <li>
          <strong>Met spelers</strong>: doe een voorstel. De anderen nemen het aan, weigeren of doen een tegenbod. Bots ook:
          ze zeggen ja als ze krijgen wat ze voor een gebouw missen en niets afgeven wat ze zelf nodig hebben, en anders stellen
          ze vaak iets anders voor. Wie bijna wint (8 punten bij normale bots, 7 bij moeilijke en ultra), helpen ze niet; dan
          staat er bij hun antwoord <strong>Nee: je staat bijna te winnen</strong>. Ruilen kan alleen met wie aan de beurt is.
        </li>
        <li>
          Krijg je een <strong>tegenbod</strong>, dan kies je <strong>Akkoord</strong> of <strong>Nee</strong>. Bij Nee blijft je
          eigen voorstel staan: de ander ziet dat je zijn tegenbod niet wilt en kan alsnog op je voorstel ingaan, het weigeren of
          iets anders bieden. Een bot biedt na een nee niet nog eens hetzelfde.
        </li>
        <li>
          <strong>Iets vragen</strong>: kies alleen wat je wilt hebben (bijvoorbeeld 1 baksteen) en laat <em>Jij geeft</em> leeg.
          Tik op <strong>Vraag rond</strong>. Wie het heeft, zegt wat die ervoor wil ("1 hout") of zegt nee. Jij ziet alle
          biedingen onder elkaar en tikt op <strong>Ruil met …</strong> bij het bod dat je wilt betalen, of trekt je vraag in.
        </li>
        <li>
          Een lopend voorstel (en ook afleggen of stelen) staat op een groot scherm in een smal paneel rechts naast het bord.
          Zit het in de weg, versleep het dan aan de greep bovenaan; ↺ zet het terug.
        </li>
      </ul>

      <h3>Een 7 gegooid</h3>
      <ul>
        <li>Wie meer dan {limit} kaarten heeft, legt de helft af (naar beneden afgerond).</li>
        <li>
          Wie gooide, zet de <strong>rover</strong> (de struikrover met de steek en de staf) op een ander land en steelt een willekeurige kaart van iemand met een dorp of
          stad aan dat land. Zolang de rover er staat, levert dat land niets op.
        </li>
        <li>
          Bots zetten de rover bij wie voorstaat, en wie bijna wint krijgt hem altijd als dat kan; ze spelen daar ook een ridder
          voor. Ze stelen van wie de meeste punten heeft; staan de spelers aan die tegel gelijk, dan kiezen ze willekeurig. Bots
          weten niet wie een mens is, en van jouw kaarten zien ze alleen hoeveel het er zijn, net als iedereen. Na afloop zie je
          bij de uitslag hoeveel ontwikkelingskaarten iedereen kocht en hoeveel daarvan punten waren.
        </li>
      </ul>

      <h3>Ontwikkelingskaarten</h3>
      <ul>
        {DEV_CARD_ORDER.map((type) => (
          <li key={type}>
            <strong>{DEV_CARD_LABEL[type]}</strong>: {type === 'victoryPoint' ? 'telt vanzelf mee als 1 punt.' : DEV_CARD_HELP[type]}
          </li>
        ))}
      </ul>
      <p>Je speelt hooguit één kaart per beurt, ook vóór het dobbelen, maar niet in de beurt waarin je hem kocht.</p>

      <h3>Met 5 of 6 spelers</h3>
      <p>
        Een groter eiland met meer kaarten. Na elke beurt volgt een korte bouwronde: de anderen mogen dan nog bouwen of een kaart
        kopen, maar niet ruilen. Bij op je gemak is er geen bouwronde.
      </p>

      <h3>Leren met de ultra-bot (training)</h3>
      <ul>
        <li>
          Zet <strong>Training</strong> aan in de wachtkamer, onder <em>Meer instellingen</em> (of bij <em>Aan één scherm</em> op
          het startscherm). De ultra-bot, de
          sterkste bot van Eiland, kijkt dan met iedereen mee.
        </li>
        <li>
          Moet je iets doen, dan staat onder de beurtbalk <strong>💡 wat hij zou doen en waarom</strong>: waar je het best bouwt,
          waar de rover heen moet, wat je aflegt, of je een ruil aanneemt, en waarvoor je spaart. Op het bord staat een wit
          gestreepte ring om de plek die hij aanraadt.
        </li>
        <li>
          Met <strong>Doe dit</strong> doe je zijn zet meteen; je mag natuurlijk ook iets anders kiezen. Met{' '}
          <strong>Verbergen</strong> (of <strong>–</strong>) klap je het advies in (dat onthoudt dit apparaat).
        </li>
        <li>
          Op een groot scherm zweeft het advies rechtsboven, net als de chat: sleep het aan de kopregel waarheen je wilt en
          maak het aan het hoekje rechtsonder breder of smaller; met <strong>↺</strong> staat het weer op zijn plek.
        </li>
        <li>De bot kijkt alleen naar wat jij ook ziet: je eigen kaarten, het bord en hoeveel kaarten de anderen hebben.</li>
      </ul>

      <h3>Terugblik: pech of eigen keuzes?</h3>
      <p>
        Na afloop staat in het eindvenster <strong>🔍 Terugblik</strong>, ook zonder training. De ultra-bot speelt dan het hele
        spel na en laat zien waar je <strong>pech</strong> had (de dobbelstenen, de rover, dieven, afleggen bij een 7) en waar
        je <strong>eigen keuzes</strong> je iets kostten (een zwakke beginplek, een stad die je kon bouwen maar liet liggen, te
        veel kaarten bij een 7, een ridder die bleef liggen). Alles in kaarten, zodat je het naast elkaar kunt leggen. Online
        zie je alleen je eigen terugblik; hoeveel geluk iedereen had, ziet iedereen.
      </p>

      <PlayerIcons />

      <TimeRules turnSeconds={context.turnSeconds} />

      <p className="muted small">
        De host kiest in de wachtkamer de tijd per beurt en het aantal punten, en onder Meer instellingen de grens voor
        afleggen en training.
      </p>
    </>
  );
}

function Online({ context }: { context: GuideContext }) {
  const note = modeNote(context.turnSeconds);
  const threshold = formatTurnTime(ASYNC_TURN_SECONDS);
  return (
    <>
      {note && <p className="hint">{note}</p>}

      <h3>Uitnodigen</h3>
      <ul>
        <li>
          Maak een kamer en stuur de link, bijvoorbeeld met <strong>📲 Uitnodigen via WhatsApp</strong>. Wie de link opent, ziet wie
          er uitnodigt en hoe het spel is ingesteld, en meldt zich aan met een naam.
        </li>
        <li>
          Alleen wie de kamer maakte (de host) start het spel, met <strong>Start het spel</strong>. Kies bij{' '}
          <strong>Spelers</strong> met hoeveel jullie spelen (bots tellen mee): dan kunnen er niet meer bij, en staat er
          wanneer iedereen er is. Heeft de host Eiland dan niet open maar wel seintjes aan, dan komt er een seintje. Met{' '}
          <strong>Open</strong> kunnen er 2 tot 6 spelers in.
        </li>
        <li>
          Elk spel heet <strong>Spel van</strong> en dan de naam van de host. Een eigen naam kiezen kan bij{' '}
          <strong>Naam van het spel</strong> (hooguit 8 tekens, bijvoorbeeld Familie). Die naam zie je overal: bovenin, bij je
          andere kamers, bij Verder spelen, bij Nu bezig en in de seintjes. De link blijft hetzelfde: daar zit de code van
          de kamer in, en daarmee doen de anderen mee. De code zelf staat alleen nog klein in de wachtkamer.
        </li>
        <li>Te weinig mensen? De host kan bots toevoegen, van makkelijk tot sterk.</li>
        <li>
          Is het spel al begonnen, dan kun je met de link meekijken. Op het startscherm staan bij <strong>Nu bezig</strong> alle
          spellen die lopen, met wanneer er voor het laatst iets gebeurde: tik op <strong>Meekijken</strong>. Je ziet het bord, de punten en het gesprek, maar niemands kaarten.
          Staat er een slotje bij Nu bezig, dan heeft de beheerder het afgeschermd: tik erop en vul het wachtwoord in. Het blijft op
          je telefoon bewaard tot je op <strong>Op slot</strong> tikt.
          Meepraten in de chat mag; achter je naam staat dan <strong>kijker</strong>, zodat iedereen ziet dat je niet meespeelt.
        </li>
        <li>
          Op het startscherm staat ook de <strong>Ranglijst</strong>: wie het best speelt, los van hoe vaak. Iedereen begint op
          1000. Na elk potje word je vergeleken met elke tegenstander aan tafel: eindig je hoger, dan krijg je punten van die
          speler, eindig je lager, dan lever je er in, en van een sterke tegenstander winnen levert meer op dan van een zwakke.
          Vaak spelen levert dus niets extra op. Alleen spelers tegen spelers tellen: bots staan er niet op, en een potje tegen
          alleen bots telt niet mee. Spelers herken je aan hun naam; trainingspotjes tellen niet mee en wie uit een spel stapt,
          eindigt als laatste. Ben je even druk, dan mag de bot hooguit 2 van je beurten spelen; speelt hij er meer (ook als
          je tijd verliep of je verbinding wegviel), dan eindig je in dat potje ook als laatste. De ruilbot mag altijd. De
          ranglijst zit achter hetzelfde slotje als Nu bezig.
        </li>
      </ul>

      <h3>Tijd per beurt</h3>
      <p>De host kiest hoeveel tijd iedereen per beurt heeft: van 1 minuut tot 24 uur, of geen limiet.</p>
      <ul>
        <li>
          Korter dan {threshold}: jullie spelen <strong>samen online</strong>, tegelijk aan tafel.
        </li>
        <li>
          Vanaf {threshold}: jullie spelen <strong>op je gemak</strong> (zie het tabblad Op je gemak).
        </li>
        <li>
          De tijd geldt voor je <strong>hele beurt</strong>: dobbelen, de rover, ruilen, bouwen en beëindigen.
        </li>
        <li>
          Wacht je op anderen, dan <strong>staat jouw klok stil</strong>: als ze moeten afleggen bij een 7, of tot ze op je
          ruilvoorstel antwoorden. Zij krijgen daarvoor hun eigen tijd. Wie niet op tijd op een ruilvoorstel antwoordt, zegt
          nee. Voor ruilvoorstellen staat je klok per beurt samen hooguit één beurttijd stil; daarna loopt hij ook door
          terwijl je op antwoord wacht.
        </li>
      </ul>

      <h3>Samen online</h3>
      <ul>
        <li>
          Is je tijd om, dan maakt een bot je beurt af: dobbelen als dat nog moest, zo nodig de rover, en dan beëindigen.
          Bouwen doet hij niet.
        </li>
        <li>
          Laat je twee beurten achter elkaar de tijd verlopen, dan speelt de bot voor je tot je op{' '}
          <strong>Zelf verder spelen</strong> tikt.
        </li>
        <li>Ben je 30 seconden de verbinding kwijt, dan speelt een bot voor je tot je terug bent.</li>
        <li>Is niemand meer online, dan pauzeert het spel tot iemand terugkomt.</li>
      </ul>

      <h3>Samen aan tafel</h3>
      <ul>
        <li>
          De chat staat tijdens het spel altijd in beeld (met <strong>–</strong> klap je hem in). Voor elk bericht staat klein
          wanneer het kwam: vandaag alleen de tijd, anders met de dag erbij (&ldquo;gisteren 14:32&rdquo;). Op een groot scherm sleep
          je hem aan de kopregel waarheen je wilt en maak je hem aan het hoekje rechtsonder groter of kleiner; met{' '}
          <strong>↺</strong> staat hij weer linksboven. Onder <strong>Menu → 🎙️ Gesprek</strong> zit{' '}
          <strong>Spraak en video</strong>. Met de knop <strong>Groot bord</strong> krijgt het bord alle ruimte, met{' '}
          <strong>Rond het bord</strong> zitten de anderen (en hun camera) weer rondom het bord: de knop toont steeds waar
          je heen wisselt.
        </li>
        <li>
          Het bord ligt <strong>schuin</strong>, als een echt bord op tafel: huizen en steden staan rechtop en hebben een
          schaduw. Met <strong>Plat bord</strong> in de kopbalk (op de telefoon: <strong>Menu → Bord</strong>) kijk je er
          recht van boven op, met <strong>3D-bord</strong> kantelt het weer. Je keuze wordt op dit apparaat onthouden.
        </li>
        <li>
          Het eiland volgt de klok: overdag licht, van 18 tot 23 uur <strong>schemer</strong> en van 23 tot 6 uur{' '}
          <strong>nacht</strong>, met lichtjes in de huizen en vuurvliegjes in het bos.
        </li>
        <li>
          Het eiland leeft: bomen wiegen, schapen grazen, molens draaien, uit de steenoven komt rook, golfjes rollen naar
          het strand en in open zee varen twee zeilbootjes. Alles is versiering; met <em>minder beweging</em> staat het stil.
        </li>
        <li>
          Ook op zee gebeurt af en toe iets: een <strong>vliegtuigje met een spandoek</strong> (soms met een aanmoediging
          voor een van jullie), meeuwen, een duikboot die boven komt en weer duikt, een haai die rondjes zwemt, een
          schipbreukeling op een vlot, een schip dat zinkt (de bemanning roeit weg), een walvis die blaast, springende
          dolfijnen en flessenpost. Het blijft in open water, nooit over het bord of je kaarten; met <em>minder beweging</em>{' '}
          blijft het weg.
        </li>
        <li>
          Zelf iets op het <strong>spandoek</strong>? Tik op <strong>✈️</strong> in de kopbalk, typ een bericht van hooguit
          40 tekens en kies hoe lang het rondvliegt: 1, 2, 4 of 8 uur. Het vliegtuigje
          komt er meteen mee langs en daarna om de paar minuten, bij iedereen die Eiland open heeft; wie later kijkt, ziet
          het dan als eerste. Het bericht staat ook in de chat. Een nieuw spandoek vervangt het jouwe; weghalen kan in
          hetzelfde venster.
        </li>
        <li>
          Bouwen is een feestje: bij een dorp of stad schudt het bord even, met confetti, een lichtbundel,{' '}
          <strong>+1 punt</strong> en vuurwerk. Na een worp vliegen de kaarten <strong>in een boog</strong> van de tegel naar
          wie ze krijgt; de teller in je hand (of bij de stoel) gaat omhoog als de kaart landt. Staat op je apparaat{' '}
          <em>minder beweging</em> aan, dan blijft het rustig en staan de kaarten er meteen.
        </li>
        <li>
          Bouwt iemand in het spel een dorp of stad, dan speelt bij iedereen een <strong>bouwfilmpje</strong> van een paar
          seconden: het bord zoomt in op die plek, het huis bouwt zich op in de kleur van de speler (paaltjes, fundering,
          muren en dak; bij een stad steigers en een toren met een vlag) en het bord zoomt weer uit. Dat gebeurt ook als een
          bot of een ander bouwt, niet in de opbouwronde. Tik erop om over te slaan; het spel loopt gewoon door, en bots
          wachten even tot het filmpje klaar is. Uitzetten kan met <strong>Menu → Bouwfilmpjes</strong>. Met{' '}
          <em>minder beweging</em> zie je alleen een kaartje met het huis, zonder zoom.
        </li>
        <li>
          Met geluid aan hoor je het ook: een bons en hamerslagen bij een huis, een zaag en stenen bij een stad, knerpend
          grind en een houweel bij een weg, een <strong>zwoesj</strong> voor elke kaart die naar een hand vliegt en
          fluitend vuurwerk. Komt het vliegtuigje over, dan hoor je zijn motor aanzwellen en weer wegsterven, van de ene
          kant naar de andere. De luidsprekerknop zet alles uit.
        </li>
        <li>
          Stuur een emoji-reactie, of geef iemand die lang nadenkt een seintje met <strong>👉 Por</strong>.
        </li>
        <li>
          De host kiest of de chat netjes is (grove woorden worden sterretjes) of de volwassenenversie (18+). Iedereen kan zelf
          een speler dempen.
        </li>
        <li>
          Zitten er bots aan tafel, dan kunnen ze <strong>meepraten in de chat</strong>: noem er een bij naam (&ldquo;Hoi
          Ada&rdquo;) en hij antwoordt, ieder op zijn eigen manier. Speel je alleen tegen bots, dan antwoordt er altijd een.
          Een bot weet wat er op tafel ligt en kent zijn eigen kaarten (die verklapt hij niet); afspraken maken in de chat kan
          niet, ruilen gaat via <strong>Ruilen</strong>. Of de bots praten, hangt af van de server: de chat zegt het als ze
          meedoen.
        </li>
      </ul>
    </>
  );
}

function Async({ context }: { context: GuideContext }) {
  const note = modeNote(context.turnSeconds);
  return (
    <>
      {note && <p className="hint">{note}</p>}
      <p className="guide-lead">
        Vanaf {formatTurnTime(ASYNC_TURN_SECONDS)} per beurt, of zonder tijdslimiet, speel je op je gemak: iedereen doet zijn beurt
        wanneer het uitkomt, ook als dat pas later op de dag is. Je kunt Eiland gewoon sluiten; het spel loopt door.
      </p>

      <h3>Wat is er anders?</h3>
      <p>Het bord, de knoppen, ruilen en de chat zijn hetzelfde. Dit verschilt:</p>
      <ul>
        <li>
          In de lobby staat een groen label <strong>Op je gemak</strong> bij de tijd, met het paneel{' '}
          <strong>🔔 Seintje als je aan de beurt bent</strong>.
        </li>
        <li>
          Bovenaan het spel staat "op je gemak" met de tijd per beurt. De klok telt in uren en zegt tot wanneer je hebt,
          bijvoorbeeld <em>23 u 59 m · tot do 23:16</em>. Wacht je op anderen, dan staat eronder dat jouw klok stilstaat en
          hoeveel tijd je nog hebt.
        </li>
        <li>
          Onder <strong>Menu → Gesprek</strong> staat het seintjespaneel. Wacht het spel op iemand die offline is, dan verschijnt de knop{' '}
          <strong>📲 Seintje aan … via WhatsApp</strong>.
        </li>
        <li>Wie weg is, staat op "offline", maar er neemt geen bot over: de plek wacht.</li>
        <li>Met 5 of 6 spelers is er geen bouwronde; die zou na elke beurt op iedereen moeten wachten.</li>
      </ul>

      <h3>Waar let je op?</h3>
      <ol className="guide-tips">
        <li>
          <strong>Zet seintjes aan.</strong> Dan krijg je een melding zodra jij iets moet doen: je beurt, afleggen bij een 7, de
          rover na het afleggen, een ruilvoorstel aan jou en de reacties op het jouwe. Ook als Eiland dicht is of niet in beeld
          (andere tab, telefoon op slot). Op een
          iPhone of iPad zet je Eiland eerst op je beginscherm (Deel → Zet op beginscherm) en open je het via dat icoon. Zonder
          seintjes hoor je alleen iets als iemand je via WhatsApp port.
        </li>
        <li>
          <strong>Of een sms.</strong> Staat er in het seintjespaneel <strong>📱 Seintje per sms</strong>, vul dan je mobiele
          nummer in (06…). Je krijgt een sms met een code; vul die in en de sms staat aan, voor al je spellen in deze browser.
          Moet jij iets doen en heb je Eiland 3 minuten niet open gehad (met meldingen aan: 20 minuten), dan krijg je één sms van
          Eiland met een link naar het spel. Nooit tussen 23 en 8 uur. Je nummer ziet alleen de server, niet de andere spelers.
        </li>
        <li>
          <strong>De tijd geldt voor je hele beurt.</strong> Dobbelen, ruilen, bouwen en beëindigen vallen samen onder één
          tijd. Wacht je op anderen (afleggen bij een 7, antwoord op je ruilvoorstel), dan staat jouw klok stil.
        </li>
        <li>
          <strong>Vergeet Beurt beëindigen niet.</strong> Sluit je Eiland na het bouwen zonder te beëindigen, dan wacht iedereen
          tot je tijd om is. Pas dan beëindigt een bot je beurt. Ben je vergeten te dobbelen, dan gooit de bot voor je en
          eindigt je beurt meteen.
        </li>
        <li>
          <strong>Ruilen met spelers gaat trager.</strong> De anderen krijgen een seintje over je voorstel en jouw klok staat
          stil tot ze antwoorden; wie niet op tijd antwoordt, zegt nee. Ben je weg, dan krijg je een seintje bij elke reactie
          (ja, nee of een tegenbod; bij een vraag wat ieder ervoor wil), met wat je nu kunt doen. Ruilen met de bank of een
          haven gaat altijd meteen.
        </li>
        <li>
          <strong>Bij een 7</strong> wacht het spel tot iedereen met te veel kaarten heeft afgelegd. Wie moet afleggen, krijgt een
          seintje en daar dezelfde tijd voor als een beurt; jouw klok staat zolang stil.
        </li>
        <li>
          <strong>Tempo.</strong> Met 4 spelers en 24 uur per beurt duurt één ronde hooguit zo'n 4 dagen (plus wachten op
          afleggen of ruilen). Wil je sneller, kies dan 4 tot 12 uur of spreek een vast moment per dag af.
        </li>
        <li>
          <strong>Spraak, video, emoji en porren</strong> werken alleen als je tegelijk online bent. De chat blijft staan: die lees
          je later terug.
        </li>
        <li>
          <strong>Laat je twee beurten achter elkaar de tijd verlopen</strong>, dan speelt een bot voor je tot je terug bent en op
          Zelf verder spelen tikt.
        </li>
      </ol>
    </>
  );
}

function Leave() {
  return (
    <>
      <p className="guide-lead">
        Tik tijdens het spel op <strong>Eiland</strong> linksboven of op <strong>Menu → Naar startscherm</strong>. Je plek blijft
        bewaard, en op het startscherm staan bij <strong>Verder spelen</strong> al je spellen die lopen.
      </p>

      <h3>Naar het startscherm — plek bewaren</h3>
      <ul>
        <li>
          <strong>Samen online</strong> (een tijd onder {formatTurnTime(ASYNC_TURN_SECONDS)}): na 30 seconden speelt een bot voor
          je, zolang er nog iemand online is. Is niemand meer online, dan pauzeert het spel.
        </li>
        <li>
          <strong>Op je gemak</strong> (ook zonder tijdslimiet): het spel loopt gewoon door en er valt geen bot voor je in. Met
          seintjes aan hoor je wanneer je aan de beurt bent.
        </li>
        <li>
          Terugkomen: open dezelfde link op hetzelfde apparaat, of kies je kamer bij <strong>Verder spelen</strong> op het
          beginscherm. Is een kamer intussen opgeheven (of ben je eruit gestapt), dan verdwijnt hij daar meteen.
        </li>
        <li>
          Zit je in meer kamers? Dan staan de andere naast de naam van dit spel bovenin, ook op de telefoon (in het Menu
          staat daar ook hoe het ervoor staat). Het spel waar je nu in zit is licht gevuld; de andere hebben alleen een
          rand. Een gele stip: daar ben jij aan zet. Tik erop om te wisselen. In een spel samen online neemt de bot na 30 seconden je
          beurt over, net als wanneer je naar het startscherm gaat; tik op de knop van die kamer om terug te gaan.
        </li>
      </ul>

      <h3>Bot voor mij — even niet meedoen</h3>
      <ul>
        <li>
          Wil je even niet meedoen? Zet in het <strong>Menu</strong> <strong>Bot voor mij</strong> op <strong>Alles</strong>. Een
          bot neemt je plek dan meteen over, ook op je gemak en zonder tijdslimiet. Zo hoeft niemand op je te wachten.
        </li>
        <li>
          Je kunt blijven meekijken. Zelf weer spelen: tik op <strong>Zelf verder spelen</strong> boven het bord, zet Bot voor mij
          op Uit, of doe gewoon zelf een zet.
        </li>
        <li>De anderen zien bij jouw naam <strong>bot speelt</strong>. Seintjes krijg je zolang niet.</li>
        <li>
          Voor de <strong>ranglijst</strong> mag de bot hooguit 2 van je beurten spelen. Speelt hij er meer, ook omdat je tijd
          verliep of je verbinding wegviel, dan eindig je in dat potje als laatste. In het menu en boven het bord zie je hoeveel
          beurten de bot al voor je speelde.
        </li>
        <li>
          Wil je alleen geen ruilvoorstellen missen? Kies <strong>Ruilen</strong>: je speelt zelf, en de bot beantwoordt de
          ruilvoorstellen van de anderen. Kun je met de ruil een <strong>dorp of stad</strong> bouwen, dan zegt hij na een paar
          tellen ja (wie het voorstel deed, kiest daarna nog of de ruil doorgaat). Anders zegt hij na een minuut nee, zodat
          niet meteen opvalt dat er een bot antwoordt. Antwoord je zelf eerder, dan telt jouw antwoord. De anderen zien niet
          dat je dit aan hebt, en een seintje over een ruilvoorstel krijg je dan niet. De ruilbot telt niet mee voor de
          ranglijst.
        </li>
      </ul>

      <h3>Terugkomen met je pincode</h3>
      <ul>
        <li>
          Bij het aanmelden kies je een pincode van 4 cijfers. Opent de link later in een andere browser of op een ander
          apparaat, kies dan <strong>Speel je al mee?</strong>, tik je naam aan en vul je pincode in. Je speelt verder op jouw
          plek.
        </li>
        <li>
          Alles in één keer terug: vul op het beginscherm je naam en pincode in en tik op <strong>Mijn spellen ophalen</strong>.
          Al je lopende spellen staan dan bij <strong>Verder spelen</strong>, met wie er meedoen en of jij aan zet bent (een
          gele rand en stip, net als bovenin het spel). Handig
          op een nieuw apparaat, en voor Eiland als icoon op je beginscherm: dat onthoudt niets van Safari of Chrome.
        </li>
        <li>
          Tien keer een verkeerde pincode mag. Daarna moet je voor elke volgende poging 5 minuten wachten, tot het een keer
          lukt.
        </li>
        <li>
          Vergeten? Ga verder op het apparaat waarop je meedeed en neem je plek mee met <strong>Verder op je telefoon</strong>
          (hieronder).
        </li>
      </ul>

      <h3>Verder op je telefoon</h3>
      <ul>
        <li>
          Je plek hoort bij het apparaat waarop je meedeed. Wil je verder op je telefoon, kies dan{' '}
          <strong>Verder op je telefoon</strong> (in de wachtkamer of onder Menu → Spelers) en scan de code
          met de camera van je telefoon.
        </li>
        <li>Je telefoon neemt je plek over, met dezelfde kaarten. Op het andere scherm kun je hem terugnemen met <strong>Hier verder spelen</strong>.</li>
        <li>De code en de link zijn je persoonlijke sleutel: wie ze heeft, speelt op jouw plek. Deel ze niet met anderen.</li>
      </ul>

      <h3>Uit de wachtkamer</h3>
      <ul>
        <li>
          Tik op <strong>Eiland</strong> linksboven: je gaat naar het startscherm en je plek blijft bewaard. Terug via{' '}
          <strong>Verder spelen</strong>.
        </li>
        <li>
          Doe je toch niet mee? Tik onderin op <strong>Kamer verlaten</strong>: je plek komt vrij.
        </li>
        <li>
          De host tikt onderin op <strong>Annuleren</strong>: de wachtkamer verdwijnt. Zitten er al anderen aan tafel, dan vraagt
          Eiland eerst of je hem opheft (iedereen moet weg) of dat <strong>alleen jij weggaat</strong>; de volgende aan tafel
          wordt dan host.
        </li>
      </ul>

      <h3>Na afloop: uitslag en nog een potje</h3>
      <ul>
        <li>
          Iedereen ziet wie er won, met de eindstand en de prijzen, ook wie er niet bij was: het spel blijft bij{' '}
          <strong>Verder spelen</strong> staan als "Afgelopen: Hermen heeft gewonnen". Met seintjes aan krijg je ook een melding.
        </li>
        <li>
          Met <strong>💬 Feliciteer … in de chat</strong> in de uitslag ga je meteen naar het gesprek van dit spel.
        </li>
        <li>
          <strong>Nog een potje</strong>: je gaat naar een nieuwe wachtkamer met dezelfde instellingen en bots. Wie als eerste tikt,
          maakt hem en is daar host. De anderen zien in de uitslag wie er al klaarzit en kiezen zelf met <strong>Doe mee</strong>; wie
          er niet is en seintjes aan heeft, krijgt een melding. Het afgelopen spel blijft gewoon staan.
        </li>
      </ul>

      <h3>Spel stoppen voor iedereen</h3>
      <ul>
        <li>
          Alleen de host kan dat: <strong>Menu → Spel stoppen voor iedereen</strong> (klein, onder Naar startscherm). Na een
          bevestiging is het spel voorbij en verdwijnt de kamer; dat kun je niet ongedaan maken.
        </li>
        <li>De anderen zien dat het spel gestopt is. Wie offline is en seintjes aan heeft, krijgt een melding.</li>
      </ul>

      <h3>Uit het spel stappen</h3>
      <ul>
        <li>
          Wil je echt niet meer meedoen en ben je geen host? Kies <strong>Menu → Uit dit spel stappen</strong> (klein, onder
          Naar startscherm). Na een bevestiging neemt een bot je plek voorgoed over en speelt het spel voor je uit.
        </li>
        <li>
          Het spel verdwijnt uit je lijst bij Verder spelen en terugkomen kan niet meer, ook niet met je pincode. Meekijken kan
          wel, met de link van het spel of via <strong>Nu bezig</strong> op het startscherm.
        </li>
        <li>De anderen zien in het gesprek dat je bent uitgestapt.</li>
      </ul>

      <h3>Hoe lang blijft een kamer bestaan?</h3>
      <p>Is er niemand online en gebeurt er niets, dan ruimt de server de kamer op na:</p>
      <ul>
        <li>
          24 uur in de wachtkamer: een uitnodiging blijft dus minstens een dag werken, ook als niemand de wachtkamer open heeft
          of zich al heeft ingeschreven. Elke inschrijving geeft weer 24 uur;
        </li>
        <li>3 dagen tijdens een spel samen online;</li>
        <li>21 dagen bij een spel op je gemak (ook in de wachtkamer, en na afloop: zo kan iedereen de uitslag nog zien);</li>
        <li>30 minuten als een spel samen online afgelopen is.</li>
      </ul>
      <p>Wie zich in de wachtkamer heeft ingeschreven, houdt zijn plek, ook met het scherm dicht. De host ziet dan "offline" en kan iemand met × verwijderen.</p>
    </>
  );
}

interface DialogProps {
  topic?: GuideTopic;
  context?: GuideContext;
  onClose: () => void;
}

/** De uitleg: spelregels, online spelen, op je gemak en weggaan of stoppen, in tabbladen. */
export function GuideDialog({ topic = 'rules', context = {}, onClose }: DialogProps) {
  const [current, setCurrent] = useState<GuideTopic>(topic);
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Het spel eronder blijft (her)tekenen; daarom onClose via een ref, zodat de focus niet verspringt.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const choose = (next: GuideTopic) => {
    setCurrent(next);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  // Pijltjestoetsen tussen de tabbladen, zoals bij gewone tabbladen.
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const index = GUIDE_TOPICS.findIndex((t) => t.id === current);
    const next = GUIDE_TOPICS[(index + (e.key === 'ArrowRight' ? 1 : GUIDE_TOPICS.length - 1)) % GUIDE_TOPICS.length]!;
    choose(next.id);
    document.getElementById(`${id}-tab-${next.id}`)?.focus();
  };

  const body: Record<GuideTopic, ReactNode> = {
    rules: <Rules context={context} />,
    online: <Online context={context} />,
    async: <Async context={context} />,
    leave: <Leave />,
  };

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} className="dialog guide" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}>
        <div className="guide-head">
          <h2 id={`${id}-title`}>Zo werkt Eiland</h2>
          <button type="button" className="guide-close" aria-label="Uitleg sluiten" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="tabs guide-tabs" role="tablist" aria-label="Onderwerpen" onKeyDown={onTabKey}>
          {GUIDE_TOPICS.map((t) => (
            <button
              key={t.id}
              id={`${id}-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={current === t.id}
              aria-controls={`${id}-panel`}
              tabIndex={current === t.id ? 0 : -1}
              onClick={() => choose(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div
          ref={bodyRef}
          id={`${id}-panel`}
          className="guide-body"
          role="tabpanel"
          aria-labelledby={`${id}-tab-${current}`}
          tabIndex={0}
        >
          {body[current]}
        </div>
      </div>
    </div>
  );
}

interface ButtonProps {
  topic?: GuideTopic;
  context?: GuideContext;
  className?: string;
  /** Tekst op de knop; standaard "📖 Uitleg". */
  children?: ReactNode;
  title?: string;
}

/** Knop die de uitleg opent. Het venster komt bovenop alles (los van de plek van de knop). */
export function GuideButton({ topic, context, className, children, title = 'Uitleg: zo werkt Eiland' }: ButtonProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  return (
    <>
      <button ref={buttonRef} type="button" className={className} title={title} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {children ?? (
          <>
            <span aria-hidden>📖</span> Uitleg
          </>
        )}
      </button>
      {open && createPortal(<GuideDialog topic={topic} context={context} onClose={close} />, document.body)}
    </>
  );
}
