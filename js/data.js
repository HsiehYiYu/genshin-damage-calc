// 資料載入與查詢工具
export const DB = { chars: {}, weapons: {}, artifacts: {}, curves: {}, byKey: {}, weaponByKey: {}, setByKey: {} };

export async function loadData() {
  const [chars, weapons, artifacts, curves] = await Promise.all(
    ['chars', 'weapons', 'artifacts', 'curves'].map(n => fetch(`data/${n}.json`).then(r => r.json()))
  );
  Object.assign(DB, { chars, weapons, artifacts, curves });
  for (const [id, c] of Object.entries(chars)) { c.id = id; if (!c.traveler) DB.byKey[c.key] = c; }
  for (const [id, w] of Object.entries(weapons)) { w.id = id; DB.weaponByKey[w.key] = w; }
  for (const [id, a] of Object.entries(artifacts)) { a.id = id; DB.setByKey[a.key] = a; }
}

export const ELEM_ZH = { pyro: '火', hydro: '水', cryo: '冰', electro: '雷', anemo: '風', geo: '岩', dendro: '草', physical: '物理' };
export const ELEMS = ['pyro', 'hydro', 'cryo', 'electro', 'anemo', 'geo', 'dendro'];
export const WEAPON_ZH = { sword: '單手劍', claymore: '雙手劍', polearm: '長柄武器', bow: '弓', catalyst: '法器' };
export const CAT_ZH = { na: '普通攻擊', ca: '重擊', plunge: '下落攻擊', e: '元素戰技', q: '元素爆發' };

export function iconUrl(name) { return name ? `https://enka.network/ui/${name}.png` : ''; }

// 突破階段：依等級推算（邊界等級視為已突破，與遊戲中練滿的常見狀況一致）
function promoAt(promo, level, ascended = true) {
  for (let i = promo.length - 2; i >= 0; i--) {
    if (level > promo[i].maxlevel) return promo[i + 1];
    if (level === promo[i].maxlevel) return ascended ? promo[i + 1] : promo[i];
  }
  return promo[0];
}

// 角色本身的基礎數值（不含武器）
export function charBaseStats(c, level, ascended = true) {
  const s = c.stats, cv = DB.curves.char[level];
  const p = promoAt(s.promo, level, ascended);
  const out = {
    hp: s.base.hp * cv[s.curve.hp] + (p.hp || 0),
    atk: s.base.attack * cv[s.curve.attack] + (p.attack || 0),
    def: s.base.defense * cv[s.curve.defense] + (p.defense || 0),
    spec: s.spec, specVal: p.specialized || 0,
  };
  if (s.spec === 'FIGHT_PROP_CRITICAL') out.specVal += s.base.critrate || 0;
  if (s.spec === 'FIGHT_PROP_CRITICAL_HURT') out.specVal += s.base.critdmg || 0;
  return out;
}

export function weaponStats(w, level, ascended = true) {
  const cv = DB.curves.weapon[level];
  const p = promoAt(w.promo, level, ascended);
  return {
    atk: w.base.attack * cv[w.curve.attack] + (p.attack || 0),
    spec: w.spec,
    specVal: w.base.specialized ? w.base.specialized * cv[w.curve.specialized] : 0,
  };
}

// 遊戲屬性代號 → 計算器欄位
export const PROP_KEY = {
  FIGHT_PROP_HP_PERCENT: 'hpPct', FIGHT_PROP_ATTACK_PERCENT: 'atkPct', FIGHT_PROP_DEFENSE_PERCENT: 'defPct',
  FIGHT_PROP_CRITICAL: 'cr', FIGHT_PROP_CRITICAL_HURT: 'cd', FIGHT_PROP_CHARGE_EFFICIENCY: 'er',
  FIGHT_PROP_ELEMENT_MASTERY: 'em', FIGHT_PROP_HEAL_ADD: 'heal', FIGHT_PROP_PHYSICAL_ADD_HURT: 'physical',
  FIGHT_PROP_FIRE_ADD_HURT: 'pyro', FIGHT_PROP_WATER_ADD_HURT: 'hydro', FIGHT_PROP_ICE_ADD_HURT: 'cryo',
  FIGHT_PROP_ELEC_ADD_HURT: 'electro', FIGHT_PROP_WIND_ADD_HURT: 'anemo', FIGHT_PROP_ROCK_ADD_HURT: 'geo',
  FIGHT_PROP_GRASS_ADD_HURT: 'dendro', FIGHT_PROP_HP: 'hpFlat', FIGHT_PROP_ATTACK: 'atkFlat', FIGHT_PROP_DEFENSE: 'defFlat',
};

// 天賦：取得某一列（依名稱關鍵字）的第 n 個參數，在指定等級
export function talentRow(c, t, nameIncludes) {
  const tb = c.talents && c.talents[t];
  if (!tb) return null;
  return tb.rows.find(r => r.n.includes(nameIncludes)) || null;
}
export function rowParam(row, level, n = 0) {
  if (!row) return 0;
  const keys = Object.keys(row.p).sort((a, b) => a - b);
  const arr = row.p[keys[n]];
  if (!arr || !arr.length) return 0;
  return arr[Math.min(Math.max(level, 1), arr.length) - 1];
}
export function tv(unit, t, nameIncludes, n = 0) {
  return rowParam(talentRow(unit.c, t, nameIncludes), unit.tl[t], n);
}
