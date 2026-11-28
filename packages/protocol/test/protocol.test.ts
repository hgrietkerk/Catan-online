import { describe, expect, it } from 'vitest';
import { cleanName, cleanRoomCode, MAX_CHAT_LENGTH, parseClientMessage } from '../src/index.js';

const parse = (v: unknown) => parseClientMessage(JSON.stringify(v));

describe('parseClientMessage', () => {
  it('accepteert geldige berichten', () => {
    expect(parse({ type: 'create', name: '  Anna  ' })).toEqual({ type: 'create', name: 'Anna' });
    expect(parse({ type: 'join', code: 'abc23', name: 'Bram' })).toEqual({ type: 'join', code: 'ABC23', name: 'Bram' });
    expect(parse({ type: 'resume', code: 'ABC23', token: 'a'.repeat(32) })).toMatchObject({ type: 'resume' });
    expect(parse({ type: 'start' })).toEqual({ type: 'start' });
    expect(parse({ type: 'addBot' })).toEqual({ type: 'addBot' });
    expect(parse({ type: 'back' })).toEqual({ type: 'back' });
    expect(parse({ type: 'settings', settings: { turnSeconds: 90 } })).toEqual({ type: 'settings', settings: { turnSeconds: 90 } });
    expect(parse({ type: 'settings', settings: { botLevel: 'hard' } })).toEqual({ type: 'settings', settings: { botLevel: 'hard' } });
    expect(parse({ type: 'settings', settings: { turnSeconds: null, victoryPoints: 12, discardLimit: 9, friendlyRobber: true } })).toEqual({
      type: 'settings',
      settings: { turnSeconds: null, victoryPoints: 12, discardLimit: 9, friendlyRobber: true },
    });
    expect(parse({ type: 'removePlayer', player: 2 })).toEqual({ type: 'removePlayer', player: 2 });
    expect(parse({ type: 'action', seq: 3, action: { type: 'rollDice' } })).toEqual({
      type: 'action',
      seq: 3,
      action: { type: 'rollDice' },
    });
  });

  it('weigert ongeldige berichten', () => {
    expect(parseClientMessage('{niet json')).toBeNull();
    expect(parse([1, 2])).toBeNull();
    expect(parse({ type: 'bestaatniet' })).toBeNull();
    expect(parse({ type: 'create', name: '   ' })).toBeNull();
    expect(parse({ type: 'join', code: 'O0O0O', name: 'x' })).toBeNull(); // verwarrende tekens
    expect(parse({ type: 'join', code: 'ABCDEF', name: 'x' })).toBeNull();
    expect(parse({ type: 'resume', code: 'ABC23', token: 'kort' })).toBeNull();
    expect(parse({ type: 'resume', code: 'ABC23', token: '<script>'.repeat(4) })).toBeNull();
    expect(parse({ type: 'action', seq: 1.5, action: { type: 'rollDice' } })).toBeNull();
    expect(parse({ type: 'action', seq: 1, action: 'rollDice' })).toBeNull();
    expect(parse({ type: 'chat', text: '   ' })).toBeNull();
    expect(parse({ type: 'settings', settings: { turnSeconds: 5 } })).toBeNull();
    expect(parse({ type: 'settings', settings: { victoryPoints: 99 } })).toBeNull();
    expect(parse({ type: 'settings', settings: { friendlyRobber: 'ja' } })).toBeNull();
    expect(parse({ type: 'settings', settings: { onbekend: 1 } })).toBeNull();
    expect(parse({ type: 'settings', settings: { botLevel: 'expert' } })).toBeNull();
    expect(parse({ type: 'settings', settings: {} })).toBeNull();
    expect(parse({ type: 'settings' })).toBeNull();
    expect(parse({ type: 'removePlayer', player: 9 })).toBeNull();
    expect(parse({ type: 'removePlayer', player: '1' })).toBeNull();
    expect(parseClientMessage('x'.repeat(10_000))).toBeNull();
  });

  it('kort chat en namen in', () => {
    const chat = parse({ type: 'chat', text: 'a'.repeat(1000) });
    expect(chat).toMatchObject({ type: 'chat' });
    expect((chat as { text: string }).text).toHaveLength(MAX_CHAT_LENGTH);
    expect(cleanName('Een  heel   lange naam die niet past')).toBe('Een heel lange n');
    expect(cleanRoomCode(' k7m2p ')).toBe('K7M2P');
  });
});
