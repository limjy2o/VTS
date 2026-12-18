// ════════════════════════════════════════════════════════════════════
// 單字發音（測驗頁、結果頁共用；放在 common.js 之後載入）
// 1. 優先播放 audio/ 資料夾裡預錄的 Kokoro（af_heart）音檔，每支手機聽起來都一樣
// 2. audio/ 裡沒有的字（例如自己上傳題庫裡的新字）→ 自動改用手機／電腦的系統語音
// ════════════════════════════════════════════════════════════════════
// ===== 離線發音（用系統語音，不需網路；優先挑「離線」且品質高的英文語音）=====
const TTS_OK = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
const TS = { rate: 0.9 };   // 系統語音備援的語速
const enVoices = () => { try { return TTS_OK ? speechSynthesis.getVoices().filter((v) => /^en([-_]|$)/i.test(v.lang)) : []; } catch (e) { return []; } };
const GOOD_VOICE = /premium|enhanced|neural|natural|siri/i;
const NOVELTY_VOICE = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|eloquence)\b/i;
const PREFER_VOICE = ['Ava', 'Zoe', 'Samantha', 'Allison', 'Evan', 'Nathan', 'Tom', 'Aaron', 'Nicky', 'Daniel', 'Karen', 'Moira', 'Google US English'];
function voiceScore(v) {
  let sc = 0;
  const id = v.name + ' ' + v.voiceURI;
  if (v.localService) sc += 1000;                       // 離線語音優先
  if (GOOD_VOICE.test(id)) sc += 300;                   // 優質／加強版
  if (/compact/i.test(id)) sc -= 100;                   // iOS 精簡版品質較差
  if (NOVELTY_VOICE.test(v.name)) sc -= 3000;           // 特效／玩具聲音
  if (/^en[-_]US/i.test(v.lang)) sc += 60; else if (/^en[-_]GB/i.test(v.lang)) sc += 30;
  const i = PREFER_VOICE.findIndex((n) => v.name.indexOf(n) === 0);
  if (i >= 0) sc += 40 - i;
  return sc;
}
function chosenVoice() {
  const vs = enVoices();
  if (!vs.length) return null;
  const saved = TS.uri && vs.find((v) => v.voiceURI === TS.uri);
  return saved || vs.slice().sort((a, b) => voiceScore(b) - voiceScore(a))[0];
}
function cleanSpeech(en) {
  return String(en || '').replace(/\(.*?\)/g, ' ').split('/')[0].replace(/\s+vs\s+/gi, ', ').replace(/\bsb\.?/gi, 'somebody').replace(/\bsth\.?/gi, 'something').replace(/…|\.{3,}/g, ' ').replace(/\s+/g, ' ').trim();
}
function speakSys(text) {
  if (!TTS_OK) return;
  const t = cleanSpeech(text);
  if (!t) return;
  try {
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t);
    const v = chosenVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
    u.rate = TS.rate || 0.9;
    speechSynthesis.speak(u);
  } catch (e) {}
}
// ----- 預錄音檔（Kokoro af_heart）：音檔放在 audio/ 資料夾，依單字查表播放；查不到才用系統語音 -----
// 用 <audio> 元素播放（不用 Web Audio）：iPhone 的 Web Audio 有時會「有播放狀態但完全沒聲音」，<audio> 比較穩
const AUD = { idx: null, loading: null, packs: {}, urls: {}, el: null, tok: 0, primed: false };
const AUD_SILENT = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YSADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
const audKey = (t) => cleanSpeech(t).toLowerCase();
function audEl() {
  if (!AUD.el) { const a = new Audio(); a.preload = 'auto'; a.setAttribute('playsinline', ''); AUD.el = a; }
  return AUD.el;
}
// 第一次點擊時，在「點擊的同一個動作裡」先讓播放器播一小段靜音把它解鎖；
// 之後非同步載入音檔再換成真正的聲音，iOS 才會放行
function audPrime() {
  const a = audEl();
  if (AUD.primed) return a;
  AUD.primed = true;
  try { a.src = AUD_SILENT; const p = a.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  return a;
}
function audLoadIndex() {
  if (!AUD.loading) AUD.loading = fetch('audio/index.json').then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((j) => { AUD.idx = j; return j; }).catch(() => { AUD.idx = {}; return AUD.idx; });
  return AUD.loading;
}
function audPack(n) {
  if (!AUD.packs[n]) AUD.packs[n] = fetch('audio/pack' + n + '.mp3').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).catch((e) => { delete AUD.packs[n]; throw e; });
  return AUD.packs[n];
}
function audStop() { try { if (AUD.el) AUD.el.pause(); } catch (e) {} }
async function audUrl(key) {
  if (AUD.urls[key]) return AUD.urls[key];
  const hit = (AUD.idx || {})[key];
  if (!hit) return null;
  const bytes = (await audPack(hit[0])).slice(hit[1], hit[1] + hit[2]);   // 每個單字本身就是一段完整的 mp3
  return (AUD.urls[key] = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' })));
}
async function audPlay(key, tok) {
  const url = await audUrl(key);
  if (!url) return false;
  if (tok !== AUD.tok) return true;
  const a = audEl();
  try {
    a.pause();
    a.src = url;
    a.currentTime = 0;
    await a.play();
  } catch (e) {
    if (tok !== AUD.tok || (e && e.name === 'AbortError')) return true;   // 被下一次點擊取代，不是錯誤
    throw e;
  }
  return true;
}
function speak(text) {
  const key = audKey(text);
  if (!key) return;
  const tok = ++AUD.tok;
  try { if (TTS_OK && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel(); } catch (e) {}
  if (TS.src !== 'sys') {
    audStop();
    audPrime();
    // 索引已載入且沒有這個字 → 直接用系統語音（維持在點擊的同一個動作裡才會發聲）
    if (AUD.idx && !AUD.idx[key]) return speakSys(text);
    audLoadIndex().then(() => audPlay(key, tok)).then((ok) => { if (!ok && tok === AUD.tok) speakSys(text); }).catch(() => { if (tok === AUD.tok) speakSys(text); });
    return;
  }
  speakSys(text);
}

/** 發音按鈕的 HTML（需要 common.js 的 h()） */
function speakBtnHtml(word) {
    return `<button type="button" class="speak-btn" data-say="${h(word)}" aria-label="發音" tabindex="-1">` +
        `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">` +
        `<path d="M4 9.5v5h4l5 4v-13l-5 4z"></path><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"></path></svg></button>`;
}

// 事件委派：題目是用 innerHTML 動態產生的，所以綁在 document 上
// mousedown 不搶焦點，測驗中按喇叭不會讓正在輸入的格子失去游標
document.addEventListener('mousedown', e => { if (e.target.closest('.speak-btn')) e.preventDefault(); });
document.addEventListener('click', e => {
    const btn = e.target.closest('.speak-btn');
    if (!btn) return;
    e.preventDefault();
    speak(btn.dataset.say || '');
});
