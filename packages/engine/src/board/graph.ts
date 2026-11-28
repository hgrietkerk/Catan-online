import type { EdgeId, HexId, VertexId } from '../types.js';

/** Axiale coördinaat van een zeshoek ("pointy-top" oriëntatie). */
export interface AxialCoord {
  q: number;
  r: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface GraphHex {
  id: HexId;
  coord: AxialCoord;
  /** Middelpunt in bordeenheden (zeshoek met straal 1; y wijst omlaag). */
  center: Point;
  /** De 6 hoekpunten, met de klok mee vanaf de bovenste punt. */
  vertices: VertexId[];
  /** De 6 randen; rand i ligt tussen `vertices[i]` en `vertices[(i+1) % 6]`. */
  edges: EdgeId[];
  /** Aangrenzende tegels (die een rand delen). */
  neighbors: HexId[];
}

export interface GraphVertex {
  id: VertexId;
  position: Point;
  hexes: HexId[];
  edges: EdgeId[];
  /** Hoekpunten op één rand afstand. */
  neighbors: VertexId[];
}

export interface GraphEdge {
  id: EdgeId;
  vertices: [VertexId, VertexId];
  hexes: HexId[];
}

export interface BoardGraph {
  hexes: GraphHex[];
  vertices: GraphVertex[];
  edges: GraphEdge[];
  /** Randen aan de kust (grenzen aan precies één landtegel), rond het bord gesorteerd. */
  coastalEdges: EdgeId[];
}

const SQRT3 = Math.sqrt(3);

export function hexCenter({ q, r }: AxialCoord): Point {
  return { x: SQRT3 * (q + r / 2), y: 1.5 * r };
}

function corner(center: Point, i: number): Point {
  const angle = ((60 * i - 90) * Math.PI) / 180;
  return { x: center.x + Math.cos(angle), y: center.y + Math.sin(angle) };
}

const pointKey = (p: Point) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;

/**
 * Bouwt de volledige graaf (tegels, hoekpunten, randen en hun buren) voor een
 * verzameling zeshoeken. Hoekpunten en randen die door meerdere tegels gedeeld
 * worden krijgen één id. Nummering is deterministisch in de volgorde van `coords`.
 */
export function buildGraph(coords: AxialCoord[]): BoardGraph {
  const vertexIds = new Map<string, VertexId>();
  const vertices: GraphVertex[] = [];
  const edgeIds = new Map<string, EdgeId>();
  const edges: GraphEdge[] = [];

  const hexes: GraphHex[] = coords.map((coord, id) => {
    const center = hexCenter(coord);
    const hexVertices: VertexId[] = [];
    for (let i = 0; i < 6; i++) {
      const position = corner(center, i);
      const key = pointKey(position);
      let vid = vertexIds.get(key);
      if (vid === undefined) {
        vid = vertices.length;
        vertexIds.set(key, vid);
        vertices.push({ id: vid, position, hexes: [], edges: [], neighbors: [] });
      }
      vertices[vid]!.hexes.push(id);
      hexVertices.push(vid);
    }

    const hexEdges: EdgeId[] = [];
    for (let i = 0; i < 6; i++) {
      const a = hexVertices[i]!;
      const b = hexVertices[(i + 1) % 6]!;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      let eid = edgeIds.get(key);
      if (eid === undefined) {
        eid = edges.length;
        edgeIds.set(key, eid);
        edges.push({ id: eid, vertices: a < b ? [a, b] : [b, a], hexes: [] });
        vertices[a]!.edges.push(eid);
        vertices[b]!.edges.push(eid);
        vertices[a]!.neighbors.push(b);
        vertices[b]!.neighbors.push(a);
      }
      edges[eid]!.hexes.push(id);
      hexEdges.push(eid);
    }

    return { id, coord, center, vertices: hexVertices, edges: hexEdges, neighbors: [] };
  });

  for (const edge of edges) {
    if (edge.hexes.length === 2) {
      const [h1, h2] = edge.hexes as [HexId, HexId];
      hexes[h1]!.neighbors.push(h2);
      hexes[h2]!.neighbors.push(h1);
    }
  }

  const midAngle = (e: GraphEdge) => {
    const [a, b] = e.vertices.map((v) => vertices[v]!.position) as [Point, Point];
    return Math.atan2((a.y + b.y) / 2, (a.x + b.x) / 2);
  };
  const coastalEdges = edges
    .filter((e) => e.hexes.length === 1)
    .sort((e1, e2) => midAngle(e1) - midAngle(e2))
    .map((e) => e.id);

  return { hexes, vertices, edges, coastalEdges };
}

/** De 19 posities van het basisbord (zeshoek met straal 2), rij voor rij van boven. */
export const STANDARD_COORDS: AxialCoord[] = (() => {
  const coords: AxialCoord[] = [];
  for (let r = -2; r <= 2; r++) {
    for (let q = Math.max(-2, -r - 2); q <= Math.min(2, -r + 2); q++) coords.push({ q, r });
  }
  return coords;
})();

export const STANDARD_GRAPH: BoardGraph = buildGraph(STANDARD_COORDS);

/**
 * Indexen in `coastalEdges` waar een haven ligt. Afstanden 3-4-3-3-4-3-3-4-3
 * rond de 30 kustranden, zodat havens nooit een hoekpunt delen.
 */
export const STANDARD_PORT_SLOTS: number[] = [0, 3, 7, 10, 13, 17, 20, 23, 27];

export function otherVertex(graph: BoardGraph, edge: EdgeId, vertex: VertexId): VertexId {
  const [a, b] = graph.edges[edge]!.vertices;
  return a === vertex ? b : a;
}
