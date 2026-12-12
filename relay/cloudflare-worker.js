// Cloudflare Worker：只替這個計算器轉送 Enka 展示櫃資料。
// 只接受 /uid/數字 這種網址，其他一律拒絕，也只回應來自你的 GitHub Pages 的請求。
const ALLOWED_ORIGIN = 'https://hsiehyiyu.github.io';

export default {
  async fetch(request) {
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    const m = new URL(request.url).pathname.match(/^\/uid\/(\d{9,10})\/?$/);
    if (!m || request.method !== 'GET') return new Response('Not found', { status: 404, headers: cors });
    const res = await fetch(`https://enka.network/api/uid/${m[1]}/`, {
      headers: { 'User-Agent': 'genshin-damage-calc/1.0 (Cloudflare Worker)' },
      cf: { cacheTtl: 60, cacheEverything: true },
    });
    return new Response(res.body, {
      status: res.status,
      headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' },
    });
  },
};
