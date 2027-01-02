'use strict';
const path = require('path');
const { JsonFile } = require('./store');
const { HttpError, uid } = require('./util');

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '🍿', '👀'];

const LOST_MS = 130e3;

/** Server-sent events: messages, watch-party sync, presence and "play on this device" all go through here. */
class Hub {
  constructor() { this.conns = new Set(); }

  open(req, res, info) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    const c = { id: uid(), res, ...info, playing: null, at: Date.now() };
    // A device that keeps reconnecting (a flaky network leaves the old ones half-open for a while) can't pile up
    // connections forever: keep its newest few, and the oldest go once the whole server has a lot open.
    const same = [...this.conns].filter((o) => o.sess === c.sess && o.deviceId === c.deviceId);
    for (let i = 0; i <= same.length - 6; i++) this.drop(same[i]);
    if (this.conns.size >= 1000) this.drop(this.conns.values().next().value);
    this.conns.add(c);
    // (3.0.9: an event the page can see, not a comment: it's how it notices that nothing comes any more — realtime.js.)
    const ka = setInterval(() => { try { res.write('event: ka\ndata: 1\n\n'); } catch {} }, 25000);
    const done = () => { clearInterval(ka); this.conns.delete(c); if (this.onClose) this.onClose(c); };
    req.on('close', done);
    res.on('error', done);
    this.send(c, 'hello', { conn: c.id, app: c.app || undefined }); // (app: the version of the web app here — a page left open since before an update hears of it)
    return c;
  }

  /** Ends a connection; the browser reconnects by itself if it's still there. */
  drop(c) { if (!c) return; this.conns.delete(c); try { c.res.end(); } catch {} try { c.res.destroy(); } catch {} }

  /**
   * Devices that were playing something and are gone without a word: a TV switched off at the wall, a phone locked with a film
   * paused in it. Their connection looks open for a quarter of an hour, or for as long as the phone is in a pocket, and their
   * provider's counted as in use all that time: "Sam is using the connection", and a recording with none to be made over.
   * A page that plays answers the beat above about once a minute (answers; heard(id): when it last asked anything else); two
   * of those missed, and it's gone. Alive after all, it connects again by itself and says what it plays. (3.4.0)
   */
  lost(now = Date.now(), heard = () => 0) {
    return [...this.conns].filter((c) => c.answers && (c.playing || (c.multi && c.multi.length)) && now - Math.max(c.answers, heard(c.id) || 0) > LOST_MS);
  }

  send(c, event, data) { this._write(c, Hub.frame(event, data)); }
  /** One event as it goes down the wire: made once and written to every connection it's for. */
  static frame(event, data) { return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; }
  _write(c, frame) {
    // A device that stopped reading (asleep with the socket still open) would otherwise buffer every message in memory.
    if (c.res.writableLength > 4 * 1024 * 1024) { this.drop(c); return; }
    try { c.res.write(frame); } catch {}
  }
  // (The frame is only made when some connection gets it: most messages are for profiles that aren't online.)
  toProfile(pid, event, data, except) { let f = null; for (const c of this.conns) if (c.pid === pid && c.id !== except) this._write(c, f || (f = Hub.frame(event, data))); }
  toProfiles(pids, event, data) { const set = new Set(pids); let f = null; for (const c of this.conns) if (set.has(c.pid)) this._write(c, f || (f = Hub.frame(event, data))); }
  toAll(event, data) { let f = null; for (const c of this.conns) this._write(c, f || (f = Hub.frame(event, data))); }
  conn(id) { for (const c of this.conns) if (c.id === id) return c; return null; }
  devices(pid) { return [...this.conns].filter((c) => c.pid === pid).map((c) => ({ conn: c.id, name: c.deviceName, deviceId: c.deviceId, playing: c.playing, at: c.at })); }
  online() { return [...new Set([...this.conns].map((c) => c.pid))]; }
}

