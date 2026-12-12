// 角色實例：從展示櫃或手動輸入建立
import { DB, charBaseStats, weaponStats, PROP_KEY, rowParam, ELEMS } from './data.js';

let uidSeq = 1;

export function emptyPanel() {
  const dmg = {}; for (const e of [...ELEMS, 'physical']) dmg[e] = 0;
  return { baseHP: 0, baseATK: 0, baseDEF: 0, hp: 0, atk: 0, def: 0, cr: 0.05, cd: 0.5, er: 1, em: 0, heal: 0, dmg };
}

function effectiveTalents(c, base, cons, extra) {
  const tl = { ...base };
  if (extra) { for (const k of ['na', 'e', 'q']) tl[k] = base[k] + (extra[k] || 0); }
  else {
    if (cons >= 3 && c.c3) tl[c.c3] = Math.min(base[c.c3] + 3, 15);
    if (cons >= 5 && c.c5) tl[c.c5] = Math.min(base[c.c5] + 3, 15);
  }
  return tl;
}

export function finishUnit(u) {
  u.tl = effectiveTalents(u.c, u.tlBase, u.cons, u.tlExtra);
  u.elem = u.c.elem;
  u.name = u.c.name;
  return u;
}

// ---- Enka 展示櫃 ----
const FP = { 1: 'baseHP', 4: 'baseATK', 7: 'baseDEF', 2000: 'hp', 2001: 'atk', 2002: 'def', 20: 'cr', 22: 'cd', 23: 'er', 28: 'em', 26: 'heal' };
const FP_DMG = { 30: 'physical', 40: 'pyro', 41: 'electro', 42: 'hydro', 43: 'dendro', 44: 'anemo', 45: 'geo', 46: 'cryo' };

export function unitFromEnka(av) {
  let cid = String(av.avatarId);
  if ((cid === '10000005' || cid === '10000007') && av.skillDepotId) cid = `${cid}-${av.skillDepotId}`;
  const c = DB.chars[cid];
  if (!c) return null;
  const panel = emptyPanel();
  const fp = av.fightPropMap || {};
  for (const [k, key] of Object.entries(FP)) if (fp[k] !== undefined) panel[key] = fp[k];
  for (const [k, e] of Object.entries(FP_DMG)) if (fp[k] !== undefined) panel.dmg[e] = fp[k];

  // 天賦：依技能順序（普攻、戰技、爆發）讀取，再加上命座帶來的額外等級
  const order = c.skillOrder || Object.keys(av.skillLevelMap || {}).map(Number).sort((a, b) => a - b);
  const keys = ['na', 'e', 'q'];
  const tlBase = { na: 1, e: 1, q: 1 }, tlExtra = { na: 0, e: 0, q: 0 };
  order.forEach((sid, i) => {
    if (i > 2) return;
    tlBase[keys[i]] = (av.skillLevelMap || {})[sid] || 1;
    const proud = c.proudMap && c.proudMap[sid];
    if (proud && av.proudSkillExtraLevelMap) tlExtra[keys[i]] = av.proudSkillExtraLevelMap[proud] || 0;
  });
  const cons = (av.talentIdList || []).length;
  // 若展示櫃沒有提供額外等級資訊，改用命座推算
  const hasExtra = av.proudSkillExtraLevelMap && Object.keys(av.proudSkillExtraLevelMap).length > 0;

  let weapon = null; const sets = {}; const arts = [];
  for (const eq of av.equipList || []) {
    if (eq.weapon) {
      const w = DB.weapons[String(eq.itemId)];
      const refine = eq.weapon.affixMap ? Object.values(eq.weapon.affixMap)[0] + 1 : 1;
      weapon = { w, id: String(eq.itemId), level: eq.weapon.level || 1, refine, name: w ? w.name : '未知武器' };
    } else if (eq.reliquary) {
      const m = (eq.flat && eq.flat.icon || '').match(/RelicIcon_(\d+)_/);
      if (m) sets[m[1]] = (sets[m[1]] || 0) + 1;
      arts.push(eq);
    }
  }
  const level = Number(av.propMap && av.propMap['4001'] && av.propMap['4001'].val) || 90;
  return finishUnit({
    uid: 'u' + (uidSeq++), src: 'enka', cid, c, level, cons, tlBase, tlExtra: hasExtra ? tlExtra : null,
    weapon, sets: setsByKey(sets), panel,
  });
}

function setsByKey(sets) {
  const out = {};
  for (const [id, n] of Object.entries(sets)) { const a = DB.artifacts[id]; if (a) out[a.key] = n; }
  return out;
}

// ---- 手動加入 ----
// 依角色與武器推算基礎數值；面板數值由玩家照遊戲中的屬性頁填寫
export function defaultPanelFor(cid, level, weaponId, wLevel) {
  const c = DB.chars[cid]; const w = DB.weapons[weaponId];
  const cb = charBaseStats(c, level);
  const ws = w ? weaponStats(w, wLevel) : { atk: 0, spec: null, specVal: 0 };
  const p = emptyPanel();
  p.baseHP = cb.hp; p.baseATK = cb.atk + ws.atk; p.baseDEF = cb.def;
  p.hp = p.baseHP; p.atk = p.baseATK; p.def = p.baseDEF;
  for (const [spec, val] of [[cb.spec, cb.specVal], [ws.spec, ws.specVal]]) {
    const k = PROP_KEY[spec]; if (!k || !val) continue;
    if (k === 'hpPct') p.hp += p.baseHP * val; else if (k === 'atkPct') p.atk += p.baseATK * val;
    else if (k === 'defPct') p.def += p.baseDEF * val; else if (k in p.dmg) p.dmg[k] += val;
    else if (k === 'cr' || k === 'cd' || k === 'er' || k === 'em' || k === 'heal') p[k] += val;
  }
  return p;
}

