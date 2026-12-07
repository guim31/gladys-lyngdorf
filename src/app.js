// -----------------------------------------------------------------------------
// The integration: the SDK handlers around one Amplifier. `createApp` takes
// the Gladys client (the real one, or the SDK's fake Gladys in the tests),
// and optionally the socket factory and the timers.
// -----------------------------------------------------------------------------

import { logger as sdkLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import {
  FEATURES,
  buildDevices,
  featureOf,
  idsOf,
  indexOfOption,
  zoneOf,
  zoneStates,
} from './devices.js';
import { failureOf } from './errors.js';
import { ActionFailure, CHECK, ERRORS, STATUS, localized, t } from './i18n.js';
import { AmpError, Amplifier } from './lyngdorf/amplifier.js';
import { realTimers } from './lyngdorf/connection.js';
import { LISTS, ZONES } from './lyngdorf/protocol.js';
import { SCENE_ACTIONS, SCENE_TRIGGER_KEYS } from './scenes.js';
import { WIDGETS, WIDGET_KEY } from './widgets.js';

export const APP_TIMINGS = Object.freeze({
  /** Re-publish the zone a command touched, once the device answered. */
  republishMs: 2_500,
  /** Lists and name read: publish the devices once, not once per line. */
  publishDevicesMs: 1_000,
  /** Full state publication (the heartbeat goes through it). */
  statesMs: 10 * 60_000,
  /** Unchanged values re-sent once this old (Gladys flags 48 h without value). */
  heartbeatMs: 6 * 3_600_000,
  /** Pushes coalesced before a widget nudge; the core keeps 1 nudge per 10 s. */
  widgetDebounceMs: 500,
  widgetMinIntervalMs: 10_000,
  /** Volume pushes (every 100 ms while turning the knob) published at most this often. */
  volumeThrottleMs: 500,
  /** A connection lost for this long fires `connection_changed` (lost). */
  lostMs: 60_000,
});

export function createApp(gladys, options = {}) {
  const log = options.logger ?? sdkLogger;
  const timers = options.timers ?? realTimers;
  const timings = { ...APP_TIMINGS, ...options.timings };
  const ctx = {
    gladys,
    log,
    timers,
    config: normalizeConfig(),
    amp: undefined,
    /** The connection worked once since the configuration was applied. */
    everConnected: false,
    failureLogged: false,
    lostTimer: undefined,
    lostFired: false,
    devicesTimer: undefined,
    statesTimer: undefined,
    pending: new Set(),
    widgetTimer: undefined,
    widgetLastAt: undefined,
    volumeTimers: new Map(),
    /** How long play_source waits for a zone to wake up (tests shorten it). */
    powerOnWaitMs: options.powerOnWaitMs,
  };

  const later = (fn, ms) => {
    const timer = timers.setTimeout(() => {
      ctx.pending.delete(timer);
      fn();
    }, ms);
    ctx.pending.add(timer);
    return timer;
  };

  const createdIds = () => new Set((gladys.devices ?? []).map((device) => device.external_id));

  // --- Publications ----------------------------------------------------------

  async function publishDevices() {
    if (!ctx.amp) {
      await gladys.publishDiscoveredDevices([]);
      return;
    }
    await gladys.publishDiscoveredDevices(buildDevices(gladys, ctx.amp, ctx.config));
  }

  function schedulePublishDevices() {
    timers.clearTimeout(ctx.devicesTimer);
    ctx.devicesTimer = timers.setTimeout(() => {
      ctx.devicesTimer = undefined;
      publishDevices().catch((err) => log.warn(`Device publication failed: ${err.message}`));
    }, timings.publishDevicesMs);
  }

  /** Publishes the changed states of the zones whose device the user added. */
  async function publishStates(zones = ctx.amp?.dialect.zones ?? [], { live = false } = {}) {
    // The periodic path (heartbeat included) stops while the amplifier is
    // unreachable: Gladys then shows that the values are old.
    if (!ctx.amp || (live && !ctx.amp.connected)) {
      return;
    }
    const created = createdIds();
    const states = zones
      .filter((zone) => created.has(idsOf(gladys, zone).device))
      .flatMap((zone) => zoneStates(gladys, ctx.amp, zone));
    if (states.length > 0) {
      await gladys.publishChangedStates(states, { heartbeat: timings.heartbeatMs });
    }
  }

  const publishLater = (zones) =>
    publishStates(zones).catch((err) => log.warn(`State publication failed: ${err.message}`));

  async function publishTransports() {
    if (!ctx.amp) {
      return;
    }
    const created = createdIds();
    const entries = ctx.amp.dialect.zones
      .map((zone) => idsOf(gladys, zone).device)
      .filter((id) => created.has(id))
      .map((external_id) => ({
        external_id,
        transport: ctx.amp.connected ? 'local' : 'unreachable',
      }));
    if (entries.length > 0) {
      await gladys.publishTransports(entries);
    }
  }

  /**
   * Widget nudge, debounced, and never closer than the core's window (it
   * keeps the first nudge of each 10 s and drops the others): a trailing one
   * goes out once the window is over.
   */
  function refreshWidget() {
    if (ctx.widgetTimer) {
      return;
    }
    const wait = Math.max(
      timings.widgetDebounceMs,
      ctx.widgetLastAt === undefined
        ? 0
        : ctx.widgetLastAt + timings.widgetMinIntervalMs - timers.now(),
    );
    ctx.widgetTimer = later(() => {
      ctx.widgetTimer = undefined;
      ctx.widgetLastAt = timers.now();
      gladys.requestWidgetRefresh(WIDGET_KEY);
    }, wait);
  }

  /** Volume pushes, coalesced per zone. */
  function publishVolumeLater(zone) {
    if (ctx.volumeTimers.has(zone)) {
      return;
    }
    ctx.volumeTimers.set(
      zone,
      later(() => {
        ctx.volumeTimers.delete(zone);
        publishLater([zone]);
      }, timings.volumeThrottleMs),
    );
  }

  // --- Amplifier lifecycle -----------------------------------------------------

  function stopAmp() {
    timers.clearTimeout(ctx.devicesTimer);
    timers.clearTimeout(ctx.lostTimer);
    timers.clearInterval(ctx.statesTimer);
    for (const timer of ctx.pending) {
      timers.clearTimeout(timer);
    }
    ctx.pending.clear();
    ctx.widgetTimer = undefined;
    ctx.volumeTimers.clear();
    ctx.devicesTimer = undefined;
    ctx.lostTimer = undefined;
    ctx.statesTimer = undefined;
    if (ctx.amp) {
      ctx.amp.removeAllListeners();
      ctx.amp.stop();
      ctx.amp = undefined;
    }
  }

  function startAmp() {
    stopAmp();
    ctx.everConnected = false;
    ctx.failureLogged = false;
    ctx.lostFired = false;
    if (!ctx.config.host) {
      log.info('No amplifier address configured yet');
      return;
    }
    const amp = new Amplifier({
      host: ctx.config.host,
      port: ctx.config.port,
      model: ctx.config.model,
      maxVolumeDb: ctx.config.max_volume,
      connect: options.connect,
      timers,
      timings: options.ampTimings,
    });
    ctx.amp = amp;
    amp.on('connection', (connected) => onConnection(connected));
    amp.on('failure', (err, wasOpen) => onFailure(err, wasOpen));
    amp.on('state', (zone, key) => {
      if (key === 'volume') {
        // The volume tile of the widget is live: no nudge.
        publishVolumeLater(zone);
        return;
      }
      publishLater([zone]);
      refreshWidget();
    });
    amp.on('lists', (list, zone) => {
      schedulePublishDevices();
      refreshWidget();
      // Names now resolve: the selects can be published.
      publishLater([zone]);
    });
    amp.on('identity', (name) => {
      log.info(`Amplifier identified: ${name}`);
      schedulePublishDevices();
    });
    amp.on('line', (line, event) => {
      log.debug(`< ${line}${event ? '' : ' (ignored)'}`);
    });
    amp.on('sent', (lines) => log.debug(`> ${lines.join(' ')}`));
    ctx.statesTimer = timers.setInterval(
      () =>
        publishStates(undefined, { live: true }).catch((err) =>
          log.warn(`State publication failed: ${err.message}`),
        ),
      timings.statesMs,
    );
    amp.start();
  }

  function onConnection(connected) {
    const where = `${ctx.config.host}:${ctx.config.port}`;
    if (connected) {
      log.info(
        `${ctx.everConnected ? 'Connection restored' : 'Connected'} to the amplifier (${where})`,
      );
      ctx.everConnected = true;
      ctx.failureLogged = false;
      timers.clearTimeout(ctx.lostTimer);
      ctx.lostTimer = undefined;
      if (ctx.lostFired) {
        ctx.lostFired = false;
        fireConnectionChanged('restored');
      }
      gladys.setConnectionStatus(true).catch(() => {});
    } else {
      log.info(`Connection to the amplifier lost (${where})`);
      // That line is the one of this failure: no warning at the next retry.
      ctx.failureLogged = true;
      gladys
        .setConnectionStatus(false, localized(STATUS.unreachable, ctx.config.host, ctx.config.port))
        .catch(() => {});
      timers.clearTimeout(ctx.lostTimer);
      ctx.lostTimer = later(() => {
        ctx.lostTimer = undefined;
        if (ctx.amp && !ctx.amp.connected && !ctx.lostFired) {
          ctx.lostFired = true;
          fireConnectionChanged('lost');
        }
      }, timings.lostMs);
    }
    publishTransports().catch(() => {});
    refreshWidget();
  }

  function onFailure(err, wasOpen) {
    if (wasOpen || ctx.failureLogged) {
      log.debug(`Amplifier connection: ${err.code ?? err.message}`);
      return;
    }
    // One line at the first failure, not one per attempt.
    ctx.failureLogged = true;
    log.warn(
      `Cannot reach the amplifier at ${ctx.config.host}:${ctx.config.port} (${err.code ?? err.message}); retrying`,
    );
    gladys
      .setConnectionStatus(false, localized(STATUS.unreachable, ctx.config.host, ctx.config.port))
      .catch(() => {});
    publishTransports().catch(() => {});
  }

  function fireConnectionChanged(status) {
    gladys
      .publishSceneEvent('connection_changed', { status, model: ctx.amp?.deviceName ?? null })
      .catch((err) => log.warn(`Scene event failed: ${err.message}`));
  }

  async function applyConfig(raw) {
    const previous = ctx.config;
    ctx.config = normalizeConfig(raw);
    const same = ['host', 'port', 'model', 'max_volume'].every(
      (key) => previous[key] === ctx.config[key],
    );
    // A Gladys reconnection (or a new language) keeps the amplifier link.
    if (!(same && ctx.amp)) {
      startAmp();
    }
    if (!ctx.amp) {
      await gladys.setConnectionStatus(false, localized(STATUS.noHost));
    }
    await publishDevices();
  }

  // --- Commands --------------------------------------------------------------

  /** The amplifier, or a red message. */
  function requireAmp() {
    if (!ctx.amp) {
      throw new ActionFailure(localized(ERRORS.no_host));
    }
    return ctx.amp;
  }

  /** The zone of a device chosen in a scene or a widget. */
  function requireZone(deviceExternalId) {
    const zone = zoneOf(gladys, deviceExternalId);
    const amp = requireAmp();
    if (!zone || !amp.hasZone(zone)) {
      throw new ActionFailure(localized(ERRORS.unknown_device));
    }
    return zone;
  }

  /** After a command: republish the zone once the device answered, even unchanged. */
  function confirmLater(zone, key) {
    later(() => {
      gladys.forgetPublishedStates(idsOf(gladys, zone).feature(key));
      publishLater([zone]);
    }, timings.republishMs);
  }

  async function setValue(device, feature, value) {
    const target = featureOf(gladys, feature.external_id);
    if (!ctx.amp) {
      throw new Error(t(ERRORS.no_host, ctx.config.language));
    }
    const amp = ctx.amp;
    if (!target || !amp.hasZone(target.zone)) {
      throw new Error(`Unknown feature ${feature.external_id}`);
    }
    const { zone, key } = target;
    try {
      switch (key) {
        case FEATURES.POWER:
          amp.setPower(zone, Number(value) === 1);
          break;
        case FEATURES.VOLUME:
          amp.setVolume(zone, Number(value));
          break;
        case FEATURES.MUTE:
          amp.setMute(zone, Number(value) === 1);
          break;
        case FEATURES.SOURCE:
        case FEATURES.VOICING:
        case FEATURES.ROOM_PERFECT:
        case FEATURES.AUDIO_MODE: {
          const index = indexOfOption(amp, key, zone, String(value));
          if (index === undefined) {
            throw new AmpError('unknown_option');
          }
          amp.select(key, zone, index);
          break;
        }
        default:
          throw new AmpError('invalid');
      }
    } catch (err) {
      confirmLater(zone, key);
      if (err instanceof AmpError) {
        throw new Error(t(ERRORS[err.code] ?? ERRORS.invalid, ctx.config.language), {
          cause: err,
        });
      }
      throw err;
    }
    log.info(`Command: ${key} of ${zone} = ${value}`);
    confirmLater(zone, key);
  }

  async function checkConnection() {
    const amp = requireAmp();
    const ready = await amp.waitFor(ZONES.MAIN, (state) => typeof state.power === 'boolean', 8_000);
    if (!amp.connected || !ready) {
      throw new ActionFailure(localized(STATUS.unreachable, ctx.config.host, ctx.config.port));
    }
    return localized(
      CHECK.ok,
      amp.deviceName ?? 'Lyngdorf',
      ctx.config.host,
      amp.listOf(LISTS.SOURCE, ZONES.MAIN).length,
      amp.zones.main.power,
    );
  }

  // --- Registration ----------------------------------------------------------

  const api = {
    ctx,
    get amp() {
      return ctx.amp;
    },
    get config() {
      return ctx.config;
    },
    requireAmp,
    requireZone,
    confirmLater,
    publishStates,
    refreshWidget,
    stop: () => stopAmp(),
  };

  gladys.onScanRequest(() => publishDevices());
  gladys.onSetValue((device, feature, value) => setValue(device, feature, value));
  gladys.onDeviceCreated(async (device) => {
    gladys.forgetPublishedStates(device.external_id);
    const zone = zoneOf(gladys, device.external_id);
    if (zone) {
      await publishStates([zone]);
    }
    await publishTransports();
    refreshWidget();
  });
  gladys.onDeviceUpdated(async () => refreshWidget());
  gladys.onDeviceDeleted(async () => refreshWidget());
  gladys.onConfigUpdated((config) => applyConfig(config));
  gladys.onAction('check_connection', () =>
    checkConnection().catch((err) => Promise.reject(failureOf(err))),
  );

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(api, fields));
  }
  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(key, (request) => widget.get(api, request));
    gladys.onWidgetAction(key, (actionKey, params, context) =>
      widget.action(api, actionKey, params, context),
    );
  }

  gladys.on('connected', async () => {
    try {
      await applyConfig(await gladys.getConfig());
      await publishTransports();
    } catch (err) {
      log.error(`Initialization failed: ${err.message}`);
    }
  });

  return api;
}

export { SCENE_TRIGGER_KEYS };
