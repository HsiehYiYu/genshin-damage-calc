// 增益與減抗資料庫
// 每個增益：來源角色、觸發招式（E=元素戰技、Q=元素爆發、null=常駐）、持續秒數、作用對象，以及效果。
// 效果欄位：atkPct/atkFlat/baseAtk/hpPct/hpFlat/defPct/defFlat/em/cr/cd/dmg/flat/multAtk/baseMult/
//           res（減抗）/defRed（減防）/defIgnore（無視防禦）/react（反應加成）/post（依最終數值換算）
import { tv } from './data.js';

const MELEE = ['sword', 'claymore', 'polearm'];
const SWIRLABLE = ['pyro', 'hydro', 'electro', 'cryo'];
const P = u => u.panel;
const elemsOf = team => new Set(team.map(u => u.elem));
const countOf = (team, ...es) => team.filter(u => es.includes(u.elem)).length;
const isNACat = c => c === 'na' || c === 'ca' || c === 'plunge';
const isAttackCat = c => ['na', 'ca', 'plunge', 'e', 'q'].includes(c);
const isPlungeImpact = h => h.cat === 'plunge' && (h.mv.name.includes('墜地') || h.mv.name.includes('衝擊'));
const rf = (u, arr) => arr[Math.min(Math.max((u.weapon && u.weapon.refine) || 1, 1), 5) - 1];

const isMoonsign = u => (u.c.passives || []).some(p => (p.n || '').includes('月兆祝賜'));
// 放元素戰技才進入夜魂加持的角色：夜魂相關效果要先放戰技
const NIGHTSOUL_E = ['mavuika', 'kinich', 'mualani', 'chasca', 'kachina', 'varesa', 'iansan', 'ororon', 'xilonen', 'citlali'];
const ns = u => NIGHTSOUL_E.includes(u.c.key) ? { action: 'E', dur: 20, note: () => '進入夜魂加持狀態' } : {};
const moonsignLv = team => team.filter(isMoonsign).length; // 1 = 初輝, 2+ = 滿輝

function make(src, key, def) {
  return {
    id: `${src.uid}:${key}`, src, srcName: src.name, action: null, dur: Infinity, target: 'team',
    on: true, opts: [], ...def,
  };
}

