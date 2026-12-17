import { RANKING_PROVISIONAL_GAMES, RANKING_START, type RankingEntry, type RankingResult } from '@catan-online/protocol';
import { useState } from 'react';
import { loadRankingOpen, saveRankingOpen } from '../online/ranking';

/** Zoveel regels staan er meteen; de rest na "Toon iedereen". */
export const RANKING_SHOWN = 10;

/**
 * Plek per regel: alleen spelers krijgen een nummer (gelijke score = gelijke plek); bots staan er ter vergelijking
 * tussen, zonder nummer.
 */
export function rankingPlaces(players: readonly RankingEntry[]): (number | null)[] {
  const humans = players.filter((p) => !p.bot);
  return players.map((p) => (p.bot ? null : 1 + humans.filter((q) => q.rating > p.rating).length));
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase('nl') === b.trim().toLocaleLowerCase('nl');

/** Wat er in de kop staat als het blok dicht is. */
export function rankingHint(ranking: RankingResult | null, me?: string): string {
  if (!ranking) return '';
  const places = rankingPlaces(ranking.players);
  const mine = me ? ranking.players.findIndex((p) => !p.bot && sameName(p.name, me)) : -1;
  if (mine >= 0) return places[mine] === 1 ? 'Jij staat bovenaan' : `Jij staat ${places[mine]}e`;
  const leader = ranking.players.find((p) => !p.bot);
  return leader ? `${leader.name} staat bovenaan` : 'Nog geen potjes';
}

const plural = (n: number, one: string, more: string) => `${n}\u00a0${n === 1 ? one : more}`;

/**
 * Ranglijst op het startscherm: wie het best speelt, los van hoe vaak (een Elo-score, zie de server). Ingeklapt tot
 * een kop met je eigen plek of wie er bovenaan staat; open of dicht wordt op dit apparaat onthouden.
 */
export function Ranking({ ranking, me, initialOpen }: { ranking: RankingResult | null; me?: string; initialOpen?: boolean }) {
  const [open, setOpen] = useState(() => initialOpen ?? loadRankingOpen());
  const [all, setAll] = useState(false);
  const players = ranking?.players ?? [];
  const places = rankingPlaces(players);
  const shown = all ? players : players.slice(0, RANKING_SHOWN);
  const toggle = () => {
    setOpen(!open);
    saveRankingOpen(!open);
  };
  return (
    <section className="panel live-games collapsible ladder" aria-labelledby="ladder-title">
      <h2 className="live-toggle-h">
        <button type="button" className="live-toggle" id="ladder-title" aria-expanded={open} aria-controls="ladder-body" onClick={toggle}>
          <TrophyIcon />
          <span className="live-toggle-title">Ranglijst</span>
          <span className="live-toggle-hint">{rankingHint(ranking, me)}</span>
          <svg className="menu-chevron" viewBox="0 0 12 8" width="12" height="8" aria-hidden>
            <path d="M1.5 1.5 6 6l4.5-4.5" />
          </svg>
        </button>
      </h2>
      {open && (
        <div id="ladder-body" className="live-unlock ladder-body">
          <p className="muted small">Wie speelt het best? De score zegt hoe goed je speelt, niet hoe vaak.</p>
          {players.length === 0 ? (
            <p className="muted small">
              {ranking ? 'Nog geen afgelopen potjes. Na het eerste potje staat hier wie er bovenaan staat.' : 'De ranglijst wordt geladen…'}
            </p>
          ) : (
            <ol className="ladder-list">
              {shown.map((p, i) => {
                const place = places[i] ?? null;
                const isMe = !p.bot && !!me && sameName(p.name, me);
                const provisional = p.games < RANKING_PROVISIONAL_GAMES;
                return (
                  <li
                    key={p.bot ? `bot:${p.bot}` : `naam:${p.name}`}
                    className={`ladder-row${p.bot ? ' is-bot' : ''}${isMe ? ' is-me' : ''}`}
                  >
                    <span className={`ladder-place${place !== null && place <= 3 ? ` medal-${place}` : ''}`} aria-hidden={place === null}>
                      {place ?? '·'}
                    </span>
                    <span className="ladder-who">
                      <span className="ladder-name">
                        {p.bot ? `Bot ${p.name.toLocaleLowerCase('nl')}` : p.name}
                        {isMe && <span className="badge">jij</span>}
                        {provisional && !p.bot && (
                          <span
                            className="badge muted-badge"
                            title={`Minder dan ${RANKING_PROVISIONAL_GAMES} potjes: de score kan nog flink bewegen.`}
                          >
                            voorlopig
                          </span>
                        )}
                      </span>
                      <span className="ladder-games">
                        {plural(p.games, 'potje', 'potjes')} · {p.wins}&nbsp;gewonnen
                      </span>
                    </span>
                    <span
                      className="ladder-score"
                      title={`${p.rating - RANKING_START >= 0 ? '+' : ''}${p.rating - RANKING_START} ten opzichte van de start`}
                    >
                      {p.rating}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {players.length > RANKING_SHOWN && (
            <button type="button" className="link-button ladder-more" onClick={() => setAll(!all)}>
              {all ? 'Minder tonen' : `Toon iedereen (${players.length})`}
            </button>
          )}
          <details className="ladder-how">
            <summary>Hoe werkt de score?</summary>
            <p>
              Iedereen begint op {RANKING_START}. Na elk potje word je vergeleken met elke tegenstander aan tafel: eindig je hoger, dan
              krijg je punten van die speler; eindig je lager, dan lever je er in. Hoeveel hangt af van hoe sterk die tegenstander is:
              winnen van een sterke speler levert veel op, van een zwakke weinig.
            </p>
            <p>
              Vaak spelen levert dus niets extra op: wie even vaak wint als verliest, blijft rond {RANKING_START}. Na een paar potjes ligt
              je score redelijk vast; daarvoor staat er &quot;voorlopig&quot; bij.
            </p>
            <p>
              Bots staan er per niveau tussen, zonder plek: zo zie je hoe je het tegen ze doet, en winnen van makkelijke bots levert weinig
              op. Spelers herken je aan hun naam. Trainingspotjes tellen niet mee; wie uit een spel stapt, eindigt als laatste.
            </p>
          </details>
        </div>
      )}
    </section>
  );
}

const TrophyIcon = () => (
  <svg className="lock-icon ladder-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden>
    <path d="M4.5 2.5h7v3.2a3.5 3.5 0 0 1-7 0z" />
    <path d="M4.5 3.5H2.5v1a2.5 2.5 0 0 0 2.3 2.5M11.5 3.5h2v1a2.5 2.5 0 0 1-2.3 2.5" />
    <path d="M8 9.2v2.6M5.5 13.5h5M6.3 13.5l.5-1.7h2.4l.5 1.7" />
  </svg>
);