/** Messages between profiles, shared watchlists and watch parties. */
class Social {
  constructor(dataDir, { hub, accounts }) {
    this.store = new JsonFile(path.join(dataDir, 'social.json'), { messages: [], lists: [] });
    this.hub = hub;
    this.accounts = accounts;
    this.parties = new Map();
    // Called with a party's id whenever it ends, however it ends (its shared stream is forgotten: lib/routes-p2.js).
    this.onPartyEnd = null;
    // canSee(profile id, item) → may that profile see it? (server.js: a children's profile only gets what it's allowed.)
    this.canSee = null;
    // (3.4.0: kept over a restart of the server, an update's say: everyone in one was told "That watch party has ended.")
    this.partyStore = new JsonFile(path.join(dataDir, 'parties.json'), { parties: [] }, { delay: 2000, longest: 10e3 });
    this._takeUp();
    setInterval(() => this._reapParties(), 60e3).unref();
    setInterval(() => this._lookAround(), 10e3).unref();
  }

  get msgs() { return this.store.data.messages; }

  // ------------------------------------------------------------ messages
  /** to: a profile id, or 'all' for the household chat. item: a shared title/channel/episode {k, n, t, i, pos}. */
  send(from, { to, text, item, party }) {
    text = String(text || '').trim().slice(0, 2000);
    if (!text && !item && !party) throw new HttpError(400, 'Write a message first.');
    if (to !== 'all' && !this.accounts.profile(to)) throw new HttpError(404, 'That profile doesn’t exist any more.');
    if (to === from) throw new HttpError(400, 'Pick someone else to send it to.');
    const m = { id: uid(), from, to, text, at: Date.now(), read: [from], reacts: {} };
    if (item && item.k) m.item = { k: String(item.k).slice(0, 300), sk: item.sk ? String(item.sk).slice(0, 300) : undefined, n: String(item.n || '').slice(0, 200), t: String(item.t || '').slice(0, 20), i: String(item.i || '').slice(0, 1000), pos: Number(item.pos) || 0 };
    // (A party's own id — letters and digits — and nothing else: it's put into other people's pages.)
    if (party && /^[A-Za-z0-9_-]{1,40}$/.test(String(party))) m.party = String(party);
    // (A title a children's profile may not have isn't sent to it — nor its name and picture. To everyone: to the others.)
    if (m.item && this.canSee) {
      if (to !== 'all') { if (!this.canSee(to, m.item)) throw new HttpError(403, `${(this.accounts.profile(to) || {}).name || 'That profile'} can’t watch this on their profile.`); }
      else { const not = this.accounts.profiles.filter((p) => p.id !== from && !this.canSee(p.id, m.item)).map((p) => p.id); if (not.length) m.not = not; }
    }
    // (Who has been asked to a party: the others in it see who's still to come.)
    const asked = m.party && to !== 'all' ? this.parties.get(m.party) : null;
    if (asked && asked.members.has(from) && !asked.members.has(to)) asked.invited.set(to, 'asked');
    this.msgs.push(m);
    if (this.msgs.length > 20000) this.msgs.splice(0, this.msgs.length - 20000);
    this.store.save();
    this.hub.toProfiles(this._readers(m), 'message', m);
    if (asked && asked.invited.has(to)) this._partyEvent(asked, 'asked', { who: to });
    return m;
  }

  conv(m, me) { return m.to === 'all' ? 'all' : m.from === me ? m.to : m.from; }
  // (Everyone: the household's own. A guest's page shows none of it, but was given it all when it asked. 3.4.0)
  visible(m, me) { return (m.to === 'all' && !(m.not && m.not.includes(me)) && !this._hidden(m, me) && !(this.accounts.profile(me) || {}).guest) || m.to === me || m.from === me; }
  /**
   * To everyone, with a title a children's profile may not have (any more): sent before that was asked (3.2.0), or taken off
   * their profile by a parent since. (3.2.1: those of before the update were still in a child's messages, name and picture.)
   */
  _hidden(m, me) { return !!(m.item && m.from !== me && this.canSee && (this.accounts.profile(me) || {}).kids && !this.canSee(me, m.item)); }
  /** Everyone a message goes to, the one who wrote it too. */
  _readers(m) { return m.to === 'all' ? this.accounts.profiles.map((p) => p.id).filter((id) => this.visible(m, id)) : [m.to, m.from]; }