// ============ 角色 ============
export const CHAR_BUFFS = {
  bennett: (u) => [
    make(u, 'q', {
      name: '美妙旅程：攻擊力加成', action: 'Q', dur: 12, target: 'active',
      desc: '領域內角色攻擊力提升，數值為班尼特基礎攻擊力的倍率' + (u.cons >= 1 ? '（含 1 命追加 20%）' : ''),
      eff: x => ({ atkFlat: P(u).baseATK * (tv(u, 'q', '攻擊力加成比例') + (u.cons >= 1 ? 0.2 : 0)) }),
    }),
    u.cons >= 6 && make(u, 'c6', {
      name: '6 命：火元素傷害加成 15%', action: 'Q', dur: 12, target: 'active',
      desc: '持單手劍、雙手劍、長柄武器的角色在領域內獲得 15% 火元素傷害加成（並獲得火元素附魔）',
      eff: x => MELEE.includes(x.hit.unit.c.weapon) && x.hit.elem === 'pyro' ? { dmg: 0.15 } : null,
    }),
  ],

  kaedeharakazuha: (u) => [
    make(u, 'a4', {
      name: '風物之詩詠：擴散元素傷害加成', action: 'E', swirl: true, dur: 8, target: 'team',
      desc: '擴散後，每點元素精通提供 0.04% 對應元素傷害加成',
      eff: x => x.swirl && x.hit.elem === x.swirl
        ? { dmg: 0.0004 * (P(u).em + (u.cons >= 2 && x.seqHas(`${u.uid}:Q`) ? 200 : 0)) } : null,
    }),
    u.cons >= 2 && make(u, 'c2', {
      name: '2 命：場上角色元素精通 +200', action: 'Q', dur: 9, target: 'active',
      desc: '萬葉之一刀的領域中，場上角色元素精通提升 200',
      eff: x => ({ em: 200 }),
    }),
  ],

  sucrose: (u) => [
    make(u, 'a1', {
      name: '觸媒置換術：同元素角色精通 +50', action: 'E', swirl: true, dur: 8, target: 'others',
      desc: '擴散後，與擴散元素相同的角色元素精通提升 50',
      eff: x => x.swirl && x.hit.unit.elem === x.swirl ? { em: 50 } : null,
    }),
    make(u, 'a4', {
      name: '小小的慧風：分享 20% 元素精通', action: 'E', dur: 8, target: 'others',
      desc: '戰技或爆發命中後，基於砂糖元素精通的 20% 提升隊友元素精通',
      eff: x => ({ em: 0.2 * P(u).em }),
    }),
    u.cons >= 6 && make(u, 'c6', {
      name: '6 命：轉化元素傷害加成 20%', action: 'Q', swirl: true, dur: u.cons >= 2 ? 8 : 6, target: 'team',
      desc: '禁·風靈作成發生元素轉化時，隊伍獲得 20% 對應元素傷害加成',
      eff: x => x.swirl && x.hit.elem === x.swirl ? { dmg: 0.2 } : null,
    }),
  ],

  venti: (u) => [
    u.cons >= 2 && make(u, 'c2', {
      name: '2 命：風、物理抗性降低', action: 'E', dur: 10, target: 'enemy',
      desc: '高天之歌降低敵人風元素與物理抗性 12%，被擊飛的敵人額外降低 12%',
      opts: [{ k: 'air', label: '敵人被擊飛（再降 12%）', type: 'bool', def: false }],
      eff: x => ['anemo', 'physical'].includes(x.hit.elem) ? { res: x.o.air ? 0.24 : 0.12 } : null,
    }),
    u.cons >= 6 && make(u, 'c6', {
      name: '6 命：風與轉化元素抗性 -20%', action: 'Q', swirl: true, dur: 10, target: 'enemy',
      desc: '受風神之詩傷害的敵人風元素抗性降低 20%，若元素轉化，轉化元素抗性也降低 20%',
      eff: x => x.hit.elem === 'anemo' || (x.swirl && x.hit.elem === x.swirl) ? { res: 0.2 } : null,
    }),
  ],

  zhongli: (u) => [
    make(u, 'shield', {
      name: '玉璋護盾：全抗性 -20%', action: 'E', dur: 20, target: 'enemy', cast: 1.5,
      desc: '玉璋護盾庇護下，附近敵人的所有元素抗性與物理抗性降低 20%',
      eff: x => ({ res: 0.2 }),
    }),
  ],

  shenhe: (u) => {
    const qDur = (tv(u, 'q', '持續時間') || 12) + (u.cons >= 2 ? 6 : 0);
    return [
      make(u, 'quill', {
        name: '冰翎：冰元素傷害值提升', action: 'E', dur: 15, target: 'team',
        desc: '冰元素的普攻、重擊、下落、戰技、爆發傷害提升，數值為申鶴攻擊力的倍率（每次命中消耗一層）',
        opts: [{ k: 'mode', label: '施放方式', type: 'select', def: 'auto', choices: [['auto', '自動'], ['press', '點按（5 層）'], ['hold', '長按（7 層）']] }],
        eff: x => {
          if (x.hit.elem !== 'cryo' || !isAttackCat(x.hit.cat)) return null;
          const mode = x.o.mode === 'auto' ? (isNACat(x.hit.cat) ? 'hold' : 'press') : x.o.mode;
          const stacks = mode === 'hold' ? 7 : 5;
          return { flat: Math.min(x.hit.mv.hits, stacks) * tv(u, 'e', '傷害值提升') * P(u).atk };
        },
      }),
      make(u, 'a4', {
        name: '縛靈通真法印：增傷 15%', action: 'E', dur: 10, target: 'team',
        desc: '點按：戰技與爆發傷害提高 15%（10 秒）；長按：普攻、重擊、下落傷害提高 15%（15 秒）',
        opts: [{ k: 'mode', label: '施放方式', type: 'select', def: 'auto', choices: [['auto', '自動'], ['press', '點按'], ['hold', '長按']] }],
        eff: x => {
          const mode = x.o.mode === 'auto' ? (isNACat(x.hit.cat) ? 'hold' : 'press') : x.o.mode;
          if (mode === 'press' && (x.hit.cat === 'e' || x.hit.cat === 'q')) return { dmg: 0.15 };
          if (mode === 'hold' && isNACat(x.hit.cat) && x.t <= 15) return { dmg: 0.15 };
          return null;
        },
        durFn: x => (isNACat(x.hit.cat) ? 15 : 10),
      }),
      make(u, 'q', {
        name: '神女遣靈真訣：冰、物理抗性降低', action: 'Q', dur: qDur, target: 'enemy',
        desc: '領域中敵人冰元素與物理抗性降低；場上角色冰元素傷害加成 15%' + (u.cons >= 2 ? '；2 命：冰元素暴擊傷害 +15%' : ''),
        eff: x => {
          const o = {};
          if (['cryo', 'physical'].includes(x.hit.elem)) o.res = tv(u, 'q', '抗性降低');
          if (x.hit.elem === 'cryo') { o.dmg = 0.15; if (u.cons >= 2) o.cd = 0.15; }
          return Object.keys(o).length ? o : null;
        },
      }),
    ];
  },

  furina: (u) => {
    const cap = u.cons >= 1 ? 400 : 300;
    const isSalon = x => x.hit.unit === u && x.hit.cat === 'e' && /烏瑟|海薇瑪|謝貝蕾妲/.test(x.hit.mv.name);
    return [
      make(u, 'q', {
        name: '萬眾狂歡：氣氛值增傷', action: 'Q', wait: true, note: o => `等氣氛值累積到 ${o.fan} 點（隊友扣血、回血都會累積）再接下一步`, dur: tv(u, 'q', '持續時間') || 18, target: 'team',
        desc: `每點氣氛值提升隊伍造成的傷害，上限 ${cap} 點` + (u.cons >= 1 ? '（1 命：上限 400、開場即有 150 點）' : ''),
        opts: [{ k: 'fan', label: '氣氛值', type: 'number', def: cap, min: 0, max: cap }],
        eff: x => ({ dmg: Math.min(x.o.fan, cap) * tv(u, 'q', '氣氛值轉化提升傷害比例') }),
      }),
      u.cons >= 2 && make(u, 'c2', {
        name: '2 命：超出的氣氛值轉為生命值上限', action: 'Q', dur: tv(u, 'q', '持續時間') || 18, target: 'self',
        desc: '氣氛值獲取提升 250%，超過上限的每點氣氛值讓芙寧娜生命值上限提升 0.35%，最多 140%（實戰約數秒內就會疊滿）',
        opts: [{ k: 'over', label: '超出上限的氣氛值', type: 'number', def: 400, min: 0, max: 400 }],
        eff: x => ({ hpPct: Math.min(0.0035 * Math.max(x.o.over, 0), 1.4) }),
      }),
      make(u, 'a4', {
        name: '無人聽的自白：沙龍成員增傷', action: null, target: 'self',
        desc: '每 1000 點生命值上限，讓沙龍成員（烏瑟勳爵、海薇瑪夫人、謝貝蕾妲小姐）的傷害提升 0.7%，最多 28%',
        eff: x => isSalon(x) ? { post: st => { st.dmg += Math.min(0.007 * st.hp / 1000, 0.28); } } : null,
      }),
      u.cons >= 6 && make(u, 'c6', {
        name: '6 命：「萬眾矚目」普攻轉水並依生命值加傷', action: 'E', dur: 10, target: 'self', cast: 0.5,
        desc: '施放元素戰技後 10 秒內，普攻、重擊、下落攻擊轉為水元素，傷害提高生命值上限的 18%；處於芒性時再提高 25%（最多 6 次）',
        opts: [{ k: 'pneuma', label: '處於芒性（再加 25% 生命值）', type: 'bool', def: true }],
        eff: x => x.hit.unit === u && isNACat(x.hit.cat) && x.hit.elem === 'hydro'
          ? { flatHp: Math.min(x.hit.mv.hits, 6) * (0.18 + (x.o.pneuma ? 0.25 : 0)) } : null,
      }),
    ];
  },

  yelan: (u) => [
    make(u, 'a4', {
      name: '妙轉隨心：場上角色增傷（隨時間提升）', action: 'Q', dur: 15, target: 'active',
      desc: '玄擲玲瓏存在期間，場上角色傷害提高 1%，每秒再提高 3.5%，最多 50%。越早放越高',
      eff: x => ({ dmg: Math.min(0.01 + 0.035 * Math.floor(x.t), 0.5) }),
    }),
    u.cons >= 4 && make(u, 'c4', {
      name: '4 命：隊伍生命值上限提升', action: 'E', dur: 25, target: 'team',
      desc: '每標記一名敵人，隊伍生命值上限提升 10%，最多 40%',
      opts: [{ k: 'marks', label: '標記敵人數', type: 'number', def: 1, min: 1, max: 4 }],
      eff: x => ({ hpPct: 0.1 * Math.min(Math.max(x.o.marks, 1), 4) }),
    }),
  ],

  xingqiu: (u) => [
    u.cons >= 2 && make(u, 'c2', {
      name: '2 命：水元素抗性 -15%', action: 'Q', dur: 18, target: 'enemy',
      desc: '受到劍雨攻擊的敵人水元素抗性降低 15%',
      eff: x => x.hit.elem === 'hydro' ? { res: 0.15 } : null,
    }),
  ],

  mona: (u) => [
    make(u, 'q', {
      name: '星命定軌：星異增傷', action: 'Q', dur: tv(u, 'q', '星異持續時間') || 4, target: 'team',
      desc: '處於星異狀態的敵人受到的傷害提升' + (u.cons >= 4 ? '；4 命：暴擊率 +15%' : ''),
      eff: x => {
        const o = { dmg: tv(u, 'q', '傷害加成') };
        if (u.cons >= 4) o.cr = 0.15;
        if (u.cons >= 1 && x.hit.reaction === 'vaporize') o.react = 0.15;
        return o;
      },
    }),
  ],

  kujousara: (u) => [
    make(u, 'e', {
      name: '天狗咒雷：攻擊力加成', action: 'E', dur: 6, target: 'active',
      desc: '基於九條裟羅基礎攻擊力的倍率提升攻擊力' + (u.cons >= 6 ? '；6 命：雷元素暴擊傷害 +60%' : ''),
      eff: x => {
        const o = { atkFlat: P(u).baseATK * tv(u, 'e', '攻擊力加成比例') };
        if (u.cons >= 6 && x.hit.elem === 'electro') o.cd = 0.6;
        return o;
      },
    }),
  ],

  raidenshogun: (u) => [
    make(u, 'e', {
      name: '惡曜開眼：元素爆發增傷', action: 'E', dur: 25, target: 'team',
      desc: '依核爆角色元素爆發的能量需求，每點能量提升元素爆發傷害',
      eff: x => x.hit.cat === 'q' ? { dmg: tv(x.hit.unit, 'q', '元素能量') * tv(u, 'e', '元素爆發傷害提高') } : null,
    }),
  ],

  faruzan: (u) => [
    make(u, 'q', {
      name: '摶風秘道：風元素增傷與減抗', action: 'Q', dur: 12, target: 'team',
      desc: '風元素傷害加成提升、敵人風元素抗性降低；風元素攻擊再加上琺露珊基礎攻擊力 32% 的傷害' + (u.cons >= 6 ? '；6 命：風元素暴擊傷害 +40%' : ''),
      eff: x => {
        if (x.hit.elem !== 'anemo') return null;
        const o = { dmg: tv(u, 'q', '風元素傷害加成'), res: tv(u, 'q', '風元素抗性降低'), flat: 0.32 * P(u).baseATK };
        if (u.cons >= 6) o.cd = 0.4;
        return o;
      },
    }),
  ],

  xianyun: (u) => [
    make(u, 'a1', {
      name: '霜翎高逐祥風勢：下落攻擊暴擊率', action: 'E', dur: 20, target: 'team',
      desc: '閒雲衝擊波命中敵人時產生風翎，下落攻擊暴擊率 4%/6%/8%/10%',
      opts: [{ k: 'n', label: '風翎層數', type: 'number', def: 4, min: 0, max: 4 }],
      eff: x => x.hit.cat === 'plunge' ? { cr: [0, 0.04, 0.06, 0.08, 0.1][Math.min(Math.max(x.o.n | 0, 0), 4)] } : null,
    }),
    make(u, 'a4', {
      name: '細想應是洞中仙：墜地衝擊傷害提升', action: 'Q', dur: tv(u, 'q', '持續時間') || 15, target: 'active',
      desc: `墜地衝擊傷害提升閒雲攻擊力的 ${u.cons >= 2 ? 400 : 200}%（上限 ${u.cons >= 2 ? 18000 : 9000}）`,
      eff: x => {
        if (!isPlungeImpact(x.hit)) return null;
        const atk = P(u).atk + (u.cons >= 2 ? 0.2 * P(u).baseATK : 0);
        return { flat: Math.min((u.cons >= 2 ? 4 : 2) * atk, u.cons >= 2 ? 18000 : 9000) };
      },
    }),
  ],

  xilonen: (u, team) => {
    const els = new Set(['geo', ...team.filter(t => SWIRLABLE.includes(t.elem)).map(t => t.elem)]);
    return [
      make(u, 'e', {
        name: '源音取樣：元素抗性降低', action: 'E', dur: 15, target: 'enemy',
        desc: `降低附近敵人 ${[...els].map(e => ({ geo: '岩', pyro: '火', hydro: '水', electro: '雷', cryo: '冰' })[e]).join('、')} 元素抗性`,
        eff: x => els.has(x.hit.elem) ? { res: tv(u, 'e', '元素抗性降低') } : null,
      }),
      u.cons >= 2 && make(u, 'c2', {
        name: '2 命：同元素隊友強化', action: 'E', dur: 15, target: 'team',
        desc: '岩：傷害 +50%；火：攻擊力 +45%；水：生命值 +45%；冰：暴擊傷害 +60%',
        eff: x => ({ geo: { dmg: 0.5 }, pyro: { atkPct: 0.45 }, hydro: { hpPct: 0.45 }, cryo: { cd: 0.6 } })[x.hit.unit.elem] || null,
      }),
      u.cons >= 4 && make(u, 'c4', {
        name: '4 命：榮花之賜（普攻、重擊、下落）', action: 'E', dur: 15, target: 'team',
        desc: '普攻、重擊、下落傷害提升希諾寧防禦力的 65%',
        eff: x => isNACat(x.hit.cat) ? { flat: Math.min(x.hit.mv.hits, 6) * 0.65 * P(u).def } : null,
      }),
    ];
  },

  citlali: (u) => {
    const em = P(u).em + (u.cons >= 2 ? 125 : 0);
    return [
      make(u, 'a1', {
        name: '五重天的寒雨：火、水抗性降低', action: 'E', dur: 12, target: 'enemy',
        desc: `隊伍觸發凍結或融化後，敵人火、水元素抗性降低 ${u.cons >= 2 ? 40 : 20}%（需要隊伍能打出凍結或融化）`,
        eff: x => ['pyro', 'hydro'].includes(x.hit.elem) ? { res: u.cons >= 2 ? 0.4 : 0.2 } : null,
      }),
      u.cons >= 1 && make(u, 'c1', {
        name: '1 命：星刃傷害提升', action: 'E', dur: 20, target: 'others',
        desc: '隊友攻擊消耗星刃，傷害提升茜特菈莉元素精通的 200%',
        eff: x => isAttackCat(x.hit.cat) ? { flat: Math.min(x.hit.mv.hits, 10) * 2 * em } : null,
      }),
      u.cons >= 2 && make(u, 'c2', {
        name: '2 命：場上角色元素精通 +250', action: 'E', dur: 20, target: 'others',
        desc: '處於白曜護盾庇護下的角色元素精通提升 250',
        eff: x => ({ em: 250 }),
      }),
      u.cons >= 6 && make(u, 'c6', {
        name: '6 命：秘律之數（火、水增傷）', action: 'E', dur: 20, target: 'team',
        desc: '每點秘律之數使隊伍火、水元素傷害加成 1.5%（上限 40 點）',
        opts: [{ k: 'n', label: '秘律之數', type: 'number', def: 40, min: 0, max: 40 }],
        eff: x => ['pyro', 'hydro'].includes(x.hit.elem) ? { dmg: 0.015 * Math.min(x.o.n, 40) } : null,
      }),
    ];
  },

  mavuika: (u) => [
    make(u, 'a1', {
      name: '炎花獻禮：攻擊力 +30%', ...ns(u), target: 'self',
      desc: '隊伍觸發「夜魂迸發」後，瑪薇卡攻擊力提升 30%，持續 10 秒（她在夜魂加持下打出反應就會觸發）',
      eff: x => ({ atkPct: 0.3 }),
    }),
    make(u, 'a4', {
      name: '「基揚戈茲」：場上角色增傷（隨時間降低）', action: 'Q', dur: 20, target: 'active', selfOnCast: true,
      desc: '依施放時的戰意，每點使場上角色傷害提升 0.2%（最多 40%），20 秒內逐漸降為 0' + (u.cons >= 4 ? '；4 命：不再降低並額外 +10%' : ''),
      opts: [{ k: 'sp', label: '戰意', type: 'number', def: 200, min: 0, max: 200 }],
      eff: x => {
        const base = Math.min(x.o.sp * 0.002, 0.4);
        return { dmg: u.cons >= 4 ? base + 0.1 : base * Math.max(0, 1 - x.t / 20) };
      },
    }),
    make(u, 'self', {
      name: '燔天之時：戰意提升傷害（瑪薇卡自己）', action: null, target: 'self',
      desc: '墜日斬、馳輪車普攻與重擊依戰意提升傷害' + (u.cons >= 2 ? '；2 命：基礎攻擊力 +200' : ''),
      opts: [{ k: 'sp', label: '戰意', type: 'number', def: 200, min: 0, max: 200 }],
      hitNote: o => `先讓隊友打普攻把戰意累積到 ${o.sp} 點`,
      eff: x => {
        const o = {}; const n = x.hit.mv.name;
        if (x.hit.mv.t === 'q' && n.includes('技能傷害')) o.multAtk = x.o.sp * tv(u, 'q', '墜日斬傷害提升');
        else if (n.includes('馳輪車普通攻擊')) o.multAtk = x.o.sp * tv(u, 'q', '馳輪車普通攻擊傷害提升');
        else if (n.includes('馳輪車重擊')) o.multAtk = x.o.sp * tv(u, 'q', '馳輪車重擊傷害提升');
        if (u.cons >= 2) o.baseAtk = 200;
        return Object.keys(o).length ? o : null;
      },
    }),
  ],

  columbina: (u, team) => {
    const els = elemsOf(team);
    const kind = els.has('electro') ? 'charged' : els.has('dendro') ? 'bloom' : els.has('geo') ? 'crystal' : null;
    const full = moonsignLv(team) >= 2;
    const hpC2 = () => P(u).hp + P(u).baseHP * 0.4;
    const label = { charged: '月感電：場上角色攻擊力 +1% 哥倫比婭生命值', bloom: '月綻放：場上角色元素精通 +0.35% 哥倫比婭生命值', crystal: '月結晶：場上角色防禦力 +1% 哥倫比婭生命值' };
    return [
      u.cons >= 2 && full && kind && make(u, 'c2', {
        name: '2 命·滿輝：' + label[kind], action: u.cons >= 1 ? 'E' : null, dur: 8, target: 'active',
        desc: '觸發引力干涉時（1 命起放戰技就會觸發）哥倫比婭生命值上限 +40%，並依隊伍裡的月曜反應種類給場上角色加成，持續 8 秒。需要隊伍月兆達到滿輝（兩名月兆角色）',
        eff: x => kind === 'charged' ? { atkFlat: 0.01 * hpC2() } : kind === 'bloom' ? { em: 0.0035 * hpC2() } : { defFlat: 0.01 * hpC2() },
      }),
    ];
  },

  lauma: (u) => [
    make(u, 'e', {
      name: '霜林聖域：草、水元素抗性降低', action: 'E', dur: 10, target: 'enemy',
      desc: '戰技或霜林聖域命中敵人後，敵人的草元素與水元素抗性降低，持續 10 秒',
      eff: x => ['dendro', 'hydro'].includes(x.hit.elem) ? { res: tv(u, 'e', '元素抗性降低') || 0.25 } : null,
    }),
  ],

  chevreuse: (u, team) => {
    const els = elemsOf(team);
    const ok = [...els].every(e => e === 'pyro' || e === 'electro') && els.has('pyro') && els.has('electro');
    return [
      ok && make(u, 'a1', {
        name: '尖兵協同戰法：火、雷抗性 -40%', action: null, target: 'enemy',
        desc: '隊伍只有火、雷元素角色時，觸發超載後敵人火、雷元素抗性降低 40%',
        eff: x => ['pyro', 'electro'].includes(x.hit.elem) ? { res: 0.4 } : null,
      }),
      make(u, 'a4', {
        name: '縱陣武力統籌：火、雷角色攻擊力', action: 'E', dur: 30, target: 'team',
        desc: '每 1000 點夏沃蕾生命值上限，使火、雷元素角色攻擊力提升 1%（最多 40%）',
        eff: x => ['pyro', 'electro'].includes(x.hit.unit.elem) ? { atkPct: Math.min(P(u).hp / 1000 * 0.01, 0.4) } : null,
      }),
    ];
  },

  nahida: (u, team) => [
    make(u, 'a1', {
      name: '淨善攝受明論：分享元素精通', action: 'Q', dur: tv(u, 'q', '基礎持續時間') || 15, target: 'active',
      desc: '依隊伍中元素精通最高者的 25% 提升場上角色元素精通（最多 250）',
      eff: x => ({ em: Math.min(0.25 * Math.max(...team.map(t => P(t).em)), 250) }),
    }),
    make(u, 'self', {
      name: '慧明緣覺智論：滅淨三業增傷（納西妲自己）', action: null, target: 'self',
      desc: '元素精通超過 200 的部分提升滅淨三業傷害與暴擊率',
      eff: x => x.hit.mv.name.includes('滅淨三業') ? (s => ({ post: st => { const ex = Math.max(st.em - 200, 0); st.dmg += Math.min(ex * 0.001, 0.8); st.cr += Math.min(ex * 0.0003, 0.24); } }))() : null,
    }),
  ],

  gorou: (u, team) => {
    const g = countOf(team, 'geo');
    return [
      make(u, 'e', {
        name: '犬坂吠吠方圓陣：防禦力' + (g >= 3 ? '與岩元素增傷' : ''), action: 'E', dur: 10, target: 'active',
        desc: '提升場上角色防禦力；隊伍有 3 名以上岩元素角色時再獲得岩元素傷害加成',
        eff: x => {
          const o = { defFlat: tv(u, 'e', '防禦力提升') };
          if (g >= 3 && x.hit.elem === 'geo') o.dmg = tv(u, 'e', '岩元素傷害加成');
          return o;
        },
      }),
      make(u, 'a1', {
        name: '不畏風雨：防禦力 +25%', action: 'Q', dur: 12, target: 'team',
        desc: '施放元素爆發後隊伍防禦力提升 25%',
        eff: x => ({ defPct: 0.25 }),
      }),
    ];
  },

  yunjin: (u, team) => {
    const n = elemsOf(team).size;
    const extra = [0, 0.025, 0.05, 0.075, 0.115][Math.min(n, 4)];
    return [
      make(u, 'q', {
        name: '飛雲旗陣：普通攻擊傷害提升', action: 'Q', dur: 12, target: 'team',
        desc: `普通攻擊傷害提升雲堇防禦力的倍率（隊伍 ${n} 種元素，追加 ${(extra * 100).toFixed(1)}%）`,
        eff: x => x.hit.cat === 'na' ? { flat: x.hit.mv.hits * (tv(u, 'q', '傷害值提升') + extra) * P(u).def } : null,
      }),
    ];
  },

  rosaria: (u) => [
    make(u, 'a4', {
      name: '暗中支援的黯色：分享暴擊率', action: 'Q', dur: 10, target: 'others',
      desc: '依蘿莎莉亞暴擊率的 15% 提升隊友暴擊率（最多 15%）' + (u.cons >= 6 ? '；6 命：物理抗性 -20%' : ''),
      eff: x => {
        const o = { cr: Math.min(0.15 * P(u).cr, 0.15) };
        if (u.cons >= 6 && x.hit.elem === 'physical') o.res = 0.2;
        return o;
      },
    }),
  ],

  candace: (u) => [
    make(u, 'q', {
      name: '赤冕祝禱：普通攻擊元素增傷', action: 'Q', dur: 9, target: 'team',
      desc: '普通攻擊造成元素傷害時傷害提升，並依坎蒂絲每 1000 點生命值再提升 0.5%',
      eff: x => x.hit.cat === 'na' && x.hit.elem !== 'physical' ? { dmg: tv(u, 'q', '傷害加成') + P(u).hp / 1000 * 0.005 } : null,
    }),
  ],

  lisa: (u) => [
    make(u, 'a4', {
      name: '靜電場力：減防 15%', action: 'Q', dur: 15, target: 'enemy',
      desc: '受到薔薇的雷光攻擊的敵人防禦力降低 15%',
      eff: x => ({ defRed: 0.15 }),
    }),
  ],

  escoffier: (u, team) => {
    const n = countOf(team, 'hydro', 'cryo');
    const shred = [0, 0.05, 0.1, 0.15, 0.55][Math.min(n, 4)];
    return [
      make(u, 'a4', {
        name: `靈感浸入調味：水、冰抗性 -${Math.round(shred * 100)}%`, action: 'E', dur: 12, target: 'enemy',
        desc: '依隊伍中水、冰元素角色數量降低敵人水、冰元素抗性',
        eff: x => ['hydro', 'cryo'].includes(x.hit.elem) ? { res: shred } : null,
      }),
      u.cons >= 1 && n >= 4 && make(u, 'c1', {
        name: '1 命：冰元素暴擊傷害 +60%', action: 'E', dur: 15, target: 'team',
        desc: '隊伍全為水、冰元素時，冰元素傷害的暴擊傷害提升 60%',
        eff: x => x.hit.elem === 'cryo' ? { cd: 0.6 } : null,
      }),
      u.cons >= 2 && make(u, 'c2', {
        name: '2 命：冷煮（冰元素傷害提升）', action: 'E', dur: 15, target: 'others',
        desc: '隊友的冰元素攻擊傷害提升愛可菲攻擊力的 240%（5 層）',
        eff: x => x.hit.elem === 'cryo' && isAttackCat(x.hit.cat) ? { flat: Math.min(x.hit.mv.hits, 5) * 2.4 * P(u).atk } : null,
      }),
    ];
  },

  iansan: (u) => [
    make(u, 'q', {
      name: '力的三原理：場上角色攻擊力', action: 'Q', dur: tv(u, 'q', '持續時間') || 12, target: 'active',
      desc: '依伊安珊攻擊力提升場上角色攻擊力（高夜魂值時，有上限）',
      eff: x => ({ atkFlat: Math.min(tv(u, 'q', '高夜魂值攻擊力轉化率') * P(u).atk, tv(u, 'q', '最大攻擊力加成') || Infinity) }),
    }),
  ],

  ineffa: (u) => [
    make(u, 'a4', {
      name: '全相重構協議：元素精通', action: 'Q', dur: 20, target: 'active',
      desc: '基於伊涅芙攻擊力的 6% 提升場上角色元素精通',
      eff: x => ({ em: 0.06 * P(u).atk }),
    }),
  ],

  ganyu: (u) => [
    make(u, 'a4', {
      name: '天地交泰：冰元素傷害加成 20%', action: 'Q', dur: 15, target: 'active',
      desc: '降眾天華領域內的場上角色冰元素傷害加成提升 20%',
      eff: x => x.hit.elem === 'cryo' ? { dmg: 0.2 } : null,
    }),
    make(u, 'a1', {
      name: '唯此一心：霜華矢暴擊率 +20%（甘雨自己）', action: null, target: 'self',
      desc: '發射霜華矢後，接下來的霜華矢暴擊率提高 20%',
      eff: x => x.hit.mv.name.includes('霜華') ? { cr: 0.2 } : null,
    }),
  ],

  yoimiya: (u) => [
    make(u, 'a4', {
      name: '炎晝風物詩：隊友攻擊力', action: 'Q', dur: 15, target: 'others',
      desc: '施放爆發後，其他角色攻擊力提高 10%，並依袖火百景圖層數每層再 +1%',
      opts: [{ k: 'n', label: '袖火百景圖層數', type: 'number', def: 10, min: 0, max: 10 }],
      eff: x => ({ atkPct: 0.1 + 0.01 * Math.min(x.o.n, 10) }),
    }),
    make(u, 'a1', {
      name: '袖火百景圖：火元素增傷（宵宮自己）', action: null, target: 'self',
      desc: '焰硝庭火舞期間普攻命中疊層，每層 2% 火元素傷害加成（最多 10 層）',
      opts: [{ k: 'n', label: '層數', type: 'number', def: 10, min: 0, max: 10 }],
      eff: x => x.hit.elem === 'pyro' ? { dmg: 0.02 * Math.min(x.o.n, 10) } : null,
    }),
  ],

  // ---- 主要輸出角色自身 ----
  hutao: (u) => [
    make(u, 'e', {
      name: '蝶引來生：生命值轉攻擊力', action: 'E', dur: tv(u, 'e', '持續時間') || 9, target: 'self', cast: 0.5,
      desc: '基於生命值上限提升攻擊力，不超過基礎攻擊力的 400%',
      eff: x => ({ post: st => { st.atk += Math.min(st.hp * tv(u, 'e', '攻擊力提高'), 4 * st.baseATK); } }),
    }),
    make(u, 'a4', {
      name: '血之灶火：低血量火元素增傷 33%', action: null, target: 'self',
      desc: '胡桃生命值低於或等於 50% 時，獲得 33% 火元素傷害加成',
      opts: [{ k: 'low', label: '生命值低於 50%', type: 'bool', def: true }],
      eff: x => x.o.low && x.hit.elem === 'pyro' ? { dmg: 0.33 } : null,
    }),
  ],

  raidenshogun_self: null,

  neuvillette: (u) => [
    make(u, 'a1', {
      name: '古海孑遺的權柄：衡平推裁倍率', action: null, target: 'self',
      desc: '遺龍之榮 1/2/3 層時，衡平推裁造成原本 110%/125%/160% 的傷害',
      opts: [{ k: 'n', label: '遺龍之榮層數', type: 'number', def: 3, min: 0, max: 3 }],
      eff: x => x.hit.mv.name.includes('衡平推裁') ? { baseMult: [1, 1.1, 1.25, 1.6][Math.min(Math.max(x.o.n | 0, 0), 3)] } : null,
    }),
    make(u, 'a4', {
      name: '至高仲裁的紀律：水元素增傷', action: null, target: 'self',
      desc: '目前生命值超出 30% 的部分，每 1% 提供 0.6% 水元素傷害加成（最多 30%）',
      opts: [{ k: 'hp', label: '目前生命值（%）', type: 'number', def: 100, min: 0, max: 100 }],
      eff: x => x.hit.elem === 'hydro' ? { dmg: Math.min(Math.max(x.o.hp - 30, 0) * 0.006, 0.3) } : null,
    }),
  ],

  kamisatoayaka: (u) => [
    make(u, 'a1', {
      name: '天罪國罪鎮詞：普攻、重擊增傷 30%', action: 'E', dur: 6, target: 'self', cast: 0.5,
      desc: '施放神里流·冰華後 6 秒內，普通攻擊與重擊傷害提升 30%',
      eff: x => x.hit.cat === 'na' || x.hit.cat === 'ca' ? { dmg: 0.3 } : null,
    }),
    make(u, 'a4', {
      name: '寒天宣命祝詞：冰元素增傷 18%', action: null, target: 'self',
      desc: '霰步結束時的寒冰命中敵人後，獲得 18% 冰元素傷害加成',
      eff: x => x.hit.elem === 'cryo' ? { dmg: 0.18 } : null,
    }),
    u.cons >= 4 && make(u, 'c4', {
      name: '4 命：減防 30%', action: 'Q', dur: 6, target: 'enemy',
      desc: '受到神里流·霜滅傷害的敵人防禦力降低 30%',
      eff: x => ({ defRed: 0.3 }), selfOnCast: true,
    }),
  ],

  diluc: (u) => [
    make(u, 'a4', {
      name: '熔毀之翼：火元素增傷 20%', action: 'Q', dur: 12, target: 'self', selfOnCast: true,
      desc: '黎明的火元素附魔期間，迪盧克獲得 20% 火元素傷害加成',
      eff: x => x.hit.elem === 'pyro' ? { dmg: 0.2 } : null,
    }),
  ],

  xiao: (u) => [
    make(u, 'q', {
      name: '靖妖儺舞：普攻、重擊、下落增傷', action: 'Q', dur: 15, target: 'self',
      desc: '靖妖儺舞期間普攻、重擊、下落傷害提升，並獲得 5%～25% 傷害加成',
      opts: [{ k: 'a1', label: '降魔·平妖大聖加成（%）', type: 'number', def: 25, min: 5, max: 25 }],
      eff: x => {
        const o = { dmg: Math.min(Math.max(x.o.a1, 5), 25) / 100 };
        if (isNACat(x.hit.cat)) o.dmg += tv(u, 'q', '普通攻擊/重擊/下落攻擊傷害提升');
        return o;
      },
    }),
  ],

  alhaitham: (u) => [
    make(u, 'a4', {
      name: '謎林道破：依元素精通增傷', action: null, target: 'self',
      desc: '每點元素精通使光幕傷害與元素爆發傷害提升 0.1%（最多 100%）',
      eff: x => x.hit.cat === 'q' || x.hit.mv.name.includes('光幕') ? { post: st => { st.dmg += Math.min(st.em * 0.001, 1); } } : null,
    }),
  ],

  yaemiko: (u) => [
    make(u, 'a4', {
      name: '啟蜇之祝詞：殺生櫻依元素精通增傷', action: null, target: 'self',
      desc: '每點元素精通使殺生櫻傷害提升 0.15%',
      eff: x => x.hit.mv.t === 'e' ? { post: st => { st.dmg += st.em * 0.0015; } } : null,
    }),
  ],
};

