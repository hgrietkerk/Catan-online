import { createGame, viewFor } from '@catan-online/engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Seat, seatOrder, seatPositions } from '../src/components/TableSeats';

describe('plekken aan tafel', () => {
  it('de volgende speler zit links, dan tegenover, dan rechts', () => {
    expect(seatPositions(4)).toEqual(['left', 'top', 'right']);
    expect(seatPositions(3)).toEqual(['left', 'right']);
    expect(seatPositions(2)).toEqual(['top']);
    expect(seatPositions(5)).toEqual(['left', 'top', 'top', 'right']);
    expect(seatPositions(6)).toEqual(['left', 'top', 'top', 'top', 'right']);
    expect(seatOrder(6, 4)).toEqual([5, 0, 1, 2, 3]);
    expect(seatOrder(4, 2)).toEqual([3, 0, 1]);
    expect(seatOrder(3, 0)).toEqual([1, 2]);
  });

  it('toont naam, punten en kaarten; avatar zonder camera, robot voor een bot', () => {
    const view = viewFor(createGame({ playerCount: 3, seed: 'tafel' }), 0);
    const html = renderToStaticMarkup(
      <Seat player={1} pos="left" name="Bram" view={view} media={{ inCall: true, cam: false, mic: false, speaking: true, stream: null }} bot={false} autopilot={false} connected />,
    );
    expect(html).toContain('class="seat seat-left speaking"');
    expect(html).toMatch(/<span class="avatar"[^>]*aria-hidden="true">B<\/span>/);
    expect(html).toContain('Bram: 0 punten, 0 kaarten');
    expect(html).toContain('🔇');
    const bot = renderToStaticMarkup(<Seat player={2} pos="right" name="Bot Ada" view={view} media={null} bot autopilot={false} connected />);
    expect(bot).toContain('🤖');
    const active = renderToStaticMarkup(<Seat player={view.currentPlayer} pos="top" name="X" view={view} media={null} bot={false} autopilot connected={false} />);
    expect(active).toContain('aan zet');
    expect(active).toContain('bot speelt');
  });
});
