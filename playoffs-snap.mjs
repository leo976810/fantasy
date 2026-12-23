// GitHub Actions 用:抓 ESPN 公開資料,寫成季後賽週曆・換人模擬頁的內建快照 v2/playoffs-data.json。
// 邏輯在 v2/playoffs.mjs(瀏覽器也用同一份)。只讀 ESPN。
import fs from 'node:fs';
import { fetchPlayoffData } from './v2/playoffs.mjs';
const get = async (u, headers) => { const r = await fetch(u, { headers: headers || {} }); if (!r.ok) throw new Error(u + ' -> HTTP ' + r.status); return r.json(); };
const D = await fetchPlayoffData(get, { faLimit: 300 });
if (!D.me || !D.players.length) throw new Error('no data');
fs.writeFileSync('v2/playoffs-data.json', JSON.stringify(D));
console.log('players', D.players.length, 'faOk', D.faOk, 'sched', JSON.stringify(D.sched));
