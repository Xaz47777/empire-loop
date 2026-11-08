// SUPABASE transport — production online multiplayer.
//  • Anonymous auth: a persistent anonymous user per browser (localStorage) → reconnect after refresh.
//  • All writes go through the `empire` Edge Function, which runs the shared authority code with
//    the service role and optimistic concurrency on rooms.version.
//  • Reads: RLS lets only the 2 seated players SELECT their room.
//  • Sync: Realtime postgres_changes on the room row (+ polling fallback) and Presence for "Connected".
const SUPABASE_ESM = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

export class SupabaseTransport {
  constructor({ url, anonKey, profile = '' }) {
    this.mode = 'online';
    this.url = url;
    this.anonKey = anonKey;
    this.profile = profile;
    this.clockOffset = 0;
  }

  async init() {
    const { createClient } = await import(SUPABASE_ESM);
    this.sb = createClient(this.url, this.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: `empireloop-auth${this.profile ? `-${this.profile}` : ''}` },
      realtime: { params: { eventsPerSecond: 20 } },
    });
    let { data: { session } } = await this.sb.auth.getSession();
    if (!session) {
      const { data, error } = await this.sb.auth.signInAnonymously();
      if (error) throw new Error(`Anonymous sign-in failed: ${error.message}. Enable "Anonymous sign-ins" in Supabase → Authentication → Providers.`);
      session = data.session;
    }
    this.playerId = session.user.id;
    return this.playerId;
  }

  async _call(body) {
    const { data, error } = await this.sb.functions.invoke('empire', { body });
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); msg = j.error || msg; } catch { /* ignore */ }
      return { ok: false, error: msg };
    }
    if (data && data.now) this.clockOffset = data.now - Date.now();
    return data;
  }

  createRoom({ name, options, seed }) { return this._call({ op: 'create', name, options, seed }); }
  joinRoom({ code, name }) { return this._call({ op: 'join', code, name }); }
  send(room, cmd) { return this._call({ op: 'command', roomId: room.id, cmd }); }

  async resume(code) {
    const { data } = await this.sb.from('rooms').select('id,code,version,state').eq('code', code).maybeSingle();
    return data || null;
  }
  async fetch(room) {
    const { data } = await this.sb.from('rooms').select('id,code,version,state').eq('id', room.id).maybeSingle();
    return data || null;
  }

  subscribe(room, cb) {
    let lastEvent = Date.now();
    let latest = room.version;
    const deliver = (r) => { if (r && r.version > latest) { latest = r.version; cb(r); } };
    this.channel = this.sb.channel(`room-${room.id}`, { config: { presence: { key: this.playerId } } });
    this.channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` }, async (payload) => {
      lastEvent = Date.now();
      const row = payload.new;
      if (row && row.state && row.version) deliver({ id: row.id, code: row.code, version: row.version, state: row.state });
      else deliver(await this.fetch(room));
    });
    this.channel.on('presence', { event: 'sync' }, () => {
      if (this._presenceCb) this._presenceCb(new Set(Object.keys(this.channel.presenceState())));
    });
    this.channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') { await this.channel.track({ at: Date.now() }); deliver(await this.fetch(room)); }
    });
    // Fallback polling: if realtime is silent (network hiccup, sleeping tab), refetch every 4s.
    const iv = setInterval(async () => { if (Date.now() - lastEvent > 4000) deliver(await this.fetch(room)); }, 4000);
    const onVis = async () => { if (!document.hidden) deliver(await this.fetch(room)); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); this.sb.removeChannel(this.channel); };
  }

  joinPresence(room, playerIds, cb) {
    this._presenceCb = cb;
    return () => { this._presenceCb = null; };
  }
}
