// LOCAL transport — no backend. Rooms live in localStorage; tabs of the same browser sync via
// BroadcastChannel. The SAME authority code as the Edge Function validates every command,
// under a Web Lock so two tabs can't race. Each tab is its own player (sessionStorage id),
// which survives refresh → reconnect works exactly like online.
import { applyCommand, createRoomState, makeRoomCode } from '../engine/index.js';

const KEY = (code) => `empireloop.local.room.${code}`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `p-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`);

export class LocalTransport {
  constructor() {
    this.mode = 'local';
    this.bc = 'BroadcastChannel' in window ? new BroadcastChannel('empireloop') : null;
    this.listeners = new Map();
    this.presence = new Map(); // code → Map(pid → lastSeen)
    this.clockOffset = 0;
    if (this.bc) this.bc.onmessage = (e) => this._onMsg(e.data);
    window.addEventListener('storage', (e) => {
      if (e.key && e.key.startsWith('empireloop.local.room.')) this._emit(e.key.slice('empireloop.local.room.'.length));
    });
  }

  async init() {
    let pid = sessionStorage.getItem('empireloop.local.pid');
    if (!pid) { pid = uid(); sessionStorage.setItem('empireloop.local.pid', pid); }
    this.playerId = pid;
    return pid;
  }

  _read(code) { try { return JSON.parse(localStorage.getItem(KEY(code)) || 'null'); } catch { return null; } }
  _write(room) { localStorage.setItem(KEY(room.code), JSON.stringify(room)); }

  async _locked(code, fn) {
    if (navigator.locks && navigator.locks.request) return navigator.locks.request(`empireloop-${code}`, fn);
    return fn();
  }

  async createRoom({ name, options = {}, seed, playerId = this.playerId }) {
    let code;
    do { code = makeRoomCode(); } while (this._read(code));
    const now = Date.now();
    const state = createRoomState({ roomId: `local-${code}`, code, hostId: playerId, name, now, seed, options });
    const room = { id: state.roomId, code, version: state.version, state };
    this._write(room);
    return { ok: true, room };
  }

  async joinRoom({ code, name, playerId = this.playerId }) {
    if (!this._read(code)) return { ok: false, error: 'ROOM NOT FOUND' };
    return this._command(code, playerId, { type: 'join', name });
  }

  async resume(code, playerId = this.playerId) {
    const room = this._read(code);
    if (!room) return null;
    return room.state.players.some((p) => p && p.id === playerId) ? room : null;
  }

  async fetch(room) { return this._read(room.code); }

  async send(room, cmd, playerId = this.playerId) { return this._command(room.code, playerId, cmd); }

  async _command(code, playerId, cmd) {
    return this._locked(code, async () => {
      const room = this._read(code);
      if (!room) return { ok: false, error: 'ROOM NOT FOUND' };
      const res = applyCommand(room.state, playerId, cmd, Date.now());
      if (!res.ok) return { ok: false, error: res.error, code: res.code, room };
      if (res.noop) return { ok: true, room };
      const next = { id: room.id, code, version: res.state.version, state: res.state };
      this._write(next);
      if (this.bc) this.bc.postMessage({ t: 'room', code, version: next.version });
      this._emit(code);
      return { ok: true, room: next };
    });
  }

  subscribe(room, cb) {
    const code = room.code;
    if (!this.listeners.has(code)) this.listeners.set(code, new Set());
    this.listeners.get(code).add(cb);
    return () => this.listeners.get(code).delete(cb);
  }
  _emit(code) {
    const set = this.listeners.get(code);
    if (!set || !set.size) return;
    const room = this._read(code);
    if (room) set.forEach((cb) => cb(room));
  }

  // ── presence: heartbeat over BroadcastChannel ──
  joinPresence(room, playerIds, cb) {
    const code = room.code;
    if (!this.presence.has(code)) this.presence.set(code, new Map());
    const beat = () => {
      const t = Date.now();
      for (const pid of playerIds) this.presence.get(code).set(pid, t);
      if (this.bc) this.bc.postMessage({ t: 'hb', code, pids: playerIds, at: t });
      cb(this._online(code));
    };
    beat();
    const iv = setInterval(beat, 2000);
    this._presenceCb = { code, cb };
    return () => clearInterval(iv);
  }
  _online(code) {
    const m = this.presence.get(code) || new Map();
    const now = Date.now();
    return new Set([...m.entries()].filter(([, t]) => now - t < 6000).map(([pid]) => pid));
  }
  _onMsg(msg) {
    if (!msg) return;
    if (msg.t === 'room') this._emit(msg.code);
    if (msg.t === 'hb') {
      if (!this.presence.has(msg.code)) this.presence.set(msg.code, new Map());
      for (const pid of msg.pids) this.presence.get(msg.code).set(pid, Date.now());
      if (this._presenceCb && this._presenceCb.code === msg.code) this._presenceCb.cb(this._online(msg.code));
    }
  }
}
