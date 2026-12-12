import { DB, loadData, ELEM_ZH, ELEMS, WEAPON_ZH, CAT_ZH, iconUrl, charBaseStats, weaponStats } from './data.js';
import { unitFromEnka, manualUnit, defaultPanelFor, listMoves, defaultHitElem, emptyPanel } from './units.js';
import { buildBuffs, MODELLED } from './buffs.js';
import { runAll, REACTIONS, hitActionType } from './engine.js';
import { fetchShowcase, parsePasted } from './enka.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = n => Math.round(n).toLocaleString('zh-TW');
const pct = (n, d = 1) => (n * 100).toFixed(d) + '%';

const STORE = 'gdc:v1';
const state = { roster: [], team: [], hitter: null, move: null, elem: null, reactHits: 0, enemy: { level: 100, res: 10, defRed: 0, aura: '' }, buffState: {}, custom: [], seq: 1, player: null };
let units = new Map();

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* 略過 */ }
}
function load() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) { /* 略過 */ }
}

function rebuildUnits() {
  units = new Map();
  for (const r of state.roster) {
    let u = null;
    try {
      u = r.kind === 'enka' ? unitFromEnka(r.av) : manualUnit({ ...r.f, panel: r.f.panel });
    } catch (e) { u = null; }
    if (u) { u.uid = r.id; units.set(r.id, u); }
  }
  state.team = state.team.filter(id => units.has(id));
  if (state.hitter && !state.team.includes(state.hitter)) state.hitter = null;
}

// ================= 展示櫃 =================
async function onFetch() {
  const uid = $('#uid').value.trim();
  const msg = $('#fetchMsg');
  msg.className = 'msg'; msg.textContent = '讀取中…';
  $('#fetchBtn').disabled = true;
  try {
    const data = await fetchShowcase(uid, i => { if (i > 0) msg.textContent = `直接連線不行，改走備用通道（${i}）…`; });
    importShowcase(data);
  } catch (e) {
    msg.className = 'msg err'; msg.textContent = e.message;
    $('#pasteBox').open = true;
    $('#pasteLink').href = `https://enka.network/api/uid/${encodeURIComponent(uid)}/`;
  } finally { $('#fetchBtn').disabled = false; }
}

function importShowcase(data) {
  const msg = $('#fetchMsg');
  const list = data.avatarInfoList || [];
  const p = data.playerInfo || {};
  state.player = { name: p.nickname || '', level: p.level || '', uid: data.uid || $('#uid').value.trim() };
  if (!list.length) {
    msg.className = 'msg err';
    msg.textContent = '這位玩家的展示櫃沒有公開角色詳情。請在遊戲的「個人資料」裡開啟「顯示角色詳情」，或用下方手動加入。';
    renderAll(); return;
  }
  // 移除舊的展示櫃角色，再加入新的
  state.roster = state.roster.filter(r => r.kind !== 'enka');
  let skipped = 0;
  for (const av of list) {
    const u = unitFromEnka(av);
    if (!u) { skipped++; continue; }
    state.roster.push({ id: 'r' + (state.seq++), kind: 'enka', av });
  }
  rebuildUnits();
  msg.className = 'msg ok';
  msg.textContent = `讀到 ${esc(state.player.name)} 的 ${list.length - skipped} 名角色` + (data.cached ? '（使用剛才的暫存資料）' : '') + (skipped ? `，有 ${skipped} 名角色資料庫還沒有` : '');
  save(); renderAll();
}

function onPaste() {
  const msg = $('#fetchMsg');
  try { importShowcase(parsePasted($('#pasteText').value)); $('#pasteText').value = ''; }
  catch (e) { msg.className = 'msg err'; msg.textContent = '貼上的資料看不懂：' + e.message; }
}

