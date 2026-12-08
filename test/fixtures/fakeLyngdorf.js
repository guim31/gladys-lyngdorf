// -----------------------------------------------------------------------------
// A fake Lyngdorf amplifier on TCP, written from the "External Control"
// manuals (MP-60 2020, TDAI-3400, TDAI-2170 2018) and the hardware notes of
// the fishloa/lyngdorf library (P200 measured: writes discarded in standby,
// `!SRC(n)` waking the zone, mute read as on in standby, both volumes
// re-reported at power-on before `!POWER(1)`, `!MAXVOL` clamping `!VOL`).
// Not real hardware: what the manuals say, nothing more.
//
// Used by the tests (loopback) and, standalone, by the container check:
//   node test/fixtures/fakeLyngdorf.js --model mp --port 84
// -----------------------------------------------------------------------------

import net from 'node:net';
import { fileURLToPath } from 'node:url';

const MP_SOURCES = ['Blu-ray (UHD)', 'Apple TV', 'Spotify', 'Turntable', 'TV Sound'];
// UTF-8 names (P200 measured: `!RPFOC(2)"FlyttetLæn"`).
const MP_ZONE_SOURCES = ['Follow Main', 'Spotify', 'Turntable', 'Køkken radio'];
// The examples of the MP-60 manual.
const MP_VOICINGS = ['Neutral', 'Music', 'Music II', 'Relaxed', 'Tilt', 'Action', 'Action+Movie'];
const MP_FOCUS = [
  [1, 'Focus 1'],
  [2, 'Focus 2'],
  [4, 'Focus 4'],
  [9, 'Global'],
];
const MP_MODES = [
  'None',
  'dts Neo:X Cinema',
  'Auro-3D/Auromatic',
  'Dolby Upmixer',
  'Stereo',
  'Party',
];

const TDAI_SOURCES = [
  [0, 'Coax 1'],
  [3, 'Optical 4'],
  [7, 'HDMI (ARC)'],
  [12, 'Spotify'],
  [16, 'Roon Ready'],
];
const TDAI_VOICINGS = [
  [0, 'Neutral'],
  [1, 'Music 1'],
  [3, 'Relaxed'],
  [9, 'Movie'],
];
const TDAI_FOCUS = [
  [0, 'Bypass'],
  [1, 'Focus 1'],
  [2, 'Focus 2'],
  [9, 'Global'],
];

// TDAI-2170 numbering (appendices of its manual).
const T2170_SOURCES = [
  'Coax Digital 1',
  'Coax Digital 2',
  'Optical Digital 3',
  'Optical Digital 4',
  'Optical Digital 5',
  'Optical Digital 6',
  'USB Input',
  'HDMI Input 1',
  'HDMI Input 2',
  'HDMI Input 3',
  'HDMI Input 4',
  'HDMI ARC',
  'Analog 1',
  'Analog 2',
  'Analog 3',
  'Analog 4',
  'Analog 5',
  'Analog 6',
];
const T2170_VOICINGS = ['Neutral', 'Music 1', 'Music 2', 'Relaxed', 'Open', 'Open Air', 'Soft'];

export function initialState(model) {
  if (model === 'mp') {
    return {
      device: 'MP-60',
      power: false,
      volume: -350,
      mute: false,
      src: 0,
      voi: 1,
      foc: 9,
      mode: 4,
      audtype: 'Dolby TrueHD 7.1',
      maxvol: 0,
      zpower: false,
      zvolume: -400,
      zmute: false,
      zsrc: 0,
      sources: MP_SOURCES.map((name, index) => [index, name]),
      zsources: MP_ZONE_SOURCES.map((name, index) => [index, name]),
      voicings: MP_VOICINGS.map((name, index) => [index, name]),
      focus: MP_FOCUS,
      modes: MP_MODES.map((name, index) => [index, name]),
    };
  }
  if (model === 'tdai2170') {
    return {
      device: 'TDAI-2170',
      power: false,
      volume: -300,
      mute: false,
      src: 7,
      voi: 0,
      foc: 1,
      // Sources 0, 2, 7, 11, 12 enabled; voicings 0, 1, 3; focus 1 and 2.
      srcMask: 0b1100010000101,
      voiMask: 0b1011,
      rpMask: 0b11,
    };
  }
  return {
    device: 'TDAI-3400',
    power: false,
    volume: -300,
    mute: false,
    src: 7,
    voi: 0,
    foc: 9,
    audiostatus: 'PCM 48kHz',
    sources: TDAI_SOURCES,
    voicings: TDAI_VOICINGS,
    focus: TDAI_FOCUS,
  };
}

