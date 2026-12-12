// 傷害公式與最佳出招順序搜尋
import { DB } from './data.js';

export const REACTIONS = {
  none: { name: '不觸發反應' },
  vaporize: { name: '蒸發', kind: 'amp' },
  melt: { name: '融化', kind: 'amp' },
  aggravate: { name: '超激化', kind: 'add', coef: 1.15 },
  spread: { name: '蔓激化', kind: 'add', coef: 1.25 },
};

// 依攻擊元素與隊伍成員，列出可以觸發的反應
export function reactionOptions(elem, team, hitter, aura) {
  const has = e => aura === e || team.some(t => t.elem === e && (t !== hitter || e !== elem));
  const out = [{ key: 'none', mult: 1 }];
  if (elem === 'pyro') { if (has('hydro')) out.push({ key: 'vaporize', mult: 1.5 }); if (has('cryo')) out.push({ key: 'melt', mult: 2 }); }
  if (elem === 'hydro' && has('pyro')) out.push({ key: 'vaporize', mult: 2 });
  if (elem === 'cryo' && has('pyro')) out.push({ key: 'melt', mult: 1.5 });
  if (elem === 'electro' && has('dendro')) out.push({ key: 'aggravate', mult: 1 });
  if (elem === 'dendro' && has('electro')) out.push({ key: 'spread', mult: 1 });
  return out;
}

export function resMul(res) {
  if (res < 0) return 1 - res / 2;
  if (res < 0.75) return 1 - res;
  return 1 / (4 * res + 1);
}

export function defMul(charLv, enemyLv, defRed, defIgnore) {
  const k = Math.max(0, (1 - Math.min(defRed, 1)) * (1 - Math.min(defIgnore, 1)));
  return (charLv + 100) / ((charLv + 100) + (enemyLv + 100) * k);
}

const SUM_KEYS = ['atkPct', 'atkFlat', 'baseAtk', 'hpPct', 'hpFlat', 'defPct', 'defFlat', 'em', 'cr', 'cd', 'dmg', 'flat', 'flatHp', 'flatAtk', 'flatDef', 'multAtk', 'res', 'defRed', 'defIgnore', 'react'];

function zeroEff() { const o = { baseMult: 1, post: [] }; for (const k of SUM_KEYS) o[k] = 0; return o; }

function addEff(acc, e) {
  if (!e) return;
  for (const k of SUM_KEYS) if (e[k]) acc[k] += e[k];
  if (e.baseMult) acc.baseMult *= e.baseMult;
  if (e.post) acc.post.push(e.post);
}

// 作用對象判斷
function appliesTo(b, hitter) {
  if (b.target === 'self') return b.src === hitter;
  if (b.target === 'others') return b.src !== hitter;
  return true; // team / active / enemy
}

// 計算一次出手（含所有段數）的傷害
export function computeHit(S, effs) {
  const u = S.unit, P = u.panel;
  const acc = zeroEff();
  for (const e of effs) addEff(acc, e.eff);
  for (const c of S.custom || []) addEff(acc, c);

  const baseATK = P.baseATK + acc.baseAtk;
  const st = {
    baseATK, baseHP: P.baseHP, baseDEF: P.baseDEF,
    atk: P.atk + acc.baseAtk + baseATK * acc.atkPct + acc.atkFlat,
    hp: P.hp + P.baseHP * acc.hpPct + acc.hpFlat,
    def: P.def + P.baseDEF * acc.defPct + acc.defFlat,
    em: P.em + acc.em, cr: P.cr + acc.cr, cd: P.cd + acc.cd, er: P.er,
    dmg: (P.dmg[S.elem] || 0) + acc.dmg,
  };
  for (const f of acc.post) f(st);
  // 依最終面板換算的固定加傷（例如芙寧娜 6 命：生命值上限的倍率）
  acc.flat += acc.flatHp * st.hp + acc.flatAtk * st.atk + acc.flatDef * st.def;

  const mv = S.move;
  let talentBase = 0;
  for (const tm of mv.terms) talentBase += tm.v * tm.count * st[tm.stat];
  talentBase += acc.multAtk * st.atk * mv.hits;
  const scaled = talentBase * acc.baseMult;

  const R = S.reaction, RD = REACTIONS[R.key];
  const rHits = Math.min(Math.max(S.reactHits || mv.hits, 0), mv.hits);
  let addReact = 0, ampMul = 1;
  if (RD.kind === 'add') {
    const lv = DB.curves.reactLv[Math.min(Math.max(u.level, 1), 100) - 1];
    addReact = RD.coef * lv * (1 + 5 * st.em / (st.em + 1200) + acc.react) * rHits;
  }
  if (RD.kind === 'amp') ampMul = R.mult * (1 + 2.78 * st.em / (st.em + 1400) + acc.react);

  const base = scaled + acc.flat + addReact;
  const dmgMul = 1 + st.dmg;
  const crEff = Math.min(Math.max(st.cr, 0), 1);
  const dMul = defMul(u.level, S.enemy.level, S.enemy.defRed + acc.defRed, acc.defIgnore);
  const resVal = (S.enemy.res[S.elem] ?? S.enemy.resAll) - acc.res;
  const rMul = resMul(resVal);
  // 放大反應只作用在觸發反應的段數上
  const ampFrac = RD.kind === 'amp' ? rHits / mv.hits : 0;
  const amp = 1 + ampFrac * (ampMul - 1);
  const nonCrit = base * dmgMul * dMul * rMul * amp;
  return {
    nonCrit, crit: nonCrit * (1 + st.cd), exp: nonCrit * (1 + crEff * st.cd),
    st, acc,
    parts: { talentBase, baseMult: acc.baseMult, flat: acc.flat, addReact, base, dmgMul, crEff, cd: st.cd, dMul, resVal, rMul, amp, ampMul },
  };
}