// 雷電將軍自身（願力、突破天賦、2 命）另外加入
CHAR_BUFFS.raidenshogun = ((base) => (u, team) => [
  ...base(u, team),
  make(u, 'resolve', {
    name: '諸願百眼之輪：願力加成（雷電將軍自己）', action: null, target: 'self',
    desc: '依願力層數提高夢想一刀與夢想一心的傷害倍率' + (u.cons >= 2 ? '；2 命：無視 60% 防禦' : ''),
    opts: [{ k: 'n', label: '願力層數', type: 'number', def: 60, min: 0, max: 60 }],
    eff: x => {
      if (x.hit.mv.t !== 'q') return null;
      const first = x.hit.mv.name.includes('夢想一刀');
      const o = { multAtk: Math.min(x.o.n, 60) * tv(u, 'q', '願力加成', first ? 0 : 1) };
      if (u.cons >= 2) o.defIgnore = 0.6;
      return o;
    },
  }),
  make(u, 'a4', {
    name: '殊勝之御體：依充能提升雷元素傷害', action: null, target: 'self',
    desc: '元素充能效率超過 100% 的部分，每 1% 提供 0.4% 雷元素傷害加成',
    eff: x => x.hit.elem === 'electro' ? { dmg: Math.max(P(u).er - 1, 0) * 0.4 } : null,
  }),
])(CHAR_BUFFS.raidenshogun);
delete CHAR_BUFFS.raidenshogun_self;

