// Scene actions: success in green (resolved outputs), failure in red
// (ack.success false, the message in the four languages).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, until } from './helpers/world.js';

test('play_source: wakes the zone, selects the source by name, sets the volume', async () => {
  const world = await createWorld({ model: 'mp', powered: false, config: { max_volume: -15 } });
  try {
    const { gladys, fake } = world;
    await until(() => world.state('power') === 0, 'the standby state');
    // Even a source that does not wake the device by itself: Zone B.
    const ack = await gladys.fake.sceneAction('play_source', {
      device: world.device('zone2').external_id,
      source: 'turntable',
      volume: 0,
    });
    assert.equal(ack.success, true, JSON.stringify(ack.error));
    assert.deepEqual(ack.data.outputs, { source: 'Turntable', volume: -15 });
    assert.equal(fake.state.zpower, true);
    await until(() => fake.state.zsrc === 2 && fake.state.zvolume === -150, 'source and volume');
    // The order: power, then the source, then the volume.
    const lines = fake.received;
    assert.ok(lines.indexOf('!POWERONZONE2') < lines.indexOf('!ZSRC(2)'));
    assert.ok(lines.indexOf('!ZSRC(2)') < lines.indexOf('!ZVOL(-150)'));
  } finally {
    await world.close();
  }
});

test('play_source: an unknown source fails in red, with the list', async () => {
  const world = await createWorld({ model: 'tdai', powered: true });
  try {
    const ack = await world.gladys.fake.sceneAction('play_source', {
      device: world.device().external_id,
      source: 'Radio',
    });
    assert.equal(ack.success, false);
    assert.match(ack.error.fr, /Pas de source « Radio ».*Coax 1, Optical 4/);
    assert.ok(ack.error.de && ack.error.es && ack.error.en);
  } finally {
    await world.close();
  }
});

test('play_source: a zone that does not turn on fails in red', async () => {
  const world = await createWorld({ model: 'tdai', powered: false });
  try {
    world.fake.ignoreOn = true;
    const ack = await world.gladys.fake.sceneAction('play_source', {
      device: world.device().external_id,
      source: 'Spotify',
    });
    assert.equal(ack.success, false);
    assert.equal(ack.error.en, 'The amplifier did not turn on in time.');
    assert.ok(!world.fake.received.includes('!SRC(12)'));
  } finally {
    await world.close();
  }
});

test('play_source: a device of another integration fails in red', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    const ack = await world.gladys.fake.sceneAction('play_source', {
      device: 'ext:other:thing',
      source: 'Spotify',
    });
    assert.equal(ack.success, false);
    assert.match(ack.error.en, /Lyngdorf device/);
  } finally {
    await world.close();
  }
});

test('change_volume: a step from the current volume, bounded by the cap', async () => {
  const world = await createWorld({ model: 'mp', powered: true, config: { max_volume: -30 } });
  try {
    const { gladys, fake } = world;
    await until(() => world.state('volume') === -35, 'the volume');
    let ack = await gladys.fake.sceneAction('change_volume', {
      device: world.device().external_id,
      step: -6,
    });
    assert.equal(ack.success, true);
    assert.deepEqual(ack.data.outputs, { volume: -41 });
    await until(() => world.state('volume') === -41, 'the lowered volume');
    ack = await gladys.fake.sceneAction('change_volume', {
      device: world.device().external_id,
      step: 20,
    });
    assert.deepEqual(ack.data.outputs, { volume: -30 });
    await until(() => fake.state.volume === -300, 'the capped volume');

    // In standby: refused, in red.
    fake.setPower(false);
    await until(() => world.state('power') === 0, 'standby');
    ack = await gladys.fake.sceneAction('change_volume', {
      device: world.device().external_id,
      step: 3,
    });
    assert.equal(ack.success, false);
    assert.equal(ack.error.fr, "L'amplificateur est en veille : allumez-le d'abord.");
  } finally {
    await world.close();
  }
});
