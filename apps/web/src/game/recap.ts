import type { BoardLayout, EdgeId, GameEvent, PlayerId, VertexId } from '@catan-online/engine';
import { DEV_CARD_LABEL, formatResources, RESOURCE_LABEL, TERRAIN_LABEL } from './labels';

export interface RecapItem {
  icon: string;
  text: string;
}

/** Wat één speler in één beurt deed, kort samengevat. */
export interface TurnRecap {
  /** Volgnummer van de beurt (na de opbouw). */
  index: number;
  player: PlayerId;
  items: RecapItem[];
  /** Nog bezig (de beurt is niet beëindigd). */
  ongoing: boolean;
  /** Wat deze speler bouwde (om op het bord te laten oplichten). */
  vertices: VertexId[];
  edges: EdgeId[];
}

const SETUP = new Set<GameEvent['type']>(['settlementPlaced', 'roadPlaced', 'setupResources']);

const plural = (n: number, een: string, meer: string) => (n === 1 ? `een ${een}` : `${n} ${meer}`);

/** "bouwde 2 wegen en een dorp en kocht een ontwikkelingskaart" */
function describeBuilds(built: { road: number; settlement: number; city: number; card: number }): string {
  const parts = [
    built.road > 0 ? plural(built.road, 'weg', 'wegen') : '',
    built.settlement > 0 ? plural(built.settlement, 'dorp', 'dorpen') : '',
    built.city > 0 ? plural(built.city, 'stad', 'steden') : '',
  ].filter(Boolean);
  const bought = built.card > 0 ? `kocht ${plural(built.card, 'ontwikkelingskaart', 'ontwikkelingskaarten')}` : '';
  const builtText = parts.length > 0 ? `bouwde ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} en ${parts.at(-1)}` : parts[0]}` : '';
  return [builtText, bought].filter(Boolean).join(' en ');
}
const count = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

/**
 * Deelt de events op in beurten en vat elke beurt samen ("gooide 8", "bouwde
 * 2 wegen en een dorp", "stal een kaart van jou"). De opbouwronde telt niet mee.
 * `me` krijgt "jij"/"jou" in de tekst.
 */
export function buildRecaps(events: GameEvent[], names: string[], me: PlayerId | null, board: BoardLayout): TurnRecap[] {
  const who = (p: PlayerId) => (p === me ? 'jij' : (names[p] ?? `Speler ${p + 1}`));
  const whom = (p: PlayerId) => (p === me ? 'jou' : (names[p] ?? `Speler ${p + 1}`));

  // De opbouwronde overslaan: alles tot de eerste "echte" zet.
  let start = 0;
  while (start < events.length && SETUP.has(events[start]!.type)) start++;

  const recaps: TurnRecap[] = [];
  let segment: GameEvent[] = [];
  const flush = (player: PlayerId, ongoing: boolean) => {
    if (segment.length === 0 && ongoing) return;
    recaps.push(summarize(recaps.length + 1, player, segment, ongoing));
    segment = [];
  };

  function summarize(index: number, player: PlayerId, evs: GameEvent[], ongoing: boolean): TurnRecap {
    const items: RecapItem[] = [];
    const vertices: VertexId[] = [];
    const edges: EdgeId[] = [];
    const built = { road: 0, settlement: 0, city: 0, card: 0 };
    let buildItem: RecapItem | null = null;
    let offers = 0;
    let deals = 0;
    const phaseBuilds = new Map<PlayerId, { road: number; settlement: number; city: number; card: number }>();
    for (const e of evs) {
      switch (e.type) {
        case 'diceRolled':
          items.push({ icon: '🎲', text: `gooide ${e.dice[0] + e.dice[1]}` });
          break;
        case 'resourcesProduced': {
          const parts: string[] = [];
          const own = e.gains[player];
          if (own && count(own) > 0) parts.push(`${player === me ? 'jij kreeg' : 'kreeg'} ${formatResources(own)}`);
          const mine = me !== null && me !== player ? e.gains[me] : undefined;
          if (mine && count(mine) > 0) parts.push(`jij kreeg ${formatResources(mine)}`);
          const others = e.gains.filter((g, p) => p !== player && p !== me && count(g) > 0).length;
          if (others > 0) parts.push(`${others === 1 ? 'nog iemand kreeg' : `${others} anderen kregen`} ook iets`);
          items.push({ icon: '📦', text: parts.length > 0 ? parts.join('; ') : 'niemand kreeg grondstoffen' });
          break;
        }
        case 'discarded':
          items.push({
            icon: '🗑️',
            text: e.player === me ? `jij legde ${formatResources(e.resources)} af` : `${who(e.player)} legde ${count(e.resources)} kaarten af`,
          });
          break;
        case 'robberMoved': {
          const tile = board.hexes[e.hex];
          const where = tile ? `${TERRAIN_LABEL[tile.terrain].toLowerCase()}${tile.number ? ` ${tile.number}` : ''}` : 'een tegel';
          items.push({ icon: '🦹', text: `zette de rover op ${where}` });
          break;
        }
        case 'stolen':
          items.push({
            icon: '🫳',
            text: `stal ${e.resource ? `1 ${RESOURCE_LABEL[e.resource]}` : 'een kaart'} van ${whom(e.victim)}`,
          });
          break;
        case 'settlementPlaced':
        case 'roadPlaced':
        case 'cityBuilt':
        case 'devCardBought': {
          if (e.player !== me) {
            if (e.type === 'settlementPlaced' || e.type === 'cityBuilt') vertices.push(e.vertex);
            if (e.type === 'roadPlaced') edges.push(e.edge);
          }
          if (e.player !== player) {
            // Gebouwd in de bouwronde door een ander (5–6 spelers).
            const c = phaseBuilds.get(e.player) ?? { road: 0, settlement: 0, city: 0, card: 0 };
            if (e.type === 'settlementPlaced') c.settlement++;
            else if (e.type === 'cityBuilt') c.city++;
            else if (e.type === 'roadPlaced') c.road++;
            else c.card++;
            phaseBuilds.set(e.player, c);
            break;
          }
          if (e.type === 'settlementPlaced') built.settlement++;
          else if (e.type === 'cityBuilt') built.city++;
          else if (e.type === 'roadPlaced') built.road++;
          else built.card++;
          if (!buildItem) {
            buildItem = { icon: '🔨', text: '' };
            items.push(buildItem);
          }
          break;
        }
        case 'devCardPlayed':
          items.push({ icon: '🃏', text: `speelde ${DEV_CARD_LABEL[e.card]}` });
          break;
        case 'monopolyResolved': {
          const total = e.taken.reduce((a, b) => a + b, 0);
          const fromMe = me !== null ? (e.taken[me] ?? 0) : 0;
          items.push({
            icon: '💰',
            text: `pakte ${total} ${RESOURCE_LABEL[e.resource]}${fromMe > 0 ? ` (${fromMe} van jou)` : ''}`,
          });
          break;
        }
        case 'yearOfPlentyResolved':
          items.push({ icon: '🎁', text: `nam ${e.resources.map((r) => RESOURCE_LABEL[r]).join(' en ')} uit de bank` });
          break;
        case 'bankTraded':
          items.push({
            icon: '🏦',
            text: `ruilde ${e.giveCount} ${RESOURCE_LABEL[e.give]} met de bank voor 1 ${RESOURCE_LABEL[e.receive]}`,
          });
          break;
        case 'tradeOffered':
          offers++;
          break;
        case 'tradeCompleted':
          deals++;
          items.push({
            icon: '🤝',
            text: `ruilde met ${whom(e.partner === player ? e.from : e.partner)}: gaf ${formatResources(e.partner === player ? e.receive : e.give)}, kreeg ${formatResources(e.partner === player ? e.give : e.receive)}`,
          });
          break;
        case 'longestRoadChanged':
          if (e.player === player) items.push({ icon: '🛤️', text: `pakte de langste handelsroute (${e.length})` });
          break;
        case 'largestArmyChanged':
          if (e.player === player) items.push({ icon: '⚔️', text: `pakte de grootste riddermacht (${e.knights})` });
          break;
        case 'gameWon':
          items.push({ icon: '🏆', text: `won het spel met ${e.points} punten!` });
          break;
        default:
          break;
      }
    }
    if (buildItem) (buildItem as RecapItem).text = describeBuilds(built);
    for (const [q, c] of phaseBuilds) {
      items.push({ icon: '🧱', text: `bouwronde: ${who(q)} ${describeBuilds(c)}` });
    }
    if (offers > 0 && deals === 0 && !ongoing) items.push({ icon: '💬', text: 'deed een ruilaanbod, maar er kwam geen ruil' });
    if (!ongoing && items.every((i) => i.icon === '🎲' || i.icon === '📦' || i.icon === '🧱')) items.push({ icon: '⏭️', text: 'deed verder niets' });
    return { index, player, items, ongoing, vertices, edges };
  }

  let current: PlayerId | null = null;
  for (let i = start; i < events.length; i++) {
    const e = events[i]!;
    if (e.type === 'turnEnded') {
      flush(e.player, false);
      current = e.next;
      continue;
    }
    if (current === null && e.type === 'diceRolled') current = e.player;
    segment.push(e);
  }
  if (current !== null) flush(current, true);
  return recaps;
}

/**
 * De beurten die voor `me` interessant zijn: alles van anderen sinds `me` zelf
 * voor het laatst aan de beurt was (inclusief de beurt die nu bezig is).
 * Voor een toeschouwer: de laatste twee.
 */
export function recapsSince(recaps: TurnRecap[], me: PlayerId | null): TurnRecap[] {
  if (me === null) return recaps.slice(-2);
  let from = 0;
  for (let i = recaps.length - 1; i >= 0; i--) {
    if (recaps[i]!.player === me && !recaps[i]!.ongoing) {
      from = i + 1;
      break;
    }
  }
  return recaps.slice(from).filter((r) => r.player !== me).slice(-4);
}
