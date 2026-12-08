// -----------------------------------------------------------------------------
// The integration end to end: the SDK's fake Gladys on one side, a fake
// Lyngdorf on the loopback interface on the other (test/fixtures), the real
// TCP code in between.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import net from 'node:net';
import { createApp } from '../src/app.js';
import { FAST, createWorld, recordingLogger, until } from './helpers/world.js';

test('MP: the main zone and Zone B, their lists and states', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    const [main, zone2] = [world.device('main'), world.device('zone2')];
    assert.equal(main.name, 'Lyngdorf MP-60');
    assert.equal(zone2.name, 'Lyngdorf MP-60 Zone B');
    assert.deepEqual(
      world.feature('source').supported_options.map((o) => o.value),
      ['Blu-ray (UHD)', 'Apple TV', 'Spotify', 'Turntable', 'TV Sound'],
    );
    assert.deepEqual(
      world.feature('source', 'zone2').supported_options.map((o) => o.value),
      ['Follow Main', 'Spotify', 'Turntable', 'Køkken radio'],
    );
    // Volume bounded by the cap of the configuration (-10 dB by default).
    assert.equal(world.feature('volume').min, -80);
    assert.equal(world.feature('volume').max, -10);
    await until(() => world.state('format') !== undefined, 'the audio format');
    assert.equal(world.state('power'), 1);
    assert.equal(world.state('volume'), -35);
    assert.equal(world.state('mute'), 0);
    assert.equal(world.state('source'), 'Blu-ray (UHD)');
    assert.equal(world.state('voicing'), 'Music');
    assert.equal(world.state('roomperfect'), 'Global');
    assert.equal(world.state('audiomode'), 'Stereo');
    assert.equal(world.state('format'), 'Dolby TrueHD 7.1');
    assert.equal(world.state('volume', 'zone2'), -40);
    assert.equal(world.state('source', 'zone2'), 'Follow Main');
    // The badge of the created devices.
    assert.ok(world.gladys.fake.transports.some((t) => t.transport === 'local'));
    assert.equal(world.gladys.fake.connectionStatus.connected, true);
  } finally {
    await world.close();
  }
});

test('TDAI-3400 and TDAI-2170: one device, their own lists', async () => {
  const tdai = await createWorld({ model: 'tdai', powered: true });
  try {
    assert.equal(tdai.gladys.fake.discoveredDevices.length, 1);
    assert.deepEqual(
      tdai.feature('source').supported_options.map((o) => o.value),
      ['Coax 1', 'Optical 4', 'HDMI (ARC)', 'Spotify', 'Roon Ready'],
    );
    await until(() => tdai.state('source') === 'HDMI (ARC)', 'the TDAI source');
    assert.equal(tdai.state('roomperfect'), 'Global');
    assert.equal(tdai.feature('audiomode'), undefined);
  } finally {
    await tdai.close();
  }

  const t2170 = await createWorld({ model: 'tdai2170', powered: true });
  try {
    await until(
      () =>
        t2170.gladys.fake.discoveredDevices[0].features.find((f) =>
          f.external_id.endsWith(':voicing'),
        ).supported_options,
      'the TDAI-2170 voicings',
    );
    assert.deepEqual(
      t2170.feature('source').supported_options.map((o) => o.value),
      ['Coax Digital 1', 'Optical Digital 3', 'HDMI Input 1', 'HDMI ARC', 'Analog 1'],
    );
    assert.deepEqual(
      t2170.feature('voicing').supported_options.map((o) => o.value),
      ['Neutral', 'Music 1', 'Relaxed'],
    );
    await until(() => t2170.state('source') === 'HDMI Input 1', 'the TDAI-2170 source');
    assert.equal(t2170.state('roomperfect'), 'Focus 1');
    assert.equal(t2170.feature('format'), undefined);
    // A volume change pushed with the "!" mark of the subscription.
    t2170.fake.setVolume(-255);
    await until(() => t2170.state('volume') === -25.5, 'the pushed volume');
    // RoomPerfect Global: `!RPGLOB`.
    const ack = await t2170.gladys.fake.setValue(
      t2170.device(),
      t2170.feature('roomperfect'),
      'Global',
    );
    assert.equal(ack.success, true);
    await until(() => t2170.state('roomperfect') === 'Global', 'RoomPerfect Global');
    assert.ok(t2170.fake.received.includes('!RPGLOB'));
  } finally {
    await t2170.close();
  }
});

