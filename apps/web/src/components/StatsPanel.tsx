import { RESOURCES, type PlayerView } from '@catan-online/engine';
import { RESOURCE_ICON, RESOURCE_LABEL } from '../game/labels';
import type { GameStats } from '../game/stats';
import { PlayerDot } from './Panels';

interface Props {
  stats: GameStats;
  names: string[];
  view: PlayerView;
}

/** Tabellen met opbrengst per grondstof en overige tellingen per speler. */
export function StatsPanel({ stats, names, view }: Props) {
  const maxTotal = Math.max(0, ...stats.totals);
  return (
    <div className="stats">
      <table>
        <caption>Opbrengst (dobbelstenen en opbouw)</caption>
        <thead>
          <tr>
            <th scope="col">Speler</th>
            {RESOURCES.map((r) => (
              <th key={r} scope="col" title={RESOURCE_LABEL[r]}>
                <span aria-hidden>{RESOURCE_ICON[r]}</span>
                <span className="visually-hidden">{RESOURCE_LABEL[r]}</span>
              </th>
            ))}
            <th scope="col">Totaal</th>
          </tr>
        </thead>
        <tbody>
          {view.players.map((p) => (
            <tr key={p.id}>
              <th scope="row">
                <PlayerDot player={p.id} /> {names[p.id]}
              </th>
              {RESOURCES.map((r) => (
                <td key={r}>{stats.players[p.id]!.produced[r]}</td>
              ))}
              <td className={stats.totals[p.id] === maxTotal && maxTotal > 0 ? 'best' : undefined}>{stats.totals[p.id]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <table>
        <caption>Rover, ruilen en kaarten</caption>
        <thead>
          <tr>
            <th scope="col">Speler</th>
            <th scope="col" title="Kaarten gestolen van anderen">Gestolen</th>
            <th scope="col" title="Kaarten kwijt aan de rover">Beroofd</th>
            <th scope="col" title="Kaarten afgelegd bij een 7">Afgelegd</th>
            <th scope="col" title="Ruilen met spelers / met de bank">Ruilen</th>
            <th scope="col" title="Zelf een 7 gegooid">7&#8217;en</th>
          </tr>
        </thead>
        <tbody>
          {view.players.map((p) => {
            const s = stats.players[p.id]!;
            return (
              <tr key={p.id}>
                <th scope="row">
                  <PlayerDot player={p.id} /> {names[p.id]}
                </th>
                <td>{s.stole}</td>
                <td>{s.lostToRobber + s.lostToMonopoly}</td>
                <td>{s.discarded}</td>
                <td>
                  {s.playerTrades} / {s.bankTrades}
                </td>
                <td>{s.sevens}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">"Beroofd" telt ook kaarten die via een monopolie van een ander weggingen.</p>
    </div>
  );
}

/** Korte samenvatting voor het eindscherm. */
export function FinalSummary({ stats, names, view }: Props) {
  const ranked = [...view.players].sort((a, b) => (b.finalPoints ?? b.publicPoints) - (a.finalPoints ?? a.publicPoints));
  return (
    <table className="stats final">
      <thead>
        <tr>
          <th scope="col">Speler</th>
          <th scope="col">Punten</th>
          <th scope="col">Opbrengst</th>
          <th scope="col">Ridders</th>
          <th scope="col">Route</th>
        </tr>
      </thead>
      <tbody>
        {ranked.map((p) => (
          <tr key={p.id} className={p.id === view.winner ? 'winner' : undefined}>
            <th scope="row">
              <PlayerDot player={p.id} /> {names[p.id]}
            </th>
            <td>{p.finalPoints ?? p.publicPoints}</td>
            <td>{stats.totals[p.id]}</td>
            <td>{p.knightsPlayed}</td>
            <td>{p.longestRoadLength}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
