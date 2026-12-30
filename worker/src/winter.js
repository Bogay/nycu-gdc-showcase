import { DurableObject } from 'cloudflare:workers';

/* 2026 冬季展（/2026-winter/）的瀏覽次數。跟夏季展的 VIEWS_KV 完全分開。
   GET  /2026-winter/api/views      → { "作品代號": 12, ... }
   POST /2026-winter/api/views/:id  → 那件作品加一，回傳新的全部數字
   只存「作品代號 → 次數」，不存 IP、時間或任何訪客資料。

   不用 KV 的原因：活動當天會有很多人同時點同一件作品，KV 先讀再寫會漏算，
   免費方案一天也只能寫 1000 次。 */

export const WINTER = '/2026-winter';

export class WinterViews extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS views (id TEXT PRIMARY KEY, n INTEGER NOT NULL) WITHOUT ROWID');
  }
  all() { return Object.fromEntries(this.ctx.storage.sql.exec('SELECT id, n FROM views').toArray().map(r => [r.id, r.n])); }
  add(id) { this.ctx.storage.sql.exec('INSERT INTO views VALUES (?, 1) ON CONFLICT(id) DO UPDATE SET n = n + 1', id); return this.all(); }
}

// 只收 data.js 裡真的有的作品代號，換作品時不用改這個檔案
let ids;
async function known(env, url) {
  if (!ids) {
    const res = await env.ASSETS.fetch(new URL(WINTER + '/data.js', url));
    if (!res.ok) return new Set();
    ids = new Set([...(await res.text()).matchAll(/^\s*id:\s*['"]([\w-]+)['"]/gm)].map(m => m[1]));
  }
  return ids;
}

const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function winter(request, env, url) {
  const m = url.pathname.slice(WINTER.length).match(/^\/api\/views(?:\/([\w-]{1,40}))?$/);
  if (!m) return json({ error: 'Not Found' }, 404);
  const views = env.WINTER_VIEWS.get(env.WINTER_VIEWS.idFromName('all'));
  if (!m[1]) return request.method === 'GET' ? json(await views.all()) : json({ error: 'Method Not Allowed' }, 405);
  if (request.method !== 'POST') return json({ error: 'Method Not Allowed' }, 405);
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Forbidden' }, 403);
  if (!(await known(env, url)).has(m[1])) return json({ error: 'Not Found' }, 404);
  return json(await views.add(m[1]));
}
