// -----------------------------------------------------------------------------
// The cases a real amplifier and a real network bring: pushes in the middle
// of a list, mute read as on in standby, UTF-8 names split across chunks,
// a port that accepts and stays silent or closes at once, widget nudges.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../src/app.js';
import { Amplifier } from '../src/lyngdorf/amplifier.js';
import { LyngdorfConnection } from '../src/lyngdorf/connection.js';
import { FAST, createWorld, recordingLogger, until } from './helpers/world.js';

/** An Amplifier fed by hand: lines in, lines out recorded. */
function handAmp(model = 'mp') {
  const amp = new Amplifier({ host: 'x', port: 84, model, maxVolumeDb: -10 });
  const sent = [];
  amp.connection.send = (lines) => {
    sent.push(...lines);
    return true;
  };
  amp.connection.open = true;
  return { amp, sent };
}

test('MP: a push of the current source in the middle of the list is not an entry', () => {
  const { amp, sent } = handAmp();
  try {
    for (const line of [
      '!SRCCOUNT(4)',
      '!SRC(0)"A"',
      '!SRC(1)"B"',
      '!SRC(1)"B"',
      '!SRC(2)"C"',
      '!SRC(3)"D"',
    ]) {
      amp.receive(line);
    }
    assert.deepEqual(
      amp.listOf('source').map((item) => item.name),
      ['A', 'B', 'C', 'D'],
    );
    assert.equal(amp.zones.main.source, 1);
    // The current entry is read again after an MP list.
    assert.ok(sent.includes('!SRC?'));
  } finally {
    amp.stop();
  }
});

test('MP: mute read as on in standby is not published, and read again at power on', async () => {
  const world = await createWorld({ model: 'mp', powered: false });
  try {
    const { gladys, fake } = world;
    await until(() => world.state('power') === 0, 'standby');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(world.state('mute'), undefined, 'the fake answers !MUTEON in standby');
    const content = (
      await gladys.fake.widgetGet('amplifier', {
        settings: { device: world.device().external_id },
        language: 'en',
      })
    ).data;
    const widget = content.content ?? content;
    // Standby: no "Muted" row, only the power button.
    assert.ok(
      !widget.components.some(
        (c) => c.type === 'status' && c.items.some((i) => i.value === 'Muted'),
      ),
    );
    assert.deepEqual(
      widget.components.filter((c) => c.type === 'button').map((c) => c.action.key),
      ['power_on'],
    );
    fake.setPower(true);
    await until(() => world.state('mute') === 0, 'the real mute after power on');
  } finally {
    await world.close();
  }
});

test('MP: a Zone B source is refused from full standby, accepted when the main zone is on', async () => {
  const world = await createWorld({ model: 'mp', powered: false });
  try {
    const { gladys } = world;
    await until(() => world.state('power', 'zone2') === 0, 'Zone B standby');
    let ack = await gladys.fake.setValue(
      world.device('zone2'),
      world.feature('source', 'zone2'),
      'Spotify',
    );
    assert.equal(ack.success, false);
    world.fake.setPower(true);
    await until(() => world.state('power') === 1, 'main on');
    ack = await gladys.fake.setValue(
      world.device('zone2'),
      world.feature('source', 'zone2'),
      'Spotify',
    );
    assert.equal(ack.success, true);
  } finally {
    await world.close();
  }
});

test('UTF-8 names, even split across two TCP chunks', () => {
  const connection = new LyngdorfConnection({ host: 'x', port: 84 });
  const lines = [];
  connection.on('line', (line) => lines.push(line));
  const bytes = Buffer.from('!ZSRC(3)"Køkken radio"\r', 'utf8');
  const cut = bytes.indexOf(0xc3) + 1; // inside "ø"
  connection.receive(bytes.subarray(0, cut));
  connection.receive(bytes.subarray(cut));
  assert.deepEqual(lines, ['!ZSRC(3)"Køkken radio"']);
});

test('the liveness check renews the subscription (TDAI-2170 behind a bridge)', async () => {
  const world = await createWorld({ model: 'tdai2170', powered: true });
  try {
    const count = () => world.fake.received.filter((line) => line === '!SUBSCRIBE').length;
    const before = count();
    await until(() => count() > before + 1, 'the renewed subscription');
  } finally {
    await world.close();
  }
});

test('a port that accepts and stays silent: not connected, one warning, nothing lost', async () => {
  const sockets = new Set();
  const server = net.createServer((socket) => sockets.add(socket));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const logger = recordingLogger();
  const gladys = createFakeGladys({
    config: { host: '127.0.0.1', port: server.address().port, model: 'mp' },
  });
  const app = createApp(gladys, { logger, timings: FAST.app, ampTimings: FAST.amp });
  try {
    await gladys.connect();
    await until(
      () => gladys.fake.connectionStatus?.connected === false,
      'the failure status',
      3_000,
    );
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(app.amp.connected, false);
    assert.equal(logger.lines.warn.length, 1);
    assert.deepEqual(
      logger.lines.info.filter((l) => l.startsWith('Connected')),
      [],
    );
  } finally {
    app.stop();
    await gladys.disconnect();
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('the backoff grows against a port that accepts and closes at once', async () => {
  let connections = 0;
  const server = net.createServer((socket) => {
    connections += 1;
    socket.destroy();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const connection = new LyngdorfConnection({
    host: '127.0.0.1',
    port: server.address().port,
    timings: { backoffBaseMs: 20, backoffMaxMs: 320, connectTimeoutMs: 200 },
  });
  try {
    connection.start();
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    // 20, 40, 80, 160, 320, 320...: about 6 in a second, not 50.
    assert.ok(connections <= 9, `${connections} connections in a second`);
  } finally {
    connection.stop();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('widget nudges: none for the volume, coalesced, one window at a time', async () => {
  const world = await createWorld({
    model: 'mp',
    powered: true,
    appTimings: { widgetDebounceMs: 30, widgetMinIntervalMs: 300 },
  });
  try {
    const { gladys, fake } = world;
    await new Promise((resolve) => setTimeout(resolve, 400));
    const nudges = () => gladys.fake.widgetRefreshes.length;
    const start = nudges();
    for (let i = 0; i < 10; i += 1) {
      fake.setVolume(-300 - i);
    }
    await until(() => world.state('volume') === -30.9, 'the last volume');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(nudges(), start, 'no nudge for the volume');
    // A burst of changes: one nudge now, one trailing after the window.
    fake.push('!RPVOI(0)"Neutral"');
    fake.push('!AUDMODE(0)"None"');
    await until(() => nudges() === start + 1, 'one nudge');
    fake.push('!RPVOI(1)"Music"');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(nudges(), start + 1, 'held until the window is over');
    await until(() => nudges() === start + 2, 'the trailing nudge');
  } finally {
    await world.close();
  }
});

test('the periodic publication pauses while the amplifier is unreachable', async () => {
  const world = await createWorld({
    model: 'tdai',
    powered: true,
    appTimings: { statesMs: 50, heartbeatMs: 1 },
  });
  try {
    const { gladys, fake } = world;
    await until(() => world.state('volume') === -30, 'the volume');
    await fake.close();
    await until(() => !world.app.amp.connected, 'the lost link');
    const count = gladys.fake.states.length;
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(gladys.fake.states.length, count);
  } finally {
    world.app.stop();
    await world.gladys.disconnect();
  }
});
