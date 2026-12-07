// -----------------------------------------------------------------------------
// Configuration: defaults (mirrors of the manifest `config_schema`) and
// normalization, so the rest of the code never deals with a missing or
// mistyped value.
// -----------------------------------------------------------------------------

import { MODELS } from './lyngdorf/protocol.js';

export const LANGUAGES = Object.freeze(['en', 'fr', 'de', 'es']);

/** Bounds of the volume cap field, dB (integers: the form has no step). */
export const MAX_VOLUME_BOUNDS = Object.freeze({ min: -60, max: 24 });

export const DEFAULT_CONFIG = Object.freeze({
  host: '',
  port: 84,
  model: 'mp',
  max_volume: -10,
  language: 'fr',
});

const HOST = /^[A-Za-z0-9.\-:[\]]{1,253}$/;

/** `http://192.0.2.10:84/` -> `192.0.2.10`: what users paste from a browser. */
export function cleanHost(value) {
  let host = String(value ?? '').trim();
  host = host.replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '');
  // `host:port` (one colon only: an IPv6 address has several).
  if ((host.match(/:/g) ?? []).length === 1) {
    host = host.slice(0, host.indexOf(':'));
  }
  return HOST.test(host) ? host : '';
}

const integer = (value, fallback, min, max) => {
  const number = Number(typeof value === 'string' ? value.trim().replace(',', '.') : value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(number)));
};

/** @param {Record<string, unknown>} raw the config returned by the SDK */
export function normalizeConfig(raw = {}) {
  const source = raw ?? {};
  return {
    host: cleanHost(source.host),
    port: integer(source.port, DEFAULT_CONFIG.port, 1, 65535),
    model: MODELS.includes(source.model) ? source.model : DEFAULT_CONFIG.model,
    max_volume: integer(
      source.max_volume,
      DEFAULT_CONFIG.max_volume,
      MAX_VOLUME_BOUNDS.min,
      MAX_VOLUME_BOUNDS.max,
    ),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
