---
name: daily
description: 每日更新 AESPA 日報的手寫判斷(今天要做的事、Threads 動態)。每天在新對話裡執行一次;只讀 brief.json,寫一份小的 hand.json,套用後 push。
model: sonnet
---

# 每日更新(手寫判斷)

網站其他區塊都由 GitHub Actions 自動更新,這裡只寫 `todo` 和 `threads`。目標是少讀、少寫:不要整份讀 `data.json` 或 `v2/index.html`。

## 步驟

1. 在 repo 根目錄 `git pull -q`。
2. 每次都先手動觸發一次 `update-data`,等它跑完再 `git pull`,確保數字包含剛打完的比賽(排程不一定在比賽結束後就重算過)。整段照抄執行,約 1 分鐘:
   `t=$(date -u +%Y-%m-%dT%H:%M:%SZ); gh workflow run update-data && for i in 1 2 3 4 5 6 7 8 9 10; do id=$(gh run list --workflow update-data --event workflow_dispatch -L 1 --json databaseId,createdAt -q ".[0] | select(.createdAt >= \"$t\") | .databaseId"); [ -n "$id" ] && break; sleep 3; done; gh run watch "$id" --exit-status > /dev/null && git pull -q`
   失敗就照實回報,不要用舊數字寫判斷。成功後讀 `brief.json`(約 4 KB)。
3. 需要細節時只取特定欄位,例如:
   `node -e "const h=require('fs').readFileSync('v2/index.html','utf8');const A=JSON.parse(h.match(/<script id=\"data\" type=\"application\/json\">([\s\S]*?)<\/script>/)[1]);console.log(JSON.stringify(A.picks))"`
4. Threads:追蹤清單共 6 個帳號,每個都要讀(Leo 傳新帳號時加進這份清單):
   - `@fantasy.moose`(范特西慕斯,進階數據/選秀分級)
   - `@fantasy_baskets_`(范特西籃球 Podcast)
   - `@fantasytaiwanbaseball`(台灣 fantasy 漲跌幅榜)
   - `@w.g_balls`(爆走爆胎整理)
   - `@nbafantasybible`(Yahoo 熱門加入/交易榜,英文)
   - `@emilyca95112`(灣區小市民,傷兵輪替觀察)

   用 Playwright(未登入)一次讀完 6 個帳號,整段照抄執行,通常不到 30 秒。每個帳號會印出依時間排序的最新 3 篇(連結、datetime、內文);頁面第一篇可能是置頂舊文,所以一定要照時間排序:
   ```bash
   node - <<'EOF'
   const { chromium } = require('playwright');
   const ids = ['fantasy.moose', 'fantasy_baskets_', 'fantasytaiwanbaseball', 'w.g_balls', 'nbafantasybible', 'emilyca95112'];
   (async () => {
     const b = await chromium.launch();
     const out = await Promise.all(ids.map(async id => {
       const p = await b.newPage();
       try {
         await p.goto(`https://www.threads.com/@${id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
         await p.waitForFunction(() => { const x = [...document.querySelectorAll('[data-pressable-container]')]; return x.length && x.every(e => e.innerText.trim()); }, null, { timeout: 20000 });
         await p.waitForTimeout(2000);
         const posts = await p.evaluate(id => {
           const m = new Map();
           for (const t of document.querySelectorAll(`a[href^="/@${id}/post/"] time`)) {
             const a = t.closest('a'), h = a.getAttribute('href');
             if (h.includes('/media') || m.has(h)) continue;
             const box = a.closest('[data-pressable-container]');
             m.set(h, { url: 'https://www.threads.com' + h, time: t.getAttribute('datetime'), text: (box ? box.innerText || box.textContent : '').replace(/\s+/g, ' ').slice(0, 700) });
           }
           return [...m.values()].sort((x, y) => y.time.localeCompare(x.time)).slice(0, 3);
         }, id);
         return { id, posts };
       } catch (e) { return { id, error: e.message.split('\n')[0] }; }
     }));
     for (const r of out) console.log(JSON.stringify(r, null, 1));
     await b.close();
   })();
   EOF
   ```
   雲端要用 `fantasy` 環境(已放行 `www.threads.com`、`static.cdninstagram.com`);圖片網域被擋不影響文字。出現 `error` 、`posts` 是空的或 `text` 是空的,重跑一次;還是一樣就當作讀不到。
   每個帳號取最新 2 到 3 篇,用自己的話各寫一句摘要(不要大段引用),`age` 寫發文日期(台北時間,例如 `11/12`),`time` 填上面那段印出的 `time` 原值;`apply-hand.mjs` 會依 `time` 把所有帳號混在一起、最新的排最上面,所以每篇都要有 `time`。關鍵字搜尋在未登入時無法依時間排序,`search` 留空並在 `skipped` 說明。讀不到就照實寫,不要編。
5. 寫 `todo`:2 到 4 條自動待辦沒有涵蓋的策略判斷(自動待辦已經有:先發調整、傷兵先發、增補首選、本週局勢、背靠背、上場時間變多/變少)。例如:增補首選是 waiver 還是自由球員的取捨、對手的傷兵回歸、本週輸贏差距與要不要多加人。數字一律取自 `brief.json`。**不要重寫會自動重算的預估數字**(本週預估得分、預估最終差距、勝率),它們每 4 小時就會變,手寫的會跟網站自動區塊對不上;要提就寫「見本週局勢」,只寫判斷與理由(例:對手週末人數多、要不要多加人)。
6. 把內容寫成暫存檔 `hand.json`(放在 scratchpad,不要放進 repo),格式見 `apply-hand.mjs` 開頭的說明,然後:
   `node apply-hand.mjs <hand.json 的路徑>`
7. `git add data.json`,commit(訊息例如「11/12 每日判斷」),`git pull --rebase`,`git push`。push 會觸發 Actions 重建網站。
8. 等 Actions 跑完(`gh run watch <id> --exit-status`),`git pull` 後確認 `brief.json` 的 `staleSections` 是空的。
9. 用兩三句話回報今天寫了什麼,然後結束這個對話。
