// Test history API (Cloudflare D1).
//  - Logged-in users: results are stored compactly (see migrations/0002_compact_history.sql).
//  - Guests: NOTHING is stored. A signed counter cookie only records how many free tests were completed.
import { json, csrfOk, limited, sessionUser, guestState, guestCookie, GLIMIT, pack, unpack } from "./_lib/util.js";

const SPEAKING = ["11"]; // test ids that need an account (11 = the Speaking test of every level)
const str = (s, n) => String(s == null ? "" : s).slice(0, n);

export function cleanEntry(e) {
  if (!e || typeof e !== "object") return null;
  const level = /^[A-Za-z0-9]{1,8}$/.test(String(e.level)) ? String(e.level) : null;
  const test = /^[A-Za-z0-9_-]{1,40}$/.test(String(e.test)) ? String(e.test) : null;
  const total = Number.isInteger(e.total) && e.total > 0 && e.total <= 500 ? e.total : null;
  const score = Number.isInteger(e.score) && total !== null && e.score >= 0 && e.score <= total ? e.score : null;
  if (!level || !test || total === null || score === null) return null;
  const topics = [];
  Object.entries(e.topics || {}).slice(0, 40).forEach(([h, v]) => { if (Array.isArray(v) && Number.isInteger(v[0]) && Number.isInteger(v[1])) topics.push([str(h, 200), v[0], v[1]]); });
  const mistakes = (Array.isArray(e.mistakes) ? e.mistakes : []).slice(0, 100).map((m) => [str(m && m.q, 300), str(m && m.given, 200), str(m && m.right, 200), str(m && m.topic, 200)]);
  const now = Date.now();
  const ts = Number.isInteger(e.ts) && e.ts > 1.5e12 && e.ts <= now + 864e5 ? e.ts : now;
  return { ts, level, test, score, total, topics, mistakes };
}
async function out(r) {
  let T = [], M = [];
  if (r.data) [T, M] = JSON.parse(await unpack(r.data));
  const topics = {}; T.forEach(([h, a, b]) => (topics[h] = [a, b]));
  return { id: r.ts, ts: r.ts, level: r.level, test: r.test, score: r.score, total: r.total, topics, mistakes: M.map(([q, given, right, topic]) => ({ q, given, right, topic })) };
}

export async function onRequest({ request, env }) {
  try {
    if (!env.DB || !env.SESSION_SECRET) return json({ error: "server_not_configured" }, 500);
    const u = await sessionUser(env, request);
    if (request.method === "GET") {
      if (!u) return json({ history: [], guest: { done: await guestState(env, request), limit: GLIMIT } });
      const { results } = await env.DB.prepare("SELECT ts,level,test,score,total,data FROM history WHERE user_id=? ORDER BY ts DESC LIMIT 500").bind(u.id).all();
      return json({ user: u.username, history: await Promise.all(results.map(out)) });
    }
    if (request.method === "POST") {
      if (!csrfOk(request)) return json({ error: "forbidden" }, 403);
      let b; try { b = await request.json(); } catch (e) { return json({ error: "bad_request" }, 400); }
      const e = cleanEntry(b && b.entry); if (!e) return json({ error: "bad_entry" }, 400);
      if (!u) { // guest: count only, store nothing
        if (SPEAKING.includes(e.test)) return json({ error: "speaking_requires_account" }, 403);
        const n = await guestState(env, request);
        if (n >= GLIMIT) return json({ error: "guest_limit" }, 403);
        return json({ ok: true, guest: { done: n + 1, limit: GLIMIT } }, 200, [await guestCookie(env, n + 1)]);
      }
      if (await limited(env, "hist:u" + u.id, 60, 3600)) return json({ error: "rate" }, 429);
      const raw = JSON.stringify([e.topics, e.mistakes]);
      if (raw.length > 120000) return json({ error: "bad_entry" }, 400);
      const data = e.topics.length || e.mistakes.length ? await pack(raw) : null;
      await env.DB.prepare("INSERT OR IGNORE INTO history(user_id,ts,level,test,score,total,data) VALUES(?,?,?,?,?,?,?)").bind(u.id, e.ts, e.level, e.test, e.score, e.total, data).run();
      return json({ ok: true });
    }
    return json({ error: "method_not_allowed" }, 405);
  } catch (err) { return json({ error: "server_error" }, 500); }
}
