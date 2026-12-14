/**
 * Effectenmotor voor het bord: vonken, confetti, stof, schokgolven, lichtbundels, vuurwerk, "+1 punt",
 * kaarten die in een boog naar een speler vliegen en het schudden van het bord.
 *
 * Geen DOM: alles in schermpixels (CSS-px) en seconden. De effectenlaag (`FxLayer`) zet bordplekken om
 * naar het scherm, roept de effecten aan, laat de tijd lopen (`step`) en tekent (`draw`) op een canvas.
 * Effecten van jezelf zijn vol, die van anderen kleiner (geen vuurwerk bij een dorp, minder schudden).
 */
import type { Resource } from '@catan-online/engine';
import { buildShots, FX_TIMING as T, pointsShots } from './fxTiming';

export interface Pt {
  x: number;
  y: number;
}

type ParticleKind = 'spark' | 'confetti' | 'dust';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Zwaartekracht (px/s²; negatief stijgt op). */
  g: number;
  /** Afremming per 1/60 s. */
  drag: number;
  life: number;
  max: number;
  size: number;
  color: string;
  kind: ParticleKind;
  rot: number;
  vr: number;
}

interface Ring {
  x: number;
  y: number;
  start: number;
  dur: number;
  r0: number;
  r1: number;
  color: string;
  width: number;
  /** Platgedrukt (ligt op het bord). */
  flat: number;
}

interface Beam {
  x: number;
  y: number;
  start: number;
  dur: number;
  width: number;
  height: number;
}

interface Label {
  x: number;
  y: number;
  start: number;
  dur: number;
  text: string;
  color: string;
  size: number;
}

interface Flight {
  from: Pt;
  to: Pt;
  ctrl: Pt;
  start: number;
  dur: number;
  resource: Resource;
  size: number;
  /** Geland: dan gaat de teller in je hand (of bij de stoel) omhoog. */
  onLand?: () => void;
}

interface Rocket {
  from: Pt;
  to: Pt;
  start: number;
  dur: number;
  color: string;
  power: number;
}

interface Timer {
  at: number;
  run: () => void;
}

/** Kleur per grondstof, gelijk aan de kaarten in de hand. */
export const RESOURCE_FX_COLOR: Record<Resource, string> = {
  wood: '#2b6a3b',
  brick: '#bf6239',
  wool: '#7fb85c',
  grain: '#e1b944',
  ore: '#7b818b',
};

const GOLD = '#ffd23f';
const CREAM = '#fbf6e9';
const SAND = ['#d9c39a', '#bfa57a'];
const TAU = Math.PI * 2;

/** Nooit meer deeltjes tegelijk dan dit (telefoons, snelle bots). */
export const PARTICLE_LIMIT = 900;

export interface FxOptions {
  /** Jouw eigen zet: het volle effect. Anders een kleinere versie. */
  mine: boolean;
}

export class FxWorld {
  /** Klok van de wereld (s). */
  t = 0;
  /** Straal van een tegel op het scherm (px): maat voor ringen, bundels en snelheden. */
  unit = 50;
  /** Minder deeltjes op een klein scherm (0..1). */
  density = 1;
  /** Hoe hard het bord nu schudt (px). */
  shake = 0;
  /** Witte flits over het scherm (0..1). */
  flash = 0;

  readonly particles: Particle[] = [];
  readonly rings: Ring[] = [];
  readonly beams: Beam[] = [];
  readonly labels: Label[] = [];
  readonly flights: Flight[] = [];
  readonly rockets: Rocket[] = [];
  private readonly timers: Timer[] = [];

  constructor(private readonly random: () => number = Math.random) {}

  /** Is er nog iets te zien of te doen? Zo niet, dan kan de tekenlus stoppen. */
  get busy(): boolean {
    return (
      this.particles.length + this.rings.length + this.beams.length + this.labels.length + this.flights.length + this.rockets.length + this.timers.length > 0 ||
      this.shake > 0.3 ||
      this.flash > 0.01
    );
  }

  /** Schaal ten opzichte van een tegel van 50 px (snelheden en afstanden), binnen redelijke grenzen. */
  private get sc(): number {
    return Math.min(1.6, Math.max(0.5, this.unit / 50));
  }

  private rnd(a: number, b: number): number {
    return a + this.random() * (b - a);
  }