// ================= 角色清單 =================
function unitCard(u, inTeam) {
  const w = u.weapon;
  const sets = Object.entries(u.sets || {}).filter(([, n]) => n >= 2).map(([k, n]) => `${esc(DB.setByKey[k]?.name || k)}×${n}`).join('、');
  return `<div class="card ${inTeam ? 'in' : ''}" data-id="${u.uid}">
    <img class="ic e-${u.elem}" src="${iconUrl(u.c.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
    <div class="info">
      <div class="nm">${esc(u.name)} <span class="tag e-${u.elem}">${ELEM_ZH[u.elem]}</span></div>
      <div class="sub">Lv.${u.level}・${u.cons} 命・天賦 ${u.tl.na}/${u.tl.e}/${u.tl.q}</div>
      <div class="sub">${w ? `${esc(w.name)} Lv.${w.level} 精煉 ${w.refine}` : '沒有武器資料'}</div>
      ${sets ? `<div class="sub">${sets}</div>` : ''}
      <div class="sub src">${u.src === 'enka' ? '展示櫃' : '手動加入'}</div>
    </div>
    <div class="acts">
      <button class="sm ${inTeam ? '' : 'pri'}" data-act="team">${inTeam ? '移出隊伍' : '加入隊伍'}</button>
      <button class="sm" data-act="edit">${u.src === 'enka' ? '複製修改' : '編輯'}</button>
      <button class="sm ghost" data-act="del">刪除</button>
    </div>
  </div>`;
}

function renderRoster() {
  const box = $('#roster');
  const list = state.roster.map(r => units.get(r.id)).filter(Boolean);
  box.innerHTML = list.length ? list.map(u => unitCard(u, state.team.includes(u.uid))).join('') : '<p class="hint">還沒有角色。輸入 UID 讀取展示櫃，或按「手動加入角色」。</p>';
}

function onRosterClick(e) {
  const btn = e.target.closest('button[data-act]'); if (!btn) return;
  const id = btn.closest('.card').dataset.id;
  const act = btn.dataset.act;
  if (act === 'team') {
    if (state.team.includes(id)) state.team = state.team.filter(x => x !== id);
    else if (state.team.length >= 4) { alert('隊伍最多 4 名角色'); return; }
    else {
      const cid = units.get(id).cid.split('-')[0];
      if (state.team.some(x => units.get(x).cid.split('-')[0] === cid)) { alert('同一名角色不能重複放進隊伍'); return; }
      state.team.push(id);
    }
    if (!state.team.includes(state.hitter)) state.hitter = state.team[0] || null;
  } else if (act === 'del') {
    if (!confirm('確定要刪除這名角色嗎？')) return;
    state.roster = state.roster.filter(r => r.id !== id);
    state.team = state.team.filter(x => x !== id);
    if (state.hitter === id) state.hitter = state.team[0] || null;
  } else if (act === 'edit') {
    openForm(units.get(id));
    return;
  }
  save(); renderAll();
}

// ================= 手動加入 =================
let editingId = null;

