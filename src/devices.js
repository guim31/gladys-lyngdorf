// -----------------------------------------------------------------------------
// The amplifier -> Gladys devices and states (pure). One device for the main
// zone, one for Zone B on the MP processors. The integration drives ONE
// amplifier, so the ids are the zones (`amplifier:main`, `amplifier:zone2`):
// they survive a new IP address and a replaced unit.
//
// Categories of the core: `television` for power, volume and mute (rendered
// as controls in the device list, like the Denon AVR integration),
// `text/select` for the lists read on the device, `text/text` for the audio
// format. Volume in dB, bounded by the cap of the configuration.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
} from '@gladysassistant/integration-sdk';
import { NAMES, ZONE2_NAME } from './i18n.js';
import { LISTS, ZONES } from './lyngdorf/protocol.js';

export const DEVICE_TYPE = 'amplifier';

/** Lowest volume of the slider, dB (the protocol goes to -99.9). */
export const VOLUME_FLOOR_DB = -80;

/** Feature keys: frozen once published. */
export const FEATURES = Object.freeze({
  POWER: 'power',
  VOLUME: 'volume',
  MUTE: 'mute',
  SOURCE: LISTS.SOURCE,
  VOICING: LISTS.VOICING,
  ROOM_PERFECT: LISTS.ROOM_PERFECT,
  AUDIO_MODE: LISTS.AUDIO_MODE,
  FORMAT: 'format',
});

const SELECT_FEATURES = [
  FEATURES.SOURCE,
  FEATURES.VOICING,
  FEATURES.ROOM_PERFECT,
  FEATURES.AUDIO_MODE,
];

const MODEL_LABELS = Object.freeze({ mp: 'MP', tdai: 'TDAI', tdai2170: 'TDAI-2170' });

export const idsOf = (gladys, zone) => gladys.externalIds(DEVICE_TYPE, zone);

/** The zone of a device external id of this integration, or undefined. */
export function zoneOf(gladys, deviceExternalId) {
  return Object.values(ZONES).find((zone) => idsOf(gladys, zone).device === deviceExternalId);
}

/** `{ zone, key }` of a feature external id, or undefined. */
export function featureOf(gladys, featureExternalId) {
  for (const zone of Object.values(ZONES)) {
    const prefix = `${idsOf(gladys, zone).device}:`;
    if (String(featureExternalId ?? '').startsWith(prefix)) {
      return { zone, key: String(featureExternalId).slice(prefix.length) };
    }
  }
  return undefined;
}

/**
 * The options of a list: the value is the NAME of the entry (the installer
 * may reorder the sources, which shifts their numbers), made unique with its
 * number when two entries share a name.
 */
export function optionsOf(amp, list, zone) {
  const items = amp.listOf(list, zone);
  const seen = new Map();
  for (const item of items) {
    seen.set(item.name, (seen.get(item.name) ?? 0) + 1);
  }
  return items.map((item) => {
    const value = seen.get(item.name) > 1 ? `${item.name} (${item.index})` : item.name;
    return { value, label: value, index: item.index };
  });
}

/** The index of an option value (or of a name typed in a scene), or undefined. */
export function indexOfOption(amp, list, zone, value) {
  const options = optionsOf(amp, list, zone);
  const exact = options.find((option) => option.value === value);
  if (exact) {
    return exact.index;
  }
  const wanted = String(value ?? '')
    .trim()
    .toLowerCase();
  return options.find(
    (option) =>
      option.value.toLowerCase() === wanted ||
      amp
        .listOf(list, zone)
        .find((item) => item.index === option.index)
        ?.name.toLowerCase() === wanted,
  )?.index;
}

export function deviceName(amp, zone, language) {
  const base = `Lyngdorf ${amp.deviceName ?? MODEL_LABELS[amp.model] ?? ''}`.trim();
  return zone === ZONES.ZONE2 ? `${base} ${ZONE2_NAME[language] ?? ZONE2_NAME.en}` : base;
}

