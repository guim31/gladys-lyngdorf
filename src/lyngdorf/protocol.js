// -----------------------------------------------------------------------------
// The Lyngdorf text control protocol (TCP port 84), one dialect per family,
// taken from the "External Control" manuals of each model (and the hardware
// notes of the fishloa/lyngdorf library, MIT):
//
//   - `mp`: MP-40, MP-50, MP-60 processors (and the Steinway Lyngdorf P100 /
//     P200 / P300, same protocol). `!POWER(x)`, `!MUTEON`, `!SRC(n)"Name"`,
//     `!RPVOI(n)`, `!RPFOC(n)`, `!AUDMODE(n)`, Zone B (`!Z...`, `ZONE2`).
//   - `tdai`: TDAI-1120 and TDAI-3400 amplifiers. `!PWR(ON)`, `!MUTE(ON)`,
//     `!SRC(n)`, `!SRCNAME(n,"Name")`, `!VOI(n)`, `!RP(n)`. No zone.
//   - `tdai2170`: TDAI-2170. Serial only in its manual (an RS-232 to TCP
//     bridge in front of it), no `!VERB`: `!SUBSCRIBE` / `!SUBSCRIBEVOL`, the
//     pushes end with an extra "!", the lists are bitmasks plus names.
//
// Every frame starts with "!" and ends with a carriage return. Pure module:
// it builds lines and parses one received line into an event; the
// connection (connection.js) and the state (amplifier.js) do the rest.
// -----------------------------------------------------------------------------

export const MODELS = Object.freeze(['mp', 'tdai', 'tdai2170']);

/** Lists of named choices a zone can have. */
export const LISTS = Object.freeze({
  SOURCE: 'source',
  VOICING: 'voicing',
  ROOM_PERFECT: 'roomperfect',
  AUDIO_MODE: 'audiomode',
});

export const ZONES = Object.freeze({ MAIN: 'main', ZONE2: 'zone2' });

/** A received line longer than this is not a Lyngdorf frame. */
export const MAX_LINE = 512;

/** Volume in tenths of a dB -> dB (one decimal). */
export const tenthsToDb = (tenths) => Math.round(tenths) / 10;
/** dB -> tenths of a dB, the protocol unit. */
export const dbToTenths = (db) => Math.round(db * 10);

const int = (text) => (/^-?\d+$/.test(String(text).trim()) ? Number(String(text).trim()) : NaN);

const unquote = (text) => {
  const trimmed = String(text ?? '').trim();
  return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')
    ? trimmed.slice(1, -1)
    : trimmed;
};

const onOff = (text) => {
  const value = String(text ?? '')
    .trim()
    .toUpperCase();
  return value === 'ON' ? true : value === 'OFF' ? false : undefined;
};

/**
 * Splits one line into `{ word, args, name }`:
 *   `!VOL(-350)`               -> { word: 'VOL', args: '-350' }
 *   `!SRC(2)"Blu-ray (UHD)"`   -> { word: 'SRC', args: '2', name: 'Blu-ray (UHD)' }
 *   `!SRCNAME(3,"HDMI (ARC)")` -> { word: 'SRCNAME', args: '3,"HDMI (ARC)"' }
 *   `!MUTEON`                  -> { word: 'MUTEON' }
 * Returns undefined for anything else (an echo "#...", noise).
 */