function charOptions() {
  const by = {};
  for (const c of Object.values(DB.chars)) (by[c.elem] = by[c.elem] || []).push(c);
  return ELEMS.map(e => by[e] ? `<optgroup label="${ELEM_ZH[e]}">${by[e].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>` : '').join('');
}
function weaponOptions(type, sel) {
  return Object.values(DB.weapons).filter(w => w.type === type).sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name, 'zh-Hant'))
    .map(w => `<option value="${w.id}" ${w.id === sel ? 'selected' : ''}>${'★'.repeat(w.rarity)} ${esc(w.name)}</option>`).join('');
}
function setOptions(sel) {
  return '<option value="">（沒有四件套或不在意）</option>' + Object.values(DB.artifacts).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
    .map(a => `<option value="${a.key}" ${a.key === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
}

const PANEL_FIELDS = [
  ['hp', '生命值上限', 1], ['atk', '攻擊力', 1], ['def', '防禦力', 1], ['em', '元素精通', 1],
  ['cr', '暴擊率（%）', 100], ['cd', '暴擊傷害（%）', 100], ['er', '元素充能效率（%）', 100],
];

function openForm(u) {
  editingId = u && u.src === 'manual' ? u.uid : null;
  const f = $('#form');
  const cidSel = $('#fChar');
  cidSel.innerHTML = charOptions();
  if (u) cidSel.value = u.cid; else if (!cidSel.value) cidSel.selectedIndex = 0;
  $('#fLevel').value = u ? u.level : 90;
  $('#fCons').value = u ? u.cons : 0;
  $('#fNa').value = u ? u.tlBase.na : 9; $('#fE').value = u ? u.tlBase.e : 9; $('#fQ').value = u ? u.tlBase.q : 9;
  refreshWeaponSelect(u && u.weapon ? u.weapon.id : null);
  $('#fWLevel').value = u && u.weapon ? u.weapon.level : 90;
  $('#fRefine').value = u && u.weapon ? u.weapon.refine : 1;
  $('#fSet').innerHTML = setOptions(u ? Object.entries(u.sets || {}).find(([, n]) => n >= 4)?.[0] : '');
  if (u) fillPanel(u.panel); else fillDefaults();
  $('#formTitle').textContent = editingId ? '編輯角色' : (u ? '複製展示櫃角色並修改' : '手動加入角色');
  f.showModal();
}

function refreshWeaponSelect(sel) {
  const c = DB.chars[$('#fChar').value];
  const s = $('#fWeapon');
  s.innerHTML = weaponOptions(c.weapon, sel);
  if (!sel) {
    // 預設選第一把五星
    const first = [...s.options].find(o => o.textContent.startsWith('★★★★★')) || s.options[0];
    if (first) s.value = first.value;
  }
}

function fillPanel(p) {
  for (const [k, , m] of PANEL_FIELDS) $('#p_' + k).value = +(p[k] * m).toFixed(m === 100 ? 1 : 0);
  const c = DB.chars[$('#fChar').value];
  $('#p_dmg').value = +((p.dmg[c.elem] || 0) * 100).toFixed(1);
  $('#p_phys').value = +((p.dmg.physical || 0) * 100).toFixed(1);
  $('#fBase').textContent = `基礎數值（自動推算）：生命值 ${fmt(p.baseHP)}、攻擊力 ${fmt(p.baseATK)}、防禦力 ${fmt(p.baseDEF)}`;
  $('#form').dataset.base = JSON.stringify({ baseHP: p.baseHP, baseATK: p.baseATK, baseDEF: p.baseDEF });
}

function fillDefaults() {
  const p = defaultPanelFor($('#fChar').value, clampInt($('#fLevel').value, 1, 100), $('#fWeapon').value, clampInt($('#fWLevel').value, 1, 100));
  fillPanel(p);
}

function clampInt(v, lo, hi) { v = parseInt(v, 10); return isNaN(v) ? lo : Math.min(Math.max(v, lo), hi); }
function num(v, d = 0) { v = parseFloat(v); return isNaN(v) ? d : v; }

function onFormSave(e) {
  e.preventDefault();
  const cid = $('#fChar').value, c = DB.chars[cid];
  const level = clampInt($('#fLevel').value, 1, 100);
  const weaponId = $('#fWeapon').value, wLevel = clampInt($('#fWLevel').value, 1, 100);
  // 基礎數值依目前選的角色、等級、武器重新推算
  const def = defaultPanelFor(cid, level, weaponId, wLevel);
  const panel = emptyPanel();
  panel.baseHP = def.baseHP; panel.baseATK = def.baseATK; panel.baseDEF = def.baseDEF;
  for (const [k, , m] of PANEL_FIELDS) panel[k] = num($('#p_' + k).value) / m;
  panel.dmg[c.elem] = num($('#p_dmg').value) / 100;
  panel.dmg.physical = num($('#p_phys').value) / 100;
  const f = {
    cid, level, cons: clampInt($('#fCons').value, 0, 6),
    tlNa: clampInt($('#fNa').value, 1, 10), tlE: clampInt($('#fE').value, 1, 10), tlQ: clampInt($('#fQ').value, 1, 10),
    weaponId, wLevel, refine: clampInt($('#fRefine').value, 1, 5), set4: $('#fSet').value || null, panel,
  };
  if (editingId) {
    const r = state.roster.find(x => x.id === editingId); r.f = f;
  } else {
    state.roster.push({ id: 'r' + (state.seq++), kind: 'manual', f });
  }
  $('#form').close();
  rebuildUnits(); save(); renderAll();
}

// ================= 隊伍與核爆 =================
function renderTeam() {
  const slots = [0, 1, 2, 3].map(i => {
    const u = units.get(state.team[i]);
    if (!u) return `<div class="slot empty">空位</div>`;
    return `<div class="slot ${state.hitter === u.uid ? 'hit' : ''}" data-id="${u.uid}">
      <img class="ic e-${u.elem}" src="${iconUrl(u.c.icon)}" alt="" onerror="this.style.visibility='hidden'">
      <div>${esc(u.name)}</div><div class="sub">${u.cons} 命</div>
      ${MODELLED.includes(u.c.key) ? '' : '<div class="sub warn">增益未建模</div>'}
    </div>`;
  }).join('');
  $('#team').innerHTML = slots;

  const hs = $('#hitter');
  hs.innerHTML = state.team.map(id => `<option value="${id}" ${id === state.hitter ? 'selected' : ''}>${esc(units.get(id).name)}</option>`).join('') || '<option value="">（先把角色加入隊伍）</option>';
  renderMoves();
}

function hitterUnit() { return units.get(state.hitter); }

function renderMoves() {
  const u = hitterUnit();
  const ms = $('#move');
  if (!u) { ms.innerHTML = ''; $('#elem').innerHTML = ''; renderBuffs(); return; }
  const moves = listMoves(u);
  if (!moves.some(m => m.id === state.move)) {
    const pref = moves.find(m => m.cat === 'q') || moves[0];
    state.move = pref ? pref.id : null; state.elem = null;
  }
  const groups = {};
  for (const m of moves) (groups[m.t] = groups[m.t] || []).push(m);
  ms.innerHTML = ['na', 'e', 'q'].filter(t => groups[t]).map(t => `<optgroup label="${esc(groups[t][0].tname)}">${groups[t].map(m =>
    `<option value="${m.id}" ${m.id === state.move ? 'selected' : ''}>${esc(m.name)}（${CAT_ZH[m.cat]}${m.hits > 1 ? `，${m.hits} 段` : ''}）</option>`).join('')}</optgroup>`).join('');
  const mv = moves.find(m => m.id === state.move);
  const de = mv ? defaultHitElem(u, mv) : u.elem;
  if (!state.elem) state.elem = de;
  $('#elem').innerHTML = [...ELEMS, 'physical'].map(e => `<option value="${e}" ${e === state.elem ? 'selected' : ''}>${ELEM_ZH[e]}${e === de ? '（預設）' : ''}</option>`).join('');
  $('#moveInfo').textContent = mv ? `倍率：${mv.terms.map(t => `${(t.v * 100).toFixed(1)}% ${({ atk: '攻擊力', hp: '生命值', def: '防禦力', em: '元素精通' })[t.stat]}${t.count > 1 ? `×${t.count}` : ''}`).join(' + ')}（天賦 Lv.${mv.level}）` : '';
  $('#reactHits').max = mv ? mv.hits : 1;
  $('#reactHitsRow').hidden = !mv || mv.hits <= 1;
  if (mv && (!state.reactHits || state.reactHits > mv.hits)) state.reactHits = mv.hits;
  $('#reactHits').value = state.reactHits || 1;
  renderBuffs();
}

// ================= 增益清單 =================
let currentBuffs = [];
function teamUnits() { return state.team.map(id => units.get(id)).filter(Boolean); }

function buffKey(b) { return `${b.src.cid}|${b.id.split(':').slice(1).join(':')}`; }
function bstate(b) {
  const k = buffKey(b);
  if (!state.buffState[k]) state.buffState[k] = { on: b.on, o: {} };
  const s = state.buffState[k];
  for (const op of b.opts) if (s.o[op.k] === undefined) s.o[op.k] = op.def;
  return s;
}

function renderBuffs() {
  const team = teamUnits();
  currentBuffs = team.length ? buildBuffs(team) : [];
  const hitter = hitterUnit();
  const box = $('#buffs');
  if (!team.length) { box.innerHTML = '<p class="hint">組好隊伍後，這裡會列出隊友能提供的增傷與減抗。</p>'; return; }
  const bySrc = new Map();
  for (const b of currentBuffs) { if (!bySrc.has(b.src)) bySrc.set(b.src, []); bySrc.get(b.src).push(b); }
  const ACT = { E: '元素戰技', Q: '元素爆發' };
  let html = '';
  for (const u of team) {
    const list = bySrc.get(u) || [];
    html += `<div class="bsrc"><div class="bh"><img class="ic sm e-${u.elem}" src="${iconUrl(u.c.icon)}" alt="" onerror="this.style.visibility='hidden'"> ${esc(u.name)}${u === hitter ? '<span class="tag">核爆</span>' : ''}</div>`;
    if (!list.length) html += `<p class="hint">${MODELLED.includes(u.c.key) ? '這個隊伍組合下沒有可用的增益。' : '這名角色的增益還沒建模，可以用最下面的「自訂增益」補上。'}</p>`;
    for (const b of list) {
      const s = bstate(b);
      const notForHitter = (b.target === 'self' && b.src !== hitter) || (b.target === 'others' && b.src === hitter);
      html += `<label class="buff ${notForHitter ? 'dim' : ''}" data-k="${esc(buffKey(b))}">
        <input type="checkbox" data-role="on" ${s.on ? 'checked' : ''}>
        <span class="bn">${esc(b.name)}${b.action ? `<span class="tag">${ACT[b.action]}・${b.dur === Infinity ? '' : b.dur + ' 秒'}</span>` : '<span class="tag">常駐</span>'}${notForHitter ? '<span class="tag warn">對這次核爆無效</span>' : ''}</span>
        <span class="bd">${esc(b.desc || '')}</span>
        ${b.opts.map(op => optInput(op, s.o[op.k])).join('')}
      </label>`;
    }
    html += '</div>';
  }
  box.innerHTML = html;
}

function optInput(op, v) {
  if (op.type === 'bool') return `<span class="opt"><input type="checkbox" data-role="opt" data-o="${op.k}" ${v ? 'checked' : ''}> ${esc(op.label)}</span>`;
  if (op.type === 'select') return `<span class="opt">${esc(op.label)} <select data-role="opt" data-o="${op.k}">${op.choices.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></span>`;
  return `<span class="opt">${esc(op.label)} <input type="number" data-role="opt" data-o="${op.k}" value="${v}" min="${op.min ?? ''}" max="${op.max ?? ''}" style="width:5em"></span>`;
}

function onBuffChange(e) {
  const lab = e.target.closest('.buff'); if (!lab) return;
  const b = currentBuffs.find(x => buffKey(x) === lab.dataset.k); if (!b) return;
  const s = bstate(b);
  if (e.target.dataset.role === 'on') s.on = e.target.checked;
  if (e.target.dataset.role === 'opt') {
    const op = b.opts.find(o => o.k === e.target.dataset.o);
    s.o[op.k] = op.type === 'bool' ? e.target.checked : op.type === 'select' ? e.target.value : num(e.target.value, op.def);
  }
  save();
}

// ================= 自訂增益 =================
const CUSTOM_FIELDS = [['atkPct', '攻擊力%'], ['atkFlat', '攻擊力'], ['em', '元素精通'], ['cr', '暴擊率%'], ['cd', '暴擊傷害%'], ['dmg', '增傷%'], ['res', '減抗%'], ['defRed', '減防%']];
const PCT_FIELDS = ['atkPct', 'cr', 'cd', 'dmg', 'res', 'defRed'];

function renderCustom() {
  $('#custom').innerHTML = state.custom.map((c, i) => `<div class="crow" data-i="${i}">
    <input data-f="name" value="${esc(c.name)}" placeholder="名稱，例如：某某的元素爆發" class="cname">
    ${CUSTOM_FIELDS.map(([k, l]) => `<label>${l}<input type="number" data-f="${k}" value="${c[k] || 0}" step="any"></label>`).join('')}
    <button class="sm ghost" data-act="rm">刪除</button></div>`).join('') || '<p class="hint">沒有自訂增益。</p>';
}
function onCustom(e) {
  const row = e.target.closest('.crow'); if (!row) return;
  const i = +row.dataset.i;
  if (e.target.dataset.act === 'rm') { state.custom.splice(i, 1); renderCustom(); save(); return; }
  const f = e.target.dataset.f; if (!f) return;
  state.custom[i][f] = f === 'name' ? e.target.value : num(e.target.value);
  save();
}

// ================= 計算 =================
function onCalc() {
  const u = hitterUnit();
  const out = $('#result');
  if (!u) { out.innerHTML = '<p class="msg err">請先組隊並選擇核爆角色。</p>'; return; }
  const mv = listMoves(u).find(m => m.id === state.move);
  if (!mv) { out.innerHTML = '<p class="msg err">請選擇要計算的招式。</p>'; return; }
  const team = teamUnits();
  const resAll = num($('#eRes').value, 10) / 100;
  const S = {
    unit: u, move: mv, elem: state.elem, team, reactHits: state.reactHits,
    enemy: { level: clampInt($('#eLevel').value, 1, 200), resAll, res: {}, defRed: num($('#eDef').value, 0) / 100, aura: $('#eAura').value },
    enabled: b => bstate(b).on,
    opts: b => bstate(b).o,
    custom: state.custom.map(c => {
      const o = {}; for (const [k] of CUSTOM_FIELDS) o[k] = (c[k] || 0) / (PCT_FIELDS.includes(k) ? 100 : 1); return o;
    }),
  };
  out.innerHTML = '<p class="msg">計算中…</p>';
  setTimeout(() => {
    const t0 = performance.now();
    const results = runAll(S, currentBuffs);
    renderResult(results, S, performance.now() - t0);
  }, 20);
}

const EFF_LABEL = {
  atkPct: ['攻擊力', 'p'], atkFlat: ['攻擊力', 'n'], baseAtk: ['基礎攻擊力', 'n'], hpPct: ['生命值', 'p'], hpFlat: ['生命值', 'n'],
  defPct: ['防禦力', 'p'], defFlat: ['防禦力', 'n'], em: ['元素精通', 'n'], cr: ['暴擊率', 'p'], cd: ['暴擊傷害', 'p'],
  dmg: ['增傷', 'p'], flat: ['傷害值', 'n'], multAtk: ['倍率', 'p'], res: ['減抗', 'p'], defRed: ['減防', 'p'], defIgnore: ['無視防禦', 'p'], react: ['反應加成', 'p'],
};
function effText(eff) {
  const parts = [];
  for (const [k, [l, t]] of Object.entries(EFF_LABEL)) if (eff[k]) parts.push(`${l} +${t === 'p' ? pct(eff[k]) : fmt(eff[k])}`);
  if (eff.baseMult && eff.baseMult !== 1) parts.push(`倍率 ×${eff.baseMult}`);
  if (eff.post) parts.push('依面板換算');
  return parts.join('、');
}

function renderResult(results, S, ms) {
  const top = results[0];
  const r = top.best, u = S.unit, mv = S.move;
  const RN = k => REACTIONS[k].name;
  const ACT = { E: '元素戰技', Q: '元素爆發' };
  const noteList = (list, key) => [...new Set(list.filter(b => b[key]).map(b => b[key](bstate(b).o)))].filter(Boolean);
  const steps = top.seq.map((a, i) => {
    const notes = noteList(a.buffs, 'note');
    return `<li><b>${esc(a.src.name)}</b> 施放${ACT[a.type]}${notes.length ? `，${esc(notes.join('；'))}` : ''}<span class="sub">（距離核爆出手約 ${r.times.get(a.id).toFixed(1)} 秒）</span></li>`;
  });
  const hitNotes = noteList(top.prep.always, 'hitNote');
  steps.push(`<li class="final">${hitNotes.length ? esc(hitNotes.join('；')) + '，然後' : ''}<b>${esc(u.name)}</b> 打出「${esc(mv.name)}」${top.reaction.key !== 'none' ? `，觸發${RN(top.reaction.key)}` : ''}</li>`);
  const p = r.parts, st = r.st;
  const contrib = top.contrib.filter(c => c.gain > 0.5).sort((a, b) => b.gain - a.gain);
  const zero = top.contrib.filter(c => c.gain <= 0.5);

  let html = `<div class="big">
    <div><div class="lbl">期望傷害（平均）</div><div class="val">${fmt(r.exp)}</div></div>
    <div><div class="lbl">暴擊時（最高）</div><div class="val hi">${fmt(r.crit)}</div></div>
    <div><div class="lbl">沒暴擊</div><div class="val lo">${fmt(r.nonCrit)}</div></div>
  </div>
  <p class="sub">${esc(u.name)}「${esc(mv.name)}」・${ELEM_ZH[S.elem]}元素・${RN(top.reaction.key)}${mv.hits > 1 ? `・${mv.hits} 段合計` : ''}・敵人 Lv.${S.enemy.level}</p>`;

  if (results.length > 1) {
    html += `<h3>反應比較</h3><table><tr><th>反應</th><th>期望傷害</th><th>暴擊時</th><th>相對</th></tr>${results.map(x =>
      `<tr ${x === top ? 'class="best"' : ''}><td>${RN(x.reaction.key)}${x.reaction.mult !== 1 ? `（×${x.reaction.mult}）` : ''}</td><td>${fmt(x.best.exp)}</td><td>${fmt(x.best.crit)}</td><td>${pct(x.best.exp / top.best.exp - 1 + 1, 0)}</td></tr>`).join('')}</table>`;
  }

  html += `<h3>最佳出招順序</h3><ol class="seq">${steps.join('')}</ol>`;
  if (top.unused.length) html += `<p class="sub">沒有用到：${top.unused.map(a => `${esc(a.src.name)}的${ACT[a.type]}`).join('、')}（放了也不會讓這一下更痛，或會讓其他增益提早結束）。</p>`;

  html += `<h3>每個增益的貢獻</h3><p class="sub">拿掉該項後，期望傷害會少多少。</p><table><tr><th>效果</th><th>來源</th><th>內容</th><th>貢獻</th></tr>${contrib.map(c =>
    `<tr><td>${esc(c.b.name)}</td><td>${esc(c.b.srcName)}</td><td>${esc(effText(c.eff))}</td><td>+${fmt(c.gain)}（${pct(c.pct)}）</td></tr>`).join('') || '<tr><td colspan="4">沒有生效的增益</td></tr>'}
    ${S.custom.length ? '<tr><td colspan="4" class="sub">自訂增益已一併計入</td></tr>' : ''}</table>`;
  if (zero.length) html += `<p class="sub">有生效但對這一下沒影響：${zero.map(c => esc(c.b.name)).join('、')}</p>`;

  html += `<h3>計算明細</h3><table class="kv">
    <tr><td>出手時面板</td><td>攻擊力 ${fmt(st.atk)}、生命值 ${fmt(st.hp)}、防禦力 ${fmt(st.def)}、元素精通 ${fmt(st.em)}</td></tr>
    <tr><td>暴擊</td><td>暴擊率 ${pct(st.cr)}${st.cr > 1 ? '（超過 100% 的部分沒有效果）' : ''}、暴擊傷害 ${pct(st.cd)}</td></tr>
    <tr><td>基礎傷害</td><td>${fmt(p.talentBase)}${p.baseMult !== 1 ? ` × ${p.baseMult}` : ''}${p.flat ? ` + 額外傷害值 ${fmt(p.flat)}` : ''}${p.addReact ? ` + 激化 ${fmt(p.addReact)}` : ''} = ${fmt(p.base)}</td></tr>
    <tr><td>增傷乘區</td><td>× ${p.dmgMul.toFixed(3)}（${ELEM_ZH[S.elem]}傷害加成合計 ${pct(st.dmg)}）</td></tr>
    <tr><td>防禦乘區</td><td>× ${p.dMul.toFixed(3)}</td></tr>
    <tr><td>抗性乘區</td><td>× ${p.rMul.toFixed(3)}（敵人${ELEM_ZH[S.elem]}抗性 ${pct(p.resVal)}）</td></tr>
    ${p.amp !== 1 ? `<tr><td>反應乘區</td><td>× ${p.amp.toFixed(3)}（${RN(top.reaction.key)}係數 ${p.ampMul.toFixed(3)}）</td></tr>` : ''}
    <tr><td>暴擊乘區</td><td>期望 × ${(1 + p.crEff * p.cd).toFixed(3)}、暴擊 × ${(1 + p.cd).toFixed(3)}</td></tr>
  </table>
  <p class="sub">共試了 ${top.count.toLocaleString()} 種出招組合，花 ${(ms / 1000).toFixed(2)} 秒。招式施放時間以戰技 1 秒、爆發 1.5 秒估算，增益持續時間以遊戲說明為準。</p>`;
  $('#result').innerHTML = html;
  $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ================= 其他 =================
function renderAll() {
  if (state.player) $('#player').textContent = `${state.player.name}（UID ${state.player.uid}，冒險等級 ${state.player.level}）`;
  renderRoster(); renderTeam(); renderCustom();
}

function renderModelled() {
  const names = [...new Set(Object.values(DB.chars).filter(c => MODELLED.includes(c.key)).map(c => c.name))];
  $('#modelled').textContent = names.join('、');
}

async function main() {
  try { await loadData(); }
  catch (e) { document.body.insertAdjacentHTML('afterbegin', '<p class="msg err">資料載入失敗，請重新整理頁面。</p>'); return; }
  load();
  rebuildUnits();
  $('#eLevel').value = state.enemy.level; $('#eRes').value = state.enemy.res; $('#eDef').value = state.enemy.defRed; $('#eAura').value = state.enemy.aura || '';
  if (state.player && state.player.uid) $('#uid').value = state.player.uid;

  $('#fetchBtn').onclick = onFetch;
  $('#uid').addEventListener('keydown', e => { if (e.key === 'Enter') onFetch(); });
  $('#pasteBtn').onclick = onPaste;
  $('#pasteText').addEventListener('paste', () => setTimeout(() => { if ($('#pasteText').value.trim().startsWith('{')) onPaste(); }, 0));
  $('#roster').addEventListener('click', onRosterClick);
  $('#addManual').onclick = () => openForm(null);
  $('#fChar').onchange = () => { refreshWeaponSelect(null); fillDefaults(); };
  $('#fWeapon').onchange = fillDefaults;
  $('#fDefaults').onclick = e => { e.preventDefault(); fillDefaults(); };
  $('#fCancel').onclick = e => { e.preventDefault(); $('#form').close(); };
  $('#formEl').onsubmit = onFormSave;
  $('#hitter').onchange = e => { state.hitter = e.target.value; state.move = null; state.elem = null; save(); renderTeam(); };
  $('#move').onchange = e => { state.move = e.target.value; state.elem = null; state.reactHits = 0; save(); renderMoves(); };
  $('#elem').onchange = e => { state.elem = e.target.value; save(); };
  $('#reactHits').onchange = e => { state.reactHits = clampInt(e.target.value, 1, 99); save(); };
  for (const id of ['eLevel', 'eRes', 'eDef', 'eAura']) $('#' + id).onchange = () => {
    state.enemy = { level: num($('#eLevel').value, 100), res: num($('#eRes').value, 10), defRed: num($('#eDef').value, 0), aura: $('#eAura').value }; save();
  };
  $('#buffs').addEventListener('change', onBuffChange);
  $('#custom').addEventListener('input', onCustom);
  $('#custom').addEventListener('click', e => { if (e.target.dataset.act === 'rm') onCustom(e); });
  $('#addCustom').onclick = () => { state.custom.push({ name: '' }); renderCustom(); save(); };
  $('#calc').onclick = onCalc;
  $('#reset').onclick = () => { if (confirm('要清除這個網頁記住的所有角色與設定嗎？')) { localStorage.removeItem(STORE); location.reload(); } };
  renderModelled();
  renderAll();
}

main();
