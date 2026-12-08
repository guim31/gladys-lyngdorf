// -----------------------------------------------------------------------------
// A test world: a fake Lyngdorf on the loopback interface, the SDK's fake
// Gladys, and the integration between them, with short timings.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../../src/app.js';
import { startFakeLyngdorf } from '../fixtures/fakeLyngdorf.js';

export const FAST = Object.freeze({
  app: { republishMs: 60, publishDevicesMs: 20, statesMs: 60_000, lostMs: 150 },
  amp: {
    confirmMs: 20,
    listMs: 300,
    listsAfterPowerOnMs: 30,
    repeatMs: 5,
    connection: {
      connectTimeoutMs: 300,
      livenessMs: 80,
      staleMs: 250,
      backoffBaseMs: 20,
      backoffMaxMs: 80,
    },
  },
});

/** Waits until `check()` is truthy (polling), or fails with `what`. */
export async function until(check, what = 'condition', timeoutMs = 3_000) {
  const start = Date.now();
  for (;;) {
    const value = await check();
    if (value) {
      return value;
    }
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** A logger that records what it is given, by level. */
export function recordingLogger() {
  const lines = { debug: [], info: [], warn: [], error: [] };
  const logger = Object.fromEntries(
    Object.keys(lines).map((level) => [level, (...args) => lines[level].push(args.join(' '))]),
  );
  logger.lines = lines;
  return logger;
}

/**
 * @param {object} options
 * @param {string} [options.model] `mp` | `tdai` | `tdai2170`
 * @param {object} [options.config] configuration overrides
 * @param {boolean} [options.create] the user adds every discovered device
 * @param {boolean} [options.powered] the amplifier starts on
 */
export async function createWorld({
  model = 'mp',
  config = {},
  create = true,
  powered = false,
  appTimings = {},
  ampTimings = {},
} = {}) {
  const fake = await startFakeLyngdorf({ model });
  fake.state.power = powered;
  if (model === 'mp') {
    fake.state.zpower = powered;
  }
  const logger = recordingLogger();
  const gladys = createFakeGladys({
    config: { host: '127.0.0.1', port: fake.port, model, language: 'en', ...config },
  });
  const app = createApp(gladys, {
    logger,
    timings: { ...FAST.app, ...appTimings },
    ampTimings: { ...FAST.amp, ...ampTimings },
    powerOnWaitMs: 300,
  });
  await gladys.connect();
  const expected = model === 'mp' ? 2 : 1;
  // The devices are published once the lists are read.
  await until(
    () =>
      gladys.fake.discoveredDevices.length === expected &&
      gladys.fake.discoveredDevices[0].features.some((f) => f.supported_options?.length > 0),
    'the discovered devices with their lists',
  );
  if (create) {
    for (const device of gladys.fake.discoveredDevices) {
      await gladys.fake.deviceCreated(device);
    }
  }
  const world = {
    fake,
    gladys,
    app,
    logger,
    device: (zone = 'main') =>
      gladys.fake.discoveredDevices.find((d) => d.external_id.endsWith(`:amplifier:${zone}`)),
    feature: (key, zone = 'main') =>
      world.device(zone).features.find((f) => f.external_id.endsWith(`:${key}`)),
    state: (key, zone = 'main') => gladys.fake.lastState(world.feature(key, zone).external_id),
    async close() {
      app.stop();
      await gladys.disconnect();
      await fake.close();
    },
  };
  return world;
}