// ============ 擴散角色共用：翠綠之影由擴散的招式觸發 ============
const SWIRL_ACTION = { venti: 'Q' };

// ============ 聖遺物四件套 ============
export const SET_BUFFS = {
  noblesseoblige: u => [make(u, 'set:noblesse', {
    gid: 'noblesse', name: '昔日宗室之儀：隊伍攻擊力 +20%', action: 'Q', dur: 12, target: 'team',
    desc: '施放元素爆發後，隊伍攻擊力提升 20%（不可疊加）', eff: x => ({ atkPct: 0.2 }),
  })],
  viridescentvenerer: u => u.elem === 'anemo' ? [make(u, 'set:vv', {
    gid: 'vv', name: '翠綠之影：擴散元素抗性 -40%', action: SWIRL_ACTION[u.c.key] || 'E', swirl: true, dur: 10, target: 'enemy',
    desc: '擴散後，降低敵人對應元素抗性 40%', eff: x => x.swirl && x.hit.elem === x.swirl ? { res: 0.4 } : null,
  })] : [],
  instructor: u => [make(u, 'set:instructor', {
    gid: 'instructor', name: '教官：隊伍元素精通 +120', action: 'E', dur: 8, target: 'team',
    desc: '觸發元素反應後，隊伍元素精通提升 120', eff: x => ({ em: 120 }),
  })],
  tenacityofthemillelith: u => [make(u, 'set:tom', {
    gid: 'tom', name: '千岩牢固：隊伍攻擊力 +20%', action: 'E', dur: 3, target: 'team',
    desc: '元素戰技命中後，隊伍攻擊力提升 20%，持續 3 秒', eff: x => ({ atkPct: 0.2 }),
  })],
  deepwoodmemories: u => [make(u, 'set:deepwood', {
    gid: 'deepwood', name: '深林的記憶：草元素抗性 -30%', action: 'E', dur: 8, target: 'enemy',
    desc: '戰技或爆發命中後，敵人草元素抗性降低 30%', eff: x => x.hit.elem === 'dendro' ? { res: 0.3 } : null,
  })],
  archaicpetra: (u, team) => [make(u, 'set:petra', {
    gid: 'petra', name: '悠古的磐岩：結晶元素增傷 35%', action: 'E', dur: 10, target: 'team',
    desc: '撿到結晶晶片後，隊伍獲得 35% 對應元素傷害加成（需隊伍有該元素）',
    eff: x => SWIRLABLE.includes(x.hit.elem) && team.some(t => t !== u && t.elem === x.hit.elem) ? { dmg: 0.35 } : null,
  })],
  scrolloftheheroofcindercity: u => [make(u, 'set:scroll', {
    gid: 'scroll', name: '燼城勇者繪卷：反應元素增傷', action: 'E', dur: 15, target: 'team',
    desc: '觸發相關反應後，隊伍對應元素傷害加成 12%（夜魂加持時再 +28%）',
    opts: [{ k: 'ns', label: '觸發時處於夜魂加持', type: 'bool', def: true }],
    eff: x => x.hit.elem !== 'physical' ? { dmg: 0.12 + (x.o.ns ? 0.28 : 0) } : null,
  })],
  silkenmoonsserenade: u => [make(u, 'set:silken', {
    gid: 'silken', name: '紡月的夜歌：隊伍元素精通', action: 'E', dur: 8, target: 'team',
    desc: '月兆為初輝/滿輝時，隊伍元素精通提高 60/120',
    opts: [{ k: 'full', label: '月兆滿輝', type: 'bool', def: true }],
    eff: x => ({ em: x.o.full ? 120 : 60 }),
  })],
  // ---- 只對自己 ----
  crimsonwitchofflames: u => [make(u, 'set:cw', {
    name: '熾烈的炎之魔女：火元素增傷與反應加成', target: 'self',
    desc: '戰技後 2 件套效果提高（最多 3 層，+22.5% 火元素傷害），蒸發、融化加成係數 +15%',
    opts: [{ k: 'n', label: '疊層數', type: 'number', def: 1, min: 0, max: 3 }],
    eff: x => {
      const o = {};
      if (x.hit.elem === 'pyro') o.dmg = 0.075 * Math.min(x.o.n, 3);
      if (x.hit.reaction === 'vaporize' || x.hit.reaction === 'melt') o.react = 0.15;
      return Object.keys(o).length ? o : null;
    },
  })],
  emblemofseveredfate: u => [make(u, 'set:emblem', {
    name: '絕緣之旗印：依充能提升爆發傷害', target: 'self',
    desc: '基於元素充能效率的 25% 提高元素爆發傷害（最多 75%）',
    eff: x => x.hit.cat === 'q' ? { post: st => { st.dmg += Math.min(st.er * 0.25, 0.75); } } : null,
  })],
  shimenawasreminiscence: u => [make(u, 'set:shime', {
    name: '追憶之注連：普攻、重擊、下落 +50%', target: 'self',
    desc: '施放戰技（消耗 15 能量）後，普攻、重擊、下落傷害提高 50%', eff: x => isNACat(x.hit.cat) ? { dmg: 0.5 } : null,
  })],
  wandererstroupe: u => [make(u, 'set:troupe', {
    name: '流浪大地的樂團：重擊 +35%', target: 'self', desc: '法器、弓角色重擊傷害提高 35%',
    eff: x => x.hit.cat === 'ca' && ['bow', 'catalyst'].includes(u.c.weapon) ? { dmg: 0.35 } : null,
  })],
  blizzardstrayer: u => [make(u, 'set:blizzard', {
    name: '冰風迷途的勇士：暴擊率', target: 'self', desc: '攻擊冰元素影響下的敵人暴擊率 +20%，凍結時再 +20%',
    opts: [{ k: 'frozen', label: '敵人處於凍結', type: 'bool', def: false }],
    eff: x => ({ cr: x.o.frozen ? 0.4 : 0.2 }),
  })],
  heartofdepth: u => [make(u, 'set:hod', {
    name: '沉淪之心：普攻、重擊 +30%', target: 'self', desc: '施放戰技後普攻與重擊傷害提高 30%',
    eff: x => x.hit.cat === 'na' || x.hit.cat === 'ca' ? { dmg: 0.3 } : null,
  })],
  thunderingfury: u => [make(u, 'set:tf', {
    name: '如雷的盛怒：超激化加成 +20%', target: 'self', desc: '超激化反應帶來的傷害提升提高 20%',
    eff: x => x.hit.reaction === 'aggravate' ? { react: 0.2 } : null,
  })],
  paleflame: u => [make(u, 'set:pf', {
    name: '蒼白之火：攻擊力與物理增傷', target: 'self', desc: '戰技命中後疊滿兩層：攻擊力 +18%，物理傷害再 +25%',
    eff: x => ({ atkPct: 0.18, dmg: x.hit.elem === 'physical' ? 0.25 : 0 }),
  })],
  marechausseehunter: u => [make(u, 'set:mh', {
    name: '逐影獵人：暴擊率 +36%', target: 'self', desc: '生命值變化時暴擊率提升 12%，最多 3 層',
    opts: [{ k: 'n', label: '層數', type: 'number', def: 3, min: 0, max: 3 }], eff: x => ({ cr: 0.12 * Math.min(x.o.n, 3) }),
  })],
  goldentroupe: u => [make(u, 'set:gt', {
    name: '黃金劇團：戰技增傷', target: 'self', desc: '元素戰技傷害提升 25%，在後台時再提升 25%',
    opts: [{ k: 'off', label: '從後台出手', type: 'bool', def: true }], eff: x => x.hit.cat === 'e' ? { dmg: 0.25 + (x.o.off ? 0.25 : 0) } : null,
  })],
  nymphsdream: u => [make(u, 'set:nymph', {
    name: '水仙之夢：攻擊力與水元素增傷', target: 'self', desc: '3 層時攻擊力 +25%、水元素傷害 +15%',
    eff: x => ({ atkPct: 0.25, dmg: x.hit.elem === 'hydro' ? 0.15 : 0 }),
  })],
  vourukashasglow: u => [make(u, 'set:vg', {
    name: '花海甘露之光：戰技、爆發增傷', target: 'self', desc: '戰技與爆發傷害提升 10%，受傷後每層再 +8%（最多 5 層）',
    opts: [{ k: 'n', label: '受傷層數', type: 'number', def: 0, min: 0, max: 5 }],
    eff: x => x.hit.cat === 'e' || x.hit.cat === 'q' ? { dmg: 0.1 + 0.08 * Math.min(x.o.n, 5) } : null,
  })],
  desertpavilionchronicle: u => [make(u, 'set:dpc', {
    name: '沙上樓閣史話：普攻、重擊、下落 +40%', target: 'self', desc: '重擊命中後普攻、重擊、下落傷害提升 40%',
    eff: x => isNACat(x.hit.cat) ? { dmg: 0.4 } : null,
  })],
  obsidiancodex: u => [make(u, 'set:oc', {
    name: '黑曜秘典：暴擊率 +40%', ...ns(u), target: 'self', desc: '在場上消耗夜魂值後暴擊率提高 40%',
    eff: x => ({ cr: 0.4 }),
  })],
  unfinishedreverie: u => [make(u, 'set:ur', {
    name: '未竟的遐思：增傷 50%', target: 'self', desc: '附近有燃燒狀態的敵人時，造成的傷害提升最多 50%',
    opts: [{ k: 'v', label: '目前加成（%）', type: 'number', def: 50, min: 0, max: 50 }], eff: x => ({ dmg: Math.min(x.o.v, 50) / 100 }),
  })],
  fragmentofharmonicwhimsy: u => [make(u, 'set:fhw', {
    name: '諧律異想斷章：增傷', target: 'self', desc: '生命之契變化時傷害提升 18%，最多 3 層',
    opts: [{ k: 'n', label: '層數', type: 'number', def: 3, min: 0, max: 3 }], eff: x => ({ dmg: 0.18 * Math.min(x.o.n, 3) }),
  })],
  finaleofthedeepgalleries: u => [make(u, 'set:fdg', {
    name: '深廊終曲：普攻、爆發 +60%', target: 'self', desc: '元素能量為 0 時，普通攻擊與元素爆發傷害提升 60%',
    eff: x => x.hit.cat === 'na' || x.hit.cat === 'q' ? { dmg: 0.6 } : null,
  })],
  longnightsoath: u => [make(u, 'set:lno', {
    name: '長夜之誓：下落攻擊增傷', target: 'self', desc: '下落攻擊傷害每層提升 15%，最多 5 層',
    opts: [{ k: 'n', label: '層數', type: 'number', def: 5, min: 0, max: 5 }], eff: x => x.hit.cat === 'plunge' ? { dmg: 0.15 * Math.min(x.o.n, 5) } : null,
  })],
  gildeddreams: (u, team) => {
    const same = team.filter(t => t !== u && t.elem === u.elem).length, diff = team.filter(t => t !== u && t.elem !== u.elem).length;
    return [make(u, 'set:gd', {
      name: '飾金之夢：攻擊力、元素精通', target: 'self', desc: '依隊友元素：同元素每人攻擊力 +14%，不同元素每人元素精通 +50',
      eff: x => ({ atkPct: 0.14 * Math.min(same, 3), em: 50 * Math.min(diff, 3) }),
    })];
  },
  huskofopulentdreams: u => [make(u, 'set:husk', {
    name: '華館夢醒形骸記：防禦力與岩元素增傷', target: 'self', desc: '4 層時防禦力 +24%、岩元素傷害 +24%',
    eff: x => ({ defPct: 0.24, dmg: x.hit.elem === 'geo' ? 0.24 : 0 }),
  })],
  gladiatorsfinale: u => [make(u, 'set:glad', {
    name: '角鬥士的終幕禮：普攻 +35%', target: 'self', desc: '單手劍、雙手劍、長柄武器角色普通攻擊傷害提高 35%',
    eff: x => x.hit.cat === 'na' && MELEE.includes(u.c.weapon) ? { dmg: 0.35 } : null,
  })],
  nighttimewhispersintheechoingwoods: u => [make(u, 'set:ntw', {
    name: '回聲之林夜話：岩元素增傷', target: 'self', desc: '施放戰技後岩元素傷害 +20%，在結晶護盾下提高 150%',
    opts: [{ k: 'sh', label: '處於結晶護盾下', type: 'bool', def: false }], eff: x => x.hit.elem === 'geo' ? { dmg: x.o.sh ? 0.5 : 0.2 } : null,
  })],
  adaycarvedfromrisingwinds: u => [make(u, 'set:adcrw', {
    name: '風起之日：攻擊力 +25%', target: 'self', desc: '攻擊命中後攻擊力提高 25%（完成魔女的課業時暴擊率再 +20%）',
    opts: [{ k: 'witch', label: '已完成魔女的課業', type: 'bool', def: false }], eff: x => ({ atkPct: 0.25, cr: x.o.witch ? 0.2 : 0 }),
  })],
  lavawalker: u => [make(u, 'set:lava', { name: '渡過烈火的賢人：+35%', target: 'self', on: false, desc: '對火元素影響下的敵人傷害提升 35%', eff: x => ({ dmg: 0.35 }) })],
  thundersoother: u => [make(u, 'set:ts', { name: '平息鳴雷的尊者：+35%', target: 'self', on: false, desc: '對雷元素影響下的敵人傷害提升 35%', eff: x => ({ dmg: 0.35 }) })],
};

