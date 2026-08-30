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
