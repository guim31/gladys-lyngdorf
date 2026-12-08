// The dashboard widget: content within the core vocabulary and budget, the
// feature it binds exists, every block can be hidden, the buttons act.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createWorld, until } from './helpers/world.js';

const get = async (world, settings, language = 'fr') => {
  const ack = await world.gladys.fake.widgetGet('amplifier', {
    settings,
    language,
    units: 'metric',
  });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  return ack.data.content ?? ack.data;
};

test('content: the live volume, power, source, voicing, four buttons, in budget', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    await until(() => world.state('voicing') !== undefined, 'the states');
    const settings = { device: world.device().external_id };
    const content = await get(world, settings);
    assert.deepEqual(validateWidgetContent(content), []);
    const types = content.components.map((c) => c.type);
    assert.deepEqual(types, ['text', 'value', 'status', 'button', 'button', 'button', 'button']);
    // The bound feature exists on the published device.
    const ids = world.device().features.map((f) => f.external_id);
    assert.ok(ids.includes(content.components[1].device_feature));
    const status = content.components[2].items;
    assert.deepEqual(
      status.map((i) => [i.label, i.value]),
      [
        ['Marche', 'Allumé'],
        ['Source', 'Blu-ray (UHD)'],
        ['Voicing', 'Music'],
        ['RoomPerfect', 'Global'],
      ],
    );
    assert.deepEqual(
      content.components.slice(3).map((c) => c.action.key),
      ['power_off', 'volume_down', 'volume_up', 'mute'],
    );
    // The name given in Gladys.
    await world.gladys.fake.deviceUpdated({ ...world.device(), name: 'Salon' });
    assert.equal((await get(world, settings)).components[0].text, 'Salon');
  } finally {
    await world.close();
  }
});

test('content: every block can be hidden; Zone B has no voicing', async () => {
  const world = await createWorld({ model: 'mp', powered: true });
  try {
    const all = {
      device: world.device('zone2').external_id,
      hidden: ['details', 'power_button', 'volume_buttons', 'mute_button'],
    };
    const content = await get(world, all, 'en');
    assert.deepEqual(validateWidgetContent(content), []);
    assert.deepEqual(
      content.components.map((c) => c.type),
      ['text', 'value'],
    );
    const zone2 = await get(world, { device: world.device('zone2').external_id }, 'de');
    assert.deepEqual(
      zone2.components[2].items.map((i) => i.label),
      ['Ein/Aus', 'Quelle'],
    );
    // No device chosen (or another integration's): an empty state, valid.
    const empty = await get(world, {});
    assert.deepEqual(validateWidgetContent(empty), []);
  } finally {
    await world.close();
  }
});

test('buttons: volume step, mute, power; failures in red', async () => {
  const world = await createWorld({ model: 'tdai', powered: true });
  try {
    const { gladys, fake } = world;
    await until(() => world.state('volume') === -30, 'the volume');
    const settings = { device: world.device().external_id, volume_step: '5' };
    let ack = await gladys.fake.widgetAction('amplifier', 'volume_up', {}, { settings });
    assert.equal(ack.success, true);
    assert.equal(ack.data.message?.fr ?? ack.data.fr, 'Volume -25 dB');
    await until(() => fake.state.volume === -250, 'the raised volume');
    ack = await gladys.fake.widgetAction('amplifier', 'mute', {}, { settings });
    assert.equal(ack.success, true);
    await until(() => fake.state.mute === true, 'muted');
    ack = await gladys.fake.widgetAction('amplifier', 'power_off', {}, { settings });
    await until(() => world.state('power') === 0, 'standby');
    // In standby: the volume buttons fail in red.
    ack = await gladys.fake.widgetAction('amplifier', 'volume_down', {}, { settings });
    assert.equal(ack.success, false);
    assert.equal(ack.error.es, 'El amplificador está en reposo: enciéndalo primero.');
    const content = await get(world, settings, 'en');
    assert.equal(content.components.find((c) => c.type === 'button').action.key, 'power_on');
    // Unreachable.
    await fake.close();
    await until(() => !world.app.amp.connected, 'the lost link');
    ack = await gladys.fake.widgetAction('amplifier', 'power_on', {}, { settings });
    assert.equal(ack.success, false);
    assert.equal(ack.error.en, 'The amplifier is not connected.');
    const offline = await get(world, settings, 'en');
    assert.equal(offline.components[2].items[0].value, 'Unreachable');
  } finally {
    world.app.stop();
    await world.gladys.disconnect();
  }
});