test('commands: volume bounded by the cap, mute, source and voicing by name', async () => {
  const world = await createWorld({ model: 'mp', powered: true, config: { max_volume: -20 } });
  try {
    const { gladys, fake } = world;
    let ack = await gladys.fake.setValue(world.device(), world.feature('volume'), 0);
    assert.equal(ack.success, true);
    await until(() => world.state('volume') === -20, 'the capped volume');
    assert.equal(fake.state.volume, -200);
    assert.ok(fake.received.includes('!VOL(-200)'));

    ack = await gladys.fake.setValue(world.device(), world.feature('volume'), -42.25);
    await until(() => fake.state.volume === -423 || fake.state.volume === -422, 'a tenth of a dB');

    ack = await gladys.fake.setValue(world.device(), world.feature('mute'), 1);
    await until(() => world.state('mute') === 1, 'mute on');

    ack = await gladys.fake.setValue(world.device(), world.feature('source'), 'Spotify');
    assert.equal(ack.success, true);
    await until(() => world.state('source') === 'Spotify', 'the source');
    assert.equal(fake.state.src, 2);

    ack = await gladys.fake.setValue(world.device(), world.feature('voicing'), 'Action+Movie');
    await until(() => world.state('voicing') === 'Action+Movie', 'the voicing');

    ack = await gladys.fake.setValue(world.device(), world.feature('source'), 'Nope');
    assert.equal(ack.success, false);

    // Zone B.
    ack = await gladys.fake.setValue(world.device('zone2'), world.feature('volume', 'zone2'), -30);
    await until(() => world.state('volume', 'zone2') === -30, 'the Zone B volume');
    ack = await gladys.fake.setValue(world.device('zone2'), world.feature('power', 'zone2'), 0);
    await until(() => world.state('power', 'zone2') === 0, 'Zone B off');
    assert.ok(fake.received.includes('!POWEROFFZONE2'));
  } finally {
    await world.close();
  }
});

test('standby: writes refused (the device would discard them), a source wakes an MP up', async () => {
  const world = await createWorld({ model: 'mp', powered: false });
  try {
    const { gladys, fake } = world;
    await until(() => world.state('power') === 0, 'the standby state');
    const ack = await gladys.fake.setValue(world.device(), world.feature('volume'), -30);
    assert.equal(ack.success, false);
    assert.match(ack.error, /standby/);
    assert.ok(!fake.received.some((line) => line.startsWith('!VOL(')));

    // "!SRC(n) powers the main zone on" (P200, measured).
    const source = await gladys.fake.setValue(world.device(), world.feature('source'), 'apple tv');
    assert.equal(source.success, true);
    await until(() => world.state('power') === 1, 'the zone woken by the source');
    await until(() => world.state('source') === 'Apple TV', 'the source');

    // Power off, then on through the feature.
    await gladys.fake.setValue(world.device(), world.feature('power'), 0);
    await until(() => world.state('power') === 0, 'off');
    await gladys.fake.setValue(world.device(), world.feature('power'), 1);
    await until(() => world.state('power') === 1, 'on');
    assert.ok(fake.received.includes('!POWERONMAIN'));
  } finally {
    await world.close();
  }
});

test('TDAI: ON is sent twice (deep sleep may miss the first characters)', async () => {
  const world = await createWorld({ model: 'tdai', powered: false });
  try {
    await world.gladys.fake.setValue(world.device(), world.feature('power'), 1);
    await until(() => world.state('power') === 1, 'on');
    await until(() => world.fake.received.filter((line) => line === '!ON').length === 2, 'two ON');
  } finally {
    await world.close();
  }
});