  /** `run` over `delay` seconden. */
  after(delay: number, run: () => void) {
    this.timers.push({ at: this.t + delay, run });
  }

  /** Verschuiving van het bord voor dit beeld (schudden). */
  shakeOffset(): Pt {
    if (this.shake <= 0.3) return { x: 0, y: 0 };
    return { x: this.rnd(-this.shake, this.shake), y: this.rnd(-this.shake, this.shake) };
  }

  // ---------- Bouwstenen ----------

  spark(at: Pt, n: number, colors: string[], speed: number, extra: Partial<Particle> = {}) {
    const count = Math.round(n * this.density);
    for (let i = 0; i < count && this.particles.length < PARTICLE_LIMIT; i++) {
      const a = this.rnd(0, TAU);
      const v = this.rnd(speed * 0.3, speed) * this.sc;
      this.particles.push({
        x: at.x,
        y: at.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        g: 260 * this.sc,
        drag: 0.98,
        life: 0,
        max: this.rnd(0.5, 1.1),
        size: this.rnd(2, 4.5),
        color: colors[i % colors.length]!,
        kind: 'spark',
        rot: this.rnd(0, TAU),
        vr: this.rnd(-9, 9),
        ...extra,
      });
    }
  }

  /** Confetti die omhoog spat en dwarrelend valt. */
  confetti(at: Pt, n: number, colors: string[]) {
    const count = Math.round(n * this.density);
    for (let i = 0; i < count && this.particles.length < PARTICLE_LIMIT; i++) {
      const a = this.rnd(-Math.PI * 0.9, -Math.PI * 0.1);
      const v = this.rnd(200, 620) * this.sc;
      this.particles.push({
        x: at.x,
        y: at.y - 10 * this.sc,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        g: 620 * this.sc,
        drag: 0.97,
        life: 0,
        max: this.rnd(1.2, 2.2),
        size: this.rnd(3, 6) * Math.max(0.7, this.sc),
        color: colors[i % colors.length]!,
        kind: 'confetti',
        rot: this.rnd(0, TAU),
        vr: this.rnd(-10, 10),
      });
    }
  }

  /** Een stofwolk die opzij waaiert en vervaagt. */
  dust(at: Pt, n: number) {
    const count = Math.round(n * this.density);
    for (let i = 0; i < count && this.particles.length < PARTICLE_LIMIT; i++) {
      const a = this.rnd(0, TAU);
      const v = this.rnd(60, 190) * this.sc;
      this.particles.push({
        x: at.x,
        y: at.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.45 - 20,
        g: -30,
        drag: 0.93,
        life: 0,
        max: this.rnd(0.6, 1.1),
        size: this.rnd(5, 10) * this.sc,
        color: SAND[i % 2]!,
        kind: 'dust',
        rot: 0,
        vr: 0,
      });
    }
  }

  /** Schokgolf: een ring die uitdijt en vervaagt (`r1` < `r0`: krimpt naar een plek toe). */
  ring(at: Pt, r0: number, r1: number, dur: number, color: string, width: number, delay = 0) {
    this.rings.push({ x: at.x, y: at.y, start: this.t + delay, dur, r0, r1, color, width, flat: 0.78 });
  }

  /** Lichtbundel die van een plek omhoog straalt. */
  beam(at: Pt, delay = 0) {
    this.beams.push({ x: at.x, y: at.y, start: this.t + delay, dur: 1.3, width: this.unit * 0.75, height: this.unit * 5 });
  }

  /** Zwevende tekst ("+1 punt"). */
  label(at: Pt, text: string, color: string, size: number, delay = 0) {
    this.labels.push({ x: at.x, y: at.y, start: this.t + delay, dur: 1.6, text, color, size });
  }

  /** Vuurpijl: stijgt op van `from` en spat uiteen op `to`. */
  firework(from: Pt, to: Pt, color: string, delay = 0, power = 1) {
    this.rockets.push({ from, to, start: this.t + delay, dur: T.rocketFlight, color, power });
  }