  /** Conversations for a profile, newest first, with unread counts and the last message. */
  conversations(me) {
    const out = new Map();
    for (const m of this.msgs) {
      if (!this.visible(m, me)) continue;
      const c = this.conv(m, me);
      const e = out.get(c) || { id: c, last: null, unread: 0, count: 0 };
      e.last = m;
      e.count++;
      if (!m.read.includes(me)) e.unread++;
      out.set(c, e);
    }
    return [...out.values()].sort((a, b) => b.last.at - a.last.at);
  }

  thread(me, conv, before = Infinity, limit = 80) {
    const list = this.msgs.filter((m) => this.visible(m, me) && this.conv(m, me) === conv && m.at < before);
    return list.slice(-limit);
  }

  markRead(me, conv) {
    let n = 0;
    for (const m of this.msgs) if (this.visible(m, me) && this.conv(m, me) === conv && !m.read.includes(me)) { m.read.push(me); n++; }
    if (n) { this.store.save(); this.hub.toProfile(me, 'read', { conv }); }
    return n;
  }

  /** The last message somebody else sent this profile with this title in it (or an episode of it). */
  lastSent(me, k) { for (let i = this.msgs.length - 1; i >= 0; i--) { const m = this.msgs[i]; if (m.item && !m.party && m.from !== me && (m.item.k === k || m.item.sk === k) && this.visible(m, me)) return m; } return null; }

  /** Titles others have sent this profile, newest first, each once: Home's "Sent to you". */
  sentTo(me, n = 20, days = 90) {
    const out = [], had = new Set(), from = Date.now() - days * 86400e3;
    for (let i = this.msgs.length - 1; i >= 0 && out.length < n; i--) {
      const m = this.msgs[i];
      if (m.at < from) break;
      const k = m.item && (m.item.sk || m.item.k);
      if (!k || m.party || m.from === me || had.has(k) || !this.visible(m, me)) continue;
      if (this._hidden(m, me)) continue; // (sent to this child alone, and taken off their profile since)
      had.add(k); out.push({ from: m.from, at: m.at, item: m.item });
    }
    return out;
  }

  unread(me) { let n = 0; for (const m of this.msgs) if (this.visible(m, me) && !m.read.includes(me)) n++; return n; }

  react(me, id, emoji) {
    const m = this.msgs.find((x) => x.id === id);
    if (!m || !this.visible(m, me)) throw new HttpError(404, 'Message not found');
    if (!REACTIONS.includes(emoji)) throw new HttpError(400, 'Unknown reaction');
    const list = m.reacts[emoji] || [];
    m.reacts[emoji] = list.includes(me) ? list.filter((x) => x !== me) : [...list, me];
    if (!m.reacts[emoji].length) delete m.reacts[emoji];
    this.store.save();
    // (who did it, and to what: the one who wrote it is told. 3.4.0)
    const on = !!(m.reacts[emoji] || []).includes(me);
    this.hub.toProfiles(this._readers(m), 'react', { id, reacts: m.reacts, ...(on && m.from !== me ? { who: me, emoji, from: m.from, to: m.to, n: (m.item && m.item.n) || m.text.slice(0, 60) } : {}) });
    return m;
  }

  removeMessage(me, id, isAdmin) {
    const m = this.msgs.find((x) => x.id === id);
    if (!m) throw new HttpError(404, 'Message not found');
    if (m.from !== me && !isAdmin) throw new HttpError(403, 'You can only delete your own messages.');
    this.store.data.messages = this.msgs.filter((x) => x.id !== id);
    this.store.save();
    this.hub.toProfiles(this._readers(m), 'unsend', { id });
  }