test('a change made with the remote is published, unknown lines are ignored', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    await until(() => world.state('volume') === -35, 'the first volume');
    world.fake.push('!SOMETHINGNEW(42)');
    world.fake.push('garbage');
    world.fake.setVolume(-123);
    await until(() => world.state('volume') === -12.3, 'the pushed volume');
    // A push of the current source while no list is read.
    world.fake.push('!SRC(3)"Turntable"');
    await until(() => world.state('source') === 'Turntable', 'the pushed source');
  } finally {
    await world.close();
  }
});

test('connection lost and restored: reconnection, badge, scene events, one log line each', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    const { gladys, fake, logger } = world;
    await until(() => world.state('volume') === -35, 'the first volume');
    // The device goes away: a silent device (no answer) closes the link.
    fake.silent = true;
    await until(
      () => gladys.fake.transports.some((t) => t.transport === 'unreachable'),
      'the unreachable badge',
    );
    assert.equal(gladys.fake.connectionStatus.connected, false);
    await until(
      () =>
        gladys.fake.sceneEvents.some(
          (e) => e.key === 'connection_changed' && e.data.status === 'lost',
        ),
      'the lost event',
    );
    fake.silent = false;
    fake.state.volume = -222;
    await until(
      () => world.state('volume') === -22.2,
      'the volume read after the reconnection',
      5_000,
    );
    await until(
      () => gladys.fake.sceneEvents.some((e) => e.data.status === 'restored'),
      'the restored event',
    );
    assert.equal(gladys.fake.sceneEvents.filter((e) => e.data.status === 'lost').length, 1);
    assert.equal(gladys.fake.sceneEvents[0].data.model, 'MP-60');
    assert.equal(
      logger.lines.info.filter((l) => l.startsWith('Connection to the amplifier lost')).length >= 1,
      true,
    );
    assert.ok(logger.lines.info.some((l) => l.startsWith('Connection restored')));
  } finally {
    await world.close();
  }
});

test('an amplifier that never answers: one warning, a status in four languages, retries', async () => {
  // A port with nothing behind it.
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));

  const logger = recordingLogger();
  const gladys = createFakeGladys({ config: { host: '127.0.0.1', port, model: 'tdai' } });
  const app = createApp(gladys, { logger, timings: FAST.app, ampTimings: FAST.amp });
  try {
    await gladys.connect();
    await until(() => gladys.fake.connectionStatus?.connected === false, 'the failure status');
    const status = gladys.fake.connectionStatus;
    assert.deepEqual(Object.keys(status.message).sort(), ['de', 'en', 'es', 'fr']);
    assert.match(status.message.fr, /Pas de réponse/);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(logger.lines.warn.length, 1, 'one line at the first failure, not one per attempt');
    // The devices are published anyway, with the model family as name.
    assert.equal(gladys.fake.discoveredDevices[0].name, 'Lyngdorf TDAI');
    const ack = await gladys.fake.action('check_connection', {});
    assert.equal(ack.success, false);
    assert.match(ack.error.fr, /Pas de réponse/);
  } finally {
    app.stop();
    await gladys.disconnect();
  }
});

test('no address configured: a status, no device, no connection attempt', async () => {
  const gladys = createFakeGladys({ config: {} });
  const app = createApp(gladys, {
    logger: recordingLogger(),
    timings: FAST.app,
    ampTimings: FAST.amp,
  });
  try {
    await gladys.connect();
    assert.equal(gladys.fake.connectionStatus.connected, false);
    assert.match(gladys.fake.connectionStatus.message.en, /IP address/);
    assert.deepEqual(gladys.fake.discoveredDevices, []);
    const ack = await gladys.fake.action('check_connection', {});
    assert.equal(ack.success, false);
    assert.equal(ack.error.de, 'Gib die IP-Adresse des Verstärkers in der Konfiguration ein.');
  } finally {
    app.stop();
    await gladys.disconnect();
  }
});

test('Test the connection: model, sources and power in green', async () => {
  const world = await createWorld({ model: 'tdai', powered: false });
  try {
    const ack = await world.gladys.fake.action('check_connection', {});
    assert.equal(ack.success, true);
    assert.equal(ack.data.message.fr, 'Connecté à TDAI-3400 (127.0.0.1) : 5 source(s), en veille.');
  } finally {
    await world.close();
  }
});