const int = (text) => (/^-?\d+$/.test(text) ? Number(text) : NaN);

/**
 * Starts a fake amplifier. Returns `{ port, state, clients, received, ...hooks }`.
 * `options.silent`: accepts connections, never answers.
 */
export async function startFakeLyngdorf({
  model = 'mp',
  port = 0,
  host = '127.0.0.1',
  state,
} = {}) {
  const fake = {
    model,
    state: state ?? initialState(model),
    clients: new Set(),
    received: [],
    silent: false,
    /** Lines to answer at the next query, in place of the real answer (tests). */
    garbage: [],
  };
  const eol = model === 'tdai2170' ? '\r\n' : '\r';

  const write = (client, line) => {
    if (!fake.silent && !client.destroyed) {
      client.write(`${line}${eol}`, 'utf8');
    }
  };
  /** A status change: pushed to the clients that asked for it. */
  const push = (line, kind = 'status') => {
    for (const client of fake.clients) {
      if (model === 'tdai2170') {
        if ((kind === 'volume' && client.subVol) || (kind !== 'volume' && client.sub)) {
          write(client, `${line}!`);
        }
      } else if (client.verb >= 1) {
        write(client, line);
      }
    }
  };
  fake.push = push;

  const s = fake.state;
  const onOff = (value) => (value ? 'ON' : 'OFF');
  const mp = model === 'mp';
  const pwrLine = () => (mp ? `!POWER(${s.power ? 1 : 0})` : `!PWR(${onOff(s.power)})`);
  const muteLine = () =>
    mp ? (s.mute || !s.power ? '!MUTEON' : '!MUTEOFF') : `!MUTE(${onOff(s.mute)})`;
  const nameOf = (list, index) => list.find(([i]) => i === index)?.[1];

  function setPower(on) {
    // `ignoreOn`: a unit that never wakes up (tests).
    if (s.power === on || (on && fake.ignoreOn)) {
      return;
    }
    s.power = on;
    if (on && mp) {
      // P200: both volumes re-reported before the power state.
      push(`!ZVOL(${s.zvolume})`, 'volume');
      push(`!VOL(${s.volume})`, 'volume');
    }
    push(pwrLine());
  }
  fake.setPower = setPower;

  /** A change made on the front panel or the remote. */
  fake.setVolume = (tenths) => {
    s.volume = tenths;
    push(`!VOL(${tenths})`, 'volume');
  };

  function handleMp(client, word, args, query) {
    const on = s.power;
    if (query) {
      const answers = {
        DEVICE: [`!DEVICE(${s.device})`],
        POWER: [`!POWER(${on ? 1 : 0})`],
        POWERZONE2: [`!POWERZONE2(${s.zpower ? 1 : 0})`],
        VOL: [`!VOL(${s.volume})`],
        ZVOL: [`!ZVOL(${s.zvolume})`],
        MUTE: [muteLine()],
        ZMUTE: [s.zmute ? '!ZMUTEON' : '!ZMUTEOFF'],
        SRC: [`!SRC(${s.src})"${nameOf(s.sources, s.src)}"`],
        ZSRC: [`!ZSRC(${s.zsrc})"${nameOf(s.zsources, s.zsrc)}"`],
        RPVOI: [`!RPVOI(${s.voi})"${nameOf(s.voicings, s.voi)}"`],
        RPFOC: [`!RPFOC(${s.foc})"${nameOf(s.focus, s.foc)}"`],
        AUDMODE: [`!AUDMODE(${s.mode})"${nameOf(s.modes, s.mode)}"`],
        AUDTYPE: [`!AUDTYPE(${on ? s.audtype : 'None'})`],
        MAXVOL: [`!MAXVOL(${s.maxvol})`],
        PING: ['!PONG'],
        VERB: [`!VERB(${client.verb})`],
        SRCS: [`!SRCCOUNT(${s.sources.length})`, ...s.sources.map(([i, n]) => `!SRC(${i})"${n}"`)],
        ZSRCS: [
          `!ZSRCCOUNT(${s.zsources.length})`,
          ...s.zsources.map(([i, n]) => `!ZSRC(${i})"${n}"`),
        ],
        RPVOIS: [
          `!RPVOICOUNT(${s.voicings.length})`,
          ...s.voicings.map(([i, n]) => `!RPVOI(${i})"${n}"`),
        ],
        // The manual prints a space before the <CR> of this one.
        RPFOCS: [
          `!RPFOCCOUNT(${s.focus.length}) `,
          ...s.focus.map(([i, n]) => `!RPFOC(${i})"${n}"`),
        ],
        AUDMODEL: [
          `!AUDMODECOUNT(${s.modes.length})`,
          ...s.modes.map(([i, n]) => `!AUDMODE(${i})"${n}"`),
        ],
      };
      return answers[word];
    }
    const n = int(args ?? '');
    switch (word) {
      case 'VERB':
        if (n >= 0 && n <= 2) {
          client.verb = n;
        }
        return [];
      case 'POWERONMAIN':
        setPower(true);
        return [];
      case 'POWEROFFMAIN':
        setPower(false);
        return [];
      case 'POWERONZONE2':
      case 'POWEROFFZONE2': {
        const value = word === 'POWERONZONE2';
        if (s.zpower !== value) {
          s.zpower = value;
          push(`!POWERZONE2(${value ? 1 : 0})`);
        }
        return [];
      }
      case 'SRC':
        // "!SRC(n) powers the main zone on rather than being discarded."
        if (nameOf(s.sources, n) !== undefined) {
          setPower(true);
          if (s.src !== n) {
            s.src = n;
            push(`!SRC(${n})"${nameOf(s.sources, n)}"`);
          }
        }
        return [];
      default:
        break;
    }
    // Network standby: "most writes are silently discarded", for each zone.
    const zoneWrite = word.startsWith('Z');
    if (zoneWrite ? !s.zpower : !on) {
      return [];
    }
    switch (word) {
      case 'VOL':
        if (Number.isInteger(n)) {
          // !MAXVOL is a live ceiling that clamps writes.
          s.volume = Math.max(-999, Math.min(s.maxvol, n));
          push(`!VOL(${s.volume})`, 'volume');
        }
        return [];
      case 'ZVOL':
        if (Number.isInteger(n)) {
          s.zvolume = Math.max(-990, Math.min(0, n));
          push(`!ZVOL(${s.zvolume})`, 'volume');
        }
        return [];
      case 'MUTEON':
      case 'MUTEOFF':
        s.mute = word === 'MUTEON';
        push(muteLine());
        return [];
      case 'ZMUTEON':
      case 'ZMUTEOFF':
        s.zmute = word === 'ZMUTEON';
        push(s.zmute ? '!ZMUTEON' : '!ZMUTEOFF');
        return [];
      case 'ZSRC':
        if (nameOf(s.zsources, n) !== undefined) {
          s.zsrc = n;
          push(`!ZSRC(${n})"${nameOf(s.zsources, n)}"`);
        }
        return [];
      case 'RPVOI':
        if (nameOf(s.voicings, n) !== undefined) {
          s.voi = n;
          push(`!RPVOI(${n})"${nameOf(s.voicings, n)}"`);
        }
        return [];
      case 'RPFOC':
        if (nameOf(s.focus, n) !== undefined) {
          s.foc = n;
          push(`!RPFOC(${n})"${nameOf(s.focus, n)}"`);
        }
        return [];
      case 'AUDMODE':
        if (nameOf(s.modes, n) !== undefined) {
          s.mode = n;
          push(`!AUDMODE(${n})"${nameOf(s.modes, n)}"`);
        }
        return [];
      default:
        return [];
    }
  }

  function handleTdai(client, word, args, query) {
    if (query) {
      const answers = {
        DEVICE: [`!DEVICE(${s.device})`],
        PWR: [pwrLine()],
        VOL: [`!VOL(${s.volume})`],
        MUTE: [muteLine()],
        SRC: [`!SRC(${s.src})`],
        VOI: [`!VOI(${s.voi})`],
        RP: [`!RP(${s.foc})`],
        AUDIOSTATUS: [`!AUDIOSTATUS("${s.audiostatus}")`],
        VERB: [`!VERB(${client.verb})`],
        SRCLIST: [
          `!SRCCOUNT(${s.sources.length})`,
          ...s.sources.map(([i, n]) => `!SRCNAME(${i},"${n}")`),
        ],
        VOILIST: [
          `!VOICOUNT(${s.voicings.length})`,
          ...s.voicings.map(([i, n]) => `!VOINAME(${i},"${n}")`),
        ],
        RPLIST: [`!RPCOUNT(${s.focus.length})`, ...s.focus.map(([i, n]) => `!RPNAME(${i},"${n}")`)],
      };
      return answers[word];
    }
    const n = int(args ?? '');
    switch (word) {
      case 'VERB':
        client.verb = n;
        return [];
      case 'ON':
      case 'OFF':
        setPower(word === 'ON');
        return [];
      case 'VOL':
        if (Number.isInteger(n)) {
          s.volume = Math.max(-999, Math.min(120, n));
          push(`!VOL(${s.volume})`, 'volume');
        }
        return [];
      case 'MUTEON':
      case 'MUTEOFF':
        s.mute = word === 'MUTEON';
        push(muteLine());
        return [];
      case 'SRC':
        if (nameOf(s.sources, n) !== undefined) {
          s.src = n;
          push(`!SRC(${n})`);
        }
        return [];
      case 'VOI':
        if (nameOf(s.voicings, n) !== undefined) {
          s.voi = n;
          push(`!VOI(${n})`);
        }
        return [];
      case 'RP':
        if (nameOf(s.focus, n) !== undefined) {
          s.foc = n;
          push(`!RP(${n})`);
        }
        return [];
      default:
        return [];
    }
  }

  // "A bitmask… the rightmost bit in the string": `!RPSTATUS(00000101)`.
  const bits = (mask, size) => mask.toString(2).padStart(size, '0');
  const bit = (mask, index) => Math.floor(mask / 2 ** index) % 2 === 1;

  function handle2170(client, word, args, query) {
    if (query) {
      if (word === 'SRCNAME' && args !== undefined) {
        const i = int(args);
        return [`!SRCNAME(${i},${T2170_SOURCES[i] ?? ''})`];
      }
      if (word === 'VOINAME' && args !== undefined) {
        const i = int(args);
        return [`!VOINAME(${i},${T2170_VOICINGS[i] ?? ''})`];
      }
      const answers = {
        DEVICE: [`!DEVICE(${s.device})`],
        VER: ['!VER(1.41a)'],
        PWR: [pwrLine()],
        VOL: [`!VOL(${s.volume})`],
        MUTE: [muteLine()],
        SRC: [`!SRC(${s.src})`],
        VOI: [`!VOI(${s.voi})`],
        RP: [`!RP(${s.foc})`],
        SRCENABLED: [`!SRCENABLED(${bits(s.srcMask, 18)})`],
        VOIENABLED: [`!VOIENABLED(${bits(s.voiMask, 16)})`],
        RPSTATUS: [`!RPSTATUS(${bits(s.rpMask, 8)})`],
      };
      return answers[word];
    }
    const n = int(args ?? '');
    const setRp = (value) => {
      s.foc = value;
      push(`!RP(${value})`);
    };
    switch (word) {
      case 'SUBSCRIBE':
        client.sub = true;
        return [];
      case 'SUBSCRIBEVOL':
        client.subVol = true;
        return [];
      case 'ON':
      case 'OFF':
        setPower(word === 'ON');
        return [];
      case 'VOL':
        if (Number.isInteger(n)) {
          s.volume = Math.max(-999, Math.min(120, n));
          push(`!VOL(${s.volume})`, 'volume');
        }
        return [];
      case 'MUTEON':
      case 'MUTEOFF':
        s.mute = word === 'MUTEON';
        push(muteLine());
        return [];
      case 'SRC':
        if (bit(s.srcMask, n)) {
          s.src = n;
          push(`!SRC(${n})`);
        }
        return [];
      case 'VOI':
        if (bit(s.voiMask, n)) {
          s.voi = n;
          push(`!VOI(${n})`);
        }
        return [];
      case 'RPBP':
        setRp(0);
        return [];
      case 'RPGLOB':
        setRp(9);
        return [];
      case 'RPFOC':
        if (n >= 1 && n <= 8 && bit(s.rpMask, n - 1)) {
          setRp(n);
        }
        return [];
      default:
        return [];
    }
  }

  const handlers = { mp: handleMp, tdai: handleTdai, tdai2170: handle2170 };

  function handleLine(client, raw) {
    // "Commands with invalid formats are simply ignored": anything before
    // the last "!" of the line is garbage.
    const start = raw.lastIndexOf('!');
    if (start === -1) {
      return;
    }
    const line = raw.slice(start).trim();
    fake.received.push(line);
    const match = /^!([A-Z][A-Z0-9]*?)(?:\(([^)]*)\))?\s*(\?)?$/.exec(line);
    if (!match) {
      return;
    }
    const [, word, args, query] = match;
    if (client.verb >= 2) {
      write(client, `#${line.slice(1)}`);
    }
    if (query && fake.garbage.length > 0) {
      for (const text of fake.garbage.splice(0)) {
        write(client, text);
      }
      return;
    }
    const answer = handlers[model](client, word, args, Boolean(query)) ?? [];
    for (const text of answer) {
      write(client, text);
    }
  }

  const server = net.createServer((client) => {
    client.verb = 0;
    client.sub = false;
    client.subVol = false;
    client.setEncoding('utf8');
    fake.clients.add(client);
    let buffer = '';
    client.on('data', (chunk) => {
      buffer += chunk;
      const parts = buffer.split(/[\r\n]/);
      buffer = parts.pop();
      for (const part of parts) {
        if (part.trim() !== '') {
          handleLine(client, part);
        }
      }
    });
    client.on('error', () => {});
    client.on('close', () => fake.clients.delete(client));
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  fake.port = server.address().port;
  fake.server = server;
  /** Cuts every connection (a reboot, a cable pulled). */
  fake.dropClients = () => {
    for (const client of fake.clients) {
      client.destroy();
    }
  };
  fake.close = async () => {
    fake.dropClients();
    await new Promise((resolve) => server.close(resolve));
  };
  return fake;
}

// Standalone: `node test/fixtures/fakeLyngdorf.js --model mp --port 84`.
if (
  !process.env.NODE_TEST_CONTEXT &&
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1]
) {
  const arg = (name, fallback) => {
    const index = process.argv.indexOf(`--${name}`);
    return index === -1 ? fallback : process.argv[index + 1];
  };
  const fake = await startFakeLyngdorf({
    model: arg('model', 'mp'),
    port: Number(arg('port', '84')),
    host: arg('host', '0.0.0.0'),
  });
  console.log(`Fake Lyngdorf ${fake.model} listening on port ${fake.port}`);
}
