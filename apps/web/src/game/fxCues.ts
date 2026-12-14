/**
 * Welke effecten horen bij nieuwe gebeurtenissen? Puur: gebeurtenissen + het bord erna → een lijst
 * met "cues" (bouwen, weg, oogst, punten, gewonnen). De effectenlaag zet ze om naar het scherm.
 */
import {
  graphForBoard,
  RESOURCES,
  type EdgeId,
  type GameEvent,
  type GameState,
  type PlayerId,
  type Resource,
  type Terrain,
  type VertexId,
} from '@catan-online/engine';

export type FxCue =
  /** `filmed`: er liep een bouwfilmpje; nu komt alleen nog de klap, "+1 punt" en het vuurwerk (zonder bouwvakkers). */
  | { kind: 'build'; piece: 'settlement' | 'city'; vertex: VertexId; player: PlayerId; filmed?: boolean }
  | { kind: 'road'; edge: EdgeId; player: PlayerId }
  | { kind: 'produce'; hexes: { hex: number; resource: Resource }[]; cards: { hex: number; resource: Resource; player: PlayerId }[] }
  | { kind: 'points'; player: PlayerId; text: string; edge: EdgeId | null }
  | { kind: 'won'; player: PlayerId };

/** Wat het bord na de gebeurtenissen nodig heeft (zowel `GameState` als `PlayerView` voldoen). */
export type FxBoard = Pick<GameState, 'board' | 'robber' | 'vertices'>;

const TERRAIN_RESOURCE: Partial<Record<Terrain, Resource>> = {
  forest: 'wood',
  hills: 'brick',
  pasture: 'wool',
  fields: 'grain',
  mountains: 'ore',
};

/**
 * Komen er zoveel gebeurtenissen tegelijk bij, dan is het een inhaalslag (opnieuw verbonden, het hele
 * spel na binnenkomst): niets afspelen. Eén zet of worp is er hooguit een handvol.
 */
const CATCH_UP = 12;

/** Spelen we de nieuwe gebeurtenissen af? Niet bij een inhaalslag, en niet als er nog niets was en er ineens een stapel binnenkomt. */
export function shouldPlay(before: number, after: number): boolean {
  const added = after - before;
  if (added <= 0 || added > CATCH_UP) return false;
  return before > 0 || added <= 2;
}

/** Hooguit zoveel vliegende kaarten per worp (anders duurt het te lang). */
export const MAX_FLYING_CARDS = 16;

export function fxCues(events: GameEvent[], board: FxBoard): FxCue[] {
  const cues: FxCue[] = [];
  let lastRoad: EdgeId | null = null;
  for (const e of events) {
    switch (e.type) {
      case 'settlementPlaced':
        cues.push({ kind: 'build', piece: 'settlement', vertex: e.vertex, player: e.player });
        break;
      case 'cityBuilt':
        cues.push({ kind: 'build', piece: 'city', vertex: e.vertex, player: e.player });
        break;
      case 'roadPlaced':
        lastRoad = e.edge;
        cues.push({ kind: 'road', edge: e.edge, player: e.player });
        break;
      case 'resourcesProduced': {
        const cue = produceCue(e.roll, e.gains, board);
        if (cue) cues.push(cue);
        break;
      }
      case 'longestRoadChanged':
        if (e.player !== null) cues.push({ kind: 'points', player: e.player, text: '+2 punten', edge: lastRoad });
        break;
      case 'largestArmyChanged':
        if (e.player !== null) cues.push({ kind: 'points', player: e.player, text: '+2 punten', edge: null });
        break;
      case 'gameWon':
        cues.push({ kind: 'won', player: e.player });
        break;
      default:
        break;
    }
  }
  return cues;
}

/**
 * De tegels met het gegooide getal (niet onder de rover) en per speler de kaarten die hij kreeg, elk
 * vanaf de tegel waar ze vandaan komen. Kreeg iemand minder (de bank raakte op), dan vliegen er ook minder.
 */
function produceCue(roll: number, gains: Partial<Record<Resource, number>>[], board: FxBoard): FxCue | null {
  const graph = graphForBoard(board.board);
  const hexes: { hex: number; resource: Resource }[] = [];
  board.board.hexes.forEach((tile, hex) => {
    const resource = TERRAIN_RESOURCE[tile.terrain];
    if (tile.number === roll && hex !== board.robber && resource) hexes.push({ hex, resource });
  });
  if (hexes.length === 0) return null;
  const left = gains.map((g) => Object.fromEntries(RESOURCES.map((r) => [r, g[r] ?? 0])) as Record<Resource, number>);
  const cards: { hex: number; resource: Resource; player: PlayerId }[] = [];
  for (const { hex, resource } of hexes) {
    for (const v of graph.hexes[hex]!.vertices) {
      const b = board.vertices[v];
      if (!b) continue;
      const mine = left[b.owner];
      for (let n = b.kind === 'city' ? 2 : 1; n > 0 && mine && mine[resource] > 0 && cards.length < MAX_FLYING_CARDS; n--) {
        mine[resource]--;
        cards.push({ hex, resource, player: b.owner });
      }
    }
  }
  return { kind: 'produce', hexes, cards };
}
