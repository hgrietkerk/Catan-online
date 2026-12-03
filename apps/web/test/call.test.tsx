import type { RoomInfo } from '@catan-online/protocol';
import { DEFAULT_SETTINGS } from '@catan-online/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CallPanel } from '../src/components/CallPanel';
import type { CallControls } from '../src/online/useCall';

const room = (calls: (RoomInfo['players'][number]['call'])[]): RoomInfo => ({
  code: 'ABCDE',
  status: 'lobby',
  players: ['Anna', 'Bram', 'Cem'].map((name, id) => ({
    id,
    name,
    connected: true,
    isHost: id === 0,
    bot: false,
    autopilot: false,
    rematch: false,
    key: `${id}`.repeat(8),
    call: calls[id] ?? null,
    pin: false,
  })),
  spectators: 0,
  you: 0,
  settings: DEFAULT_SETTINGS,
});

const controls = (joined: boolean): CallControls => ({
  state: { joined, busy: false, mic: true, cam: false, local: null, peers: [], speaking: new Set(), error: null },
  join: () => {},
  leave: () => {},
  toggleMic: () => {},
  toggleCam: () => {},
  volumes: {},
  setVolume: () => {},
});

describe('CallPanel', () => {
  it('nodigt uit om te beginnen of mee te doen', () => {
    expect(renderToStaticMarkup(<CallPanel call={controls(false)} room={room([])} />)).toContain('Start spraakgesprek');
    const html = renderToStaticMarkup(<CallPanel call={controls(false)} room={room([null, { mic: true, cam: false }])} />);
    expect(html).toContain('In gesprek: Bram.');
    expect(html).toContain('Meedoen met het gesprek');
  });

  it('toont tijdens het gesprek de knoppen en wie (nog) niet meedoet', () => {
    const html = renderToStaticMarkup(<CallPanel call={controls(true)} room={room([{ mic: true, cam: false }, { mic: false, cam: false }])} />);
    expect(html).toContain('Microfoon aan');
    expect(html).toContain('Camera aan');
    expect(html).toContain('Ophangen');
    expect(html).toContain('aria-label="microfoon uit"');
    expect(html).toContain('doet niet mee'); // Cem
  });

  it('toeschouwers zien geen gesprekspaneel', () => {
    expect(renderToStaticMarkup(<CallPanel call={controls(false)} room={{ ...room([]), you: null }} />)).toBe('');
  });
});