  /** Een kaart die in een boog van `from` naar `to` vliegt. */
  flight(from: Pt, to: Pt, resource: Resource, delay = 0, dur: number = T.cardFlight, onLand?: () => void) {
    const lift = this.rnd(120, 220) * this.sc;
    this.flights.push({
      from,
      to,
      ctrl: { x: (from.x + to.x) / 2 + this.rnd(-60, 60) * this.sc, y: Math.min(from.y, to.y) - lift },
      start: this.t + delay,
      dur,
      resource,
      size: Math.max(0.75, Math.min(1.25, this.sc)),
      onLand,
    });
  }

  // ---------- Effecten voor het spel ----------

  /** Een dorp of stad: ring naar de plek, en bij het neerkomen een feestje. */
  build(piece: 'settlement' | 'city', at: Pt, color: string, { mine }: FxOptions) {
    const city = piece === 'city';
    const k = mine ? 1 : 0.45;
    const u = this.unit;
    this.ring(at, u * 1.1, 8, 0.3, GOLD, 4);
    // Het stuk valt in ±0,27 s op zijn plek (zie eil-drop): dan de klap.
    this.after(T.impact, () => {
      this.shake = Math.max(this.shake, (city ? 9 : 6) * (mine ? 1 : 0.35) * Math.min(1.2, this.sc));
      if (mine) this.flash = Math.max(this.flash, city ? 0.3 : 0.18);
      this.ring(at, 8, u * (city ? 2.4 : 1.6), 0.7, CREAM, 6);
      this.ring(at, 8, u * (city ? 1.8 : 1.2), 0.7, color, 4, 0.12);
      this.dust(at, 22 * k);
      this.confetti(at, (city ? 70 : 40) * k, [color, GOLD, CREAM, color]);
      this.beam(at);
      this.label({ x: at.x, y: at.y - u * 0.5 }, '+1 punt', GOLD, mine ? 22 : 17, 0.1);
      const shots = buildShots(city, mine);
      for (let i = 0; i < shots; i++) {
        const to = { x: at.x + this.rnd(-u * 1.6, u * 1.6), y: at.y - this.rnd(u * 1.2, u * 2.6) };
        this.firework(at, to, i % 2 ? GOLD : color, T.buildShotDelay + i * T.buildShotGap);
      }
    });
  }

  /** Een weg: stof en vonken langs de weg terwijl hij zich tekent, dan een klap in het midden. */
  road(a: Pt, b: Pt, color: string, { mine }: FxOptions) {
    const k = mine ? 1 : 0.5;
    for (let i = 0; i < T.roadSteps; i++) {
      const f = 0.17 + (0.66 * i) / (T.roadSteps - 1);
      const at = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      this.after(i * T.roadStep, () => {
        this.spark(at, 3 * k, ['#c9a877', '#e8d6b0'], 90, { kind: 'dust', g: -20, size: this.rnd(4, 8) * this.sc, max: 0.7 });
        this.spark(at, 2 * k, [color, GOLD], 170);
      });
    }
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.after(T.roadBang, () => {
      this.shake = Math.max(this.shake, 3 * (mine ? 1 : 0.4) * Math.min(1.2, this.sc));
      this.ring(mid, 6, this.unit * 0.8, 0.5, CREAM, 4);
      this.spark(mid, 18 * k, [color, CREAM, GOLD], 260, { kind: 'confetti', size: this.rnd(3, 5), max: 1.2, g: 420 * this.sc });
    });
  }

  /**
   * Oogst na een worp: op elke tegel die opbrengt een lichtbundel, een ring en vonken; daarna vliegen
   * de kaarten één voor één in een boog naar wie ze krijgt.
   */
  produce(hexes: { at: Pt; resource: Resource }[], cards: { from: Pt; to: Pt; resource: Resource; onLand?: () => void }[], delay = 0) {
    const u = this.unit;
    for (const h of hexes) {
      this.after(delay, () => {
        this.beam(h.at);
        this.ring(h.at, u * 0.2, u * 1.25, 0.9, GOLD, 5);
        this.spark(h.at, 18, [RESOURCE_FX_COLOR[h.resource], CREAM], 220, { g: 160 * this.sc });
      });
    }
    cards.forEach((c, i) => {
      this.flight({ x: c.from.x, y: c.from.y - u * 0.3 }, c.to, c.resource, delay + T.cardStart + i * T.cardGap, T.cardFlight, c.onLand);
    });
  }