export function splitFrame(line) {
  const text = String(line ?? '').trim();
  if (!text.startsWith('!') || text.length > MAX_LINE) {
    return undefined;
  }
  const match = /^!([A-Z][A-Z0-9]*)/.exec(text);
  if (!match) {
    return undefined;
  }
  const word = match[1];
  const rest = text.slice(match[0].length).trim();
  if (rest === '' || rest === '?') {
    return { word };
  }
  if (rest.startsWith('"')) {
    // `!AUDTYPE "..."` is not a documented form, but harmless to accept.
    return { word, name: unquote(rest) };
  }
  if (!rest.startsWith('(')) {
    return undefined;
  }
  const close = rest.indexOf(')');
  if (close === -1) {
    return undefined;
  }
  const inner = rest.slice(1, close);
  const after = rest.slice(close + 1).trim();
  if ((inner.match(/"/g) ?? []).length % 2 === 1) {
    // A ")" inside a quoted name: the arguments end at the last ")".
    const last = rest.lastIndexOf(')');
    return last === rest.length - 1 ? { word, args: rest.slice(1, last) } : undefined;
  }
  if (after === '') {
    return { word, args: rest.slice(1, close) };
  }
  if (after.startsWith('"')) {
    return { word, args: rest.slice(1, close), name: unquote(after) };
  }
  // An unquoted name with a ")" (TDAI-2170: `!SRCNAME(11,HDMI (ARC))`).
  return rest.endsWith(')') ? { word, args: rest.slice(1, -1) } : undefined;
}

/** `3,"HDMI 1"` or `3,HDMI 1` -> { index: 3, name: 'HDMI 1' } */
function indexAndName(args) {
  const comma = String(args ?? '').indexOf(',');
  if (comma === -1) {
    return undefined;
  }
  const index = int(args.slice(0, comma));
  return Number.isInteger(index) ? { index, name: unquote(args.slice(comma + 1)) } : undefined;
}

const countEvent = (list, zone, args) => {
  const n = int(args);
  return Number.isInteger(n) && n >= 0 ? { kind: 'count', list, zone, n } : undefined;
};

const volumeEvent = (zone, args) => {
  const value = int(args);
  return Number.isInteger(value) ? { kind: 'volume', zone, value } : undefined;
};

const currentEvent = (list, zone, args) => {
  const index = int(args);
  return Number.isInteger(index) ? { kind: 'current', list, zone, index } : undefined;
};

const itemEvent = (list, zone, args) => {
  const entry = indexAndName(args);
  return entry ? { kind: 'item', list, zone, ...entry } : undefined;
};

/**
 * A TDAI-2170 bitmask: "a string" of bits, bit 0 the rightmost
 * (`!RPSTATUS(00000101)` = Focus 1 and 3). A decimal number is accepted too.
 */
export function parseMask(args) {
  const text = String(args ?? '').trim();
  return /^[01]+$/.test(text) ? parseInt(text, 2) : int(text);
}

const maskEvent = (list, args) => {
  const mask = parseMask(args);
  return Number.isInteger(mask) && mask >= 0 ? { kind: 'mask', list, mask } : undefined;
};

/** The mute forms of every family: `!MUTEON`, `!MUTE(ON)`, `!ZMUTEOFF`... */
function muteEvent(word, args) {
  const zone = word.startsWith('Z') ? ZONES.ZONE2 : ZONES.MAIN;
  const base = zone === ZONES.ZONE2 ? word.slice(1) : word;
  if (base === 'MUTEON') {
    return { kind: 'mute', zone, value: true };
  }
  if (base === 'MUTEOFF') {
    return { kind: 'mute', zone, value: false };
  }
  if (base === 'MUTE') {
    const value = onOff(args);
    return value === undefined ? undefined : { kind: 'mute', zone, value };
  }
  return undefined;
}

const MAIN = ZONES.MAIN;
const ZONE2 = ZONES.ZONE2;
const { SOURCE, VOICING, ROOM_PERFECT, AUDIO_MODE } = LISTS;

// --- MP-40 / MP-50 / MP-60 (and P100 / P200 / P300) -------------------------

const MP_LIST_WORDS = {
  SRC: [SOURCE, MAIN],
  ZSRC: [SOURCE, ZONE2],
  RPVOI: [VOICING, MAIN],
  RPFOC: [ROOM_PERFECT, MAIN],
  AUDMODE: [AUDIO_MODE, MAIN],
};

const MP_COUNT_WORDS = {
  SRCCOUNT: [SOURCE, MAIN],
  ZSRCCOUNT: [SOURCE, ZONE2],
  RPVOICOUNT: [VOICING, MAIN],
  RPFOCCOUNT: [ROOM_PERFECT, MAIN],
  AUDMODECOUNT: [AUDIO_MODE, MAIN],
};

const MP_SELECT_WORDS = {
  [`${SOURCE}:${MAIN}`]: 'SRC',
  [`${SOURCE}:${ZONE2}`]: 'ZSRC',
  [`${VOICING}:${MAIN}`]: 'RPVOI',
  [`${ROOM_PERFECT}:${MAIN}`]: 'RPFOC',
  [`${AUDIO_MODE}:${MAIN}`]: 'AUDMODE',
};

const mp = Object.freeze({
  key: 'mp',
  eol: '\r',
  zones: [MAIN, ZONE2],
  lists: { [MAIN]: [SOURCE, VOICING, ROOM_PERFECT, AUDIO_MODE], [ZONE2]: [SOURCE] },
  /** Volume limits of the protocol, tenths of a dB. */
  volume: { min: -999, max: 240 },
  /** `!SRC(n)"Name"` both lists a source and reports the current one. */
  ambiguousLists: true,
  /** Powers the zone on: a source selection in standby (measured on a P200). */
  sourceWakes: true,
  /** Feedback level 1: the device pushes every change. */
  init: () => ['!VERB(1)'],
  identify: () => ['!DEVICE?'],
  listQueries: () => ['!SRCS?', '!ZSRCS?', '!RPVOIS?', '!RPFOCS?', '!AUDMODEL?'],
  stateQueries: () => [
    '!POWER?',
    '!VOL?',
    '!MUTE?',
    '!SRC?',
    '!RPVOI?',
    '!RPFOC?',
    '!AUDMODE?',
    '!AUDTYPE?',
    '!POWERZONE2?',
    '!ZVOL?',
    '!ZMUTE?',
    '!ZSRC?',
  ],
  liveness: () => '!POWER?',
  /** Muted is read as on whenever the zone is in standby (P200, measured). */
  muteUnreliableInStandby: true,
  power: (zone, on) => [
    zone === ZONE2
      ? on
        ? '!POWERONZONE2'
        : '!POWEROFFZONE2'
      : on
        ? '!POWERONMAIN'
        : '!POWEROFFMAIN',
  ],
  setVolume: (zone, tenths) => [`!${zone === ZONE2 ? 'ZVOL' : 'VOL'}(${tenths})`],
  setMute: (zone, on) => [`!${zone === ZONE2 ? 'Z' : ''}MUTE${on ? 'ON' : 'OFF'}`],
  select: (list, zone, index) => {
    const word = MP_SELECT_WORDS[`${list}:${zone}`];
    return word ? [`!${word}(${index})`] : [];
  },
  /** What to ask after a change of `kind` on `zone` (the confirmation). */
  query: (kind, zone) => {
    const z = zone === ZONE2;
    switch (kind) {
      case 'power':
        return [z ? '!POWERZONE2?' : '!POWER?'];
      case 'volume':
        return [z ? '!ZVOL?' : '!VOL?'];
      case 'mute':
        return [z ? '!ZMUTE?' : '!MUTE?'];
      case SOURCE:
        return [z ? '!ZSRC?' : '!SRC?'];
      case VOICING:
        return ['!RPVOI?'];
      case ROOM_PERFECT:
        return ['!RPFOC?'];
      case AUDIO_MODE:
        return ['!AUDMODE?'];
      default:
        return [];
    }
  },
  parse(line) {
    const frame = splitFrame(line);
    if (!frame) {
      return undefined;
    }
    const { word, args, name } = frame;
    if (word === 'POWER' || word === 'POWERZONE2') {
      const value = int(args);
      // The P manual documents 0..3 (main + Zone B): the main zone is bit 0.
      return Number.isInteger(value)
        ? { kind: 'power', zone: word === 'POWER' ? MAIN : ZONE2, value: (value & 1) === 1 }
        : undefined;
    }
    if (word === 'VOL' || word === 'ZVOL') {
      return volumeEvent(word === 'VOL' ? MAIN : ZONE2, args);
    }
    if (word === 'DEVICE') {
      return args ? { kind: 'device', name: args.trim() } : undefined;
    }
    if (word === 'AUDTYPE') {
      return { kind: 'format', value: String(args ?? name ?? '').trim() };
    }
    if (MP_COUNT_WORDS[word]) {
      return countEvent(...MP_COUNT_WORDS[word], args);
    }
    if (MP_LIST_WORDS[word]) {
      const index = int(args);
      if (!Number.isInteger(index)) {
        return undefined;
      }
      const [list, zone] = MP_LIST_WORDS[word];
      return { kind: 'entry', list, zone, index, name: name ?? '' };
    }
    return muteEvent(word, args);
  },
});

// --- TDAI-1120 / TDAI-3400 --------------------------------------------------

const tdaiCommon = {
  zones: [MAIN],
  lists: { [MAIN]: [SOURCE, VOICING, ROOM_PERFECT] },
  volume: { min: -999, max: 120 },
  ambiguousLists: false,
  sourceWakes: false,
  identify: () => ['!DEVICE?'],
  liveness: () => '!PWR?',
  // "From deep sleep standby, the device may miss the first character(s)
  // sent: send the ON command a couple of times."
  power: (zone, on) => (on ? ['!ON', '!ON'] : ['!OFF']),
  setVolume: (zone, tenths) => [`!VOL(${tenths})`],
  setMute: (zone, on) => [on ? '!MUTEON' : '!MUTEOFF'],
};

function tdaiParse(line, { stripPushMark = false, unquotedNames = false } = {}) {
  let text = String(line ?? '').trim();
  if (stripPushMark && text.length > 1 && text.endsWith('!')) {
    // TDAI-2170: "a subscribed status push is followed by `!`".
    text = text.slice(0, -1);
  }
  const frame = splitFrame(text);
  if (!frame) {
    return undefined;
  }
  const { word, args } = frame;
  switch (word) {
    case 'PWR': {
      const value = onOff(args);
      return value === undefined ? undefined : { kind: 'power', zone: MAIN, value };
    }
    case 'VOL':
      return volumeEvent(MAIN, args);
    case 'DEVICE':
      return args ? { kind: 'device', name: args.trim() } : undefined;
    case 'AUDIOSTATUS':
      return { kind: 'format', value: unquote(args) };
    case 'SRC':
      return currentEvent(SOURCE, MAIN, args);
    case 'VOI':
      return currentEvent(VOICING, MAIN, args);
    case 'RP':
      return currentEvent(ROOM_PERFECT, MAIN, args);
    case 'SRCCOUNT':
      return countEvent(SOURCE, MAIN, args);
    case 'VOICOUNT':
      return countEvent(VOICING, MAIN, args);
    case 'RPCOUNT':
      return countEvent(ROOM_PERFECT, MAIN, args);
    case 'SRCNAME':
      return itemEvent(SOURCE, MAIN, args);
    case 'VOINAME':
      return itemEvent(VOICING, MAIN, args);
    case 'RPNAME':
      return itemEvent(ROOM_PERFECT, MAIN, args);
    case 'SRCENABLED':
      return unquotedNames ? maskEvent(SOURCE, args) : undefined;
    case 'VOIENABLED':
      return unquotedNames ? maskEvent(VOICING, args) : undefined;
    case 'RPSTATUS':
      return unquotedNames ? maskEvent(ROOM_PERFECT, args) : undefined;
    default:
      return muteEvent(word, args);
  }
}

const tdaiQuery = (kind) =>
  ({
    power: ['!PWR?'],
    volume: ['!VOL?'],
    mute: ['!MUTE?'],
    [SOURCE]: ['!SRC?'],
    [VOICING]: ['!VOI?'],
    [ROOM_PERFECT]: ['!RP?'],
  })[kind] ?? [];

const tdai = Object.freeze({
  ...tdaiCommon,
  key: 'tdai',
  eol: '\r',
  init: () => ['!VERB(1)'],
  listQueries: () => ['!SRCLIST?', '!VOILIST?', '!RPLIST?'],
  stateQueries: () => ['!PWR?', '!VOL?', '!MUTE?', '!SRC?', '!VOI?', '!RP?', '!AUDIOSTATUS?'],
  select: (list, zone, index) =>
    ({
      [SOURCE]: [`!SRC(${index})`],
      [VOICING]: [`!VOI(${index})`],
      [ROOM_PERFECT]: [`!RP(${index})`],
    })[list] ?? [],
  query: tdaiQuery,
  parse: (line) => tdaiParse(line),
});

// --- TDAI-2170 --------------------------------------------------------------

/** The bits set in `mask`, lowest first, within `size` bits. */
export const bitsOf = (mask, size) =>
  Array.from({ length: size }, (_, bit) => bit).filter(
    (bit) => Math.floor(mask / 2 ** bit) % 2 === 1,
  );

const tdai2170 = Object.freeze({
  ...tdaiCommon,
  key: 'tdai2170',
  // "Commands end with <CR><LF>."
  eol: '\r\n',
  // Status pushes (input, RoomPerfect, voicing, power, mute), and the volume.
  init: () => ['!SUBSCRIBE', '!SUBSCRIBEVOL'],
  listQueries: () => ['!SRCENABLED?', '!VOIENABLED?', '!RPSTATUS?'],
  stateQueries: () => ['!PWR?', '!VOL?', '!MUTE?', '!SRC?', '!VOI?', '!RP?'],
  /** Bits of the masks: 18 inputs, 16 voicings, 8 focus positions. */
  maskSize: { [SOURCE]: 18, [VOICING]: 16, [ROOM_PERFECT]: 8 },
  /** The names of the enabled entries, asked one by one. */
  nameQueries: (list, indexes) =>
    indexes.map((index) => (list === SOURCE ? `!SRCNAME(${index})?` : `!VOINAME(${index})?`)),
  /**
   * RoomPerfect has no names on this model: Bypass, the focus positions of
   * the mask (bit 0 = Focus 1) and Global, present with any focus position.
   */
  roomPerfectItems: (mask) => {
    const focus = bitsOf(mask, 8).map((bit) => ({ index: bit + 1, name: `Focus ${bit + 1}` }));
    return focus.length === 0
      ? [{ index: 0, name: 'Bypass' }]
      : [{ index: 0, name: 'Bypass' }, ...focus, { index: 9, name: 'Global' }];
  },
  select: (list, zone, index) => {
    if (list === SOURCE) {
      return [`!SRC(${index})`];
    }
    if (list === VOICING) {
      return [`!VOI(${index})`];
    }
    if (list === ROOM_PERFECT) {
      return [index === 0 ? '!RPBP' : index === 9 ? '!RPGLOB' : `!RPFOC(${index})`];
    }
    return [];
  },
  query: tdaiQuery,
  parse: (line) => tdaiParse(line, { stripPushMark: true, unquotedNames: true }),
});

const DIALECTS = Object.freeze({ mp, tdai, tdai2170 });

/** The dialect of a model family (`mp` by default). */
export const dialectOf = (model) => DIALECTS[model] ?? mp;
