// -----------------------------------------------------------------------------
// The amplifier as the integration sees it: the state of each zone (power,
// volume, mute, selected entries), the lists read on the device (sources,
// voicings, RoomPerfect positions, audio modes), and the commands, bounded
// by the volume cap of the configuration.
//
// The device confirms every change by a push (feedback level 1, or the
// TDAI-2170 subscription); each command is also followed by a read of what
// it changed, so a command the device ignored (most writes are discarded in
// standby) is seen as such.
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';
import { LyngdorfConnection, realTimers } from './connection.js';
import { LISTS, ZONES, bitsOf, dbToTenths, dialectOf } from './protocol.js';

export class AmpError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.name = 'AmpError';
    this.code = code;
  }
}

export const AMP_TIMINGS = Object.freeze({
  /** Read back what a command changed. */
  confirmMs: 1_000,
  /** A list announced by its count and not complete by then is kept as is. */
  listMs: 5_000,
  /** Read the lists again after the main zone powered on (they may change at boot). */
  listsAfterPowerOnMs: 3_000,
  /** Full re-read of the states (the pushes do the work, this is a safety net). */
  refreshMs: 10 * 60_000,
  /** Re-read of the lists. */
  listsRefreshMs: 60 * 60_000,
  /** Between the two ON of a TDAI (deep sleep may miss the first characters). */
  repeatMs: 300,
});

const emptyZone = () => ({
  power: undefined,
  volume: undefined,
  mute: undefined,
  [LISTS.SOURCE]: undefined,
  [LISTS.VOICING]: undefined,
  [LISTS.ROOM_PERFECT]: undefined,
  [LISTS.AUDIO_MODE]: undefined,
  format: undefined,
});

const listKey = (list, zone) => `${list}:${zone}`;