  /** Extra punten (langste handelsroute, grootste riddermacht): tekst, ringen en vuurwerk. */
  points(at: Pt, text: string, color: string, { mine }: FxOptions) {
    const u = this.unit;
    this.ring(at, 8, u * 2, 0.8, GOLD, 5);
    this.beam(at);
    this.label({ x: at.x, y: at.y - u * 0.4 }, text, GOLD, mine ? 24 : 19);
    for (let i = 0; i < pointsShots(mine); i++) {
      const to = { x: at.x + this.rnd(-u * 2, u * 2), y: at.y - this.rnd(u * 1.4, u * 3) };
      this.firework(at, to, i % 2 ? GOLD : color, T.pointsShotDelay + i * T.pointsShotGap);
    }
  }

  /** Gewonnen: een flinke vuurwerkshow boven het bord. */
  celebrate(at: Pt, colors: string[]) {
    const u = this.unit;
    this.flash = Math.max(this.flash, 0.25);
    for (let i = 0; i < T.winShots; i++) {
      const from = { x: at.x + this.rnd(-u * 2.5, u * 2.5), y: at.y + u * 2 };
      const to = { x: from.x + this.rnd(-u, u), y: at.y - this.rnd(u * 0.5, u * 2.8) };
      this.firework(from, to, colors[i % colors.length] ?? GOLD, i * T.winShotGap, 1.3);
    }
  }

  private burst(at: Pt, color: string, power: number) {
    this.spark(at, 46 * power, [color, GOLD, '#fffbe8'], 330 * power, { g: 120 * this.sc, drag: 0.94, max: 1.3 });
    this.ring(at, 4, 90 * this.sc * power, 0.5, '#fffbe8', 3);
  }

  // ---------- Tijd ----------

