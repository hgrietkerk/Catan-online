import { describe, expect, it } from 'vitest';
import { maskPhone, normalizePhone, BANNER_HOURS, cleanBannerText, cleanRoomName, clipRoomName, gameName, roomLabel, DEFAULT_BANNER_HOURS, MAX_BANNER_LENGTH, cleanName, cleanPushSubscription, cleanRoomCode, cleanSettings, cleanSignal, DEFAULT_SETTINGS, filterProfanity, isAsyncGame, isValidTurnSeconds, MAX_CHAT_LENGTH, MAX_TURN_SECONDS, MIN_TURN_SECONDS, parseClientMessage, TURN_SECONDS_STEPS } from '../src/index.js';

const parse = (v: unknown) => parseClientMessage(JSON.stringify(v));

describe('parseClientMessage', () => {
  it('accepteert geldige berichten', () => {
    expect(parse({ type: 'create', name: '  Anna  ' })).toEqual({ type: 'create', name: 'Anna' });
    expect(parse({ type: 'join', code: 'abc23', name: 'Bram' })).toEqual({ type: 'join', code: 'ABC23', name: 'Bram' });
    expect(parse({ type: 'resume', code: 'ABC23', token: 'a'.repeat(32) })).toMatchObject({ type: 'resume' });
    expect(parse({ type: 'start' })).toEqual({ type: 'start' });
    expect(parse({ type: 'addBot' })).toEqual({ type: 'addBot' });
    expect(parse({ type: 'back' })).toEqual({ type: 'back' });
    expect(parse({ type: 'away' })).toEqual({ type: 'away' });
    for (const mode of ['off', 'trade', 'all'] as const) expect(parse({ type: 'botMode', mode })).toEqual({ type: 'botMode', mode });
    expect(parse({ type: 'botMode', mode: 'half' })).toBeNull();
    expect(parse({ type: 'quit' })).toEqual({ type: 'quit' });
    expect(parse({ type: 'watch', code: 'abcde', name: '  Oma  ' })).toEqual({ type: 'watch', code: 'ABCDE', name: 'Oma' });
    expect(parse({ type: 'watch', code: 'ABCDE' })).toEqual({ type: 'watch', code: 'ABCDE' });
    expect(parse({ type: 'watch', code: 'ABCDE', name: '   ' })).toEqual({ type: 'watch', code: 'ABCDE' });
    expect(parse({ type: 'watch', code: '??' })).toBeNull();
    expect(parse({ type: 'settings', settings: { turnSeconds: 90 } })).toEqual({ type: 'settings', settings: { turnSeconds: 90 } });
    expect(parse({ type: 'settings', settings: { botLevel: 'hard' } })).toEqual({ type: 'settings', settings: { botLevel: 'hard' } });
    expect(parse({ type: 'settings', settings: { turnSeconds: null, victoryPoints: 12, discardLimit: 9 } })).toEqual({
      type: 'settings',
      settings: { turnSeconds: null, victoryPoints: 12, discardLimit: 9 },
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
    // De vriendelijke rover is uit het spel gehaald: geen instelling meer.
    expect(parse({ type: 'settings', settings: { friendlyRobber: true } })).toBeNull();
    expect(parse({ type: 'settings', settings: { victoryPoints: 12, friendlyRobber: false } })).toBeNull();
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

describe('filterProfanity', () => {
  it('vervangt grove woorden en laat gewone woorden staan', () => {
    expect(filterProfanity('wat een kankerzooi')).toBe('wat een k*********');
    expect(filterProfanity('Fuck!! dat is kut')).toBe('F***!! dat is k**');
    expect(filterProfanity('suck your own sucker')).toBe('suck your own s*****');
    expect(filterProfanity('f00k sh1t fuuuuck')).toBe('f00k s*** f******');
    expect(filterProfanity('hoera, een verbetering bij de catering in Scunthorpe')).toBe(
      'hoera, een verbetering bij de catering in Scunthorpe',
    );
    expect(filterProfanity('Iemand hout? 👍')).toBe('Iemand hout? 👍');
  });
});

describe('nieuwe berichten', () => {
  it('spandoek: één regel van hooguit 40 tekens, 1, 2, 4 of 8 uur', () => {
    expect(parse({ type: 'banner', text: '  Wie ruilt\n er   erts? ', hours: 2 })).toEqual({ type: 'banner', text: 'Wie ruilt er erts?', hours: 2 });
    const long = parse({ type: 'banner', text: 'x'.repeat(39) + ' yyy', hours: 8 }) as { text: string };
    expect(long.text).toBe('x'.repeat(39));
    expect(long.text.length).toBeLessThanOrEqual(MAX_BANNER_LENGTH);
    expect(BANNER_HOURS).toEqual([1, 2, 4, 8]);
    expect(BANNER_HOURS).toContain(DEFAULT_BANNER_HOURS);
    for (const hours of [0, 3, 24, '2', null]) expect(parse({ type: 'banner', text: 'Hoi', hours })).toBeNull();
    for (const text of ['', '   ', 5, null]) expect(parse({ type: 'banner', text, hours: 1 })).toBeNull();
    expect(parse({ type: 'bannerDown' })).toEqual({ type: 'bannerDown' });
    expect(cleanBannerText(' a\tb ')).toBe('a b');
  });

  it('reacties, porren en nog een potje', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'react', emoji: '😂' }))).toEqual({ type: 'react', emoji: '😂' });
    expect(parseClientMessage(JSON.stringify({ type: 'react', emoji: 'hallo' }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: 'poke', player: 2 }))).toEqual({ type: 'poke', player: 2 });
    expect(parseClientMessage(JSON.stringify({ type: 'poke', player: 9 }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: 'rematch' }))).toEqual({ type: 'rematch' });
    // Oudere versies stuurden `ready`; "toch niet" bestaat niet meer (niet meedoen is niets doen).
    expect(parseClientMessage(JSON.stringify({ type: 'rematch', ready: true }))).toEqual({ type: 'rematch' });
    expect(parseClientMessage(JSON.stringify({ type: 'rematch', ready: false }))).toBeNull();
    // In beeld of niet (voor seintjes als Eiland op de achtergrond staat).
    expect(parseClientMessage(JSON.stringify({ type: 'presence', visible: false }))).toEqual({ type: 'presence', visible: false });
    expect(parseClientMessage(JSON.stringify({ type: 'presence', visible: 'nee' }))).toBeNull();
    expect(cleanSettings({ chatFilter: false })).toEqual({ chatFilter: false });
  });

  it('trainingsmodus is een gewone kamerinstelling (standaard uit)', () => {
    expect(DEFAULT_SETTINGS.training).toBe(false);
    expect(cleanSettings({ training: true })).toEqual({ training: true });
    expect(cleanSettings({ training: 'ja' })).toBeNull();
  });
});

