import type { PlayerId, Resource } from '@catan-online/engine';
import { REACTIONS, type Reaction } from '@catan-online/protocol';
import { useEffect, useRef, useState } from 'react';
import { PLAYER_COLORS, RESOURCE_LABEL } from '../game/labels';
import { play } from '../game/sound';
import type { LiveItem } from '../online/client';
import { ResourceBadge } from './BoardIcons';

/** Online: alles wat met de andere spelers aan tafel te maken heeft. */
export interface SocialProps {
  live: LiveItem[];
  muted: Set<PlayerId>;
  onToggleMute: (player: PlayerId) => void;
  onReact: (emoji: Reaction) => void;
  onSay: (text: string) => void;
  canPoke: (player: PlayerId) => boolean;
  onPoke: (player: PlayerId) => void;
  /** Spraak/video: wie doet mee en wie praat er nu. */
  inCall?: Set<PlayerId>;
  speaking?: Set<PlayerId>;
}

const REACTION_MS = 2800;
const BUBBLE_MS = 6000;

const ASK: Resource[] = ['wood', 'brick', 'wool', 'grain', 'ore'];
export const QUICK_PHRASES = ['Goed gespeeld!', 'Sorry!', 'Pech!', 'Haha 😄', 'Even denken…', 'Bijna!', 'Nog een potje?'];

interface Props extends SocialProps {
  me: PlayerId | null;
  names: string[];
}

/** Zwevende emoji, tekstballonnen en de knop om te reageren, als laag over het bord. */
export function SocialLayer({ live, muted, me, names, onReact, onSay }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const lastSeen = useRef(live.at(-1)?.id ?? 0);

  const hidden = (p: PlayerId | null) => p !== null && muted.has(p);
  const fromOther = (item: LiveItem) =>
    item.kind === 'chat' ? item.message.player !== me && !hidden(item.message.player) : item.kind === 'reaction' ? item.player !== me && !hidden(item.player) : !hidden(item.by);

  // Geluid bij nieuwe dingen van anderen.
  useEffect(() => {
    const fresh = live.filter((i) => i.id > lastSeen.current);
    lastSeen.current = live.at(-1)?.id ?? lastSeen.current;
    setNow(Date.now());
    if (fresh.some((i) => i.kind === 'poke' && i.player === me && !hidden(i.by))) play('poke');
    else if (fresh.some((i) => i.kind === 'chat' && fromOther(i))) play('message');
    else if (fresh.some((i) => i.kind === 'reaction' && fromOther(i))) play('pop');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const reactions = live.filter((i): i is Extract<LiveItem, { kind: 'reaction' }> => i.kind === 'reaction' && now - i.at < REACTION_MS && !hidden(i.player));
  const bubbles = live.filter((i) => i.kind !== 'reaction' && now - i.at < BUBBLE_MS && fromOther(i)).slice(-3);

  // Opnieuw tekenen zodra het eerstvolgende item verloopt.
  useEffect(() => {
    const ends = [...reactions.map((i) => i.at + REACTION_MS), ...bubbles.map((i) => i.at + BUBBLE_MS)];
    if (ends.length === 0) return;
    const t = setTimeout(() => setNow(Date.now()), Math.max(50, Math.min(...ends) - Date.now() + 20));
    return () => clearTimeout(t);
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const name = (p: PlayerId) => names[p] ?? `Speler ${p + 1}`;
  const say = (text: string) => {
    onSay(text);
    setOpen(false);
  };

  return (
    <>
      <div className="bubbles" aria-live="polite">
        {bubbles.map((b) =>
          b.kind === 'chat' ? (
            <div key={b.id} className="bubble" style={{ ['--who' as string]: b.message.player === null ? '#888' : PLAYER_COLORS[b.message.player] }}>
              <strong>{b.message.from}:</strong> {b.message.text}
            </div>
          ) : b.kind === 'poke' ? (
            <div key={b.id} className={`bubble poke${b.player === me ? ' to-me' : ''}`} style={{ ['--who' as string]: PLAYER_COLORS[b.by] }}>
              👉 {b.player === me ? <><strong>{name(b.by)}</strong> port je: jij bent aan zet!</> : <><strong>{name(b.by)}</strong> port {name(b.player)}</>}
            </div>
          ) : null,
        )}
      </div>

      <div className="reaction-floats" aria-hidden>
        {reactions.map((r) => (
          <span key={r.id} className="reaction-float" style={{ left: `${8 + ((r.id * 37) % 26)}%`, ['--who' as string]: PLAYER_COLORS[r.player] }}>
            <span className="reaction-emoji">{r.emoji}</span>
            <span className="reaction-name">{r.player === me ? 'jij' : name(r.player)}</span>
          </span>
        ))}
      </div>
      <span className="visually-hidden" aria-live="polite">
        {reactions.length > 0 ? `${name(reactions.at(-1)!.player)} reageert ${reactions.at(-1)!.emoji}` : ''}
      </span>

      <div className="social-corner">
        <button
          type="button"
          className="social-button"
          aria-expanded={open}
          aria-label="Reageren of iets zeggen"
          title="Reageren of iets zeggen"
          onClick={() => setOpen(!open)}
        >
          😊
        </button>
        {open && (
          <div className="social-popover" role="dialog" aria-label="Reageren">
            <div className="reaction-row">
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`Reageer met ${emoji}`}
                  onClick={() => {
                    onReact(emoji);
                    setOpen(false);
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <p className="social-label">Wie heeft er…</p>
            <div className="ask-row">
              {ASK.map((r) => (
                <button key={r} type="button" aria-label={`Iemand ${RESOURCE_LABEL[r]}?`} title={`Iemand ${RESOURCE_LABEL[r]}?`} onClick={() => say(`Iemand ${RESOURCE_LABEL[r]}?`)}>
                  <ResourceBadge resource={r} size={22} plain />
                </button>
              ))}
            </div>
            <div className="phrase-list">
              {QUICK_PHRASES.map((t) => (
                <button key={t} type="button" onClick={() => say(t)}>
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export function MomentBanner({ moment }: { moment: { id: number; emoji: string; text: string } | null }) {
  if (!moment) return null;
  return (
    <div key={moment.id} className="moment" role="status">
      <span className="moment-emoji" aria-hidden>
        {moment.emoji}
      </span>
      {moment.text}
    </div>
  );
}