/** The feature keys of a zone, in their frozen order. */
export function featureKeys(amp, zone) {
  const keys = [FEATURES.POWER, FEATURES.VOLUME, FEATURES.MUTE];
  for (const list of SELECT_FEATURES) {
    if (amp.hasList(list, zone)) {
      keys.push(list);
    }
  }
  if (zone === ZONES.MAIN && amp.model !== 'tdai2170') {
    keys.push(FEATURES.FORMAT);
  }
  return keys;
}

function featureSpec(amp, zone, key) {
  switch (key) {
    case FEATURES.POWER:
      return { category: C.TELEVISION, type: T.TELEVISION.BINARY, min: 0, max: 1 };
    case FEATURES.VOLUME:
      return {
        category: C.TELEVISION,
        type: T.TELEVISION.VOLUME,
        min: VOLUME_FLOOR_DB,
        max: Math.max(VOLUME_FLOOR_DB + 1, amp.volumeRange.max),
      };
    case FEATURES.MUTE:
      return { category: C.TELEVISION, type: T.TELEVISION.VOLUME_MUTE, min: 0, max: 1 };
    case FEATURES.FORMAT:
      return {
        category: C.TEXT,
        type: T.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
      };
    default: {
      const options = optionsOf(amp, key, zone);
      return {
        category: C.TEXT,
        type: T.TEXT.SELECT,
        min: 0,
        max: 0,
        ...(options.length > 0
          ? { supported_options: options.map(({ value, label }) => ({ value, label })) }
          : {}),
      };
    }
  }
}

export function buildDevice(gladys, amp, zone, config) {
  const ids = idsOf(gladys, zone);
  const names = NAMES[config.language] ?? NAMES.en;
  return {
    name: deviceName(amp, zone, config.language),
    external_id: ids.device,
    should_poll: false,
    params: [
      { name: 'IP_ADDRESS', value: config.host },
      { name: 'MODEL', value: amp.deviceName ?? MODEL_LABELS[amp.model] },
    ],
    features: featureKeys(amp, zone).map((key) => ({
      name: names[key],
      external_id: ids.feature(key),
      read_only: false,
      has_feedback: true,
      keep_history: key === FEATURES.POWER,
      ...featureSpec(amp, zone, key),
    })),
  };
}

export function buildDevices(gladys, amp, config) {
  if (!amp) {
    return [];
  }
  return amp.dialect.zones.map((zone) => buildDevice(gladys, amp, zone, config));
}

/** The states of a zone, only the known ones. */
export function zoneStates(gladys, amp, zone) {
  const state = amp.zones[zone];
  if (!state) {
    return [];
  }
  const id = (key) => idsOf(gladys, zone).feature(key);
  const states = [];
  if (typeof state.power === 'boolean') {
    states.push({ device_feature_external_id: id(FEATURES.POWER), state: state.power ? 1 : 0 });
  }
  if (Number.isInteger(state.volume)) {
    states.push({ device_feature_external_id: id(FEATURES.VOLUME), state: state.volume / 10 });
  }
  if (typeof state.mute === 'boolean') {
    states.push({ device_feature_external_id: id(FEATURES.MUTE), state: state.mute ? 1 : 0 });
  }
  for (const list of SELECT_FEATURES) {
    if (!amp.hasList(list, zone) || !Number.isInteger(state[list])) {
      continue;
    }
    const option = optionsOf(amp, list, zone).find((entry) => entry.index === state[list]);
    if (option) {
      states.push({ device_feature_external_id: id(list), text: option.value });
    }
  }
  if (zone === ZONES.MAIN && typeof state.format === 'string' && state.format.trim() !== '') {
    states.push({ device_feature_external_id: id(FEATURES.FORMAT), text: state.format.trim() });
  }
  return states;
}

/** The name of the current entry of a list, or undefined. */
export function currentName(amp, list, zone) {
  const index = amp.zones[zone]?.[list];
  return optionsOf(amp, list, zone).find((option) => option.index === index)?.value;
}