describe('spraak en video', () => {
  it('meedoen en signalering', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'call', joined: true, mic: true, cam: false }))).toEqual({
      type: 'call',
      joined: true,
      mic: true,
      cam: false,
    });
    expect(parseClientMessage(JSON.stringify({ type: 'call', joined: true }))).toBeNull();
    const offer = { kind: 'description', description: { type: 'offer', sdp: 'v=0\r\n' } };
    expect(parseClientMessage(JSON.stringify({ type: 'signal', to: 'abcdef12', data: offer }))).toEqual({ type: 'signal', to: 'abcdef12', data: offer });
    const candidates = { kind: 'candidates', candidates: [{ candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 }] };
    expect(parseClientMessage(JSON.stringify({ type: 'signal', to: 'abcdef12', data: candidates }))).toEqual({ type: 'signal', to: 'abcdef12', data: candidates });
    // Ongeldig: verkeerde sleutel, verkeerd type, te groot, te veel kandidaten.
    expect(parseClientMessage(JSON.stringify({ type: 'signal', to: 'ZZZ', data: offer }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: 'signal', to: 'abcdef12', data: { kind: 'description', description: { type: 'pranswer', sdp: '' } } }))).toBeNull();
    expect(cleanSignal({ kind: 'description', description: { type: 'offer', sdp: 'x'.repeat(30_000) } })).toBeNull();
    expect(cleanSignal({ kind: 'candidates', candidates: Array(31).fill(candidates.candidates[0]) })).toBeNull();
    expect(cleanSignal({ kind: 'candidates', candidates: [{ candidate: 'x', sdpMid: 5, sdpMLineIndex: 0 }] })).toBeNull();
  });
});

