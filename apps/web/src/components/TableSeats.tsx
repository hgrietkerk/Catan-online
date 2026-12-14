import type { PlayerId, PlayerView } from '@catan-online/engine';
import { useRef } from 'react';
import { PLAYER_COLORS, PLAYER_INK } from '../game/labels';
import { useBump } from '../game/useBump';
import { Avatar } from './Avatar';
import { StreamVideo } from './StreamVideo';

/** Camera en spraak van één speler, voor zijn plek aan tafel. */
export interface SeatMedia {
  inCall: boolean;
  cam: boolean;
  mic: boolean;
  speaking: boolean;
  /** Binnenkomend beeld (alleen bij anderen). */
  stream: MediaStream | null;
}

export type SeatPosition = 'left' | 'top' | 'right';

/**
 * Waar de anderen zitten, gezien vanaf jouw plek onderaan. De beurt gaat met
 * de klok mee: de volgende speler zit links van je, dan tegenover, dan rechts.
 */
export function seatPositions(playerCount: number): SeatPosition[] {
  if (playerCount <= 2) return ['top'];
  if (playerCount === 3) return ['left', 'right'];
  // 4–6 spelers: één links, één rechts, de rest tegenover je (van links naar rechts).
  return ['left', ...Array<SeatPosition>(playerCount - 3).fill('top'), 'right'];
}

/** De anderen in beurtvolgorde vanaf `me` (de volgende eerst). */
export function seatOrder(playerCount: number, me: PlayerId): PlayerId[] {
  return Array.from({ length: playerCount - 1 }, (_, i) => (me + i + 1) % playerCount);
}

/** Is deze speler nu aan zet (of aan het bouwen in de bouwronde)? */
export function seatActive(view: PlayerView, player: PlayerId): { active: boolean; building: boolean } {
  const building = view.phase === 'specialBuild' && view.buildQueue[0] === player;
  const active = (view.currentPlayer === player && view.phase !== 'gameOver' && view.phase !== 'specialBuild') || building;
  return { active, building };
}

interface SeatProps {
  player: PlayerId;
  pos: SeatPosition;
  name: string;
  view: PlayerView;
  media: SeatMedia | null;
  bot: boolean;
  autopilot: boolean;
  connected: boolean;
}

function CardCount({ n }: { n: number }) {
  // Tikje als er een kaart bij komt (een oogstkaart die hier landt).
  const ref = useRef<HTMLSpanElement>(null);
  useBump(ref, n);
  return (
    <span ref={ref} className="seat-cards" title={`${n} grondstofkaarten`}>
      <i aria-hidden />
      {n}
    </span>
  );
}

/** Een plek aan tafel: camerabeeld (of een rondje met de initiaal) met een naamstrook. */
export function Seat({ player, pos, name, view, media, bot, autopilot, connected }: SeatProps) {
  const p = view.players[player]!;
  const { active, building } = seatActive(view, player);
  const video = media?.cam && media.stream ? media.stream : null;
  const classes = ['seat', `seat-${pos}`, active && 'active', media?.speaking && 'speaking', video && 'has-video', !connected && 'away']
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={classes}
      data-player={player}
      style={{ ['--player' as string]: PLAYER_COLORS[player], ['--player-ink' as string]: PLAYER_INK[player] }}
      aria-label={`${name}${active ? ', aan zet' : ''}: ${p.publicPoints} punten, ${p.resourceCount} kaarten`}
    >
      <div className="seat-media">
        {video ? <StreamVideo stream={video} /> : <Avatar player={player} name={name} size={42}>{bot ? '🤖' : undefined}</Avatar>}
      </div>
      {active && <span className="seat-turn">{building ? 'bouwt' : 'aan zet'}</span>}
      <span className="seat-flags">
        {media?.inCall && <span title={media.mic ? 'Doet mee met spraak' : 'Microfoon uit'}>{media.mic ? '🎙️' : '🔇'}</span>}
        {autopilot && <span className="seat-badge">bot speelt</span>}
        {!connected && !autopilot && <span className="seat-badge">offline</span>}
      </span>
      <div className="seat-strip" aria-hidden>
        <strong className="seat-name">{name}</strong>
        <span className="seat-points">★ {p.publicPoints}</span>
        <CardCount n={p.resourceCount} />
      </div>
    </div>
  );
}

/** Groot bord: de anderen als compacte pil naast de beurtbalk. */
export function SeatPill({ player, name, view }: { player: PlayerId; name: string; view: PlayerView }) {
  const p = view.players[player]!;
  const { active } = seatActive(view, player);
  return (
    <span
      className={`seat-pill${active ? ' active' : ''}`}
      data-player={player}
      aria-label={`${name}${active ? ', aan zet' : ''}: ${p.publicPoints} punten, ${p.resourceCount} kaarten`}
    >
      <Avatar player={player} name={name} size={30} />
      <strong>{name}</strong>
      <span>★ {p.publicPoints}</span>
      <CardCount n={p.resourceCount} />
    </span>
  );
}
