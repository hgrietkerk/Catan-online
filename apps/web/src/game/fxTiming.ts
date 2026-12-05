/**
 * Het draaiboek van de effecten, in seconden na de zet. De effectenlaag (`fx.ts`) en de geluiden
 * (`sfx.ts`) lezen allebei hieruit, zodat je de klap hoort op het moment dat het huis neerkomt en de
 * zwoesj op het moment dat de kaart opstijgt.
 */
export const FX_TIMING = {
  /** De oogst begint pas als de dobbelstenen uitgerold zijn (zie eil-dice, 0,65 s). */
  produceDelay: 0.55,
  /** Een dorp of stad valt in ±0,27 s op zijn plek (zie eil-drop): dan de klap. */
  impact: 0.27,
  /** Een weg: stof en grind langs de weg, stap voor stap … */
  roadStep: 0.05,
  roadSteps: 9,
  /** … en dan de klap in het midden. */
  roadBang: 0.5,
  /** Na het oplichten van de tegel vertrekken de kaarten één voor één … */
  cardStart: 0.35,
  cardGap: 0.13,
  /** … en vliegen zo lang. */
  cardFlight: 0.95,
  /** Een vuurpijl stijgt zo lang op, dan de knal. */
  rocketFlight: 0.45,
  /** Vuurpijlen bij een dorp of stad: na de klap, met tussenpozen. */
  buildShotDelay: 0.15,
  buildShotGap: 0.22,
  /** Vuurpijlen bij extra punten. */
  pointsShotDelay: 0.1,
  pointsShotGap: 0.25,
  /** De vuurwerkshow bij winst. */
  winShots: 10,
  winShotGap: 0.22,
} as const;

/** Hoeveel vuurpijlen bij een dorp of stad (geen bij het dorp van een ander). */
export function buildShots(city: boolean, mine: boolean): number {
  return city ? (mine ? 3 : 1) : mine ? 2 : 0;
}

/** Hoeveel vuurpijlen bij extra punten. */
export function pointsShots(mine: boolean): number {
  return mine ? 4 : 2;
}
