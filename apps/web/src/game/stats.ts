import { emptyResources, RESOURCES, type GameEvent, type PlayerId, type ResourceCount } from '@catan-online/engine';

export interface PlayerStats {
  /** Opbrengst van dobbelworpen en de opbouwronde, per grondstof. */
  produced: ResourceCount;
  /** Kaarten gekregen via monopolie en uitvinding. */
  fromDevCards: number;
  /** Kaarten die deze speler stal / die van deze speler gestolen werden. */
  stole: number;
  lostToRobber: number;
  /** Kaarten afgelegd bij een 7. */
  discarded: number;
  /** Kaarten verloren door een monopolie van een ander. */
  lostToMonopoly: number;
  bankTrades: number;
  playerTrades: number;
  /** Hoe vaak deze speler gooide, en hoe vaak dat een 7 was. */
  rolls: number;
  sevens: number;
  robberMoves: number;
}

export interface GameStats {
  players: PlayerStats[];
  /** Alle dobbeltotalen in volgorde. */
  rolls: number[];
  /** Totale opbrengst per speler (som van `produced`). */
  totals: number[];
}

function emptyStats(): PlayerStats {
  return {
    produced: emptyResources(),
    fromDevCards: 0,
    stole: 0,
    lostToRobber: 0,
    discarded: 0,
    lostToMonopoly: 0,
    bankTrades: 0,
    playerTrades: 0,
    rolls: 0,
    sevens: 0,
    robberMoves: 0,
  };
}

const sum = (r: Partial<ResourceCount>) => RESOURCES.reduce((n, k) => n + (r[k] ?? 0), 0);

/**
 * Leidt statistieken af uit de (eventueel gefilterde) events. Werkt ook met
 * events zoals een tegenstander ze ziet: van gestolen kaarten tellen we alleen
 * het aantal, niet de soort.
 */
export function computeStats(events: GameEvent[], playerCount: number): GameStats {
  const players = Array.from({ length: playerCount }, emptyStats);
  const at = (p: PlayerId) => players[p] ?? emptyStats();
  const rolls: number[] = [];

  for (const e of events) {
    switch (e.type) {
      case 'setupResources':
        for (const r of RESOURCES) at(e.player).produced[r] += e.resources[r];
        break;
      case 'resourcesProduced':
        e.gains.forEach((g, p) => {
          for (const r of RESOURCES) at(p).produced[r] += g[r];
        });
        break;
      case 'diceRolled': {
        const total = e.dice[0] + e.dice[1];
        rolls.push(total);
        at(e.player).rolls++;
        if (total === 7) at(e.player).sevens++;
        break;
      }
      case 'stolen':
        at(e.thief).stole++;
        at(e.victim).lostToRobber++;
        break;
      case 'discarded':
        at(e.player).discarded += sum(e.resources);
        break;
      case 'robberMoved':
        at(e.player).robberMoves++;
        break;
      case 'monopolyResolved':
        e.taken.forEach((n, p) => {
          at(p).lostToMonopoly += n;
          at(e.player).fromDevCards += n;
        });
        break;
      case 'yearOfPlentyResolved':
        at(e.player).fromDevCards += 2;
        break;
      case 'bankTraded':
        at(e.player).bankTrades++;
        break;
      case 'tradeCompleted':
        at(e.from).playerTrades++;
        at(e.partner).playerTrades++;
        break;
      default:
        break;
    }
  }

  return { players, rolls, totals: players.map((p) => sum(p.produced)) };
}