export function manualUnit(f) {
  const c = DB.chars[f.cid];
  const w = DB.weapons[f.weaponId];
  return finishUnit({
    uid: f.uid || 'm' + (uidSeq++), src: 'manual', cid: f.cid, c, level: f.level, cons: f.cons,
    tlBase: { na: f.tlNa, e: f.tlE, q: f.tlQ }, tlExtra: null,
    weapon: w ? { w, id: f.weaponId, level: f.wLevel, refine: f.refine, name: w.name } : null,
    sets: f.set4 ? { [f.set4]: 4 } : {}, panel: f.panel, form: f,
  });
}

// ---- 招式清單：把天賦表裡的傷害列轉成可選的招式 ----
const STAT_WORDS = [['攻擊力', 'atk'], ['生命值上限', 'hp'], ['最大生命值', 'hp'], ['生命值', 'hp'], ['防禦力', 'def'], ['元素精通', 'em']];
const SKIP = ['治療', '吸收', '消耗', '提升', '提高', '加成', '降低', '比例', '回復', '恢復', '時間', '能量', '次數', '層數', '上限', '間隔', '冷卻', '轉化', '流失', '減傷'];

function parseTerms(fmt, row, level) {
  const terms = [];
  const re = /\{param(\d+):([A-Z0-9]+)\}([^{+/*×]*)(?:[*×](\d+))?/g;
  let m;
  while ((m = re.exec(fmt))) {
    if (!m[2].includes('P')) return null;
    const arr = row.p[m[1]]; if (!arr) return null;
    const val = arr[Math.min(level, arr.length) - 1];
    let stat = 'atk';
    for (const [w, s] of STAT_WORDS) if (m[3].includes(w)) { stat = s; break; }
    terms.push({ v: val, stat, count: m[4] ? Number(m[4]) : 1 });
  }
  return terms.length ? terms : null;
}

function catOf(t, name) {
  // 例如瑪薇卡的馳輪車：寫在戰技裡，但算普通攻擊／重擊傷害
  if (t === 'e' && name.includes('普通攻擊')) return 'na';
  if (t === 'e' && name.includes('重擊')) return 'ca';
  if (t === 'e' && name.includes('墜地衝擊')) return 'plunge';
  if (t === 'e') return 'e';
  if (t === 'q') return 'q';
  if (/墜|下落|低空|高空/.test(name)) return 'plunge';
  if (/^[一二三四五六七八九十]+段傷害/.test(name)) return 'na';
  return 'ca';
}

export function listMoves(u) {
  const out = [];
  for (const t of ['na', 'e', 'q']) {
    const tb = u.c.talents[t]; if (!tb) continue;
    tb.rows.forEach((row, ri) => {
      if (!(row.n.includes('傷害') || row.n.includes('瞄準射擊')) || SKIP.some(s => row.n.includes(s))) return;
      const level = u.tl[t];
      const names = row.n.includes('/') && row.f.includes('/') ? row.n.replace(/傷害$/, '').split('/') : [row.n];
      const fmts = names.length > 1 ? row.f.split('/') : [row.f];
      if (names.length > 1 && fmts.length !== names.length) return;
      names.forEach((nm, i) => {
        const terms = parseTerms(fmts[i], row, level); if (!terms) return;
        const name = names.length > 1 ? nm + (nm.endsWith('傷害') ? '' : '傷害') : nm;
        // 同屬性多個「+」視為多段傷害；不同屬性相加視為同一段
        const sameStat = terms.every(x => x.stat === terms[0].stat);
        const hits = (sameStat ? terms.length : 1) * Math.max(...terms.map(x => x.count));
        out.push({ id: `${t}:${ri}:${i}`, t, cat: catOf(t, name), name, tname: tb.name, terms, hits, level });
      });
    });
  }
  return out;
}

// 常駐或技能期間會附魔的角色，普攻預設用自身元素
const INFUSE = { hutao: 1, alhaitham: 1, kamisatoayaka: 1, diluc: 1, xiao: 1, wanderer: 1, aratakiitto: 1, noelle: 1, keqing: 1, yoimiya: 1, chongyun: 1, mavuika: 1, kinich: 1, arlecchino: 1, wriothesley: 1, neuvillette: 1, cyno: 1, dehya: 1 };
export function defaultHitElem(u, mv) {
  if (mv.t !== 'na') return u.elem;
  if (INFUSE[u.c.key]) return u.elem;
  if (u.c.key === 'furina' && u.cons >= 6) return u.elem; // 6 命：萬眾矚目期間普攻轉水
  if (u.c.weapon === 'bow' && mv.cat === 'ca' && mv.name !== '瞄準射擊') return u.elem;
  if (u.c.weapon === 'catalyst') return u.elem;
  if (mv.name.includes('滿蓄力') || mv.name.includes('破局矢') || mv.name.includes('霜華') || mv.name.includes('二段蓄力')) return u.elem;
  return 'physical';
}
