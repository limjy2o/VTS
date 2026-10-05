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
