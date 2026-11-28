import { RESOURCES, type Resource, type ResourceCount } from './types.js';

export const CARDS_PER_RESOURCE = 19;

export const COSTS = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, wool: 1, grain: 1 },
  city: { grain: 2, ore: 3 },
  devCard: { wool: 1, grain: 1, ore: 1 },
} as const satisfies Record<string, Partial<ResourceCount>>;

export function emptyResources(): ResourceCount {
  return { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
}

export function resources(partial: Partial<ResourceCount> = {}): ResourceCount {
  return { ...emptyResources(), ...partial };
}

export function isResource(value: unknown): value is Resource {
  return typeof value === 'string' && (RESOURCES as readonly string[]).includes(value);
}

/**
 * Zet een (mogelijk onbetrouwbaar) gedeeltelijk object om in een volledige
 * telling. Geeft `null` bij onbekende sleutels of niet-gehele/negatieve aantallen.
 */
export function normalizeResources(partial: unknown): ResourceCount | null {
  if (typeof partial !== 'object' || partial === null || Array.isArray(partial)) return null;
  const result = emptyResources();
  for (const [key, value] of Object.entries(partial)) {
    if (!isResource(key)) return null;
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return null;
    result[key] = value;
  }
  return result;
}

export function totalResources(count: ResourceCount): number {
  return RESOURCES.reduce((sum, r) => sum + count[r], 0);
}

export function hasResources(hand: ResourceCount, cost: Partial<ResourceCount>): boolean {
  return RESOURCES.every((r) => hand[r] >= (cost[r] ?? 0));
}

export function addResources(target: ResourceCount, amount: Partial<ResourceCount>): void {
  for (const r of RESOURCES) target[r] += amount[r] ?? 0;
}

export function subtractResources(target: ResourceCount, amount: Partial<ResourceCount>): void {
  for (const r of RESOURCES) {
    target[r] -= amount[r] ?? 0;
    if (target[r] < 0) throw new Error(`Negatief aantal ${r}`);
  }
}

/** Verplaats grondstoffen van `from` naar `to` (bijv. hand → bank). */
export function transferResources(
  from: ResourceCount,
  to: ResourceCount,
  amount: Partial<ResourceCount>,
): void {
  subtractResources(from, amount);
  addResources(to, amount);
}