export class Amplifier extends EventEmitter {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number} options.port
   * @param {string} options.model `mp` | `tdai` | `tdai2170`
   * @param {number} options.maxVolumeDb the volume cap, dB
   */
  constructor({ host, port, model, maxVolumeDb, connect, timers = realTimers, timings = {} }) {
    super();
    this.dialect = dialectOf(model);
    this.timers = timers;
    this.timings = { ...AMP_TIMINGS, ...timings };
    this.maxVolumeDb = maxVolumeDb;
    this.deviceName = undefined;
    this.zones = Object.fromEntries(this.dialect.zones.map((zone) => [zone, emptyZone()]));
    /** `list:zone` -> [{ index, name }] in the order of the device. */
    this.lists = {};
    this.collectors = new Map();
    this.pending = new Set();
    this.refreshTimer = undefined;
    this.listsTimer = undefined;
    this.connection = new LyngdorfConnection({
      host,
      port,
      eol: this.dialect.eol,
      liveness: () => [...this.dialect.init(), this.dialect.liveness()],
      connect,
      timers,
      timings: timings.connection,
    });
    this.connection.on('open', () => this.opened());
    this.connection.on('close', () => this.closed());
    // "Connected" means answering: a port that accepts and stays silent is
    // not an amplifier the integration can drive.
    this.answering = false;
    this.wasAnswering = false;
    this.connection.on('failure', (err) => {
      const wasAnswering = this.wasAnswering;
      this.wasAnswering = false;
      this.emit('failure', err, wasAnswering);
    });
    this.connection.on('line', (line) => this.receive(line));
    this.connection.on('sent', (lines) => this.emit('sent', lines));
  }

  get model() {
    return this.dialect.key;
  }

  get connected() {
    return this.connection.connected && this.answering;
  }

  /** The volume range a command may reach, dB: the protocol, then the cap. */
  get volumeRange() {
    const min = this.dialect.volume.min / 10;
    const max = Math.min(this.dialect.volume.max / 10, this.maxVolumeDb);
    return { min, max: Math.max(min, max) };
  }

  start() {
    this.connection.start();
  }

  stop() {
    this.clearTimers();
    for (const timer of this.pending) {
      this.timers.clearTimeout(timer);
    }
    this.pending.clear();
    this.connection.stop();
  }

  clearTimers() {
    this.timers.clearInterval(this.refreshTimer);
    this.timers.clearInterval(this.listsTimer);
    this.refreshTimer = undefined;
    this.listsTimer = undefined;
    for (const collector of this.collectors.values()) {
      this.timers.clearTimeout(collector.timer);
    }
    this.collectors.clear();
  }

  later(fn, ms) {
    const timer = this.timers.setTimeout(() => {
      this.pending.delete(timer);
      fn();
    }, ms);
    this.pending.add(timer);
  }

  opened() {
    const d = this.dialect;
    // A first question; the full reading starts once the device answers
    // (what is sent to a device that does not answer yet is lost).
    this.connection.send([...d.init(), d.liveness()]);
    this.refreshTimer = this.timers.setInterval(
      () => this.connection.send(d.stateQueries()),
      this.timings.refreshMs,
    );
    this.listsTimer = this.timers.setInterval(
      () => this.refreshLists(),
      this.timings.listsRefreshMs,
    );
  }

  closed() {
    this.clearTimers();
    this.wasAnswering = this.answering;
    if (this.answering) {
      this.answering = false;
      this.emit('connection', false);
    }
  }

  refreshLists() {
    this.connection.send([...this.dialect.listQueries(), ...this.dialect.stateQueries()]);
  }

  // --- Received lines --------------------------------------------------------

  receive(line) {
    if (!this.answering) {
      this.answering = true;
      const d = this.dialect;
      this.connection.send([...d.init(), ...d.identify(), ...d.listQueries(), ...d.stateQueries()]);
      this.emit('connection', true);
    }
    const event = this.dialect.parse(line);
    this.emit('line', line, event);
    if (!event) {
      return;
    }
    switch (event.kind) {
      case 'device':
        if (event.name && event.name !== this.deviceName) {
          this.deviceName = event.name;
          this.emit('identity', event.name);
        }
        return;
      case 'power':
        return this.setZone(event.zone, 'power', event.value);
      case 'volume':
        return this.setZone(event.zone, 'volume', event.value);
      case 'mute':
        return this.setZone(event.zone, 'mute', event.value);
      case 'format':
        return this.setZone(ZONES.MAIN, 'format', event.value || undefined);
      case 'current':
        return this.setZone(event.zone, event.list, event.index);
      case 'count':
        return this.startList(event.list, event.zone, event.n);
      case 'item':
        return this.addItem(event.list, event.zone, event.index, event.name);
      case 'entry': {
        // MP: `!SRC(n)"Name"` lists an entry while a list is being read,
        // reports the current one otherwise.
        // The lists come in increasing numbers: an entry that does not
        // follow the last one is a push of the current entry in between.
        const collector = this.collectors.get(listKey(event.list, event.zone));
        const last = collector?.items.at(-1);
        if (
          collector &&
          collector.items.length < collector.expected &&
          (last === undefined || event.index > last.index)
        ) {
          return this.addItem(event.list, event.zone, event.index, event.name);
        }
        return this.setZone(event.zone, event.list, event.index);
      }
      case 'mask':
        return this.applyMask(event.list, event.mask);
      default:
        return undefined;
    }
  }

  setZone(zone, key, value) {
    const state = this.zones[zone];
    if (!state || state[key] === value) {
      return;
    }
    if (key === 'mute' && this.dialect.muteUnreliableInStandby && state.power === false) {
      // Read as on whenever the zone is in standby: not a real state.
      return;
    }
    const before = state[key];
    state[key] = value;
    if (key === 'power' && value === false && this.dialect.muteUnreliableInStandby) {
      state.mute = undefined;
    }
    this.emit('state', zone, key);
    if (key === 'power' && value === true && before === false) {
      if (zone === ZONES.MAIN) {
        // "The installer might add or remove focus positions at any time:
        // update the list at least on every boot-up."
        this.later(() => this.refreshLists(), this.timings.listsAfterPowerOnMs);
      } else {
        this.later(
          () => this.connection.send(this.dialect.query('mute', zone)),
          this.timings.listsAfterPowerOnMs,
        );
      }
    }
  }

  startList(list, zone, expected) {
    const key = listKey(list, zone);
    const previous = this.collectors.get(key);
    if (previous) {
      this.timers.clearTimeout(previous.timer);
    }
    if (expected === 0) {
      this.collectors.delete(key);
      this.commitList(list, zone, []);
      return;
    }
    const collector = { expected, items: [], timer: undefined };
    collector.timer = this.timers.setTimeout(() => {
      if (this.collectors.get(key) === collector) {
        this.collectors.delete(key);
        if (collector.items.length > 0) {
          this.commitList(list, zone, collector.items);
        }
      }
    }, this.timings.listMs);
    this.collectors.set(key, collector);
  }

  addItem(list, zone, index, name) {
    const key = listKey(list, zone);
    const label = String(name ?? '').trim();
    const collector = this.collectors.get(key);
    if (collector) {
      if (!collector.items.some((item) => item.index === index)) {
        collector.items.push({ index, name: label });
      }
      if (collector.items.length >= collector.expected) {
        this.timers.clearTimeout(collector.timer);
        this.collectors.delete(key);
        this.commitList(list, zone, collector.items);
      }
      return;
    }
    // A name received alone: an update of a known entry.
    const current = this.lists[key];
    if (current?.some((item) => item.index === index && item.name !== label)) {
      this.commitList(
        list,
        zone,
        current.map((item) => (item.index === index ? { index, name: label } : item)),
      );
    }
  }

  applyMask(list, mask) {
    const d = this.dialect;
    if (list === LISTS.ROOM_PERFECT) {
      this.commitList(list, ZONES.MAIN, d.roomPerfectItems(mask));
      return;
    }
    const indexes = bitsOf(mask, d.maskSize[list]);
    this.startList(list, ZONES.MAIN, indexes.length);
    if (indexes.length > 0) {
      this.connection.send(d.nameQueries(list, indexes));
    }
  }

  commitList(list, zone, items) {
    const key = listKey(list, zone);
    const named = items.map(({ index, name }) => ({ index, name: name || `#${index}` }));
    if (JSON.stringify(this.lists[key]) === JSON.stringify(named)) {
      return;
    }
    this.lists[key] = named;
    this.emit('lists', list, zone);
    if (this.dialect.ambiguousLists) {
      // A push of the current entry may have been mistaken for an entry.
      this.connection.send(this.dialect.query(list, zone));
    }
  }

  /** The entries of a list, [] when not read (yet) or not on this model. */
  listOf(list, zone = ZONES.MAIN) {
    return this.lists[listKey(list, zone)] ?? [];
  }

  /** Whether this model has the list on this zone. */
  hasList(list, zone = ZONES.MAIN) {
    return (this.dialect.lists[zone] ?? []).includes(list);
  }

  hasZone(zone) {
    return this.dialect.zones.includes(zone);
  }

  // --- Commands --------------------------------------------------------------

  requireZone(zone) {
    if (!this.hasZone(zone)) {
      throw new AmpError('no_zone');
    }
    if (!this.connected) {
      throw new AmpError('unreachable');
    }
  }

  /** Most writes are silently discarded in standby: refuse them. */
  requireOn(zone) {
    if (this.zones[zone].power === false) {
      throw new AmpError('standby');
    }
  }

  write(lines, confirm) {
    if (!this.connection.send(lines)) {
      throw new AmpError('unreachable');
    }
    if (confirm.length > 0) {
      this.later(() => this.connection.send(confirm), this.timings.confirmMs);
    }
  }

  setPower(zone, on) {
    this.requireZone(zone);
    const lines = this.dialect.power(zone, on);
    const confirm = this.dialect.query('power', zone);
    if (lines.length > 1) {
      // TDAI: the second ON reaches a device woken by the first one.
      this.write(lines.slice(0, 1), []);
      this.later(() => this.connection.send(lines.slice(1)), this.timings.repeatMs);
      this.later(() => this.connection.send(confirm), this.timings.confirmMs);
      return;
    }
    this.write(lines, confirm);
  }

  /** Sets the volume, bounded by the protocol and the cap. Returns the dB sent. */
  setVolume(zone, db) {
    this.requireZone(zone);
    if (!Number.isFinite(db)) {
      throw new AmpError('invalid');
    }
    this.requireOn(zone);
    const { min, max } = this.volumeRange;
    const bounded = Math.min(max, Math.max(min, db));
    const tenths = dbToTenths(bounded);
    this.write(this.dialect.setVolume(zone, tenths), this.dialect.query('volume', zone));
    return tenths / 10;
  }

  /** Changes the volume by `deltaDb` from the last known one. */
  stepVolume(zone, deltaDb) {
    this.requireZone(zone);
    const current = this.zones[zone].volume;
    if (!Number.isInteger(current)) {
      throw new AmpError('unknown_volume');
    }
    return this.setVolume(zone, current / 10 + deltaDb);
  }

  setMute(zone, on) {
    this.requireZone(zone);
    this.requireOn(zone);
    this.write(this.dialect.setMute(zone, on), this.dialect.query('mute', zone));
  }

  /** Selects an entry of a list by its index. */
  select(list, zone, index) {
    this.requireZone(zone);
    if (!this.hasList(list, zone)) {
      throw new AmpError('no_list');
    }
    if (!this.listOf(list, zone).some((item) => item.index === index)) {
      throw new AmpError('unknown_option');
    }
    const wakes =
      list === LISTS.SOURCE &&
      this.dialect.sourceWakes &&
      // Zone B wakes only when the main zone is on (P200, measured).
      (zone === ZONES.MAIN || this.zones.main.power === true);
    if (!wakes) {
      this.requireOn(zone);
    }
    this.write(this.dialect.select(list, zone, index), this.dialect.query(list, zone));
  }

  /**
   * Resolves once `predicate(state of the zone)` holds, or false after
   * `timeoutMs`.
   */
  waitFor(zone, predicate, timeoutMs) {
    if (predicate(this.zones[zone])) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const onState = (changed) => {
        if (changed === zone && predicate(this.zones[zone])) {
          done(true);
        }
      };
      const timer = this.timers.setTimeout(() => done(false), timeoutMs);
      const done = (result) => {
        this.timers.clearTimeout(timer);
        this.off('state', onState);
        resolve(result);
      };
      this.on('state', onState);
    });
  }
}