// ============ 武器 ============
export const WEAPON_BUFFS = {
  thrillingtalesofdragonslayers: u => [make(u, 'w:ttds', {
    gid: 'ttds', name: '討龍英傑譚：下一位角色攻擊力', action: 'E', dur: 10, target: 'others',
    desc: '切換角色時，新登場角色攻擊力提升', eff: x => ({ atkPct: rf(u, [0.24, 0.3, 0.36, 0.42, 0.48]) }),
  })],
  freedomsworn: u => [make(u, 'w:fs', {
    gid: 'fs', name: '蒼古自由之誓：隊伍攻擊力與普攻增傷', action: 'E', dur: 12, target: 'team',
    desc: '觸發反應收集兩枚奮起之符後，隊伍普攻、重擊、下落傷害與攻擊力提升',
    eff: x => ({ atkPct: rf(u, [0.2, 0.25, 0.3, 0.35, 0.4]), dmg: isNACat(x.hit.cat) ? rf(u, [0.16, 0.2, 0.24, 0.28, 0.32]) : 0 }),
  })],
  elegyfortheend: u => [make(u, 'w:elegy', {
    gid: 'elegy', name: '終末嗟嘆之詩：隊伍精通與攻擊力', action: 'Q', dur: 12, target: 'team',
    desc: '收集四枚追思之符後，隊伍元素精通與攻擊力提升',
    eff: x => ({ em: rf(u, [100, 125, 150, 175, 200]), atkPct: rf(u, [0.2, 0.25, 0.3, 0.35, 0.4]) }),
  })],
  songofbrokenpines: u => [make(u, 'w:sobp', {
    gid: 'sobp', name: '松籟響起之時：隊伍攻擊力', action: 'E', dur: 12, target: 'team',
    desc: '收集四枚低語之符後，隊伍攻擊力提升', eff: x => ({ atkPct: rf(u, [0.2, 0.25, 0.3, 0.35, 0.4]) }),
  })],
  keyofkhajnisut: u => [make(u, 'w:key', {
    gid: 'key', name: '聖顯之鑰：隊伍元素精通', action: 'E', dur: 20, target: 'others',
    desc: '宏大詩篇疊滿 3 層時，依裝備者生命值上限提升隊伍元素精通',
    eff: x => ({ em: rf(u, [0.002, 0.0025, 0.003, 0.0035, 0.004]) * P(u).hp }),
  })],
  athousandfloatingdreams: u => [make(u, 'w:tfd', {
    name: '千夜浮夢：隊友元素精通', action: null, target: 'others',
    desc: '隊伍中其他角色元素精通提升', eff: x => ({ em: rf(u, [40, 42, 44, 46, 48]) }),
  })],
  sapwoodblade: u => [make(u, 'w:leaf', {
    gid: 'leaf', name: '原木刀：種識之葉元素精通', action: 'E', dur: 12, target: 'active',
    desc: '撿到種識之葉的角色元素精通提升', eff: x => ({ em: rf(u, [60, 75, 90, 105, 120]) }),
  })],
  forestregalia: u => [make(u, 'w:leaf2', {
    gid: 'leaf', name: '森林王器：種識之葉元素精通', action: 'E', dur: 12, target: 'active',
    desc: '撿到種識之葉的角色元素精通提升', eff: x => ({ em: rf(u, [60, 75, 90, 105, 120]) }),
  })],
  wolfsgravestone: u => [make(u, 'w:wolf', {
    gid: 'wolf', name: '狼的末路：隊伍攻擊力 +40%', action: null, target: 'team', on: false,
    desc: '命中生命值低於 30% 的敵人時，隊伍攻擊力提升', eff: x => ({ atkPct: rf(u, [0.4, 0.5, 0.6, 0.7, 0.8]) }),
  })],
  mistsplitterreforged: u => [make(u, 'w:mist', {
    name: '霧切之回光：霧切之巴印', target: 'self',
    desc: '持有 1/2/3 層巴印時獲得自身元素傷害加成',
    opts: [{ k: 'n', label: '巴印層數', type: 'number', def: 3, min: 0, max: 3 }],
    eff: x => x.hit.elem === u.elem ? { dmg: [0, rf(u, [0.08, 0.1, 0.12, 0.14, 0.16]), rf(u, [0.16, 0.2, 0.24, 0.28, 0.32]), rf(u, [0.28, 0.35, 0.42, 0.49, 0.56])][Math.min(x.o.n, 3)] } : null,
  })],
  athousandblazingsuns: u => [make(u, 'w:tbs', {
    name: '落日重燃的黎明：焚光', action: null, target: 'self',
    desc: '施放戰技或爆發後暴擊傷害、攻擊力提升',
    eff: x => ({ cd: rf(u, [0.2, 0.25, 0.3, 0.35, 0.4]), atkPct: rf(u, [0.28, 0.35, 0.42, 0.49, 0.56]) }),
  }), make(u, 'w:tbs-ns', {
    name: '落日重燃的黎明：夜魂加持下焚光提高 75%', ...ns(u), target: 'self',
    desc: '處於夜魂加持狀態時，「焚光」的暴擊傷害與攻擊力加成再提高 75%',
    eff: x => ({ cd: 0.75 * rf(u, [0.2, 0.25, 0.3, 0.35, 0.4]), atkPct: 0.75 * rf(u, [0.28, 0.35, 0.42, 0.49, 0.56]) }),
  })],
  kagurasverity: u => [make(u, 'w:kagura', {
    name: '神樂之真意：神樂舞', target: 'self',
    desc: '3 層時元素戰技傷害提升 36%，並獲得 12% 所有元素傷害加成（以精煉 1 計，依精煉提高）',
    eff: x => ({ dmg: (x.hit.cat === 'e' ? 3 * rf(u, [0.12, 0.15, 0.18, 0.21, 0.24]) : 0) + (x.hit.elem !== 'physical' ? rf(u, [0.12, 0.15, 0.18, 0.21, 0.24]) : 0) }),
  })],
};