  forgetProfile(pid) {
    this.store.data.messages = this.msgs.filter((m) => m.from !== pid && m.to !== pid);
    for (const l of this.store.data.lists) { l.items = l.items.filter((i) => i.by !== pid); }
    this.store.data.lists = this.store.data.lists.filter((l) => l.owner !== pid);
    this.store.save();
  }

  // ------------------------------------------------------------ shared watchlists
  lists() { return this.store.data.lists; }
  createList(me, name) {
    name = String(name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'Name the list.');
    const l = { id: uid(), name, owner: me, items: [], at: Date.now() };
    this.lists().push(l);
    this.store.save();
    this.hub.toAll('lists', {});
    return l;
  }
  editList(me, id, { name, add, remove }, isAdmin) {
    const l = this.lists().find((x) => x.id === id);
    if (!l) throw new HttpError(404, 'List not found');
    if (name !== undefined) {
      if (l.owner !== me && !isAdmin) throw new HttpError(403, 'Only the person who made the list can rename it.');
      l.name = String(name).trim().slice(0, 60) || l.name;
    }
    if (add && add.k && !l.items.some((i) => i.k === String(add.k).slice(0, 300))) l.items.unshift({ k: String(add.k).slice(0, 300), by: me, at: Date.now() });
    if (remove) l.items = l.items.filter((i) => i.k !== remove);
    l.at = Date.now();
    this.store.save();
    this.hub.toAll('lists', {});
    return l;
  }
  removeList(me, id, isAdmin) {
    const l = this.lists().find((x) => x.id === id);
    if (!l) throw new HttpError(404, 'List not found');
    if (l.owner !== me && !isAdmin) throw new HttpError(403, 'Only the person who made the list can delete it.');
    this.store.data.lists = this.lists().filter((x) => x.id !== id);
    this.store.save();
    this.hub.toAll('lists', {});
  }

  /** Titles' keys changed in the catalogue (map: old → new; 3.0.9): shared lists and titles sent to someone keep them. */
  migrateKeys(map) {
    let n = 0;
    const to = (x) => { for (const f of ['k', 'sk']) { const v = x && x[f] && map.get(x[f]); if (v) { x[f] = v; n++; } } };
    for (const l of this.lists()) {
      const was = n;
      l.items.forEach(to);
      if (n > was) l.items = l.items.filter((x, i) => l.items.findIndex((y) => y.k === x.k) === i);
    }
    for (const m of this.msgs) to(m.item);
    if (n) this.store.save();
    return n;
  }

