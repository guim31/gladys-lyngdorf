// The three dialects of the Lyngdorf protocol, line by line, against the
// frames printed in the manuals (MP-60 2020, TDAI-3400, TDAI-2170 2018).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bitsOf, dialectOf, splitFrame } from '../src/lyngdorf/protocol.js';

const mp = dialectOf('mp');
const tdai = dialectOf('tdai');
const t2170 = dialectOf('tdai2170');

test('frames split into word, arguments and name', () => {
  assert.deepEqual(splitFrame('!VOL(-350)'), { word: 'VOL', args: '-350' });
  assert.deepEqual(splitFrame('!MUTEON'), { word: 'MUTEON' });
  assert.deepEqual(splitFrame('!SRC(2)"Blu-ray (UHD)"'), {
    word: 'SRC',
    args: '2',
    name: 'Blu-ray (UHD)',
  });
  assert.deepEqual(splitFrame('!SRCNAME(7,"HDMI (ARC)")'), {
    word: 'SRCNAME',
    args: '7,"HDMI (ARC)"',
  });
  assert.deepEqual(splitFrame('!SRCNAME(11,HDMI (ARC))'), {
    word: 'SRCNAME',
    args: '11,HDMI (ARC)',
  });
  // The manual prints `!RPFOCCOUNT(4) <CR>`.
  assert.deepEqual(splitFrame('!RPFOCCOUNT(4) '), { word: 'RPFOCCOUNT', args: '4' });
  for (const noise of ['#VOL?', 'VOL(-350)', '', '!', '!vol(1)', `!VOL(${'1'.repeat(600)})`]) {
    assert.equal(splitFrame(noise), undefined, noise);
  }
});

test('MP: power, volume, mute, zone B and the lists', () => {
  assert.deepEqual(mp.parse('!POWER(1)'), { kind: 'power', zone: 'main', value: true });
  // The P manual documents 0..3 for main + Zone B: bit 0 is the main zone.
  assert.deepEqual(mp.parse('!POWER(2)'), { kind: 'power', zone: 'main', value: false });
  assert.deepEqual(mp.parse('!POWERZONE2(1)'), { kind: 'power', zone: 'zone2', value: true });
  assert.deepEqual(mp.parse('!VOL(-999)'), { kind: 'volume', zone: 'main', value: -999 });
  assert.deepEqual(mp.parse('!ZVOL(240)'), { kind: 'volume', zone: 'zone2', value: 240 });
  assert.deepEqual(mp.parse('!MUTEON'), { kind: 'mute', zone: 'main', value: true });
  assert.deepEqual(mp.parse('!ZMUTEOFF'), { kind: 'mute', zone: 'zone2', value: false });
  assert.deepEqual(mp.parse('!SRCCOUNT(4)'), { kind: 'count', list: 'source', zone: 'main', n: 4 });
  assert.deepEqual(mp.parse('!ZSRC(0)"Follow Main"'), {
    kind: 'entry',
    list: 'source',
    zone: 'zone2',
    index: 0,
    name: 'Follow Main',
  });
  assert.deepEqual(mp.parse('!RPVOI(6)"Action+Movie"'), {
    kind: 'entry',
    list: 'voicing',
    zone: 'main',
    index: 6,
    name: 'Action+Movie',
  });
  assert.deepEqual(mp.parse('!AUDMODECOUNT(8)'), {
    kind: 'count',
    list: 'audiomode',
    zone: 'main',
    n: 8,
  });
  assert.deepEqual(mp.parse('!DEVICE(MP-60)'), { kind: 'device', name: 'MP-60' });
  assert.deepEqual(mp.parse('!AUDTYPE(Dolby TrueHD 7.1)'), {
    kind: 'format',
    value: 'Dolby TrueHD 7.1',
  });
  assert.equal(mp.parse('!PONG'), undefined);
  assert.equal(mp.parse('!VOL(abc)'), undefined);
});

test('MP: commands as the manual writes them', () => {
  assert.deepEqual(mp.power('main', true), ['!POWERONMAIN']);
  assert.deepEqual(mp.power('zone2', false), ['!POWEROFFZONE2']);
  assert.deepEqual(mp.setVolume('main', -255), ['!VOL(-255)']);
  assert.deepEqual(mp.setVolume('zone2', -300), ['!ZVOL(-300)']);
  assert.deepEqual(mp.setMute('zone2', true), ['!ZMUTEON']);
  assert.deepEqual(mp.select('voicing', 'main', 2), ['!RPVOI(2)']);
  assert.deepEqual(mp.select('roomperfect', 'main', 9), ['!RPFOC(9)']);
  assert.deepEqual(mp.select('source', 'zone2', 1), ['!ZSRC(1)']);
  assert.deepEqual(mp.init(), ['!VERB(1)']);
  assert.equal(mp.eol, '\r');
});