describe('op je gemak en pushmeldingen', () => {
  it('beurttijd vrij te kiezen van 1 minuut tot 24 uur; vanaf 10 minuten "op je gemak"', () => {
    const turn = (turnSeconds: unknown) => parseClientMessage(JSON.stringify({ type: 'settings', settings: { turnSeconds } })) !== null;
    for (const ok of [null, 60, 90, 300, 25 * 60 + 30, 7 * 3600 + 15 * 60, 86400]) expect(turn(ok)).toBe(true);
    for (const bad of [0, 30, 59, 61, 100, 86430, 100000, 60.5, '60', -60]) expect(turn(bad)).toBe(false);
    expect(TURN_SECONDS_STEPS.every((t) => isValidTurnSeconds(t))).toBe(true);
    expect(TURN_SECONDS_STEPS[0]).toBe(MIN_TURN_SECONDS);
    expect(TURN_SECONDS_STEPS.at(-1)).toBe(MAX_TURN_SECONDS);
    expect(isAsyncGame({ turnSeconds: 600 })).toBe(true);
    expect(isAsyncGame({ turnSeconds: 86400 })).toBe(true);
    expect(isAsyncGame({ turnSeconds: 540 })).toBe(false);
    // Geen limiet is echt geen limiet: geen invaller voor wie weg is, het spel wacht.
    expect(isAsyncGame({ turnSeconds: null })).toBe(true);
  });

  it('aantal spelers: 2 tot 6, of null (de host start zelf)', () => {
    const count = (playerCount: unknown) => parseClientMessage(JSON.stringify({ type: 'settings', settings: { playerCount } })) !== null;
    for (const ok of [null, 2, 4, 6]) expect(count(ok)).toBe(true);
    for (const bad of [0, 1, 7, 4.5, '4']) expect(count(bad)).toBe(false);
  });

  it('pushabonnement: alleen https en geldige sleutels', () => {
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BNcRdreALRFX', auth: 'tBHItJI5svbpez7KI4CCXg' } };
    expect(parseClientMessage(JSON.stringify({ type: 'push', subscription }))).toEqual({ type: 'push', subscription });
    expect(parseClientMessage(JSON.stringify({ type: 'push', subscription: null }))).toEqual({ type: 'push', subscription: null });
    expect(cleanPushSubscription({ ...subscription, endpoint: 'http://evil.example/x' })).toBeNull();
    expect(cleanPushSubscription({ ...subscription, endpoint: 'javascript:alert(1)' })).toBeNull();
    expect(cleanPushSubscription({ ...subscription, keys: { p256dh: 'a b', auth: 'x' } })).toBeNull();
    expect(cleanPushSubscription({ endpoint: subscription.endpoint })).toBeNull();
  });
});

