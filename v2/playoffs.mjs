// 季後賽週曆・換人模擬 的資料層。兩個地方共用同一份:
//   - playoffs-snap.mjs(GitHub Actions,Node):抓 ESPN → 寫 v2/playoffs-data.json(內建快照)。
//   - v2/playoffs.html(瀏覽器):打開時先用快照畫出來,再直接向 ESPN 公開 API 抓最新的蓋上去。
// 不能用 Node 專用 API。只讀 ESPN,不做任何異動。
const BASE = 'https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba/seasons/2027';
const L = BASE + '/segments/0/leagues/406470928';
export const ME = 'aespa';

// scoring period 14 = Mon 11/2/2026(美東),之後每天 +1
const ANCHOR_SP = 14, ANCHOR_MS = Date.UTC(2026, 10, 2);
export const spDate = sp => { const d = new Date(ANCHOR_MS + (sp - ANCHOR_SP) * 86400000); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); };
export const spDow = sp => new Date(ANCHOR_MS + (sp - ANCHOR_SP) * 86400000).getUTCDay(); // 0 = 週日

// 季後賽:第一輪 3/15–3/21、第二輪 3/22–3/28、決賽兩週 3/29–4/11(美東)
export const DEFAULT_ROUNDS = [
  { key: 'r1', label: '第一輪', from: 147, to: 153 },
  { key: 'r2', label: '第二輪', from: 154, to: 160 },
  { key: 'f1', label: '決賽 第 1 週', from: 161, to: 167, group: '決賽' },
  { key: 'f2', label: '決賽 第 2 週', from: 168, to: 174, group: '決賽' },
];

const POS_SLOTS = [0, 1, 2, 3, 4, 5, 6];
const r1 = v => v == null ? null : Math.round(v * 10) / 10;
const nm = t => t.name || ((t.location || '') + ' ' + (t.nickname || '')).trim();

function statOf(p, id) {
  const s = (p.stats || []).find(x => x.id === id);
  if (!s || s.appliedAverage == null) return [null, null];
  const gp = s.appliedTotal != null && s.appliedAverage ? Math.round(s.appliedTotal / s.appliedAverage) : null;
  return [r1(s.appliedAverage), gp];
}

function toPlayer(p, ft, extra) {
  const [s27, g27] = statOf(p, '002027');
  const [s26, g26] = statOf(p, '002026');
  return Object.assign({
    id: p.id, n: p.fullName, t: p.proTeamId,
    el: (p.eligibleSlots || []).filter(s => POS_SLOTS.includes(s)),
    inj: p.injuryStatus || 'ACTIVE', s27, g27, s26, g26,
    own: r1(p.ownership && p.ownership.percentOwned), ft,
  }, extra || {});
}

const SLOT = { 0: 'PG', 1: 'SG', 2: 'SF', 3: 'PF', 4: 'C', 5: 'G', 6: 'F', 11: 'UTIL', 12: 'BN', 13: 'IR' };

// get(url, headers?) -> JSON。opts.fa = false 時不抓自由球員(瀏覽器抓不到時用快照的)。
export async function fetchPlayoffData(get, opts = {}) {
  const meta = await get(L + '?view=mTeam&view=mSettings');
  const cal = await get(BASE + '?view=proTeamSchedules_wl');
  const today = meta.scoringPeriodId;
  const ros = await get(L + '?view=mRoster&scoringPeriodId=' + today);

  // 季後賽最後一天 = ESPN 的 finalScoringPeriod;各輪長度用 playoffMatchupPeriodLengthByRound(週)往回推
  let rounds = DEFAULT_ROUNDS;
  try {
    const end = meta.status.finalScoringPeriod, by = meta.settings.scheduleSettings.playoffMatchupPeriodLengthByRound;
    if (end && by && by['1'] === 1 && by['2'] === 1 && by['3'] === 2) {
      const f = end - 27;
      rounds = DEFAULT_ROUNDS.map((r, i) => Object.assign({}, r, { from: f + 7 * i, to: f + 7 * i + 6 }));
    }
  } catch (e) {}
  const lo = rounds[0].from, hi = rounds[rounds.length - 1].to;
  const pro = {}, games = {};
  cal.settings.proTeams.forEach(p => {
    pro[p.id] = p.abbrev;
    const g = p.proGamesByScoringPeriod || {};
    games[p.id] = Object.keys(g).map(Number).filter(sp => sp >= lo && sp <= hi && (g[sp] || []).length > 0).sort((a, b) => a - b);
  });

  const teams = {};
  let me = null;
  meta.teams.forEach(t => { teams[t.id] = { name: nm(t), ab: t.abbrev }; if (nm(t) === ME) me = t.id; });

  const players = [];
  const seen = new Set();
  ros.teams.forEach(t => (t.roster ? t.roster.entries : []).forEach(e => {
    const p = e.playerPoolEntry.player; seen.add(p.id);
    players.push(toPlayer(p, t.id, { sl: SLOT[e.lineupSlotId] || '' }));
  }));

  let fa = null;
  if (opts.fa !== false) {
    try {
      const filter = { players: {
        filterStatus: { value: ['FREEAGENT', 'WAIVERS'] },
        filterSlotIds: { value: POS_SLOTS.concat([11]) },
        sortPercOwned: { sortPriority: 1, sortAsc: false },
        limit: opts.faLimit || 300,
        filterRanksForScoringPeriodIds: { value: [today] },
      } };
      const j = await get(L + '?view=kona_player_info&scoringPeriodId=' + today, { 'X-Fantasy-Filter': JSON.stringify(filter) });
      fa = [];
      (j.players || []).forEach(x => {
        const p = x.player; if (!p || seen.has(p.id)) return; seen.add(p.id);
        fa.push(toPlayer(p, 0, x.status === 'WAIVERS' ? { wa: 1 } : null));
      });
    } catch (e) { fa = null; }
  }
  if (fa) players.push(...fa);

  return {
    asof: new Date().toISOString(), today, finalSp: meta.status && meta.status.finalScoringPeriod, me, teams, pro, rounds, games, players,
    faOk: !!fa,
    sched: (() => { const ss = (meta.settings && meta.settings.scheduleSettings) || {}; const o = {};
      Object.keys(ss).forEach(k => { if (k !== 'matchupPeriods') o[k] = ss[k]; });
      const mp = ss.matchupPeriods || {}; o.mp = {}; Object.keys(mp).filter(k => +k >= 17).forEach(k => o.mp[k] = mp[k]); return o; })(),
  };
}