test('TDAI-1120 / 3400: ON/OFF words, quoted names, no zone', () => {
  assert.deepEqual(tdai.parse('!PWR(ON)'), { kind: 'power', zone: 'main', value: true });
  assert.deepEqual(tdai.parse('!MUTE(OFF)'), { kind: 'mute', zone: 'main', value: false });
  assert.deepEqual(tdai.parse('!SRC(3)'), {
    kind: 'current',
    list: 'source',
    zone: 'main',
    index: 3,
  });
  assert.deepEqual(tdai.parse('!SRCNAME(7,"HDMI (ARC)")'), {
    kind: 'item',
    list: 'source',
    zone: 'main',
    index: 7,
    name: 'HDMI (ARC)',
  });
  assert.deepEqual(tdai.parse('!RPNAME(9,"Global")'), {
    kind: 'item',
    list: 'roomperfect',
    zone: 'main',
    index: 9,
    name: 'Global',
  });
  assert.deepEqual(tdai.parse('!AUDIOSTATUS("PCM 48kHz")'), { kind: 'format', value: 'PCM 48kHz' });
  // Bitmasks belong to the TDAI-2170 only.
  assert.equal(tdai.parse('!SRCENABLED(5)'), undefined);
  // "Send the ON command a couple of times" (deep sleep).
  assert.deepEqual(tdai.power('main', true), ['!ON', '!ON']);
  assert.deepEqual(tdai.power('main', false), ['!OFF']);
  assert.deepEqual(tdai.select('roomperfect', 'main', 0), ['!RP(0)']);
  assert.deepEqual(tdai.select('audiomode', 'main', 0), []);
  assert.deepEqual(tdai.zones, ['main']);
});

test('TDAI-2170: push mark, bitmasks, unquoted names, RoomPerfect commands', () => {
  assert.deepEqual(t2170.parse('!VOL(-300)!'), { kind: 'volume', zone: 'main', value: -300 });
  assert.deepEqual(t2170.parse('!PWR(OFF)!'), { kind: 'power', zone: 'main', value: false });
  // The example of the manual: Focus 1 and Focus 3.
  assert.deepEqual(t2170.parse('!RPSTATUS(00000101)'), {
    kind: 'mask',
    list: 'roomperfect',
    mask: 0b101,
  });
  assert.deepEqual(t2170.parse('!SRCENABLED(000001100010000101)'), {
    kind: 'mask',
    list: 'source',
    mask: 6277,
  });
  assert.deepEqual(t2170.parse('!SRCNAME(11,HDMI ARC)'), {
    kind: 'item',
    list: 'source',
    zone: 'main',
    index: 11,
    name: 'HDMI ARC',
  });
  assert.deepEqual(t2170.select('roomperfect', 'main', 0), ['!RPBP']);
  assert.deepEqual(t2170.select('roomperfect', 'main', 9), ['!RPGLOB']);
  assert.deepEqual(t2170.select('roomperfect', 'main', 3), ['!RPFOC(3)']);
  assert.deepEqual(t2170.roomPerfectItems(0b101), [
    { index: 0, name: 'Bypass' },
    { index: 1, name: 'Focus 1' },
    { index: 3, name: 'Focus 3' },
    { index: 9, name: 'Global' },
  ]);
  assert.deepEqual(t2170.roomPerfectItems(0), [{ index: 0, name: 'Bypass' }]);
  assert.deepEqual(t2170.nameQueries('source', [0, 7]), ['!SRCNAME(0)?', '!SRCNAME(7)?']);
  assert.deepEqual(t2170.init(), ['!SUBSCRIBE', '!SUBSCRIBEVOL']);
  assert.equal(t2170.eol, '\r\n');
});

test('bitsOf reads the masks, bit 0 first', () => {
  assert.deepEqual(bitsOf(0b1100010000101, 18), [0, 2, 7, 11, 12]);
  assert.deepEqual(bitsOf(2 ** 17, 18), [17]);
  assert.deepEqual(bitsOf(2 ** 18, 18), []);
});
