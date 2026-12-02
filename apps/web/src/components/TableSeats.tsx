import type { PlayerId, PlayerView } from '@catan-online/engine';
import { PLAYER_COLORS } from '../game/labels';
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

/** Een plek aan tafel: camerabeeld (of een avatar), naam, punten en kaarten. */
export function Seat({ player, pos, name, view, media, bot, autopilot, connected }: SeatProps) {
  const p = view.players[player]!;
  const building = view.phase === 'specialBuild' && view.buildQueue[0] === player;
  const active = (view.currentPlayer === player && view.phase !== 'gameOver' && view.phase !== 'specialBuild') || building;
  const video = media?.cam && media.stream ? media.stream : null;
  const classes = ['seat', `seat-${pos}`, active && 'active', media?.speaking && 'speaking', video && 'has-video', !connected && 'away']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} style={{ ['--player' as string]: PLAYER_COLORS[player] }} aria-label={`${name}${active ? ', aan de beurt' : ''}`}>
      <div className="seat-media">
        {video ? (
          <StreamVideo stream={video} />
        ) : (
          <span className="seat-avatar" aria-hidden>
            {bot ? '🤖' : name.slice(0, 1).toUpperCase()}
          </span>
        )}
        {active && <span className="seat-turn">{building ? 'bouwt' : 'aan zet'}</span>}
      </div>
      <div className="seat-info">
        <strong className="seat-name">{name}</strong>
        <span className="seat-points" title="Zichtbare punten">
          {p.publicPoints} ★
        </span>
      </div>
      <div className="seat-meta">
        <span title="Grondstofkaarten">🂠 {p.resourceCount}</span>
        <span title="Ontwikkelingskaarten">🃏 {p.devCardCount}</span>
        {media?.inCall && <span title={media.mic ? 'Doet mee met spraak' : 'Microfoon uit'}>{media.mic ? '🎙️' : '🔇'}</span>}
        {autopilot && <span className="seat-badge">bot speelt</span>}
        {!connected && !autopilot && <span className="seat-badge">offline</span>}
      </div>
    </div>
  );
}