// ---------- 評估 ----------
// 每場預估分:本季和上季都有就取平均,只有一季就用那一季(聯盟計分,ESPN appliedAverage)。
export function value(p) {
  const v = [p.s27, p.s26].filter(x => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}

// 先發 10 格:PG SG SF PF C G F UTIL×3
const LINEUP = [0, 1, 2, 3, 4, 5, 6, 11, 11, 11];
export const SLOT_LABEL = ['PG', 'SG', 'SF', 'PF', 'C', 'G', 'F', 'UT', 'UT', 'UT'];
const fits = (p, slot) => slot === 11 || p.el.includes(slot);

// 當天有比賽的人裡,依位置排出分數最高的先發組合(精確解,10 格最多 1024 種狀態)
// 回傳 start(先發的人)、slot(球員 id → 排在第幾格,對應 SLOT_LABEL)、pts
export function bestLineup(list) {
  const n = list.length, S = 1 << LINEUP.length, NEG = -1e9;
  if (!n) return { start: new Set(), slot: new Map(), pts: 0 };
  let dp = new Float64Array(S).fill(NEG); dp[0] = 0;
  const chs = [];
  for (let i = 0; i < n; i++) {
    const p = list[i], w = value(p) + 0.001; // 0.001 讓沒有數據的人也會被排上
    const nd = Float64Array.from(dp), ch = new Int8Array(S).fill(-1);
    for (let m = 0; m < S; m++) {
      if (dp[m] === NEG) continue;
      for (let j = 0; j < LINEUP.length; j++) {
        if (m & (1 << j) || !fits(p, LINEUP[j])) continue;
        const m2 = m | (1 << j), v = dp[m] + w;
        if (v > nd[m2] + 1e-9) { nd[m2] = v; ch[m2] = j; }
      }
    }
    chs.push(ch); dp = nd;
  }
  let m = 0; for (let k = 1; k < S; k++) if (dp[k] > dp[m]) m = k;
  const start = new Set(), slot = new Map(); let pts = 0;
  for (let i = n - 1; i >= 0; i--) { const j = chs[i][m]; if (j >= 0) { start.add(list[i].id); slot.set(list[i].id, j); pts += value(list[i]); m ^= (1 << j); } }
  // 排在 UTIL 的人,如果他能打的位置格還空著,就移過去(分數不變,只是看起來比較直覺)
  const usedJ = new Set(slot.values());
  list.forEach(p => {
    const j = slot.get(p.id); if (j == null || LINEUP[j] !== 11) return;
    const k = LINEUP.findIndex((s, i) => i < 7 && !usedJ.has(i) && fits(p, s));
    if (k >= 0) { usedJ.delete(j); usedJ.add(k); slot.set(p.id, k); }
  });
  return { start, slot, pts };
}

// 一個陣容在季後賽每天、每輪的情況
export function simulate(D, roster, opt = {}) {
  const hasGame = (tid, sp) => (D.games[tid] || []).includes(sp);
  const out = D.rounds.map(r => {
    const days = [];
    let games = 0, used = 0, pts = 0;
    for (let sp = r.from; sp <= r.to; sp++) {
      const play = roster.filter(p => hasGame(p.t, sp));
      const usable = play.filter(p => !(opt.skipOut && p.inj === 'OUT'));
      const L = bestLineup(usable);
      games += play.length; used += L.start.size; pts += L.pts;
      days.push({ sp, play, start: L.start, slot: L.slot, pts: L.pts });
    }
    return { r, days, games, used, pts };
  });
  return out;
}

// 聯盟每一隊的季後賽情況(換人時,換進的人從原隊移除;只從一隊換進時,送出的人算到那一隊)
export function leagueSim(D, opt = {}, swap) {
  const outs = swap ? swap.outs : new Set(), ins = swap ? swap.ins : [];
  const inIds = new Set(ins.map(p => p.id));
  const from = new Set(ins.filter(p => p.ft && p.ft !== D.me).map(p => p.ft));
  const outPl = D.players.filter(p => outs.has(p.id));
  const res = {};
  Object.keys(D.teams).forEach(k => {
    const id = +k;
    let roster = D.players.filter(p => p.ft === id && !inIds.has(p.id) && !(id === D.me && outs.has(p.id)));
    if (id === D.me) roster = roster.concat(ins);
    else if (from.size === 1 && from.has(id)) roster = roster.concat(outPl);
    res[id] = simulate(D, roster, opt).map(x => ({ games: x.games, used: x.used, pts: x.pts }));
  });
  return res;
}