// 有建立模型的角色清單（顯示在網頁上）
export const MODELLED = Object.keys(CHAR_BUFFS);

// 有條件的 2 件套效果（無條件的已算在面板裡）
export const SET2_BUFFS = {
  obsidiancodex: u => [make(u, 'set2:oc', {
    name: '黑曜秘典 2 件：增傷 15%', ...ns(u), target: 'self', desc: '處於夜魂加持狀態並在場上時，造成的傷害提高 15%',
    eff: x => ({ dmg: 0.15 }),
  })],
};

export function buildBuffs(team) {
  const list = [];
  for (const u of team) {
    const f = CHAR_BUFFS[u.c.key];
    if (f) list.push(...f(u, team).filter(Boolean));
    for (const [k, n] of Object.entries(u.sets || {})) {
      if (n >= 4 && SET_BUFFS[k]) list.push(...SET_BUFFS[k](u, team).filter(Boolean));
      if (n >= 2 && SET2_BUFFS[k]) list.push(...SET2_BUFFS[k](u, team).filter(Boolean));
    }
    const wk = u.weapon && u.weapon.w && u.weapon.w.key;
    if (wk && WEAPON_BUFFS[wk]) list.push(...WEAPON_BUFFS[wk](u, team).filter(Boolean));
  }
  // 同名不可疊加的效果只保留一個
  const seen = new Set();
  return list.filter(b => { if (!b.gid) return true; if (seen.has(b.gid)) return false; seen.add(b.gid); return true; });
}