  step(dt: number) {
    dt = Math.min(0.05, Math.max(0, dt));
    this.t += dt;
    const t = this.t;
    const f = dt * 60;
    for (let i = 0; i < this.timers.length; ) {
      if (t >= this.timers[i]!.at) this.timers.splice(i, 1)[0]!.run();
      else i++;
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life += dt;
      if (p.life > p.max) {
        this.particles.splice(i, 1);
        continue;
      }
      const drag = Math.pow(p.drag, f);
      p.vx *= drag;
      p.vy = p.vy * drag + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i]!;
      const p = (t - r.start) / r.dur;
      if (p < 0) continue;
      if (p >= 1) {
        this.rockets.splice(i, 1);
        this.burst(r.to, r.color, r.power);
        continue;
      }
      // Een spoor van vonkjes achter de pijl.
      const at = this.rocketAt(r, p);
      this.spark(at, 2, ['#fff3c4', r.color], 30, { g: 60 * this.sc, max: 0.4, size: this.rnd(1.2, 2.4) });
    }
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const q = this.flights[i]!;
      const p = (t - q.start) / q.dur;
      if (p < 0) continue;
      if (p >= 1) {
        this.flights.splice(i, 1);
        this.spark(q.to, 12, [RESOURCE_FX_COLOR[q.resource], GOLD], 190, { g: 80 * this.sc, max: 0.6 });
        q.onLand?.();
        continue;
      }
      const at = this.flightAt(q, p);
      this.spark(at, 2, [GOLD, RESOURCE_FX_COLOR[q.resource]], 20, { g: 0, drag: 0.95, max: this.rnd(0.3, 0.6), size: this.rnd(1.5, 3.5) });
    }
    const expire = <T extends { start: number; dur: number }>(list: T[]) => {
      for (let i = list.length - 1; i >= 0; i--) if (t - list[i]!.start >= list[i]!.dur) list.splice(i, 1);
    };
    expire(this.rings);
    expire(this.beams);
    expire(this.labels);
    this.shake = this.shake > 0.3 ? this.shake * Math.pow(0.88, f) : 0;
    this.flash = this.flash > 0.01 ? this.flash * Math.pow(0.82, f) : 0;
  }

  private rocketAt(r: Rocket, p: number): Pt {
    const e = 1 - Math.pow(1 - p, 2);
    return { x: r.from.x + (r.to.x - r.from.x) * e, y: r.from.y + (r.to.y - r.from.y) * e };
  }

  /** Plek van een vliegende kaart op deel `p` (0..1) van zijn vlucht: een kwadratische boog, zacht begin en eind. */
  flightAt(q: Pick<Flight, 'from' | 'to' | 'ctrl'>, p: number): Pt {
    const e = p * p * (3 - 2 * p);
    const u = 1 - e;
    return {
      x: u * u * q.from.x + 2 * u * e * q.ctrl.x + e * e * q.to.x,
      y: u * u * q.from.y + 2 * u * e * q.ctrl.y + e * e * q.to.y,
    };
  }

  // ---------- Tekenen ----------

  draw(ctx: CanvasRenderingContext2D, width: number, height: number, icons: Partial<Record<Resource, CanvasImageSource>> = {}) {
    const t = this.t;
    ctx.clearRect(0, 0, width, height);

    // Lichtbundels tellen op bij wat eronder ligt.
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.beams) {
      const p = (t - b.start) / b.dur;
      if (p < 0) continue;
      const a = Math.sin(p * Math.PI);
      const g = ctx.createLinearGradient(0, b.y, 0, b.y - b.height);
      g.addColorStop(0, `rgba(255,225,120,${(a * 0.75).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,225,120,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(b.x - b.width * 0.5, b.y);
      ctx.lineTo(b.x - b.width, b.y - b.height);
      ctx.lineTo(b.x + b.width, b.y - b.height);
      ctx.lineTo(b.x + b.width * 0.5, b.y);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    for (const r of this.rings) {
      const p = (t - r.start) / r.dur;
      if (p < 0) continue;
      const e = 1 - Math.pow(1 - p, 3);
      const radius = Math.max(0.1, r.r0 + (r.r1 - r.r0) * e);
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - p * 0.6);
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, radius, radius * r.flat, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const p of this.particles) {
      const a = 1 - p.life / p.max;
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.globalAlpha = Math.min(1, a * 1.6);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.rot * 1.7));
        ctx.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size);
        ctx.restore();
      } else if (p.kind === 'dust') {
        ctx.globalAlpha = a * 0.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + p.life * 2.2), 0, TAU);
        ctx.fill();
      } else {
        ctx.globalAlpha = Math.min(1, a * 1.6);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.2, p.size * a), 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    for (const r of this.rockets) {
      const p = (t - r.start) / r.dur;
      if (p < 0) continue;
      const at = this.rocketAt(r, p);
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath();
      ctx.arc(at.x, at.y, 2.6, 0, TAU);
      ctx.fill();
    }

    for (const q of this.flights) {
      const p = (t - q.start) / q.dur;
      if (p < 0) continue;
      const at = this.flightAt(q, p);
      const e = p * p * (3 - 2 * p);
      const s = q.size * (0.7 + Math.sin(e * Math.PI) * 0.75);
      ctx.save();
      ctx.translate(at.x, at.y);
      ctx.rotate(Math.sin(p * 9) * 0.35);
      ctx.scale(s, s);
      drawCard(ctx, q.resource, icons[q.resource]);
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const l of this.labels) {
      const p = (t - l.start) / l.dur;
      if (p < 0) continue;
      ctx.globalAlpha = Math.min(1, (1 - p) * 2);
      ctx.font = `700 ${l.size}px Outfit, system-ui, sans-serif`;
      const y = l.y - 30 - p * 60;
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#2a2418';
      ctx.strokeText(l.text, l.x, y);
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, l.x, y);
    }
    ctx.globalAlpha = 1;

    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(255,250,225,${this.flash.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    }
  }
}

/** Een grondstofkaart (26 × 36 rond het midden): crème rand, de kleur van de grondstof, het icoon op een licht rondje. */
function drawCard(ctx: CanvasRenderingContext2D, resource: Resource, icon?: CanvasImageSource) {
  ctx.fillStyle = 'rgba(20,15,5,.3)';
  roundRect(ctx, -11, -14, 26, 36, 4);
  ctx.fill();
  ctx.fillStyle = CREAM;
  roundRect(ctx, -13, -18, 26, 36, 4);
  ctx.fill();
  ctx.fillStyle = RESOURCE_FX_COLOR[resource];
  roundRect(ctx, -10.5, -15.5, 21, 31, 2.5);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.88)';
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, TAU);
  ctx.fill();
  if (icon) ctx.drawImage(icon, -7, -7, 14, 14);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