// ---- 出招順序 ----
const CAST = { E: 1.0, Q: 1.5 };
const HIT_DELAY = 0.5;

export function hitActionType(mv) { return mv.cat === 'e' ? 'E' : mv.cat === 'q' ? 'Q' : null; }

export function prepare(S, buffs) {
  const hitter = S.unit, hType = hitActionType(S.move);
  const always = [], timed = new Map();
  for (const b of buffs) {
    if (!S.enabled(b) || !appliesTo(b, hitter)) continue;
    if (!b.action) { always.push(b); continue; }
    // 核爆角色自己同一個招式：施放就是這次出手，直接生效
    if (b.src === hitter && b.action === hType) { always.push(b); continue; }
    const id = `${b.src.uid}:${b.action}`;
    if (!timed.has(id)) timed.set(id, { id, src: b.src, type: b.action, cast: CAST[b.action], buffs: [] });
    const a = timed.get(id);
    a.buffs.push(b);
    if (b.cast) a.cast = Math.max(a.cast, b.cast);
  }
  // 核爆角色自己的同類招式不能在出手前另外施放（例如用 Q 打核爆時不能先放 Q）
  return { always, actions: [...timed.values()] };
}

function swirlElem(S) {
  const e = S.elem;
  if (!['pyro', 'hydro', 'electro', 'cryo'].includes(e)) return null;
  return S.team.some(t => t.elem === e) ? e : null;
}

export function evalSeq(S, prep, seq) {
  const t = new Map();
  let acc = HIT_DELAY;
  for (let i = seq.length - 1; i >= 0; i--) { t.set(seq[i].id, acc); acc += seq[i].cast; }
  const ids = new Set(seq.map(a => a.id));
  const ctxBase = { hit: { unit: S.unit, mv: S.move, elem: S.elem, cat: S.move.cat, reaction: S.reaction.key }, team: S.team, swirl: swirlElem(S), seqHas: id => ids.has(id) };
  const effs = [];
  const push = (b, tt) => {
    const ctx = { ...ctxBase, t: tt, o: S.opts(b) };
    const dur = b.durFn ? b.durFn(ctx) : b.dur;
    if (tt > dur) return;
    const eff = b.eff(ctx);
    if (eff) effs.push({ b, eff, t: tt });
  };
  for (const b of prep.always) push(b, 0);
  for (const a of seq) for (const b of a.buffs) push(b, t.get(a.id));
  const r = computeHit(S, effs);
  r.effs = effs; r.times = t;
  return r;
}

// 一樣痛時，需要等待的招式（例如等芙寧娜氣氛值累積）排越前面越好，等待時其他效果才不會先跑掉
const waitPos = seq => { const i = seq.findIndex(a => a.buffs.some(b => b.wait)); return i < 0 ? 99 : i; };

// 搜尋所有出招順序（含不施放某些招式），找期望傷害最高的一組
export function optimize(S, buffs, maxActions = 8) {
  const prep = prepare(S, buffs);
  let acts = prep.actions;
  if (acts.length > maxActions) {
    const full = evalSeq(S, prep, acts).exp;
    acts = acts.map(a => ({ a, v: full - evalSeq(S, prep, acts.filter(x => x !== a)).exp }))
      .sort((x, y) => y.v - x.v).slice(0, maxActions).map(x => x.a);
  }
  let best = null, bestSeq = [], count = 0;
  const used = new Array(acts.length).fill(false), seq = [];
  const visit = () => {
    const r = evalSeq(S, prep, seq); count++;
    const tie = best && Math.abs(r.exp - best.exp) <= 1e-9;
    if (!best || r.exp > best.exp + 1e-9 || (tie && seq.length < bestSeq.length) || (tie && seq.length === bestSeq.length && waitPos(seq) < waitPos(bestSeq))) { best = r; bestSeq = seq.slice(); }
    for (let i = 0; i < acts.length; i++) {
      if (used[i]) continue;
      used[i] = true; seq.push(acts[i]); visit(); seq.pop(); used[i] = false;
    }
  };
  visit();
  // 去掉沒有貢獻的招式
  let trimmed = bestSeq.slice();
  for (const a of bestSeq) {
    const tryS = trimmed.filter(x => x !== a);
    const r = evalSeq(S, prep, tryS);
    if (r.exp >= best.exp - 1e-6) { trimmed = tryS; best = r; }
  }
  bestSeq = trimmed;
  // 每個效果的貢獻：拿掉它之後少多少
  const contrib = best.effs.map(e => {
    const others = best.effs.filter(x => x !== e);
    const r = computeHit(S, others);
    return { b: e.b, t: e.t, eff: e.eff, gain: best.exp - r.exp, pct: best.exp > 0 ? (best.exp - r.exp) / r.exp : 0 };
  });
  const unused = prep.actions.filter(a => !bestSeq.includes(a));
  return { best, seq: bestSeq, contrib, count, unused, prep };
}

export function runAll(S0, buffs) {
  const opts = reactionOptions(S0.elem, S0.team, S0.unit, S0.enemy && S0.enemy.aura);
  const results = opts.map(R => {
    const S = { ...S0, reaction: R };
    return { reaction: R, ...optimize(S, buffs), S };
  });
  results.sort((a, b) => b.best.exp - a.best.exp);
  return results;
}
