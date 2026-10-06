// ════════════════════════════════════════════════════════════════════
// VTS 共用工具（三頁共用：index.html / quiz.html / result.html）
// ════════════════════════════════════════════════════════════════════

// ── 主題 ──
document.documentElement.setAttribute('data-theme', localStorage.getItem('theme') || 'dark');

function toggleTheme() {
    const html = document.documentElement;
    const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', next);
    localStorage.setItem('theme', next);
}

/** HTML 跳脫：防止 XSS */
function h(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** Fisher-Yates 洗牌（in-place） */
function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

/** Set 相等比較 */
function setsEqual(a, b) {
    return a.size === b.size && [...a].every(x => b.has(x));
}

// ── 題目來源（冊次 / 課次）──

/** 把舊格式的來源字串（"冊次 課次"）拆成 { vol, lesson }；僅供沒有結構化欄位的舊資料使用 */
function splitSourceLabel(label) {
    const s = (label || '').trim();
    if (!s) return { vol: '', lesson: '' };
    const tokens = s.split(/\s+/);
    // 從第 2 個詞開始找 L1 / W2 這類課次，找到就把它之後全部當課次（冊次名稱含空格也不會被切錯）
    const idx = tokens.findIndex((t, i) => i > 0 && /^(L\d+|W\d+)/.test(t));
    if (idx > 0) return { vol: tokens.slice(0, idx).join(' '), lesson: tokens.slice(idx).join(' ') };
    if (tokens.length > 1) return { vol: tokens[0], lesson: tokens.slice(1).join(' ') };
    return { vol: s, lesson: '' };
}

/** 課次只保留 Lx / Wx 的部分（例如 "L1 補充" → "L1"）；沒有 Lx / Wx 就維持原樣 */
function shortLesson(lesson) {
    const m = (lesson || '').match(/(?<![A-Za-z])[LW]\d+(?![A-Za-z0-9])/);
    return m ? m[0] : (lesson || '');
}

/** 取得題目來源兩段文字 { vol, lesson }；forResult=true 時用結果頁版本（雜誌顯示月份） */
function getSourceParts(q, forResult) {
    if (q._srcVol !== undefined) {
        return {
            vol:    (forResult && q._resVol !== undefined) ? q._resVol : q._srcVol,
            lesson: shortLesson(q._lesson),
        };
    }
    const p = splitSourceLabel((forResult && q._sourceResult) || q._source);
    return { vol: p.vol, lesson: shortLesson(p.lesson) };
}

// ── 今日完成題數統計（localStorage）──
const DAILY_STATS_KEY = 'vts_daily_stats';

/** 取得本機日期字串 YYYY-MM-DD */
function getTodayDateStr() {
    const d   = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 將今日完成題數加上 n（若記錄的日期不是今天，會先歸零再加） */
function addDailyCompletedCount(n) {
    const today = getTodayDateStr();
    let stats = null;
    try { stats = JSON.parse(localStorage.getItem(DAILY_STATS_KEY) || 'null'); }
    catch (e) { stats = null; }

    const count = (stats && stats.date === today) ? stats.count + n : n;
    try { localStorage.setItem(DAILY_STATS_KEY, JSON.stringify({ date: today, count })); }
    catch (e) { console.warn('[Storage] 儲存今日完成題數失敗', e); }
}

/** 取得今日已完成題數（記錄不是今天的話回傳 0） */
function getDailyCompletedCount() {
    let stats = null;
    try { stats = JSON.parse(localStorage.getItem(DAILY_STATS_KEY) || 'null'); }
    catch (e) { stats = null; }
    return (stats && stats.date === getTodayDateStr()) ? stats.count : 0;
}

// ════════════════════════════════════════════════════════════════════
// IndexedDB 共用層（題庫 banks ＋ 歷史紀錄 history）
// 注意：所有頁面都必須透過這裡的 openDB() 開啟資料庫，版本號才會一致
// ════════════════════════════════════════════════════════════════════

const DB_NAME       = 'vts_db';
const DB_VERSION    = 2;
const BANK_STORE    = 'banks';
const HISTORY_STORE = 'history';
let _db = null;

function openDB() {
    return new Promise((resolve, reject) => {
        if (_db) { resolve(_db); return; }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = e => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(BANK_STORE))    db.createObjectStore(BANK_STORE);
            if (!db.objectStoreNames.contains(HISTORY_STORE)) db.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
        };
        req.onsuccess = e => {
            _db = e.target.result;
            _db.onversionchange = () => { _db.close(); _db = null; };
            resolve(_db);
        };
        req.onerror   = e => reject(e.target.error);
        req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
}

// ── 歷史紀錄 ──

/** 時間戳 → 'YYYY-MM-DD HH:mm' */
function formatDateTime(ts) {
    const d   = new Date(ts);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 新增一筆歷史紀錄。編號 yymmdd-xxx 在同一個 transaction 內計算：
 * 取當日已有的最大序號 + 1（刪除舊紀錄後序號也不會重複）。
 * 成功回傳編號字串，失敗回傳 null。
 */
async function addHistoryRecord(record) {
    try {
        const db = await openDB();
        return await new Promise((resolve, reject) => {
            const tx    = db.transaction(HISTORY_STORE, 'readwrite');
            const store = tx.objectStore(HISTORY_STORE);
            const d     = new Date(record.ts);
            const pad   = n => String(n).padStart(2, '0');
            const prefix = `${pad(d.getFullYear() % 100)}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
            let id = null;

            const keysReq = store.getAllKeys();
            keysReq.onsuccess = () => {
                let max = 0;
                keysReq.result.forEach(k => {
                    if (typeof k === 'string' && k.startsWith(prefix + '-')) {
                        const n = parseInt(k.slice(prefix.length + 1), 10);
                        if (n > max) max = n;
                    }
                });
                id = `${prefix}-${String(max + 1).padStart(3, '0')}`;
                store.add({ ...record, id });
            };
            tx.oncomplete = () => resolve(id);
            tx.onerror    = () => reject(tx.error);
            tx.onabort    = () => reject(tx.error);
        });
    } catch (e) { console.warn('[History] add failed', e); return null; }
}

/** 取得全部歷史紀錄（新到舊） */
async function getAllHistory() {
    try {
        const db = await openDB();
        return await new Promise((resolve, reject) => {
            const req = db.transaction(HISTORY_STORE, 'readonly').objectStore(HISTORY_STORE).getAll();
            req.onsuccess = () => resolve(
                (req.result || []).sort((a, b) => (b.ts - a.ts) || b.id.localeCompare(a.id))
            );
            req.onerror = () => reject(req.error);
        });
    } catch (e) { console.warn('[History] load failed', e); return []; }
}

/** 取得單筆歷史紀錄，找不到回傳 null */
async function getHistory(id) {
    try {
        const db = await openDB();
        return await new Promise((resolve, reject) => {
            const req = db.transaction(HISTORY_STORE, 'readonly').objectStore(HISTORY_STORE).get(id);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror   = () => reject(req.error);
        });
    } catch (e) { console.warn('[History] get failed', e); return null; }
}

/** 刪除單筆歷史紀錄 */
async function deleteHistory(id) {
    try {
        const db = await openDB();
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(HISTORY_STORE, 'readwrite');
            tx.objectStore(HISTORY_STORE).delete(id);
            tx.oncomplete = () => resolve(true);
            tx.onerror    = () => reject(tx.error);
        });
    } catch (e) { console.warn('[History] delete failed', e); return false; }
}

/** 清除全部歷史紀錄 */
async function clearHistory() {
    try {
        const db = await openDB();
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(HISTORY_STORE, 'readwrite');
            tx.objectStore(HISTORY_STORE).clear();
            tx.oncomplete = () => resolve(true);
            tx.onerror    = () => reject(tx.error);
        });
    } catch (e) { console.warn('[History] clear failed', e); return false; }
}

// ════════════════════════════════════════════════════════════════════
// 匯出錯題（結果頁與歷史紀錄頁共用）
// ════════════════════════════════════════════════════════════════════

/** 把錯題（question 物件陣列）轉成可重新匯入的題庫文字格式 */
function buildWrongAnswersText(questions) {
    // 依「原始題庫」分組，題庫名稱以字典序排列（與本次測驗出題/作答/答錯順序無關）
    const groups = {};
    questions.forEach(q => {
        const bank = q._bank || '未知題庫';
        (groups[bank] = groups[bank] || []).push(q);
    });
    const bankNames = Object.keys(groups).sort((a, b) => a.localeCompare(b, 'zh-Hant'));

    const lines = [];
    bankNames.forEach((bank, gi) => {
        // 每個題庫內部，依照題目在原始題庫檔案中的原始順序排列
        const qs = groups[bank].slice().sort((a, b) => (a._idx ?? 0) - (b._idx ?? 0));

        if (gi > 0) lines.push('');

        let lastVolume = null, lastLesson = null;
        qs.forEach(q => {
            // 優先使用檔案中的原始標題（_vol / _lesson）；舊資料沒有這兩個欄位時，退回用 _source 拆解
            let volume, lesson;
            if (q._vol !== undefined) {
                volume = (q._vol || '').trim();
                lesson = (q._lesson || '').trim();
            } else {
                const src   = (q._source || '').trim();
                const parts = src ? src.split(' ') : [];
                volume = parts[0] || '';
                lesson = parts.length > 1 ? parts.slice(1).join(' ') : '';
            }

            // 還原大分類（volume）/ 偏旁課別（lesson）標頭行，維持與原題庫相同的格式
            if (volume && volume !== lastVolume) {
                lines.push(volume);
                lastVolume = volume;
                lastLesson = null;
            }
            if (lesson && lesson !== lastLesson) {
                lines.push(lesson);
                lastLesson = lesson;
            }

            lines.push(`${q.word}\t${q.pos}\t${q.meaning}`);
        });
    });
    return lines.join('\n') + '\n';
}

/** 觸發瀏覽器下載純文字檔 */
function downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