  // ------------------------------------------------------------ watch parties
  /** Written down as they are now. (While there's one: where its host is comes every 12 seconds.) */
  _keepParties() {
    if (!this.parties.size && !this.partyStore.data.parties.length) return;
    this.partyStore.data.parties = [...this.parties.values()].map((p) => ({ ...p, members: [...p.members], invited: [...p.invited], away: undefined, said: undefined, chat: p.chat.slice(-100) }));
    this.partyStore.save();
  }
  /** Those that were going on as the server stopped, if that wasn't long ago: its members' pages find them as they left them. */
  _takeUp(now = Date.now()) {
    for (const x of Array.isArray(this.partyStore.data.parties) ? this.partyStore.data.parties : []) {
      if (!x || !x.id || !x.k || !x.state || !(now - x.touched < 15 * 60e3)) continue;
      const members = (x.members || []).filter((m) => this.accounts.profile(m));
      if (!members.length) continue;
      this.parties.set(x.id, { ...x, members: new Set(members), host: members.includes(x.host) ? x.host : members[0], invited: new Map((x.invited || []).filter((y) => this.accounts.profile(y[0]))), away: new Map(), said: new Set(), on: x.on || {}, chat: x.chat || [], touched: now });
    }
  }
  /**
   * This page is in the party: who's there goes by the pages that are, not by the profile being online. (3.4.0: a screen whose
   * browser gave up in the middle and was opened again — a PlayStation's, a phone's in the background — was on its front page, and
   * the others were told it was back.)
   */
  partyPage(me, id, conn) {
    const p = this.parties.get(id), c = conn && p && p.members.has(me) ? this.hub.conn(conn) : null;
    if (!c || c.pid !== me) return;
    c.party = id; p.said.add(me);
    const d = p.on[me] || (p.on[me] = []);
    if (c.deviceId && !d.includes(c.deviceId)) { d.push(c.deviceId); this._keepParties(); }
  }
  /** Was this screen in it, and is none of their pages now? (Its browser gave up, and was opened again.) */
  _fellOut(p, me, conn) {
    const c = conn && p.members.has(me) ? this.hub.conn(conn) : null;
    return !!c && c.pid === me && (p.on[me] || []).includes(c.deviceId) && ![...this.hub.conns].some((x) => x.party === p.id && x.pid === me);
  }
  /** Those of its members who have a page in it. (One whose pages never said so — an app from before — goes by being online.) */
  _present(p) {
    const on = new Set(), online = new Set(this.hub.online());
    for (const c of this.hub.conns) if (c.party === p.id) on.add(c.pid);
    return new Set([...p.members].filter((m) => on.has(m) || (online.has(m) && !p.said.has(m))));
  }
  /** Everyone in a party watches the same thing in sync; anyone can play/pause/seek (unless the host locks it). */
  createParty(me, { k, sk, n, t, i, pos, invite, share }) {
    if (!k) throw new HttpError(400, 'Pick something to watch.');
    const p = {
      id: uid(), host: me, k: String(k).slice(0, 300), sk: sk ? String(sk).slice(0, 300) : undefined, // (sk: an episode's series)
      n: String(n || '').slice(0, 200), t: String(t || '').slice(0, 20), i: String(i || '').slice(0, 1000), members: new Set([me]),
      state: { playing: false, pos: Number(pos) || 0, rate: 1, at: Date.now(), by: me }, chat: [], hostOnly: false, created: Date.now(), touched: Date.now(),
      // share: the server fetches the stream once and every member gets it from there (one provider connection).
      share: !!share,
      invited: new Map(), // (profile → 'asked', or 'no': not now)
      away: new Map(), // (someone in it whose devices are all gone → since when)
      said: new Set(), on: {}, // (whose pages have said that they're in it, and on which devices: partyPage)
    };
    this.parties.set(p.id, p);
    this._keepParties();
    // (Anything but a list — a single id sent as a string — would throw a TypeError and a 500 after the party was made.)
    for (const to of (Array.isArray(invite) ? invite : []).filter((x) => x !== me && this.accounts.profile(x))) {
      if (this.canSee && !this.canSee(to, p)) continue; // (not on their profile)
      this.send(me, { to, text: `Join my watch party: ${p.n}`, party: p.id, item: { k: p.k, sk: p.sk, n: p.n, t: p.t, i: p.i } });
    }
    return this.partyView(p);
  }
  party(id) { const p = this.parties.get(id); if (!p) throw new HttpError(404, 'That watch party has ended.'); return p; }
  /** May this profile have what the party is at? (It can go on to another title than the one somebody was asked to.) */
  _sees(me, p) { return !me || !this.canSee || this.canSee(me, p); }
  partyView(p, me) {
    const see = this._sees(me, p); // (3.4.0: a child's page was sent the name and picture of a film for grown-ups, once the others had gone on to one)
    return { id: p.id, host: p.host, k: p.k, sk: p.sk, n: see ? p.n : '', t: p.t, i: see ? p.i : '', members: [...p.members], state: p.state, chat: p.chat.slice(-100), hostOnly: p.hostOnly, share: !!p.share, invited: [...p.invited].map(([id, s]) => ({ id, s })), away: [...p.away].filter(([, a]) => a.said).map(([id]) => id), created: p.created, now: Date.now() };
  }
  joinParty(me, id) {
    const p = this.party(id);
    if (this.canSee && !this.canSee(me, p)) throw new HttpError(403, 'This isn’t available on your profile.');
    p.members.add(me);
    p.invited.delete(me); p.away.delete(me);
    this._answered(me, id);
    p.touched = Date.now();
    this._partyEvent(p, 'join', { who: me });
    this._keepParties();
    return this.partyView(p);
  }
  /** An invitation answered on its card is no new message any more. */
  _answered(me, id) {
    let n = 0;
    for (let i = this.msgs.length - 1; i >= 0 && i > this.msgs.length - 200; i--) { const m = this.msgs[i]; if (m.party === id && this.visible(m, me) && !m.read.includes(me)) { m.read.push(me); n++; } }
    if (n) { this.store.save(); this.hub.toProfile(me, 'read', {}); }
  }
  /** "Not now" to an invitation. (They can still join from Messages while it lasts.) */
  declineParty(me, id) {
    const p = this.parties.get(id);
    if (!p || p.members.has(me) || !p.invited.has(me)) return;
    p.invited.set(me, 'no');
    this._keepParties();
    this._answered(me, id);
    // (Said to them too: the invitation on their other screens goes.)
    this.hub.toProfiles([...p.members, me], 'party', { kind: 'no', who: me, party: p.id });
  }
  leaveParty(me, id) {
    const p = this.parties.get(id);
    if (!p) return;
    p.members.delete(me); p.away.delete(me); p.said.delete(me); delete p.on[me];
    for (const c of this.hub.conns) if (c.party === id && c.pid === me) c.party = null; // (one still in it on another screen says so again as it goes back in)
    if (p.host === me && p.members.size) p.host = [...p.members][0];
    if (!p.members.size) { this._endParty(id); return; }
    this._keepParties();
    // (The one who left hears of it too: they may be in it on another screen, which was no longer told anything.)
    this.hub.toProfiles([...p.members, me], 'party', { kind: 'leave', who: me, host: p.host, party: p.id });
  }
  partyState(me, id, st) {
    const p = this.party(id);
    if (!p.members.has(me)) throw new HttpError(403, 'Join the party first.');
    // (Not while the host's screen has gone: nobody could pause it until it was back. 3.4.0)
    if (p.hostOnly && p.host !== me && !(p.away.get(p.host) || {}).said) throw new HttpError(403, 'Only the host can control playback in this party.');
    // (Only where the host is, said every 12 seconds, by a page that hasn't heard of what someone did a moment ago: that
    // stands, or their Skip was undone for everyone.)
    if (Number(st.after) && Number(st.after) !== p.state.at) return p.state;
    p.state = { playing: !!st.playing, pos: Math.max(0, Number(st.pos) || 0), rate: Math.min(16, Math.max(0.0625, Number(st.rate) || 1)), at: Math.max(Date.now(), p.state.at + 1), by: me, from: typeof st.from === 'string' ? st.from.slice(0, 20) : undefined, seq: Number(st.seq) || 0, quiet: !!Number(st.after) };
    if (st.k && String(st.k).slice(0, 300) !== p.k) { p.k = String(st.k).slice(0, 300); p.sk = st.sk ? String(st.sk).slice(0, 300) : undefined; p.n = String(st.n || p.n).slice(0, 200); p.t = String(st.t || p.t).slice(0, 20); p.i = String(st.i || p.i).slice(0, 1000); }
    p.touched = Date.now();
    this._keepParties();
    this._partyEvent(p, 'state', { state: p.state, k: p.k, sk: p.sk, n: p.n, t: p.t, i: p.i });
    return p.state;
  }
  partyChat(me, id, { text, emoji }) {
    const p = this.party(id);
    if (!p.members.has(me)) throw new HttpError(403, 'Join the party first.');
    p.touched = Date.now();
    if (emoji) {
      if (!REACTIONS.includes(emoji)) throw new HttpError(400, 'Unknown reaction');
      this._partyEvent(p, 'emoji', { who: me, emoji });
      return null;
    }
    text = String(text || '').trim().slice(0, 500);
    if (!text) return null;
    const m = { id: uid(), who: me, text, at: Date.now() };
    p.chat.push(m);
    if (p.chat.length > 300) p.chat.shift();
    this._keepParties();
    this._partyEvent(p, 'chat', m);
    return m;
  }
  partySettings(me, id, { hostOnly, share }) {
    const p = this.party(id);
    if (p.host !== me) throw new HttpError(403, 'Only the host can change that.');
    if (typeof hostOnly === 'boolean') p.hostOnly = hostOnly;
    if (typeof share === 'boolean') p.share = share;
    this._keepParties();
    this._partyEvent(p, 'settings', { hostOnly: p.hostOnly, share: !!p.share });
  }
  /**
   * Someone in a party none of whose devices is there any more — a battery, a tunnel, the app closed: after 20 seconds the
   * others are told (kind: 'away'), and when they're back ('back'). They stay in it for five minutes: see _reapParties.
   */
  _lookAround(now = Date.now()) {
    for (const p of this.parties.values()) { const online = this._present(p); for (const m of p.members) {
      const a = p.away.get(m);
      if (online.has(m)) { if (a) { p.away.delete(m); if (a.said) this._partyEvent(p, 'back', { who: m }); } } else if (!a) p.away.set(m, { at: now });
      else if (!a.said && now - a.at >= 20e3) { a.said = true; this._partyEvent(p, 'away', { who: m }); }
    } }
  }
  _partyEvent(p, kind, data) {
    const d = { ...data, kind, party: p.id }, not = 'n' in d ? [...p.members].filter((m) => !this._sees(m, p)) : [];
    this.hub.toProfiles([...p.members].filter((m) => !not.includes(m)), 'party', d);
    if (not.length) this.hub.toProfiles(not, 'party', { ...d, n: '', i: '' }); // (their page sees it's nothing of theirs, and leaves)
  }
  _reapParties() {
    const now = Date.now();
    for (const p of this.parties.values()) {
      // (Five minutes without them, whatever the others do meanwhile: where the host is comes every 12 seconds, and with that
      // somebody who had gone for good was "gone just now" until the end of the film. 3.4.0)
      const online = this._present(p), gone = [...p.members].filter((m) => !online.has(m) && now - Math.min(p.touched, (p.away.get(m) || p).at || p.touched) > 5 * 60e3);
      for (const m of gone) { p.members.delete(m); p.away.delete(m); }
      if (gone.length) this._keepParties();
      if (!p.members.size || now - p.touched > 6 * 3600e3) { this._endParty(p.id); continue; }
      // As when they leave themselves: someone still there takes over as host (or a host-only party could never be
      // played, paused or unlocked again), and the others' member lists drop them.
      if (!p.members.has(p.host)) p.host = [...p.members][0];
      for (const m of gone) this._partyEvent(p, 'leave', { who: m, host: p.host });
    }
  }
  _endParty(id) {
    const p = this.parties.get(id);
    this.parties.delete(id);
    this._keepParties();
    // (Whoever was asked and hasn't answered: the invitation on their screen goes, and its Join in Messages.)
    if (p) this.hub.toProfiles([...p.invited.keys(), ...p.members], 'party', { kind: 'over', party: id });
    if (this.onPartyEnd) try { this.onPartyEnd(id); } catch {}
  }
  /** conn: the page that asks (out: this screen was in it, and no page of theirs is). */
  partiesFor(me, conn) {
    const asked = (p) => this.msgs.some((m) => m.party === p.id && (m.to === me || (m.to === 'all' && this.visible(m, me))));
    return [...this.parties.values()].filter((p) => p.members.has(me) || (asked(p) && this._sees(me, p))).map((p) => (this._fellOut(p, me, conn) ? { ...this.partyView(p, me), out: true } : this.partyView(p, me)));
  }
}

module.exports = { Hub, Social, REACTIONS };
