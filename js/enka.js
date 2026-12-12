// 從 Enka.Network 讀取展示櫃
// 先直接連線；若瀏覽器擋下（跨網域限制），改走公開的轉送服務。
import { RELAY_URL } from './config.js';
const API = uid => `https://enka.network/api/uid/${uid}/`;
const ROUTES = [
  ...(RELAY_URL ? [{ name: '自己的轉送站', url: (u, uid) => `${RELAY_URL.replace(/\/$/, '')}/uid/${uid}` }] : []),
  { name: '直連', url: u => u },
  { name: '通道A', url: u => `https://api.cors.lol/?url=${encodeURIComponent(u)}` },
  { name: '通道B', url: u => `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(u)}` },
  { name: '通道C', url: u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
  { name: '通道D', url: u => `https://api.allorigins.win/get?url=${encodeURIComponent(u)}`, wrapped: true },
  { name: '通道E', url: u => `https://corsproxy.io/?url=${encodeURIComponent(u)}` },
];

function fetchWithTimeout(url, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  return fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(timer));
}

const ERR = {
  400: 'UID 格式不正確',
  404: '找不到這個 UID 的玩家',
  424: '遊戲正在維護或 Enka 暫時讀不到資料，請稍後再試',
  429: '查詢太頻繁了，請等一下再試',
  500: 'Enka 伺服器出錯，請稍後再試',
  503: 'Enka 暫時無法使用，請稍後再試',
};

export async function fetchShowcase(uid, onStep) {
  uid = String(uid).trim();
  if (!/^\d{9,10}$/.test(uid)) throw new Error('UID 應該是 9 到 10 位數字');
  const cacheKey = 'enka:' + uid;
  try {
    const c = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (c && Date.now() < c.until) return { ...c.data, cached: true };
  } catch (e) { /* 忽略 */ }

  const log = [];
  for (let i = 0; i < ROUTES.length; i++) {
    onStep && onStep(i);
    const route = ROUTES[i];
    try {
      const res = await fetchWithTimeout(route.url(API(uid), uid), 12000);
      if (!res.ok) {
        if (ERR[res.status] && [400, 404, 424, 429].includes(res.status) && (route.name === '直連' || route.name === '自己的轉送站')) throw Object.assign(new Error(ERR[res.status]), { final: true });
        log.push(`${route.name}：${res.status}`); continue;
      }
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch (e) { log.push(`${route.name}：不是資料`); continue; }
      if (route.wrapped) {
        const st = data.status && data.status.http_code;
        if (st && st !== 200) { if ([400, 404, 424, 429].includes(st)) throw Object.assign(new Error(ERR[st]), { final: true }); log.push(`${route.name}：${st}`); continue; }
        try { data = JSON.parse(data.contents || 'null'); } catch (e) { log.push(`${route.name}：不是資料`); continue; }
      }
      if (!data || !data.playerInfo) { log.push(`${route.name}：格式不對`); continue; }
      const ttl = Math.max(Number(data.ttl) || 60, 60);
      try { localStorage.setItem(cacheKey, JSON.stringify({ until: Date.now() + ttl * 1000, data })); } catch (e) { /* 空間不足時略過 */ }
      return data;
    } catch (e) {
      if (e.final) throw e;
      log.push(`${route.name}：${e.name === 'AbortError' ? '逾時' : '被擋下'}`);
    }
  }
  throw new Error('連不上 Enka（' + log.join('、') + '）。可以改用下方「貼上資料」');
}

export function parsePasted(text) {
  const data = JSON.parse(text);
  if (!data.avatarInfoList && !data.playerInfo) throw new Error('看不出這是展示櫃資料');
  return data;
}
