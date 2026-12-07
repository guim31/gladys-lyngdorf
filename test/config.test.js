import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, cleanHost, normalizeConfig } from '../src/config.js';

test('defaults when nothing is configured', () => {
  assert.deepEqual(normalizeConfig(), { ...DEFAULT_CONFIG });
  assert.deepEqual(normalizeConfig(null), { ...DEFAULT_CONFIG });
});

test('the address is cleaned of what a browser adds', () => {
  assert.equal(cleanHost(' http://192.0.2.10:84/index.html '), '192.0.2.10');
  assert.equal(cleanHost('tdai-3400.local'), 'tdai-3400.local');
  assert.equal(cleanHost('fe80::1'), 'fe80::1');
  assert.equal(cleanHost('bad host; rm'), '');
});

test('numbers are bounded and rounded, unknown choices fall back', () => {
  const config = normalizeConfig({
    port: '70000',
    max_volume: '-5,4',
    model: 'tdai-9000',
    language: 'it',
  });
  assert.equal(config.port, 65535);
  assert.equal(config.max_volume, -5);
  assert.equal(config.model, 'mp');
  assert.equal(config.language, 'fr');
  assert.equal(normalizeConfig({ max_volume: 99 }).max_volume, 24);
  assert.equal(normalizeConfig({ max_volume: '' }).max_volume, -10);
  assert.equal(normalizeConfig({ model: 'tdai2170' }).model, 'tdai2170');
});