test('a device added later gets every state at once, and the widget a refresh', async () => {
  const world = await createWorld({ model: 'mp', powered: true, create: false });
  try {
    const { gladys } = world;
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Nothing published for a device not added to Gladys.
    assert.equal(gladys.fake.states.length, 0);
    await gladys.fake.deviceCreated(world.device('zone2'));
    assert.equal(world.state('volume', 'zone2'), -40);
    assert.equal(world.state('power', 'zone2'), 1);
    assert.equal(world.state('volume'), undefined);
    await until(() => gladys.fake.widgetRefreshes.includes('amplifier'), 'the widget refresh');
  } finally {
    await world.close();
  }
});

test('a new configuration reconnects to the new address, a reconnection to Gladys does not', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    const { gladys, fake } = world;
    const sessions = () => fake.received.filter((line) => line === '!DEVICE?').length;
    assert.equal(sessions(), 1);
    // Language only: same link.
    await gladys.fake.configUpdated({ ...gladys.fake.config, language: 'de' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(sessions(), 1);
    assert.equal(gladys.fake.discoveredDevices[0].features[0].name, 'Ein/Aus');
    // A new cap: a new link, a new slider maximum.
    await gladys.fake.configUpdated({ ...gladys.fake.config, max_volume: -15 });
    await until(() => sessions() === 2, 'the new session');
    await until(
      () =>
        world.gladys.fake.discoveredDevices[0].features.find((f) =>
          f.external_id.endsWith(':volume'),
        ).max === -15,
      'the new maximum',
    );
  } finally {
    await world.close();
  }
});

test('quiet logs: a normal cycle writes nothing at info level', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    await until(() => world.state('format') !== undefined, 'the states');
    const before = world.logger.lines.info.length;
    world.fake.setVolume(-301);
    world.fake.push('!RPVOI(0)"Neutral"');
    await until(() => world.state('voicing') === 'Neutral', 'the pushed voicing');
    await new Promise((resolve) => setTimeout(resolve, 250)); // liveness queries
    assert.equal(world.logger.lines.info.length, before);
    assert.deepEqual(world.logger.lines.warn, []);
    assert.deepEqual(world.logger.lines.error, []);
  } finally {
    await world.close();
  }
});

test('safety nets: states re-read by the container (no Gladys polling), heartbeat', async () => {
  const world = await createWorld({
    model: 'tdai',
    powered: true,
    appTimings: { statesMs: 80, heartbeatMs: 40 },
    ampTimings: { refreshMs: 60 },
  });
  try {
    const { gladys, fake } = world;
    // No poll_frequency: Gladys never polls, the container reads itself.
    assert.equal(world.device().poll_frequency, undefined);
    assert.equal(world.device().should_poll, false);
    await until(() => world.state('volume') === -30, 'the volume');
    // A change the device did not push (feedback lost): found by the re-read.
    fake.state.volume = -275;
    await until(() => world.state('volume') === -27.5, 'the re-read volume');
    // An unchanged value is sent again once older than the heartbeat.
    const powerId = world.feature('power').external_id;
    const count = () =>
      gladys.fake.states.filter((s) => s.device_feature_external_id === powerId).length;
    const before = count();
    await until(() => count() > before, 'the heartbeat');
  } finally {
    await world.close();
  }
});

test('unexpected answers are ignored, the session goes on', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    await until(() => world.state('volume') === -35, 'the volume');
    world.fake.garbage = [
      '!SRC(abc)"x"',
      `!VOL(${'9'.repeat(900)})`,
      '!VOL()',
      '!POWER(x)',
      '#ECHO',
    ];
    world.fake.push('!ZSRCCOUNT(-1)');
    await world.gladys.fake.setValue(world.device(), world.feature('volume'), -20);
    await until(() => world.state('volume') === -20, 'the volume after the garbage');
    assert.equal(world.state('power'), 1);
    assert.equal(world.state('source'), 'Blu-ray (UHD)');
  } finally {
    await world.close();
  }
});
