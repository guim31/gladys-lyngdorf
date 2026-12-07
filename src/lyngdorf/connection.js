// -----------------------------------------------------------------------------
// One persistent TCP connection to the amplifier (port 84), re-opened for
// life with a bounded backoff. The device speaks first only when something
// changes (feedback level 1, or the TDAI-2170 subscription), so a light
// status query every `livenessMs` proves the link is alive: nothing received
// for `staleMs` closes it, and the reconnection loop takes over.
//
// Lines in, lines out: the dialect (protocol.js) gives them a meaning.
// Timers and the socket factory are injectable for the tests.
// -----------------------------------------------------------------------------

import net from 'node:net';
import { EventEmitter } from 'node:events';
import { StringDecoder } from 'node:string_decoder';
import { MAX_LINE } from './protocol.js';

export const DEFAULT_TIMINGS = Object.freeze({
  connectTimeoutMs: 5_000,
  livenessMs: 30_000,
  staleMs: 75_000,
  backoffBaseMs: 2_000,
  backoffMaxMs: 60_000,
});

export const realTimers = Object.freeze({
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
  now: () => performance.now(),
});

/** Bytes kept while waiting for an end of line: a longer line is noise. */
const MAX_BUFFER = MAX_LINE * 4;

export class LyngdorfConnection extends EventEmitter {
  constructor({
    host,
    port,
    eol = '\r',
    liveness = () => undefined,
    connect = (options) => net.createConnection(options),
    timers = realTimers,
    timings = {},
  }) {
    super();
    this.host = host;
    this.port = port;
    this.eol = eol;
    this.liveness = liveness;
    this.connectFactory = connect;
    this.timers = timers;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.socket = undefined;
    this.open = false;
    this.running = false;
    this.attempt = 0;
    this.buffer = '';
    this.decoder = new StringDecoder('utf8');
    this.lastReceived = 0;
    this.retryTimer = undefined;
    this.connectTimer = undefined;
    this.livenessTimer = undefined;
  }

  get connected() {
    return this.open;
  }

  start() {
    if (this.running) {
      return;
    }
    this.running = true;
    this.dial();
  }

  stop() {
    this.running = false;
    this.timers.clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.drop();
  }

  /** Writes lines; false when not connected (nothing sent). */
  send(lines) {
    if (!this.open || !this.socket) {
      return false;
    }
    const list = Array.isArray(lines) ? lines : [lines];
    if (list.length === 0) {
      return true;
    }
    try {
      this.socket.write(list.map((line) => `${line}${this.eol}`).join(''), 'latin1');
      this.emit('sent', list);
      return true;
    } catch {
      this.drop();
      return false;
    }
  }

  dial() {
    if (!this.running) {
      return;
    }
    this.attempt += 1;
    let socket;
    try {
      socket = this.connectFactory({ host: this.host, port: this.port });
    } catch (err) {
      this.failed(err);
      return;
    }
    this.socket = socket;
    this.buffer = '';
    this.decoder = new StringDecoder('utf8');
    this.connectTimer = this.timers.setTimeout(() => {
      if (!this.open && this.socket === socket) {
        this.failed(new Error('timeout'));
      }
    }, this.timings.connectTimeoutMs);
    socket.on('connect', () => {
      if (this.socket !== socket) {
        return;
      }
      this.timers.clearTimeout(this.connectTimer);
      this.open = true;
      this.lastReceived = this.timers.now();
      socket.setNoDelay?.(true);
      // A half-open socket (cable pulled) is closed by the system too.
      socket.setKeepAlive?.(true, 10_000);
      this.livenessTimer = this.timers.setInterval(
        () => this.checkLiveness(),
        this.timings.livenessMs,
      );
      this.emit('open');
    });
    socket.on('data', (chunk) => {
      if (this.socket === socket) {
        this.receive(chunk);
      }
    });
    socket.on('error', (err) => {
      if (this.socket === socket) {
        this.failed(err);
      }
    });
    socket.on('close', () => {
      if (this.socket === socket) {
        this.failed(new Error('closed'));
      }
    });
  }

  receive(chunk) {
    this.lastReceived = this.timers.now();
    // Names are UTF-8 ("FlyttetLæn", P200 measured); the decoder keeps a
    // character split across two chunks.
    this.buffer += this.decoder.write(chunk);
    const parts = this.buffer.split(/[\r\n]/);
    this.buffer = parts.pop() ?? '';
    if (this.buffer.length > MAX_BUFFER) {
      this.buffer = '';
    }
    for (const part of parts) {
      const line = part.trim();
      if (line !== '' && line.length <= MAX_LINE) {
        // The device answers: the backoff starts over (not on the TCP
        // connect, a port that accepts then closes would be redialled fast).
        this.attempt = 0;
        this.emit('line', line);
      }
    }
  }

  checkLiveness() {
    if (!this.open) {
      return;
    }
    if (this.timers.now() - this.lastReceived > this.timings.staleMs) {
      this.failed(new Error('silent'));
      return;
    }
    // The init lines go with each check: a subscription lasts until the
    // power is removed, and a serial bridge keeps the TCP link meanwhile.
    const lines = this.liveness();
    if (lines?.length) {
      this.send(lines);
    }
  }

  failed(err) {
    const wasOpen = this.open;
    this.drop();
    this.emit('failure', err, wasOpen);
    if (this.running) {
      const delay = Math.min(
        this.timings.backoffBaseMs * 2 ** Math.max(0, this.attempt - 1),
        this.timings.backoffMaxMs,
      );
      this.timers.clearTimeout(this.retryTimer);
      this.retryTimer = this.timers.setTimeout(() => {
        this.retryTimer = undefined;
        this.dial();
      }, delay);
    }
  }

  drop() {
    const socket = this.socket;
    const wasOpen = this.open;
    this.socket = undefined;
    this.open = false;
    this.timers.clearTimeout(this.connectTimer);
    this.timers.clearInterval(this.livenessTimer);
    this.connectTimer = undefined;
    this.livenessTimer = undefined;
    if (socket) {
      socket.removeAllListeners('data');
      socket.on('error', () => {});
      socket.destroy();
    }
    if (wasOpen) {
      this.emit('close');
    }
  }
}
