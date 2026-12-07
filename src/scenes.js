// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`) and the scene trigger the code
// fires (manifest `scene_triggers`).
//
// - `play_source`: turn the zone on if needed, wait until it is on (most
//   writes are discarded in standby), select a source by its NAME (numbers
//   shift when the installer reorders the sources), then set the volume.
//   What the core cannot do with the state of the features alone.
// - `change_volume`: a relative step from the current volume, bounded by the
//   cap of the configuration.
// - trigger `connection_changed`: the amplifier left the network for a minute
//   (`lost`), then came back (`restored`). Fired in src/app.js.
// -----------------------------------------------------------------------------

import { ActionFailure, ERRORS, localized } from './i18n.js';
import { failureOf } from './errors.js';
import { LISTS } from './lyngdorf/protocol.js';
import { indexOfOption, optionsOf } from './devices.js';

export const SCENE_TRIGGER_KEYS = Object.freeze(['connection_changed']);

/** How long a zone may take to wake up, ms. */
export const POWER_ON_WAIT_MS = 25_000;

const optionalNumber = (value) => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const number = Number(String(value).replace(',', '.'));
  return Number.isFinite(number) ? number : NaN;
};

async function playSource(app, fields) {
  const zone = app.requireZone(fields.device);
  const amp = app.requireAmp();
  const volume = optionalNumber(fields.volume);
  if (Number.isNaN(volume)) {
    throw new ActionFailure(localized(ERRORS.invalid));
  }
  try {
    const wanted = String(fields.source ?? '').trim();
    if (amp.zones[zone].power !== true) {
      amp.setPower(zone, true);
      const on = await amp.waitFor(
        zone,
        (state) => state.power === true,
        app.ctx.powerOnWaitMs ?? POWER_ON_WAIT_MS,
      );
      if (!on) {
        throw new ActionFailure(localized(ERRORS.no_power_on));
      }
    }
    // Lists are read again at power-on; the names are matched without case.
    const index = indexOfOption(amp, LISTS.SOURCE, zone, wanted);
    if (index === undefined) {
      const names = optionsOf(amp, LISTS.SOURCE, zone)
        .map((option) => option.value)
        .join(', ')
        .slice(0, 120);
      throw new ActionFailure(localized(ERRORS.unknown_source, wanted, names || '—'));
    }
    amp.select(LISTS.SOURCE, zone, index);
    app.confirmLater(zone, LISTS.SOURCE);
    let sent;
    if (volume !== undefined) {
      sent = amp.setVolume(zone, volume);
      app.confirmLater(zone, 'volume');
    }
    const source = optionsOf(amp, LISTS.SOURCE, zone).find((option) => option.index === index);
    app.ctx.log.info(
      `Scene: ${zone} plays ${source?.value}${sent === undefined ? '' : ` at ${sent} dB`}`,
    );
    const volumeNow = sent ?? amp.zones[zone].volume / 10;
    return {
      source: source?.value ?? wanted,
      ...(Number.isFinite(volumeNow) ? { volume: volumeNow } : {}),
    };
  } catch (err) {
    throw failureOf(err);
  }
}

async function changeVolume(app, fields) {
  const zone = app.requireZone(fields.device);
  const amp = app.requireAmp();
  const step = optionalNumber(fields.step);
  if (step === undefined || Number.isNaN(step)) {
    throw new ActionFailure(localized(ERRORS.invalid));
  }
  try {
    const volume = amp.stepVolume(zone, step);
    app.confirmLater(zone, 'volume');
    app.ctx.log.info(`Scene: ${zone} volume ${step > 0 ? '+' : ''}${step} dB -> ${volume} dB`);
    return { volume };
  } catch (err) {
    throw failureOf(err);
  }
}

export const SCENE_ACTIONS = Object.freeze({
  play_source: playSource,
  change_volume: changeVolume,
});