describe('naam van het spel', () => {
  it('hooguit 8 tekens, witruimte samengevoegd, geen stuurtekens of richtingstekens', () => {
    expect(cleanRoomName('  Familie  ')).toBe('Familie');
    expect(cleanRoomName('Familie Jansen')).toBe('Familie'); // 8 tekens, dan de spatie eraf
    expect(cleanRoomName('De   Bok')).toBe('De Bok');
    expect(cleanRoomName('a\u202Eb\u0007c')).toBe('abc');
    expect(cleanRoomName('🏝️🎲👨‍👩‍👧 Bos')).toBe('🏝️🎲👨‍👩‍👧 Bos'); // een emoji telt als één teken
    expect(cleanRoomName('')).toBe('');
    expect(cleanRoomName(42)).toBeNull();
    expect(clipRoomName('Vrijdagavond')).toBe('Vrijdaga');
    expect(clipRoomName('Bos ')).toBe('Bos '); // tijdens het typen blijft de spatie staan
  });

  it('in de instellingen: tekst, leeg of null (weghalen); iets anders is ongeldig', () => {
    expect(cleanSettings({ name: ' Club 7 ' })).toEqual({ name: 'Club 7' });
    expect(cleanSettings({ name: null })).toEqual({ name: '' });
    expect(cleanSettings({ name: 5 })).toBeNull();
    expect(parse({ type: 'settings', settings: { name: 'Familie' } })).toEqual({ type: 'settings', settings: { name: 'Familie' } });
  });

  it('gameName: de naam, anders "Spel van <host>", en alleen zonder host de code', () => {
    expect(gameName('ABCDE', 'Familie', 'Hans')).toBe('Familie');
    expect(gameName('ABCDE', undefined, 'Hans Guido')).toBe('Spel van Hans Guido');
    expect(gameName('ABCDE', '', 'Hans')).toBe('Spel van Hans');
    expect(gameName('ABCDE')).toBe('Kamer ABCDE');
  });

  it('roomLabel: de naam, anders "het spel van <host>", of anders "kamer ABCDE"', () => {
    expect(roomLabel('ABCDE', 'Familie')).toBe('Familie');
    expect(roomLabel('ABCDE', 'Familie', 'Hans')).toBe('Familie');
    expect(roomLabel('ABCDE', null, 'Hans')).toBe('het spel van Hans');
    expect(roomLabel('ABCDE')).toBe('kamer ABCDE');
    expect(roomLabel('ABCDE', '')).toBe('kamer ABCDE');
  });
});

describe('sms-seintjes', () => {
  it('Nederlandse mobiele nummers in elke gangbare schrijfwijze', () => {
    for (const v of ['0612345678', '06-12345678', '06 1234 5678', '+31612345678', '+31 6 12 34 56 78', '0031612345678', '+31 (0)6 12345678', ' 06.12.34.56.78 ']) {
      expect(normalizePhone(v)).toBe('+31612345678');
    }
    for (const v of ['061234567', '06123456789', '0201234567', '+32470123456', '612345678', 'zes', '', 42, null, '0'.repeat(40)]) {
      expect(normalizePhone(v)).toBeNull();
    }
    expect(maskPhone('+31612345678')).toBe('06 •• •• •• 78');
  });

  it('berichten', () => {
    expect(parse({ type: 'smsCode', phone: '06 12345678' })).toEqual({ type: 'smsCode', phone: '06 12345678' });
    expect(parse({ type: 'smsCode', phone: 612345678 })).toBeNull();
    expect(parse({ type: 'smsVerify', code: '012345' })).toEqual({ type: 'smsVerify', code: '012345' });
    expect(parse({ type: 'smsVerify', code: '12345' })).toBeNull();
    expect(parse({ type: 'smsVerify', code: '12345a' })).toBeNull();
    const proof = 'a'.repeat(32);
    expect(parse({ type: 'sms', phone: '0612345678', proof })).toEqual({ type: 'sms', phone: '+31612345678', proof });
    expect(parse({ type: 'sms', phone: null })).toEqual({ type: 'sms', phone: null });
    expect(parse({ type: 'sms', phone: '0612345678' })).toBeNull();
    expect(parse({ type: 'sms', phone: '0612345678', proof: 'kort' })).toBeNull();
    expect(parse({ type: 'sms', phone: '020123456', proof })).toBeNull();
  });
});
