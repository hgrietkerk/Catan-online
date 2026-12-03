import type { PlayerId } from '@catan-online/engine';
import type { CSSProperties, ReactNode } from 'react';
import { PLAYER_COLORS, PLAYER_INK } from '../game/labels';

interface Props {
  /** Zonder speler (lobby: nog geen kleur) wordt het rondje bruin. */
  player?: PlayerId;
  name: string;
  size?: number;
  /** Iets anders dan de initiaal, bijv. punten. */
  children?: ReactNode;
  className?: string;
}

/** Rondje met een initiaal in de kleur van de speler. */
export function Avatar({ player, name, size = 36, children, className }: Props) {
  const style = {
    width: size,
    height: size,
    fontSize: Math.round(size / 2),
    ...(player !== undefined ? { ['--player' as string]: PLAYER_COLORS[player], ['--player-ink' as string]: PLAYER_INK[player] } : {}),
  } as CSSProperties;
  return (
    <span className={className ? `avatar ${className}` : 'avatar'} style={style} aria-hidden>
      {children ?? initial(name)}
    </span>
  );
}

/** Eerste letter van een naam, als hoofdletter. */
export function initial(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?';
}
