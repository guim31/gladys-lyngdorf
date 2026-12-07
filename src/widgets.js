// -----------------------------------------------------------------------------
// The dashboard widget `amplifier`: one zone at a glance (live volume tile,
// power, source, voicing, RoomPerfect) and the four everyday buttons (power,
// volume down / up by a step, mute). Every block can be hidden from the
// settings. Texts pre-localized from the `language` of the request.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { FEATURES, currentName, deviceName, idsOf, zoneOf } from './devices.js';
import { failureOf } from './errors.js';
import { AmpError } from './lyngdorf/amplifier.js';
import { TOAST, WIDGET_TEXT, localized, t } from './i18n.js';
import { LISTS } from './lyngdorf/protocol.js';

export const WIDGET_KEY = 'amplifier';

export const VOLUME_STEPS = Object.freeze(['1', '2', '3', '5']);
export const DEFAULT_STEP = '2';

/** Blocks a user can hide (`hidden` setting). */
export const HIDEABLE = Object.freeze(['power_button', 'volume_buttons', 'mute_button', 'details']);

const stepOf = (settings) =>
  Number(
    VOLUME_STEPS.includes(String(settings?.volume_step)) ? settings.volume_step : DEFAULT_STEP,
  );

const hiddenOf = (settings) =>
  new Set(Array.isArray(settings?.hidden) ? settings.hidden.map(String) : []);

/** The name the user gave the device in Gladys, or the built one. */
function nameOf(app, externalId, zone, language) {
  const device = (app.ctx.gladys.devices ?? []).find((entry) => entry.external_id === externalId);
  return device?.name ?? (app.amp ? deviceName(app.amp, zone, language) : 'Lyngdorf');
}

const clip = (text, max = 40) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function widgetContent(app, { settings = {}, language = 'en' } = {}) {
  const lang = ['en', 'fr', 'de', 'es'].includes(language) ? language : 'en';
  const zone = zoneOf(app.ctx.gladys, settings.device);
  const amp = app.amp;
  const w = (key, ...args) => t(WIDGET_TEXT[key], lang, ...args);
  if (!zone || !amp || !amp.hasZone(zone)) {
    return {
      ttl_seconds: 300,
      components: [{ type: 'text', variant: 'caption', text: localized(WIDGET_TEXT.unreachable) }],
    };
  }
  const ids = idsOf(app.ctx.gladys, zone);
  const state = amp.zones[zone];
  const hidden = hiddenOf(settings);
  const step = stepOf(settings);
  const components = [
    { type: 'text', variant: 'heading', text: clip(nameOf(app, settings.device, zone, lang)) },
    {
      type: 'value',
      label: w('volume'),
      device_feature: ids.feature(FEATURES.VOLUME),
      icon: 'volume-2',
    },
  ];

  if (!hidden.has('details')) {
    const power = !amp.connected
      ? { value: w('unreachable'), color: WIDGET_COLORS.DANGER }
      : state.power === true
        ? { value: w('on'), color: WIDGET_COLORS.SUCCESS }
        : { value: w('standby'), color: WIDGET_COLORS.NEUTRAL };
    const items = [{ label: w('power'), icon: 'power', ...power }];
    const row = (key, list, icon) => {
      if (amp.hasList(list, zone)) {
        items.push({
          label: w(key),
          icon,
          value: clip(currentName(amp, list, zone) ?? w('unknown')),
        });
      }
    };
    row('source', LISTS.SOURCE, 'log-in');
    row('voicing', LISTS.VOICING, 'sliders');
    row('roomperfect', LISTS.ROOM_PERFECT, 'target');
    if (state.mute === true) {
      items.push({
        label: w('mute'),
        icon: 'volume-x',
        value: w('muted'),
        color: WIDGET_COLORS.WARNING,
      });
    }
    components.push({ type: 'status', items });
  }

  if (!hidden.has('power_button')) {
    const on = state.power === true;
    components.push({
      type: 'button',
      label: on ? w('turnOff') : w('turnOn'),
      icon: 'power',
      style: 'secondary',
      action: { key: on ? 'power_off' : 'power_on' },
    });
  }
  // In standby the amplifier ignores volume and mute: power only.
  const standby = state.power === false;
  if (!hidden.has('volume_buttons') && !standby) {
    components.push(
      {
        type: 'button',
        label: w('down', step),
        icon: 'volume-1',
        style: 'secondary',
        action: { key: 'volume_down' },
      },
      {
        type: 'button',
        label: w('up', step),
        icon: 'volume-2',
        style: 'secondary',
        action: { key: 'volume_up' },
      },
    );
  }
  if (!hidden.has('mute_button') && !standby) {
    const muted = state.mute === true;
    components.push({
      type: 'button',
      label: muted ? w('unmute') : w('mute'),
      icon: muted ? 'volume-2' : 'volume-x',
      style: 'secondary',
      action: { key: muted ? 'unmute' : 'mute' },
    });
  }
  return { ttl_seconds: 60, components };
}

export function widgetAction(app, actionKey, params, { settings = {} } = {}) {
  const zone = app.requireZone(settings.device);
  const amp = app.requireAmp();
  try {
    switch (actionKey) {
      case 'power_on':
      case 'power_off':
        amp.setPower(zone, actionKey === 'power_on');
        app.confirmLater(zone, FEATURES.POWER);
        return localized(actionKey === 'power_on' ? TOAST.poweringOn : TOAST.poweringOff);
      case 'volume_down':
      case 'volume_up': {
        const step = stepOf(settings) * (actionKey === 'volume_up' ? 1 : -1);
        const db = amp.stepVolume(zone, step);
        app.confirmLater(zone, FEATURES.VOLUME);
        return localized(TOAST.volume, db);
      }
      case 'mute':
      case 'unmute':
        amp.setMute(zone, actionKey === 'mute');
        app.confirmLater(zone, FEATURES.MUTE);
        return localized(actionKey === 'mute' ? TOAST.muted : TOAST.unmuted);
      default:
        throw new AmpError('invalid');
    }
  } catch (err) {
    throw failureOf(err);
  }
}

export const WIDGETS = Object.freeze({
  [WIDGET_KEY]: {
    get: async (app, request) => widgetContent(app, request),
    action: async (app, actionKey, params, context) =>
      widgetAction(app, actionKey, params, context),
  },
});
