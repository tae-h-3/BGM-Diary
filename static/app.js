// =========================================================
// 오늘의 BGM 일기 - 화면 동작
// 처음: 동의 → 첫 설정(한 장에 질문 하나) → 달력
// 흐름: 달력 → 얼굴 촬영(표정 읽기 → 3-2-1 찰칵) → 로딩 → 노래 추천
//       → 일기 쓰기(자동 저장) → 완성된 일기 → 달력
//       (카메라가 안 되면: 기분 직접 고르기 → 로딩 → 노래 추천)
// 저장: 일기·임시 저장본 = IndexedDB, 설정 = localStorage (서버에는 저장하지 않아요)
// =========================================================

// ----- 감정 정보 (앱에서 쓰는 6가지, 두려움은 제외) -----
const EMO = {
  Neutral:  { label: '평온', hint: '그냥 그런 하루',      color: '#DCD6CB', mouth: 'M10 18 L18 18', brow: '' },
  Happy:    { label: '기쁨', hint: '웃음이 난 하루',      color: '#F7D774', mouth: 'M9 17 Q14 22 19 17', brow: '' },
  Sad:      { label: '슬픔', hint: '마음이 가라앉은 하루', color: '#AFCBEA', mouth: 'M9 20 Q14 15 19 20', brow: 'M8 9 L11 8 M20 9 L17 8' },
  Angry:    { label: '화남', hint: '속이 부글부글',        color: '#F3A9A0', mouth: 'M9 20 Q14 16 19 20', brow: 'M8 8 L12 10 M20 8 L16 10' },
  Disgust:  { label: '불쾌', hint: '찜찜하고 싫은 하루',   color: '#C5DDB0', mouth: 'M9 18 Q11.5 16 14 18 Q16.5 20 19 18', brow: '' },
  Surprise: { label: '놀람', hint: '깜짝 놀란 하루',       color: '#D7C6F0', mouth: 'M14 16.5 a2.5 3 0 1 0 0.01 0', brow: '' }
};

// 감정 스티커 SVG (고정된 값만 쓰므로 innerHTML로 넣어도 안전해요)
function sticker(emo, cls = '') {
  const e = EMO[emo];
  const brow = e.brow ? `<path d="${e.brow}" fill="none" stroke="#3A3530" stroke-width="1.2" stroke-linecap="round"/>` : '';
  return `<svg class="sticker ${cls}" viewBox="0 0 28 28" aria-hidden="true">
    <circle cx="14" cy="14" r="13" fill="${e.color}" stroke="#3A3530" stroke-width="0.8"/>
    <circle cx="10" cy="12" r="1.4" fill="#3A3530"/><circle cx="18" cy="12" r="1.4" fill="#3A3530"/>
    ${brow}<path d="${e.mouth}" fill="none" stroke="#3A3530" stroke-width="1.4" stroke-linecap="round"/></svg>`;
}

// ----- 저장 키, MBTI 목록 -----
const PROFILE_KEY = 'bgmProfile';
const RECENT_KEY = 'bgmRecent';
const MAX_RECENT = 15;
const SETTINGS_KEY = 'bgmSettings';
const CONSENT_KEY = 'bgmConsent';
const CONSENT_VERSION = 1;
const SCREENS = ['screen-report', 'screen-consent', 'screen-settings', 'screen-calendar', 'screen-setup', 'screen-analyze', 'screen-pick', 'screen-loading', 'screen-today', 'screen-done'];

// ----- 표정 분석 상태 -----
const WINDOW_SIZE = 10;      // 대표 감정을 정할 때 모으는 프레임 수 (0.3초 x 10 = 약 3초)
const NO_FACE_MS = 3000;     // 이 시간 동안 얼굴이 안 보이면 안내
const GAUGE_LEN = 289;       // 게이지 원 둘레 (2 x 3.14 x 46)
let NEUTRAL_WEIGHT = 0.3;    // 서버에서 받을 값 (기본값 0.3)
let currentEmotion = null;
let timer = null;
let countdownTimer = null;
let probSum = {};
let frameCount = 0;
let inFlight = false;        // 서버 응답을 기다리는 중이면 다음 프레임은 건너뜀
let lastFaceAt = 0;
let camOk = false;

// ----- 오늘 기록 -----
let todayPhoto = null;       // 찰칵 찍은 사진 (없으면 기본 이미지)
let pickSel = 'Happy';       // 기분 직접 고르기에서 고른 감정
let todaySong = 0;           // 오늘의 노래로 고른 곡 번호
let editingDate = null;      // 수정 중인 일기의 날짜 (새 일기면 null)
let editingCreatedAt = null;
let viewYear, viewMonth;     // 달력에서 보고 있는 달 (month는 0~11)
let openedEntry = null;      // 완성 화면에 띄운 일기
let draftTimer = null;
let promptIndex = 0;

const PROMPTS = [
  '오늘 가장 기억에 남는 순간은?',
  '오늘 나를 웃게(혹은 울게) 한 건 뭐였나요?',
  '이 노래를 들으니 떠오르는 장면이 있나요?',
  '오늘의 나에게 한마디 해준다면?',
  '내일은 어떤 하루가 되면 좋겠어요?'
];
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// ----- 유튜브 플레이어 상태 -----
let ytPlayer = null;
let ytApiPromise = null;
let playlist = [];
let playIndex = 0;
let readyTimer = null;

const $ = (id) => document.getElementById(id);
const cam = $('cam');
const snap = $('snap');
const ctx = snap.getContext('2d');

function youtubeSongUrl(song) {
  if (song && song.videoId) return 'https://www.youtube.com/watch?v=' + encodeURIComponent(song.videoId);
  const query = `${song?.title || ''} ${song?.artist || ''}`.trim();
  return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query);
}

function showScreen(id) {
  if (id !== 'screen-analyze') stopCamera();
  SCREENS.forEach(s => $(s).classList.add('hidden'));
  $(id).classList.remove('hidden');
  $('nav-calendar').classList.toggle('is-active', ['screen-calendar', 'screen-done', 'screen-report'].includes(id));
  $('nav-today').classList.toggle('is-active', ['screen-analyze', 'screen-pick', 'screen-loading', 'screen-today'].includes(id));
  $('nav-settings').classList.toggle('is-active', id === 'screen-settings');
  document.querySelector('.site-header').classList.toggle('is-locked', id === 'screen-consent' || id === 'screen-setup');
  window.scrollTo(0, 0);
}

// =========================================================
// 날짜 도우미
// =========================================================
const pad = (n) => String(n).padStart(2, '0');
function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function prettyDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  const w = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${y}년 ${m}월 ${d}일 ${w}요일`;
}
function shortDate(key) {
  const [, m, d] = key.split('-').map(Number);
  return `${m}월 ${d}일`;
}

// =========================================================
// 저장소: IndexedDB (일기 entries, 임시 저장 drafts)
// =========================================================
const DB_NAME = 'bgmDiary';
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'date' });
        if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function dbRun(store, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
  });
}
const dbGet = (store, key) => dbRun(store, 'readonly', s => s.get(key));
const dbAll = (store) => dbRun(store, 'readonly', s => s.getAll());
const dbPut = (store, value) => dbRun(store, 'readwrite', s => s.put(value));
const dbDelete = (store, key) => dbRun(store, 'readwrite', s => s.delete(key));

// 카메라는 얼굴 촬영 화면에 들어갈 때만 켜고, 화면을 나가면 바로 꺼요
// (앱을 열자마자 카메라 권한을 묻지 않고, 카메라 표시등도 필요할 때만 켜져요)
let camStream = null;

async function initCamera() {
  if (camStream) { camOk = true; return; }
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: true });
    cam.srcObject = camStream;
    camOk = true;
  } catch (err) {
    console.error('[카메라 오류]', err);
    camOk = false;
  }
}

function stopCamera() {
  if (!camStream) return;
  camStream.getTracks().forEach(t => t.stop());
  camStream = null;
  cam.srcObject = null;
}

function retryCamera() {
  startAnalyze();
}

// 서버에서 약한 표정 인식 설정값 받기
async function fetchConfig() {
  try {
    const res = await fetch('/config');
    const data = await res.json();
    NEUTRAL_WEIGHT = data.NEUTRAL_WEIGHT;
  } catch (err) {
    console.error('[설정 오류]', err);
    NEUTRAL_WEIGHT = 0.3;
  }
}

// 저장된 설정 / 최근 추천곡 (저장소 오류에도 죽지 않게 처리)
function loadProfile() {
  try { return JSON.parse(localStorage.getItem(PROFILE_KEY)); }
  catch (e) { return null; }
}

function loadRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; }
  catch (e) { return []; }
}

function saveRecent(songs) {
  const recent = loadRecent();
  songs.forEach(s => recent.push(`${s.title} - ${s.artist}`));
  localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(-MAX_RECENT)));
}

function stopTimers() {
  clearInterval(timer);
  timer = null;
  clearTimeout(countdownTimer);
  countdownTimer = null;
}

// =========================================================
// 앱 설정 (표시 옵션) - localStorage
// =========================================================
const DEFAULT_SETTINGS = { photo: 'photo', font: 'hand', prompt: true, aiTitle: true };
function loadSettings() {
  try { return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}) }; }
  catch (e) { return { ...DEFAULT_SETTINGS }; }
}
function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  applySettings();
}
function applySettings() {
  const s = loadSettings();
  document.body.classList.toggle('font-plain', s.font === 'plain');
  document.body.classList.toggle('no-prompt', !s.prompt);
}

// =========================================================
// 처음 시작 ①: 동의
// =========================================================
const CONSENT_ITEMS = [
  { id: 'age', title: '만 14세 이상이에요', rows: [
    ['이유', '만 14세 미만은 보호자 동의가 필요해서 지금은 쓸 수 없어요.']] },
  { id: 'terms', title: '서비스 이용약관', rows: [
    ['내용', '일기장 서비스의 이용 방법, 사용자와 운영자의 권리와 책임'],
    ['거부 시', '일기장을 쓸 수 없어요.']] },
  { id: 'info', title: '개인정보 수집·이용', rows: [
    ['저장 항목', 'MBTI, 감정별 선호곡, 일기 내용, 일기 사진'],
    ['저장 위치', '이 기기의 브라우저 (서버에 따로 모으지 않아요)'],
    ['이용 목적', '일기 저장과 달력 표시, 노래 추천'],
    ['보관 기간', '설정에서 삭제하거나 브라우저 기록을 지울 때까지'],
    ['거부 시', '일기장을 쓸 수 없어요.']] },
  { id: 'face', title: '얼굴 이미지 처리', rows: [
    ['처리 항목', '표정을 읽는 동안의 카메라 화면'],
    ['이용 목적', '표정으로 오늘의 기분 분석 (얼굴로 사람을 알아보는 데는 쓰지 않아요)'],
    ['보관 기간', '서버에서 분석이 끝나면 바로 삭제. 일기에 넣은 사진 한 장만 이 기기에 보관'],
    ['거부 시', '일기장을 쓸 수 없어요. 대신 매일 카메라 없이 기분을 직접 고를 수 있어요.']] },
  { id: 'ai', title: 'AI 분석과 국외 이전', rows: [
    ['보내는 정보', '오늘의 기분, MBTI, 감정별 선호곡, 일기 내용 (사진은 보내지 않아요)'],
    ['받는 곳', 'Google (Gemini API) · 미국 등 Google 서버가 있는 국가'],
    ['이용 목적', '노래 추천, 일기에 어울리는 노래 추천, 일기 제목 짓기'],
    ['보내는 때', '노래를 추천받거나 일기를 저장할 때 인터넷으로 전송'],
    ['거부 시', '일기장을 쓸 수 없어요. 노래 추천이 이 일기장의 핵심 기능이에요.']] }
];
let consentChecked = {};
let consentOpen = 'ai';
let consentReview = false;

function loadConsent() {
  try {
    const c = JSON.parse(localStorage.getItem(CONSENT_KEY));
    return c && c.version === CONSENT_VERSION ? c : null;
  } catch (e) { return null; }
}

function showConsent(review = false) {
  stopPlayer();
  stopTimers();
  const saved = loadConsent();
  consentReview = review && !!saved;
  consentChecked = {};
  CONSENT_ITEMS.forEach(it => { consentChecked[it.id] = consentReview ? !!saved.items[it.id] : false; });
  consentOpen = consentReview ? null : 'ai';
  $('consent-progress').classList.toggle('hidden', consentReview);
  $('consent-step').textContent = consentReview ? `${prettyDate(dateKey(new Date(saved.agreedAt)))}에 동의했어요` : '시작하기 1 / 2 · 동의';
  $('consent-title').innerHTML = consentReview ? '개인정보 동의 내역' : '일기장을 펼치기 전에<br>꼭 확인해 주세요';
  renderConsent();
  showScreen('screen-consent');
}

function renderConsent() {
  const list = $('consent-list');
  list.innerHTML = '';
  CONSENT_ITEMS.forEach(it => {
    const li = document.createElement('li');
    li.className = 'consent-item';
    const row = document.createElement('div');
    row.className = 'consent-row';
    const check = document.createElement('button');
    check.type = 'button';
    check.className = 'consent-check' + (consentChecked[it.id] ? ' is-on' : '');
    check.setAttribute('aria-pressed', consentChecked[it.id] ? 'true' : 'false');
    check.disabled = consentReview;
    check.innerHTML = `<span class="check-box" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg></span><span class="tag tag--req">필수</span><span>${it.title}</span>`;
    check.onclick = () => { consentChecked[it.id] = !consentChecked[it.id]; renderConsent(); };
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'icon-btn consent-more' + (consentOpen === it.id ? ' is-open' : '');
    more.setAttribute('aria-expanded', consentOpen === it.id ? 'true' : 'false');
    more.setAttribute('aria-label', it.title + ' 자세히 보기');
    more.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    more.onclick = () => { consentOpen = consentOpen === it.id ? null : it.id; renderConsent(); };
    row.append(check, more);
    li.appendChild(row);
    if (consentOpen === it.id) {
      const dl = document.createElement('dl');
      dl.className = 'consent-detail';
      it.rows.forEach(([k, v]) => {
        const dt = document.createElement('dt'); dt.textContent = k;
        const dd = document.createElement('dd'); dd.textContent = v;
        dl.append(dt, dd);
      });
      li.appendChild(dl);
    }
    list.appendChild(li);
  });
  const all = CONSENT_ITEMS.every(it => consentChecked[it.id]);
  $('consent-all').classList.toggle('is-on', all);
  $('consent-all').setAttribute('aria-pressed', all ? 'true' : 'false');
  $('consent-all').classList.toggle('hidden', consentReview);
  const next = $('consent-next');
  if (consentReview) {
    next.disabled = false;
    next.textContent = '설정으로 돌아가기';
  } else {
    next.disabled = !all;
    next.textContent = all ? '동의하고 계속하기' : '필수 항목에 모두 동의해 주세요';
  }
}

function toggleConsentAll() {
  const all = CONSENT_ITEMS.every(it => consentChecked[it.id]);
  CONSENT_ITEMS.forEach(it => { consentChecked[it.id] = !all; });
  renderConsent();
}

function consentNext() {
  if (consentReview) { showSettings(); return; }
  if (!CONSENT_ITEMS.every(it => consentChecked[it.id])) return;
  localStorage.setItem(CONSENT_KEY, JSON.stringify({
    version: CONSENT_VERSION, agreedAt: new Date().toISOString(), items: { ...consentChecked }
  }));
  if (loadProfile()) showCalendar(); else startOnboarding();
}

// =========================================================
// 처음 시작 ②: 첫 설정 (MBTI → 추천 지역 → 감정별 노래 6개)
// =========================================================
const MBTI_PAIRS = [['EI', ['E', '외향'], ['I', '내향']], ['SN', ['S', '감각'], ['N', '직관']],
                    ['TF', ['T', '사고'], ['F', '감정']], ['JP', ['J', '계획'], ['P', '즉흥']]];
const REGIONS = [['mix', '국내 + 해외 섞어서'], ['kr', '국내 노래 위주'], ['global', '해외 노래 위주']];
const FAV_Q = {
  Neutral: ['평소에 자주 듣는 노래는?', '예: 나 항상 그대를 - 이선희'],
  Happy: ['행복할 때 듣는 노래는?', "예: Don't Look Back in Anger - Oasis"],
  Sad: ['슬플 때 듣는 노래는?', '예: Aruarian Dance - Nujabes'],
  Angry: ['화날 때 듣는 노래는?', '예: Dig - Mudvayne'],
  Disgust: ['불쾌할 때 듣는 노래는?', '예: No Surprises - Radiohead'],
  Surprise: ['놀랍거나 신날 때 듣는 노래는?', "예: Let's Groove - Earth, Wind & Fire"]
};
const ONB_TOTAL = 2 + Object.keys(EMO).length;
let onb = null;

function mbtiToObj(m) {
  const t = (m || 'INFP').split('');
  return { EI: t[0], SN: t[1], TF: t[2], JP: t[3] };
}
const mbtiText = (o) => o.EI + o.SN + o.TF + o.JP;

// MBTI 토글 4줄 (첫 설정과 설정 창에서 함께 씀)
function renderPairs(boxId, obj, onChange) {
  const box = $(boxId);
  box.innerHTML = '';
  MBTI_PAIRS.forEach(([k, x, y]) => {
    const row = document.createElement('div');
    row.className = 'pair-row';
    [x, y].forEach(([key, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pair-btn' + (obj[k] === key ? ' is-selected' : '');
      btn.setAttribute('aria-pressed', obj[k] === key ? 'true' : 'false');
      btn.innerHTML = `<b>${key}</b><span>${label}</span>`;
      btn.onclick = () => { obj[k] = key; renderPairs(boxId, obj, onChange); if (onChange) onChange(); };
      row.appendChild(btn);
    });
    box.appendChild(row);
  });
}

function startOnboarding() {
  stopPlayer();
  stopTimers();
  const p = loadProfile();
  onb = { step: 0, mbti: mbtiToObj(p && p.mbti), region: (p && p.region) || 'mix', favs: { ...((p && p.favorites) || {}) } };
  renderOnb();
  showScreen('screen-setup');
}

function renderOnb() {
  const st = onb.step;
  const emoKeys = Object.keys(EMO);
  $('onb-section').textContent = st === 0 ? '나에 대해' : st === 1 ? '노래 취향' : '감정별 노래';
  $('onb-count').textContent = `${st + 1} / ${ONB_TOTAL}`;
  $('onb-bar').style.width = Math.round(((st + 1) / ONB_TOTAL) * 100) + '%';
  $('onb-mbti').classList.toggle('hidden', st !== 0);
  $('onb-region').classList.toggle('hidden', st !== 1);
  $('onb-song').classList.toggle('hidden', st < 2);
  $('setup-error').textContent = '';
  $('onb-prev').disabled = st === 0;
  $('onb-next').textContent = st === ONB_TOTAL - 1 ? '일기장 시작하기' : '다음';
  $('onb-skip').classList.toggle('hidden', st < 2);
  $('onb-skip-note').classList.toggle('hidden', st < 2);
  if (st === 0) renderPairs('onb-pairs', onb.mbti);
  if (st === 1) {
    const box = $('onb-region-opts');
    box.innerHTML = '';
    REGIONS.forEach(([v, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn' + (onb.region === v ? ' is-selected' : '');
      btn.setAttribute('aria-pressed', onb.region === v ? 'true' : 'false');
      btn.textContent = label;
      btn.onclick = () => { onb.region = v; renderOnb(); };
      box.appendChild(btn);
    });
  }
  if (st >= 2) {
    const emo = emoKeys[st - 2];
    $('onb-sticker').innerHTML = sticker(emo);
    $('onb-q').textContent = FAV_Q[emo][0];
    const input = $('onb-input');
    input.placeholder = FAV_Q[emo][1];
    input.value = onb.favs[emo] || '';
    input.focus();
  }
}

function onbPrev() {
  if (onb.step >= 2) onb.favs[Object.keys(EMO)[onb.step - 2]] = $('onb-input').value.trim();
  if (onb.step > 0) { onb.step--; renderOnb(); }
}

function onbNext() {
  if (onb.step >= 2) {
    const emo = Object.keys(EMO)[onb.step - 2];
    const v = $('onb-input').value.trim();
    if (!v) {
      $('setup-error').textContent = '노래 제목과 가수를 적어주세요. 예: 밤편지 - 아이유';
      $('onb-input').focus();
      return;
    }
    onb.favs[emo] = v;
  }
  onbAdvance();
}

// 감정별 노래는 건너뛸 수 있어요 (비워두면 기분과 MBTI만 보고 추천)
function onbSkip() {
  if (onb.step < 2) return;
  onb.favs[Object.keys(EMO)[onb.step - 2]] = '';
  onbAdvance();
}

function onbAdvance() {
  if (onb.step < ONB_TOTAL - 1) { onb.step++; renderOnb(); return; }
  localStorage.setItem(PROFILE_KEY, JSON.stringify({ mbti: mbtiText(onb.mbti), favorites: onb.favs, region: onb.region }));
  showCalendar();
}

// =========================================================
// 설정 화면
// =========================================================
let editingFav = null;
let mbtiDraft = null;

function showSettings() {
  stopPlayer();
  stopTimers();
  if (!loadProfile()) { startOnboarding(); return; }
  editingFav = null;
  $('data-msg').textContent = '';
  renderSettings();
  showScreen('screen-settings');
}

function updateProfile(patch) {
  const p = loadProfile();
  localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...p, ...patch }));
}

function renderSeg(boxId, options, current, onPick) {
  const box = $(boxId);
  box.innerHTML = '';
  options.forEach(([v, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn' + (v === current ? ' is-selected' : '');
    btn.setAttribute('aria-pressed', v === current ? 'true' : 'false');
    btn.textContent = label;
    btn.onclick = () => onPick(v);
    box.appendChild(btn);
  });
}

function renderSettings() {
  const p = loadProfile();
  const s = loadSettings();
  $('set-mbti').textContent = p.mbti;
  renderSeg('set-region', [['mix', '국내+해외'], ['kr', '국내 위주'], ['global', '해외 위주']], p.region || 'mix',
    (v) => { updateProfile({ region: v }); renderSettings(); });
  renderSeg('set-photo', [['photo', '내 얼굴 사진'], ['sticker', '감정 스티커']], s.photo,
    (v) => { saveSettings({ ...s, photo: v }); renderSettings(); });
  renderSeg('set-font', [['hand', '손글씨'], ['plain', '또박또박']], s.font,
    (v) => { saveSettings({ ...s, font: v }); renderSettings(); });

  // 감정별 선호곡: 연필을 누르면 그 줄이 입력칸으로 바뀜
  const favBox = $('set-favs');
  favBox.innerHTML = '';
  Object.keys(EMO).forEach(k => {
    const row = document.createElement('div');
    row.className = 'fav-row';
    if (editingFav === k) {
      row.classList.add('is-editing');
      const label = document.createElement('label');
      label.htmlFor = 'fav-edit';
      label.textContent = `${EMO[k].label}일 때 듣는 노래 (제목 - 가수)`;
      const input = document.createElement('input');
      input.id = 'fav-edit';
      input.type = 'text';
      input.maxLength = 80;
      input.value = p.favorites[k] || '';
      const msg = document.createElement('p');
      msg.className = 'error-text';
      const actions = document.createElement('div');
      actions.className = 'fav-actions';
      const cancel = document.createElement('button');
      cancel.type = 'button'; cancel.className = 'btn btn-sm'; cancel.textContent = '취소';
      cancel.onclick = () => { editingFav = null; renderSettings(); };
      const save = document.createElement('button');
      save.type = 'button'; save.className = 'btn btn-sm btn-primary'; save.textContent = '저장';
      save.onclick = () => {
        const v = input.value.trim();
        if (!v) { msg.textContent = '노래를 적어주세요.'; input.focus(); return; }
        updateProfile({ favorites: { ...p.favorites, [k]: v } });
        editingFav = null;
        renderSettings();
      };
      input.onkeydown = (e) => { if (e.key === 'Enter') save.onclick(); if (e.key === 'Escape') cancel.onclick(); };
      actions.append(cancel, save);
      row.append(label, input, msg, actions);
      favBox.appendChild(row);
      setTimeout(() => input.focus(), 0);
      return;
    }
    const icon = document.createElement('span');
    icon.className = 'fav-sticker';
    icon.innerHTML = sticker(k);
    const name = document.createElement('span');
    name.className = 'fav-label';
    name.textContent = EMO[k].label;
    const song = document.createElement('span');
    song.className = 'fav-song';
    song.textContent = p.favorites[k] || '아직 없어요 · 연필을 눌러 추가';
    if (!p.favorites[k]) song.classList.add('is-empty');
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'icon-btn';
    edit.setAttribute('aria-label', `${EMO[k].label} 노래 바꾸기`);
    edit.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>';
    edit.onclick = () => { editingFav = k; renderSettings(); };
    row.append(icon, name, song, edit);
    favBox.appendChild(row);
  });

  // 켜기/끄기
  const box = $('set-toggles');
  box.innerHTML = '';
  [['prompt', '일기 질문 보여주기', '뭘 쓸지 막막할 때 질문을 하나 띄워줘요'],
   ['aiTitle', 'AI 제목 자동으로 짓기', '일기를 다 쓰면 Gemini가 제목을 지어줘요']].forEach(([key, label, desc]) => {
    const row = document.createElement('div');
    row.className = 'toggle-row';
    const text = document.createElement('div');
    text.innerHTML = `<p class="toggle-label">${label}</p><p class="muted small">${desc}</p>`;
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'switch' + (s[key] ? ' is-on' : '');
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', s[key] ? 'true' : 'false');
    sw.setAttribute('aria-label', label);
    sw.innerHTML = '<span></span>';
    sw.onclick = () => { saveSettings({ ...loadSettings(), [key]: !s[key] }); renderSettings(); };
    row.append(text, sw);
    box.appendChild(row);
  });

  const c = loadConsent();
  $('set-consent').textContent = c
    ? `필수 ${CONSENT_ITEMS.length}개 동의 · ${dateKey(new Date(c.agreedAt)).replace(/-/g, '.')}`
    : '동의 기록이 없어요';
}

// MBTI 바꾸기 창
function openMbti() {
  mbtiDraft = mbtiToObj(loadProfile().mbti);
  const refresh = () => { $('mbti-save').textContent = `${mbtiText(mbtiDraft)}로 저장`; };
  renderPairs('dialog-pairs', mbtiDraft, refresh);
  refresh();
  $('mbti-dialog').classList.remove('hidden');
}
function closeMbti() { $('mbti-dialog').classList.add('hidden'); }
function saveMbti() {
  updateProfile({ mbti: mbtiText(mbtiDraft) });
  closeMbti();
  renderSettings();
}

// 백업 내보내기: 일기와 설정을 JSON 파일 하나로
async function exportBackup() {
  try {
    const entries = await dbAll('entries');
    const data = {
      app: 'bgm-diary', version: 1, exportedAt: new Date().toISOString(),
      profile: loadProfile(), settings: loadSettings(), entries
    };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bgm-diary-backup-${dateKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    $('data-msg').textContent = `일기 ${entries.length}편을 파일로 내보냈어요.`;
  } catch (err) {
    console.error('[백업 오류]', err);
    $('data-msg').textContent = '백업 파일을 만들지 못했어요.';
  }
}

// 백업 가져오기: 같은 날짜의 일기는 백업 파일 내용으로 바뀜
async function importBackup(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'bgm-diary' || !Array.isArray(data.entries)) throw new Error('형식이 달라요');
    let n = 0;
    for (const e of data.entries) {
      if (!e || typeof e.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !EMO[e.emotion]) continue;
      if (e.photo && !/^data:image\/(jpeg|png|webp);base64,/.test(e.photo)) e.photo = null;
      await dbPut('entries', e);
      n++;
    }
    $('data-msg').textContent = `일기 ${n}편을 가져왔어요.`;
  } catch (err) {
    console.error('[가져오기 오류]', err);
    $('data-msg').textContent = '이 파일은 가져올 수 없어요. 이 일기장에서 내보낸 백업 파일인지 확인해 주세요.';
  }
}

// 모든 일기 삭제
async function openDelete() {
  const entries = await dbAll('entries').catch(() => []);
  const photos = entries.filter(e => e.photo).length;
  $('delete-info').textContent =
    `지금까지 쓴 일기 ${entries.length}편과 얼굴 사진 ${photos}장이 이 기기에서 완전히 사라져요. 지운 뒤에는 되돌릴 수 없어요.`;
  $('delete-dialog').classList.remove('hidden');
}
function closeDelete() { $('delete-dialog').classList.add('hidden'); }
async function deleteAll() {
  try {
    await dbRun('entries', 'readwrite', s => s.clear());
    await dbRun('drafts', 'readwrite', s => s.clear());
    closeDelete();
    $('data-msg').textContent = '모든 일기와 사진을 지웠어요.';
  } catch (err) {
    console.error('[삭제 오류]', err);
    $('data-msg').textContent = '지우지 못했어요. 다시 시도해 주세요.';
  }
}


// =========================================================
// 달력 홈
// =========================================================
async function showCalendar() {
  stopPlayer();
  stopTimers();
  if (viewYear === undefined) {
    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth();
  }
  showScreen('screen-calendar');
  await renderCalendar();
}

function moveMonth(step) {
  viewMonth += step;
  if (viewMonth < 0) { viewMonth = 11; viewYear--; }
  if (viewMonth > 11) { viewMonth = 0; viewYear++; }
  renderCalendar();
}

async function renderCalendar() {
  const entries = await dbAll('entries').catch(() => []);
  const prefix = `${viewYear}-${pad(viewMonth + 1)}-`;
  const monthEntries = {};
  entries.filter(e => e.date.startsWith(prefix)).forEach(e => { monthEntries[e.date] = e; });
  const today = dateKey();

  $('cal-title').textContent = `${viewYear}년 ${viewMonth + 1}월`;
  const grid = $('cal-grid');
  grid.innerHTML = '';
  const lead = new Date(viewYear, viewMonth, 1).getDay();
  const days = new Date(viewYear, viewMonth + 1, 0).getDate();
  for (let i = 0; i < lead; i++) {
    const blank = document.createElement('div');
    blank.className = 'cal-cell is-blank';
    grid.appendChild(blank);
  }
  for (let d = 1; d <= days; d++) {
    const key = prefix + pad(d);
    const entry = monthEntries[key];
    let cell;
    if (entry) {
      cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cal-cell is-recorded' + (key === today ? ' is-today' : '');
      cell.setAttribute('aria-label', `${shortDate(key)} ${EMO[entry.emotion].label} 일기 보기`);
      cell.innerHTML = `<span class="cal-num">${d}</span>${sticker(entry.emotion, 'cal-sticker')}`;
      // 오늘 칸은 보기 / 다시 기록하기 / 닫기 창을 띄우고, 지난 날은 바로 일기를 열어요
      cell.onclick = key === today ? () => startToday() : () => openEntry(key);
    } else if (key === today) {
      cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cal-cell is-today';
      cell.setAttribute('aria-label', '오늘 기록하기');
      cell.innerHTML = `<span class="cal-num">${d}</span><svg class="cal-plus" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12" fill="none" stroke="#B07A45" stroke-width="1.2" stroke-dasharray="3 3"/><path d="M14 9v10M9 14h10" stroke="#B07A45" stroke-width="1.6" stroke-linecap="round"/></svg>`;
      cell.onclick = () => startToday();
    } else {
      cell = document.createElement('div');
      cell.className = 'cal-cell';
      cell.innerHTML = `<span class="cal-num">${d}</span>`;
    }
    grid.appendChild(cell);
  }

  // 오른쪽: 오늘 카드 (새로 쓰기 / 쓰다 만 일기)
  $('today-date').textContent = prettyDate(today);
  const draft = await dbGet('drafts', 'current').catch(() => null);
  const todayEntry = entries.find(e => e.date === today);
  const hasDraft = !!(draft && draft.date === today);
  const done = !!todayEntry && !hasDraft;
  $('today-new').classList.toggle('hidden', hasDraft || done);
  $('today-draft').classList.toggle('hidden', !hasDraft);
  $('today-done').classList.toggle('hidden', !done);
  if (done) $('today-done-info').textContent = `“${todayEntry.title}” · ${EMO[todayEntry.emotion].label}`;
  if (hasDraft) {
    const song = draft.songs && draft.songs[draft.todaySong];
    $('today-draft-info').textContent =
      `${EMO[draft.emotion].label}${song ? ' · ' + song.title : ''} · ${(draft.body || '').length}자까지 썼어요`;
  }

  // 이번 달 기분 요약
  const list = Object.values(monthEntries);
  const isThisMonth = prefix === today.slice(0, 8);
  $('summary-title').textContent = isThisMonth ? '이번 달 기분' : `${viewMonth + 1}월의 기분`;
  $('month-summary').classList.toggle('hidden', list.length === 0);
  $('month-empty').classList.toggle('hidden', list.length !== 0);
  $('empty-sticker').innerHTML = sticker('Happy');
  if (list.length) {
    const counts = {};
    list.forEach(e => { counts[e.emotion] = (counts[e.emotion] || 0) + 1; });
    const bar = $('summary-bar');
    bar.innerHTML = '';
    Object.keys(EMO).filter(k => counts[k]).forEach(k => {
      const seg = document.createElement('span');
      seg.style.flex = `${counts[k]} 1 0`;
      seg.style.background = EMO[k].color;
      bar.appendChild(seg);
    });
    const box = $('summary-list');
    box.innerHTML = '';
    Object.keys(EMO).forEach(k => {
      const row = document.createElement('div');
      row.className = 'summary-row';
      row.innerHTML = `${sticker(k)}<span>${EMO[k].label}</span><span class="muted">${counts[k] || 0}일</span>`;
      box.appendChild(row);
    });
  }

  renderReportHints(entries);

  // 최근 일기 카드
  const recent = entries.sort((a, b) => b.date.localeCompare(a.date))[0];
  const card = $('recent-card');
  card.classList.toggle('hidden', !recent);
  if (recent) {
    card.innerHTML = '';
    const label = document.createElement('p');
    label.className = 'muted small';
    label.textContent = `최근 일기 · ${shortDate(recent.date)}`;
    const row = document.createElement('div');
    row.className = 'recent-row';
    const thumb = document.createElement('div');
    thumb.className = 'recent-thumb';
    if (recent.photo) {
      const img = document.createElement('img');
      img.src = recent.photo;
      img.alt = '';
      thumb.appendChild(img);
    } else {
      thumb.innerHTML = sticker(recent.emotion);
    }
    const text = document.createElement('div');
    text.className = 'recent-text';
    const t = document.createElement('p');
    t.className = 'hand recent-title';
    t.textContent = recent.title;
    const s = document.createElement('p');
    s.className = 'muted small';
    s.textContent = recent.song ? `${recent.song.title} - ${recent.song.artist}` : '';
    text.append(t, s);
    row.append(thumb, text);
    card.append(label, row);
    card.onclick = () => openEntry(recent.date);
  }
}

// =========================================================
// 오늘 기록 시작: 이미 썼으면 창, 쓰다 만 일기가 있으면 이어 쓰기
// =========================================================
async function startToday() {
  const today = dateKey();
  const entry = await dbGet('entries', today).catch(() => null);
  if (entry) {               // 오늘 일기가 있으면 확인 창 없이 바로 그 일기를 보여줌
    stopPlayer();
    showDone(entry);
    return;
  }
  const draft = await dbGet('drafts', 'current').catch(() => null);
  if (draft && draft.date === today) { resumeDraft(); return; }
  editingDate = null;
  startAnalyze();
}

function closeTodayDialog() { $('today-dialog').classList.add('hidden'); }
function openTodayEntry() { closeTodayDialog(); openEntry(dateKey()); }
// 달력 오늘 카드의 '다시 기록하기' (쓰던 일기나 오늘 일기가 있으니 한 번 더 확인)
function askRerecord(kind) {
  $('rerecord-info').textContent = kind === 'draft'
    ? '쓰던 일기는 지워지고, 표정 촬영부터 다시 시작해요.'
    : '표정 촬영부터 다시 시작해요. 새 일기를 완성하면 오늘 일기가 새 일기로 바뀌어요.';
  $('rerecord-dialog').classList.remove('hidden');
}
// 일기 한 편(글·사진·노래)만 지우기
function askDeleteEntry() {
  const e = openedEntry;
  if (!e) return;
  $('entry-delete-info').textContent =
    `${prettyDate(e.date)} “${e.title}” 일기와 사진이 지워져요. 지운 뒤에는 되돌릴 수 없어요.`;
  $('entry-delete-dialog').classList.remove('hidden');
}
function closeDeleteEntry() { $('entry-delete-dialog').classList.add('hidden'); }
async function deleteEntry() {
  const e = openedEntry;
  if (!e) return;
  try {
    await dbDelete('entries', e.date);
    closeDeleteEntry();
    openedEntry = null;
    showCalendar();
  } catch (err) {
    console.error('[일기 삭제 오류]', err);
    closeDeleteEntry();
    $('done-msg').textContent = '지우지 못했어요. 다시 시도해 주세요.';
  }
}
function closeRerecord() { $('rerecord-dialog').classList.add('hidden'); }
function confirmRerecord() { closeRerecord(); rerecordToday(); }

async function rerecordToday() {
  closeTodayDialog();
  await dbDelete('drafts', 'current').catch(() => {});
  editingDate = null;
  startAnalyze();
}

// =========================================================
// 얼굴 촬영: ① 표정 읽기 → ② 3-2-1 찰칵 → ③ 노래 추천
// =========================================================
function setStep(n) {
  document.querySelectorAll('#steps li').forEach((li, i) => {
    li.classList.toggle('is-done', i < n);
    li.classList.toggle('is-now', i === n);
  });
}

function setGauge(ratio, paused) {
  $('gauge-bar').style.strokeDasharray = `${Math.round(GAUGE_LEN * ratio)} ${GAUGE_LEN}`;
  $('gauge-bar').classList.toggle('is-paused', !!paused);
  $('progress-bar').style.width = Math.round(ratio * 100) + '%';
  $('progress-count').textContent = `${frameCount} / ${WINDOW_SIZE}`;
}

let analyzeRun = 0;   // 촬영을 여러 번 눌러도 마지막 것만 진행

async function startAnalyze() {
  stopPlayer();
  stopTimers();
  showScreen('screen-analyze');
  const run = ++analyzeRun;
  todayPhoto = null;
  probSum = {};
  frameCount = 0;
  $('capture-caption').textContent = '오늘의 기분을 표정으로 보여주세요!';
  $('countdown').classList.add('hidden');
  $('progress-title').textContent = '표정 읽는 중';
  setStep(0);
  setGauge(0, false);
  $('cam-error').classList.add('hidden');
  $('status').textContent = '카메라를 켜는 중이에요…';

  await initCamera();   // 여기서 처음으로 카메라 권한을 물어봐요
  if (run !== analyzeRun) return;
  if ($('screen-analyze').classList.contains('hidden')) { stopCamera(); return; }   // 기다리는 사이 다른 화면으로 갔으면 끔

  if (!camOk) {
    $('cam-error').classList.remove('hidden');
    $('status').textContent = '카메라를 쓸 수 없어요. 기분을 직접 골라도 돼요.';
    return;
  }
  $('cam-error').classList.add('hidden');
  $('status').textContent = '카메라를 보고 표정을 지어주세요.';
  lastFaceAt = Date.now();
  timer = setInterval(analyzeFrame, 300);
}

async function analyzeFrame() {
  if (cam.videoWidth === 0 || inFlight) return;

  // 얼굴이 한동안 안 보이면 게이지를 멈추고 안내
  if (Date.now() - lastFaceAt > NO_FACE_MS) {
    $('status').textContent = '얼굴이 잘 보이지 않아요. 밝은 곳에서 얼굴을 원 안에 맞춰주세요.';
    setGauge(frameCount / WINDOW_SIZE, true);
  }

  const [sw, sh] = camSize(640);
  if (snap.width !== sw || snap.height !== sh) { snap.width = sw; snap.height = sh; }
  ctx.drawImage(cam, 0, 0, snap.width, snap.height);
  const image = snap.toDataURL('image/jpeg');

  inFlight = true;
  let data;
  try {
    const res = await fetch('/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image })
    });
    data = await res.json();
  } catch (err) {
    console.error('[분석 오류]', err);
    return;
  } finally {
    inFlight = false;
  }

  if (!timer || frameCount >= WINDOW_SIZE) return;   // 이미 끝났으면 늦게 온 응답은 무시
  if (!data.face) return;

  lastFaceAt = Date.now();
  // 1등 감정만 세지 않고, 프레임별 확률을 모아서 평균을 냄
  for (const [emo, p] of Object.entries(data.probs)) {
    probSum[emo] = (probSum[emo] || 0) + p;
  }
  frameCount++;
  setGauge(frameCount / WINDOW_SIZE, false);
  $('status').textContent = '표정을 읽고 있어요...';

  if (frameCount >= WINDOW_SIZE) {
    clearInterval(timer);
    timer = null;
    currentEmotion = pickEmotion(probSum, frameCount);
    startCountdown();
  }
}

// 6가지 감정만 비교하고, 중립은 가중치를 낮춰서 선택 (약한 표정 인식)
function pickEmotion(sum, n) {
  let best = null, bestScore = -1;
  for (const emo of Object.keys(EMO)) {
    let score = (sum[emo] || 0) / n;
    if (emo === 'Neutral') score *= NEUTRAL_WEIGHT;
    if (score > bestScore) { best = emo; bestScore = score; }
  }
  return best;
}

function startCountdown() {
  // 설정에서 '감정 스티커'를 골랐으면 사진은 찍지 않고 바로 추천으로
  if (loadSettings().photo === 'sticker') {
    todayPhoto = null;
    setStep(2);
    $('capture-caption').textContent = '표정 확인 완료!';
    countdownTimer = setTimeout(() => play(currentEmotion), 600);
    return;
  }
  setStep(1);
  $('capture-caption').textContent = '표정 확인 완료! 그 표정 그대로!';
  $('progress-title').textContent = '사진 찍는 중';
  $('progress-count').textContent = '3초 뒤 찰칵';
  $('status').textContent = '';
  let n = 3;
  const cd = $('countdown');
  cd.textContent = n;
  cd.classList.remove('hidden');
  const tick = () => {
    n--;
    if (n > 0) {
      cd.textContent = n;
      countdownTimer = setTimeout(tick, 1000);
    } else {
      cd.classList.add('hidden');
      takePhoto();
      setStep(2);
      countdownTimer = setTimeout(() => play(currentEmotion), 700);   // 플래시가 보이도록 잠깐 기다림
    }
  };
  countdownTimer = setTimeout(tick, 1000);
}

// 거울처럼 보이던 화면 그대로 사진을 남김
// 카메라 원래 비율을 지키면서 긴 쪽을 max 픽셀로 줄인 크기 (폰은 세로, PC는 가로)
function camSize(max) {
  const vw = cam.videoWidth || 640, vh = cam.videoHeight || 480;
  const k = Math.min(1, max / Math.max(vw, vh));
  return [Math.round(vw * k), Math.round(vh * k)];
}

function takePhoto() {
  const c = document.createElement('canvas');
  [c.width, c.height] = camSize(960);
  const g = c.getContext('2d');
  g.translate(c.width, 0);
  g.scale(-1, 1);
  g.drawImage(cam, 0, 0, c.width, c.height);
  todayPhoto = c.toDataURL('image/jpeg', 0.85);

  const flash = $('flash');
  flash.classList.remove('is-on');
  void flash.offsetWidth;   // 애니메이션을 다시 시작하기 위한 줄
  flash.classList.add('is-on');
}

// =========================================================
// 기분 직접 고르기 (카메라 없이 기록)
// =========================================================
function showPick() {
  stopPlayer();
  stopTimers();
  renderPick();
  showScreen('screen-pick');
}

function renderPick() {
  const grid = $('pick-grid');
  grid.innerHTML = '';
  Object.keys(EMO).forEach(k => {
    const e = EMO[k];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pick-card' + (k === pickSel ? ' is-selected' : '');
    btn.setAttribute('aria-pressed', k === pickSel ? 'true' : 'false');
    btn.innerHTML = `${sticker(k)}<span class="pick-label">${e.label}</span><span class="pick-hint">${e.hint}</span>`;
    btn.onclick = () => { pickSel = k; renderPick(); };
    grid.appendChild(btn);
  });
  $('pick-go').textContent = `“${EMO[pickSel].label}” 기분으로 노래 추천받기`;
  $('pick-stamp-label').textContent = EMO[pickSel].label;
}

function goPick() {
  todayPhoto = null;   // 사진 자리는 기본 이미지로
  play(pickSel);
}

// =========================================================
// 노래 추천: 로딩 → /recommend → 추천 화면
// =========================================================
async function play(emotion) {
  const profile = loadProfile();
  if (!profile) { startOnboarding(); return; }
  currentEmotion = emotion;
  todaySong = 0;
  stopPlayer();

  $('loading-stamp').textContent = `오늘의 기분 · ${EMO[emotion].label}`;
  $('lp-label').setAttribute('fill', EMO[emotion].color);
  const fav = (profile.favorites || {})[emotion];
  $('loading-sub').textContent = fav
    ? `“${fav}” 같은 분위기로 찾고 있어요.`
    : `${{ Neutral: '평온한', Happy: '기쁜', Sad: '슬픈', Angry: '화난', Disgust: '불쾌한', Surprise: '놀라운' }[emotion]} 오늘에 어울리는 노래를 찾고 있어요.`;
  $('loading-normal').classList.remove('hidden');
  $('loading-error').classList.add('hidden');
  showScreen('screen-loading');

  try {
    const res = await fetch('/recommend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emotion: emotion,
        mbti: profile.mbti,
        favorite: (profile.favorites || {})[emotion] || '',
        region: profile.region || 'mix',
        exclude: loadRecent()
      })
    });
    const data = await res.json();
    if (!res.ok || !data.songs || data.songs.length === 0) {
      const e = new Error(data.error || '추천 결과가 없습니다');
      e.reason = data.reason;
      throw e;
    }
    saveRecent(data.songs);
    renderRecommend();
    await renderPlayer(data.songs);
  } catch (err) {
    console.error('[추천 오류]', err);
    $('loading-error-text').textContent = err.reason === 'quota'
      ? '오늘은 노래 검색 횟수를 다 써서 추천을 못 받아요. 매일 오후 5시에 다시 채워져요. 오늘의 기분과 사진은 그대로 남아 있어요.'
      : '추천 서버가 잠시 바쁘거나 인터넷 연결이 끊겼어요. 오늘의 기분과 사진은 그대로 남아 있어요.';
    $('loading-normal').classList.add('hidden');
    $('loading-error').classList.remove('hidden');
  }
}

function retryRecommend() {
  play(currentEmotion);
}

// 추천 화면 왼쪽: 사진, 감정 도장, 다른 기분 고르기
function renderRecommend() {
  const img = $('today-photo');
  if (todayPhoto) {
    img.src = todayPhoto;
    img.classList.remove('hidden');
    $('photo-empty').classList.add('hidden');
  } else {
    img.removeAttribute('src');
    img.classList.add('hidden');
    $('photo-empty').classList.remove('hidden');
  }
  $('rec-stamp-label').textContent = EMO[currentEmotion].label;
  $('rec-stamp-icon').innerHTML = sticker(currentEmotion, 'sticker--stamp');
  $('screen-today').classList.remove('is-write');

  const grid = $('other-grid');
  grid.classList.add('hidden');
  $('other-btn').setAttribute('aria-expanded', 'false');
  grid.innerHTML = '';
  Object.keys(EMO).forEach(k => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-emotion' + (k === currentEmotion ? ' is-selected' : '');
    btn.setAttribute('aria-pressed', k === currentEmotion ? 'true' : 'false');
    btn.innerHTML = `${sticker(k)}<span>${EMO[k].label}</span>`;
    btn.onclick = () => { if (k !== currentEmotion) play(k); };
    grid.appendChild(btn);
  });
}

function toggleOtherMood() {
  const grid = $('other-grid');
  const open = grid.classList.toggle('hidden') === false;
  $('other-btn').setAttribute('aria-expanded', open ? 'true' : 'false');
}

// =========================================================
// 일기 쓰기 (추천 화면과 같은 화면에서 모드만 바꿔요)
// =========================================================
function setTodayMode(mode) {
  $('screen-today').classList.toggle('is-write', mode === 'write');
  if (mode === 'write') {
    const song = playlist[todaySong];
    $('np-title').textContent = song ? song.title : '';
    $('np-artist').textContent = song ? song.artist : '';
    $('today-side-date').textContent = prettyDate(editingDate || dateKey());
  }
  window.scrollTo(0, 0);
}

function startDiary(restored = false, values = null) {
  if (playIndex !== todaySong) playAt(todaySong);
  setTodayMode('write');
  if (values) {
    $('diary-title').value = values.title || '';
    $('diary-body').value = values.body || '';
  }
  $('restored-banner').classList.toggle('hidden', !restored);
  $('title-hint').textContent = loadSettings().aiTitle ? '비워두면 일기를 다 쓴 뒤 AI가 제목을 지어줘요.' : '비워두면 날짜로 저장돼요.';
  $('diary-error').textContent = '';
  updateCount();
  $('autosave').textContent = restored ? '자동 저장됨' : '자동 저장 준비됨';
  if (!restored) saveDraft();
}

function backToRecommend() {
  setTodayMode('recommend');
}

function hideRestored() { $('restored-banner').classList.add('hidden'); }

function nextPrompt() {
  promptIndex = (promptIndex + 1) % PROMPTS.length;
  $('diary-prompt').textContent = PROMPTS[promptIndex];
}

function updateCount() {
  const n = $('diary-body').value.trim().length;
  $('diary-count').textContent = n >= 50
    ? `${n}자 · AI가 일기에 어울리는 노래도 골라줄 수 있어요`
    : `${n}자 · 50자 이상 쓰면 일기에 어울리는 노래를 한 곡 더 추천해 드려요`;
}

// 쓰는 중인 일기를 임시 저장 (입력이 멈추고 0.8초 뒤)
function scheduleDraft() {
  $('autosave').textContent = '저장 중…';
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 800);
}

async function saveDraft() {
  if (!$('screen-today').classList.contains('is-write')) return;
  const draft = {
    id: 'current',
    date: editingDate || dateKey(),
    editing: !!editingDate,
    createdAt: editingCreatedAt,
    emotion: currentEmotion,
    photo: todayPhoto,
    songs: playlist.map(s => ({ title: s.title, artist: s.artist, videoId: s.videoId })),
    todaySong,
    title: $('diary-title').value,
    body: $('diary-body').value,
    savedAt: Date.now()
  };
  try {
    await dbPut('drafts', draft);
    const t = new Date();
    $('autosave').textContent = `자동 저장됨 · ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  } catch (err) {
    console.error('[임시 저장 오류]', err);
    $('autosave').textContent = '자동 저장에 실패했어요';
  }
}

// 쓰다 만 일기 불러오기
async function resumeDraft() {
  const draft = await dbGet('drafts', 'current').catch(() => null);
  if (!draft) { startAnalyze(); return; }
  editingDate = draft.editing ? draft.date : null;
  editingCreatedAt = draft.createdAt || null;
  currentEmotion = draft.emotion;
  todayPhoto = draft.photo;
  todaySong = draft.todaySong || 0;
  renderRecommend();
  renderPlayer(draft.songs, todaySong);   // 플레이어는 뒤에서 불러오고, 일기장은 바로 띄워요
  startDiary(true, draft);
}

async function finishDiary() {
  const body = $('diary-body').value.trim();
  if (!body) {
    $('diary-error').textContent = '한 줄이라도 오늘을 적어주세요.';
    $('diary-body').focus();
    return;
  }
  clearTimeout(draftTimer);
  const date = editingDate || dateKey();
  const song = playlist[todaySong] || playlist[0];
  const typedTitle = $('diary-title').value.trim();
  const before = editingDate ? await dbGet('entries', editingDate).catch(() => null) : null;
  const entry = {
    date,
    emotion: currentEmotion,
    photo: todayPhoto,
    song: song ? { title: song.title, artist: song.artist, videoId: song.videoId } : null,
    songs: playlist.map(s => ({ title: s.title, artist: s.artist, videoId: s.videoId })),
    title: typedTitle || `${shortDate(date)}의 기록`,
    body,
    aiTitled: !!(before && before.aiTitled && before.title === typedTitle),
    aiSong: before && before.body === body ? before.aiSong : undefined,   // 내용을 고쳤으면 AI 추천도 새로
    createdAt: editingCreatedAt || Date.now(),
    updatedAt: Date.now()
  };
  try {
    await dbPut('entries', entry);
    await dbDelete('drafts', 'current');
  } catch (err) {
    console.error('[저장 오류]', err);
    $('diary-error').textContent = '저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.';
    return;
  }
  editingDate = null;
  editingCreatedAt = null;
  const [y, m] = date.split('-').map(Number);
  viewYear = y;
  viewMonth = m - 1;
  stopPlayer();
  showDone(entry);
  if (!entry.aiSong || !typedTitle) runDiaryAI(entry, !typedTitle);
}

// =========================================================
// 완성된 일기 한 장
// =========================================================
async function openEntry(key) {
  const entry = await dbGet('entries', key).catch(() => null);
  if (!entry) return;
  stopPlayer();
  showDone(entry);
}

function showDone(entry) {
  openedEntry = entry;
  $('done-date').textContent = prettyDate(entry.date);
  $('done-title').textContent = entry.title;
  $('done-stamp-label').textContent = EMO[entry.emotion].label;
  $('done-stamp-icon').innerHTML = sticker(entry.emotion, 'sticker--stamp');
  const img = $('done-photo');
  if (entry.photo) {
    img.src = entry.photo;
    img.classList.remove('hidden');
    $('done-photo-empty').classList.add('hidden');
  } else {
    img.removeAttribute('src');
    img.classList.add('hidden');
    $('done-photo-empty').classList.remove('hidden');
  }
  $('done-vinyl').innerHTML = `<svg class="vinyl vinyl--big" viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r="23" fill="#2E2A26"/><circle cx="24" cy="24" r="16" fill="none" stroke="#4A4540"/>
    <circle cx="24" cy="24" r="11" fill="none" stroke="#4A4540"/><circle cx="24" cy="24" r="7" fill="${EMO[entry.emotion].color}"/>
    <circle cx="24" cy="24" r="1.5" fill="#2E2A26"/></svg>`;
  $('done-song-title').textContent = entry.song ? entry.song.title : '';
  $('done-song-artist').textContent = entry.song ? entry.song.artist : '';
  const link = $('done-song-link');
  link.classList.toggle('hidden', !entry.song);
  if (entry.song) link.href = youtubeSongUrl(entry.song);
  $('done-body').textContent = entry.body;
  $('done-msg').textContent = '';
  // 오늘 일기일 때만 '다시 기록하기' 버튼을 보여줌
  $('done-rerecord').classList.toggle('hidden', entry.date !== dateKey());
  renderDoneAI(entry);
  showScreen('screen-done');
}

// 완성된 일기 고치기: 그날의 사진·감정·노래를 그대로 불러와 일기 쓰기 모드로
async function editEntry() {
  const e = openedEntry;
  if (!e) return;
  editingDate = e.date;
  editingCreatedAt = e.createdAt;
  currentEmotion = e.emotion;
  todayPhoto = e.photo;
  const songs = e.songs && e.songs.length ? e.songs : (e.song ? [e.song] : []);
  todaySong = Math.max(0, songs.findIndex(s => e.song && s.videoId === e.song.videoId));
  renderRecommend();
  if (songs.length) renderPlayer(songs, todaySong);
  else showScreen('screen-today');
  startDiary(false, e);
}

// =========================================================
// 유튜브 플레이어
// =========================================================
function loadYouTubeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (!ytApiPromise) {
    ytApiPromise = new Promise(resolve => {
      window.onYouTubeIframeAPIReady = () => resolve();
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    });
  }
  return ytApiPromise;
}

// 곡 목록으로 플레이어 만들기 (재생 불가 곡은 자동으로 건너뜀)
async function renderPlayer(songs, startIndex = 0) {
  playlist = songs.map(s => ({ ...s, failed: false }));
  const requested = playlist[startIndex];
  playIndex = requested && requested.videoId ? startIndex : playlist.findIndex(s => s.videoId);
  $('player-note').textContent = '';
  showScreen('screen-today');
  renderSongList();

  if (playIndex < 0) {
    $('player').innerHTML = '';
    $('player-note').textContent = '퍼가기가 제한된 곡은 아래 버튼으로 YouTube에서 찾아 들을 수 있어요.';
    return;
  }

  clearTimeout(readyTimer);
  readyTimer = setTimeout(() => {
    showPlayerIssue('플레이어를 불러오지 못했어요. 네트워크 연결이 끊겼을 수 있어요.', playlist[playIndex]);
    $('retry-btn').classList.remove('hidden');
  }, 8000);
  await loadYouTubeApi();
  $('player').innerHTML = '<div id="yt"></div>';
  ytPlayer = new YT.Player('yt', {
    width: '100%',
    height: '100%',
    videoId: playlist[playIndex].videoId,
    playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: location.origin },
    events: {
      onReady: () => {
        clearTimeout(readyTimer);
        $('retry-btn').classList.add('hidden');
      },
      onStateChange: onPlayerState,
      onError: onPlayerError
    }
  });
}

function onPlayerState(e) {
  if (e.data === YT.PlayerState.ENDED) playNext();
}

// 재생 오류 시 표시하고 다음 곡으로 (100: 삭제/비공개, 101·150: 퍼가기 금지, 153: 출처 정보 누락)
// 재생이 막힌 영상이면, 서버에 같은 노래의 다른 영상을 한 번 찾아달라고 해요
async function onPlayerError(e) {
  const index = playIndex;
  const song = playlist[index];
  if (!song) return;
  console.warn('[재생 오류 코드]', e.data);

  if (!song.replaced) {
    song.replaced = true;
    song.badIds = (song.badIds || []).concat(song.videoId);
    const note = $('player-note');
    note.classList.remove('is-issue');
    note.textContent = `‘${song.title}’ 영상이 막혀 있어서 다른 영상을 찾는 중이에요…`;
    try {
      const res = await fetch('/replace-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: song.title, artist: song.artist, bad: song.badIds }),
      });
      const data = res.ok ? await res.json() : null;
      // 그 사이 사용자가 다른 곡을 눌렀으면 끼어들지 않음
      if (data && data.videoId && playlist[index] === song) {
        song.videoId = data.videoId;
        if (playIndex === index && ytPlayer) {
          ytPlayer.loadVideoById(song.videoId);
          note.textContent = '같은 노래의 다른 영상으로 바꿨어요.';
        }
        renderSongList();
        return;
      }
    } catch (err) {
      console.warn('[다른 영상 찾기 실패]', err);
    }
    if (playlist[index] !== song || playIndex !== index) return;
  }

  song.failed = true;
  showPlayerIssue(`‘${song.title}’은(는) 곡 주인이 다른 사이트에서 재생하는 걸 막아둬서 다음 곡으로 넘어갔어요.`, song);
  playNext();
}

function playNext() {
  do { playIndex++; } while (playIndex < playlist.length && !playlist[playIndex].videoId);
  if (playIndex >= playlist.length) {
    playIndex = playlist.reduce((last, song, i) => song.videoId ? i : last, -1);
    if (playIndex < 0 || playlist.filter(s => s.videoId).every(s => s.failed)) {
      showPlayerIssue('모든 곡이 이 화면에서 재생되지 않아요. 곡 아래 링크로 YouTube에서 들어주세요.');
    } else {
      $('player-note').classList.remove('is-issue');
      $('player-note').textContent = '모든 곡의 재생이 끝났어요.';
    }
    renderSongList();
    return;
  }
  ytPlayer.loadVideoById(playlist[playIndex].videoId);
  renderSongList();
}

function playAt(i) {
  const song = playlist[i];
  if (!song) return;
  if (!song.videoId) {
    window.open(youtubeSongUrl(song), '_blank', 'noopener');
    renderSongList();
    return;
  }
  playIndex = i;
  if (!ytPlayer) {
    renderPlayer(playlist, i);
    return;
  }
  $('player-note').textContent = '';
  $('player-note').classList.remove('is-issue');
  ytPlayer.loadVideoById(playlist[i].videoId);
  renderSongList();
}

// 곡 카드: 누르면 그 곡을 재생하고 오늘의 노래로 고름
function renderSongList() {
  const list = $('song-list');
  list.innerHTML = '';
  const color = currentEmotion ? EMO[currentEmotion].color : '#DCD6CB';
  playlist.forEach((s, i) => {
    const li = document.createElement('li');
    li.className = 'song-item' + (i === todaySong ? ' is-chosen' : '') + (s.failed ? ' is-failed' : '');

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'song-card';
    card.setAttribute('aria-pressed', i === todaySong ? 'true' : 'false');
    card.innerHTML = `<svg class="vinyl${i === playIndex ? ' is-spinning' : ''}" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="23" fill="#2E2A26"/><circle cx="24" cy="24" r="16" fill="none" stroke="#4A4540"/>
      <circle cx="24" cy="24" r="11" fill="none" stroke="#4A4540"/><circle cx="24" cy="24" r="7" fill="${color}"/>
      <circle cx="24" cy="24" r="1.5" fill="#2E2A26"/></svg>`;
    const text = document.createElement('span');
    text.className = 'song-text';
    const title = document.createElement('span');
    title.className = 'song-title';
    title.textContent = s.title;          // 서버에서 온 글자는 textContent로만 넣음
    const artist = document.createElement('span');
    artist.className = 'song-artist';
    artist.textContent = s.artist + (i === playIndex && s.videoId && !s.failed ? ' · 재생 중' : '');
    text.append(title, artist);
    const tag = document.createElement('span');
    tag.className = 'song-tag';
    tag.textContent = s.failed ? '재생 불가' : (!s.videoId ? 'YouTube 검색' : (i === todaySong ? '오늘의 노래' : '고르기'));
    card.append(text, tag);
    card.onclick = () => { todaySong = i; saveDraft(); playAt(i); };

    const link = document.createElement('a');
    link.className = 'song-link';
    link.href = youtubeSongUrl(s);
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '↗ YouTube에서 열기';

    li.append(card, link);
    list.appendChild(li);
  });
}

function retryPlayer() {
  const songs = playlist.map(s => ({ title: s.title, artist: s.artist, videoId: s.videoId }));
  stopPlayer();
  renderPlayer(songs);
}

function stopPlayer() {
  if (ytPlayer && ytPlayer.destroy) {
    try { ytPlayer.destroy(); } catch (e) {}
  }
  clearTimeout(readyTimer);
  $('retry-btn').classList.add('hidden');
  ytPlayer = null;
  $('player').innerHTML = '';
  $('player-note').textContent = '';
  $('player-note').classList.remove('is-issue');
}

// =========================================================
// 5단계: 일기를 읽는 AI (제목 짓기, 일기에 어울리는 노래)
// =========================================================
const DIARY_SONG_MIN = 50;   // 서버와 같은 기준: 이 글자 수 이상이면 노래도 추천
let aiLoadingDate = null;    // AI가 분석 중인 일기의 날짜
let aiFailedDate = null;

async function callDiaryAI(body, emotion, mode, exclude) {
  const profile = loadProfile() || {};
  const res = await fetch('/diary-ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diary: body, emotion, mode,
      mbti: profile.mbti || '', region: profile.region || 'mix', exclude
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'AI 분석 실패');
  return data;
}

// 일기 쓰기 화면의 "AI 제목 짓기" 버튼
async function aiTitle() {
  const body = $('diary-body').value.trim();
  const hint = $('title-hint');
  if (body.length < 10) {
    hint.textContent = '일기를 조금 더 쓰면 제목을 지어드릴게요. (10자 이상)';
    return;
  }
  const btn = $('ai-title-btn');
  btn.disabled = true;
  hint.textContent = 'AI가 일기를 읽고 제목을 짓는 중이에요…';
  try {
    const data = await callDiaryAI(body, currentEmotion, 'title', []);
    if (data.title) {
      $('diary-title').value = data.title;
      hint.textContent = '마음에 들지 않으면 직접 고치거나 한 번 더 눌러보세요.';
      scheduleDraft();
    }
  } catch (err) {
    console.error('[AI 제목 오류]', err);
    hint.textContent = '제목을 짓지 못했어요. 잠시 후 다시 눌러주세요.';
  } finally {
    btn.disabled = false;
  }
}

// 일기를 저장한 뒤 뒤에서 실행: 제목(비워둔 경우) + 어울리는 노래
async function runDiaryAI(entry, autoTitle) {
  const needTitle = autoTitle && loadSettings().aiTitle;
  const needSong = entry.body.length >= DIARY_SONG_MIN;
  if (!needTitle && !needSong) return;

  aiFailedDate = null;
  if (needSong) aiLoadingDate = entry.date;
  if (openedEntry && openedEntry.date === entry.date) renderDoneAI(openedEntry);

  try {
    const exclude = (entry.songs || []).map(s => `${s.title} - ${s.artist}`);
    const data = await callDiaryAI(entry.body, entry.emotion, needSong ? 'full' : 'title', exclude);
    const latest = (await dbGet('entries', entry.date)) || entry;   // 그사이 바뀌었을 수 있으니 다시 읽음
    if (needTitle && data.title) { latest.title = data.title; latest.aiTitled = true; }
    if (data.song) latest.aiSong = { ...data.song, comment: data.comment || '' };
    await dbPut('entries', latest);
    aiLoadingDate = null;
    if (openedEntry && openedEntry.date === latest.date && !$('screen-done').classList.contains('hidden')) {
      showDone(latest);
    }
  } catch (err) {
    console.error('[일기 AI 오류]', err);
    aiLoadingDate = null;
    if (needSong) aiFailedDate = entry.date;
    if (openedEntry && openedEntry.date === entry.date) renderDoneAI(openedEntry);
  }
}

function retryDiaryAI() {
  if (openedEntry) runDiaryAI(openedEntry, false);
}

// 완성 화면의 AI 카드 그리기
function renderDoneAI(e) {
  const box = $('done-ai');
  const loading = aiLoadingDate === e.date;
  const failed = aiFailedDate === e.date;
  const song = e.aiSong;
  box.classList.toggle('hidden', !loading && !failed && !song);
  $('done-ai-loading').classList.toggle('hidden', !loading);
  $('done-ai-error').classList.toggle('hidden', loading || !failed);
  $('done-ai-result').classList.toggle('hidden', loading || failed || !song);
  $('done-ai-chip').classList.toggle('hidden', !e.aiTitled);
  if (!song) return;
  $('done-ai-comment').textContent = song.comment || '';
  $('done-ai-comment').classList.toggle('hidden', !song.comment);
  $('done-ai-vinyl').innerHTML = `<svg class="vinyl" viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r="23" fill="#2E2A26"/><circle cx="24" cy="24" r="14" fill="none" stroke="#4A4540"/>
    <circle cx="24" cy="24" r="8" fill="#DCD6CB"/><circle cx="24" cy="24" r="1.5" fill="#2E2A26"/></svg>`;
  $('done-ai-title').textContent = song.title;
  $('done-ai-artist').textContent = song.artist;
  $('done-ai-link').href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(song.videoId);
  const swapped = e.song && e.song.videoId === song.videoId;
  const btn = $('done-ai-swap');
  btn.disabled = swapped;
  btn.textContent = swapped ? '오늘의 노래로 바꿨어요' : '오늘의 노래로 바꾸기';
}

// AI가 고른 곡을 오늘의 노래로
async function swapAiSong() {
  const e = openedEntry;
  if (!e || !e.aiSong) return;
  e.song = { title: e.aiSong.title, artist: e.aiSong.artist, videoId: e.aiSong.videoId };
  if (!(e.songs || []).some(s => s.videoId === e.song.videoId)) e.songs = [...(e.songs || []), e.song];
  e.updatedAt = Date.now();
  try {
    await dbPut('entries', e);
    showDone(e);
  } catch (err) {
    console.error('[노래 바꾸기 오류]', err);
  }
}

// =========================================================
// 6단계: 월간 감정 리포트
// =========================================================
const REPORT_SEEN_KEY = 'bgmReportSeen';
let reportData = null;

// 받침이 있으면 '이', 없으면 '가' (기쁨이 / 불쾌가)
function josa(word, withFinal, withoutFinal) {
  const code = word.charCodeAt(word.length - 1) - 0xAC00;
  return word + (code >= 0 && code < 11172 && code % 28 !== 0 ? withFinal : withoutFinal);
}

function buildReport(entries, year, month) {
  const prefix = `${year}-${pad(month + 1)}-`;
  const list = entries.filter(e => e.date.startsWith(prefix));
  const counts = {};
  list.forEach(e => { counts[e.emotion] = (counts[e.emotion] || 0) + 1; });
  const order = Object.keys(EMO);
  const top = order.reduce((best, k) => ((counts[k] || 0) > (counts[best] || 0) ? k : best), order[0]);
  const byDate = {};
  list.forEach(e => { byDate[e.date] = e; });
  const days = new Date(year, month + 1, 0).getDate();
  const flow = [];
  for (let d = 1; d <= days; d++) {
    const e = byDate[prefix + pad(d)];
    flow.push({ d, emotion: e ? e.emotion : null });
  }
  // 기분마다 가장 많이 고른 오늘의 노래
  const tops = order.filter(k => counts[k]).sort((a, b) => counts[b] - counts[a]).slice(0, 3).map(k => {
    const tally = {};
    list.filter(e => e.emotion === k && e.song).forEach(e => {
      const key = `${e.song.title} - ${e.song.artist}`;
      tally[key] = (tally[key] || 0) + 1;
    });
    const best = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
    return best ? { emotion: k, song: best[0], times: best[1] } : null;
  }).filter(Boolean);
  const songs = new Set(list.filter(e => e.song).map(e => e.song.videoId));
  return { year, month, list, counts, top, flow, tops, songCount: songs.size };
}

async function showReport(year, month) {
  stopPlayer();
  stopTimers();
  const entries = await dbAll('entries').catch(() => []);
  reportData = buildReport(entries, year, month);
  const r = reportData;
  const m = month + 1;
  const isNow = dateKey().startsWith(`${year}-${pad(m)}-`);
  $('report-sub').textContent = `${year}년 ${m}월 감정 리포트 · 일기 ${r.list.length}편${isNow ? ' · 진행 중' : ''}`;
  const label = EMO[r.top].label;
  $('report-headline').innerHTML = '';
  const mark = document.createElement('mark');
  mark.textContent = label;
  $('report-headline').append(`${m}월은 `, mark, `${josa(label, '이', '가').slice(label.length)}`, document.createElement('br'), '가장 많은 달이었어요');
  $('report-hero-sticker').innerHTML = sticker(r.top);

  const max = Math.max(1, ...Object.values(r.counts));
  const dist = $('report-dist');
  dist.innerHTML = '';
  Object.keys(EMO).forEach(k => {
    const n = r.counts[k] || 0;
    const row = document.createElement('div');
    row.className = 'dist-row';
    row.innerHTML = `${sticker(k)}<span class="dist-label">${EMO[k].label}</span>
      <span class="dist-track"><span class="dist-bar" style="width:${Math.round((n / max) * 100)}%;background:${EMO[k].color}"></span></span>
      <span class="dist-count">${n}일</span>`;
    dist.appendChild(row);
  });

  const flow = $('report-flow');
  flow.innerHTML = '';
  r.flow.forEach(f => {
    const cell = document.createElement('div');
    cell.className = 'flow-cell' + (f.emotion ? '' : ' is-empty');
    cell.setAttribute('aria-label', `${m}월 ${f.d}일 ${f.emotion ? EMO[f.emotion].label : '기록 없음'}`);
    cell.innerHTML = (f.emotion ? sticker(f.emotion) : '<span class="flow-dot"></span>') + `<span class="flow-num">${f.d}</span>`;
    flow.appendChild(cell);
  });

  const tops = $('report-tops');
  tops.innerHTML = '';
  if (!r.tops.length) {
    tops.innerHTML = '<p class="muted">아직 고른 노래가 없어요.</p>';
  }
  r.tops.forEach(t => {
    const item = document.createElement('div');
    item.className = 'top-item';
    item.innerHTML = `<svg class="vinyl" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="#2E2A26"/>
      <circle cx="24" cy="24" r="14" fill="none" stroke="#4A4540"/><circle cx="24" cy="24" r="8" fill="${EMO[t.emotion].color}"/>
      <circle cx="24" cy="24" r="1.5" fill="#2E2A26"/></svg>`;
    const text = document.createElement('div');
    text.className = 'top-text';
    const a = document.createElement('p');
    a.className = 'muted small';
    a.textContent = `${EMO[t.emotion].label}일 때 · ${t.times}번`;
    const b = document.createElement('p');
    b.className = 'top-song';
    b.textContent = t.song;
    text.append(a, b);
    item.appendChild(text);
    tops.appendChild(item);
  });
  $('report-msg').textContent = '';
  showScreen('screen-report');
}

// 달력에서 쓰는 리포트 안내 (지난달 배너, 매달 초 도착 카드)
function prevMonthOf(y, m) { return m === 0 ? [y - 1, 11] : [y, m - 1]; }

function renderReportHints(entries) {
  const today = dateKey();
  const [ty, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
  const isCurrent = viewYear === ty && viewMonth === tm;
  const viewedCount = entries.filter(e => e.date.startsWith(`${viewYear}-${pad(viewMonth + 1)}-`)).length;
  const isPast = viewYear < ty || (viewYear === ty && viewMonth < tm);

  const banner = $('report-banner');
  banner.classList.toggle('hidden', !(isPast && viewedCount));
  if (isPast && viewedCount) {
    const r = buildReport(entries, viewYear, viewMonth);
    $('report-banner-sticker').innerHTML = sticker(r.top);
    $('report-banner-text').textContent = `${viewMonth + 1}월 감정 리포트가 준비돼 있어요`;
  }
  $('summary-report-link').textContent = isCurrent ? '이번 달 리포트 보기' : `${viewMonth + 1}월 리포트 보기`;

  // 매달 1~3일: 지난달 리포트 도착 카드 (한 번 열면 다시 안 뜸)
  const [py, pm] = prevMonthOf(ty, tm);
  const key = `${py}-${pad(pm + 1)}`;
  const prevCount = entries.filter(e => e.date.startsWith(key + '-')).length;
  const seen = localStorage.getItem(REPORT_SEEN_KEY) === key;
  const show = isCurrent && Number(today.slice(8, 10)) <= 3 && prevCount > 0 && !seen;
  $('report-arrived').classList.toggle('hidden', !show);
  if (show) {
    const r = buildReport(entries, py, pm);
    $('arrived-sticker').innerHTML = sticker(r.top);
    $('arrived-title').textContent = `${pm + 1}월 리포트가 도착했어요`;
    $('arrived-sub').textContent = `지난달엔 ${josa(EMO[r.top].label, '이', '가')} 가장 많았어요`;
  }
}

function openArrivedReport() {
  const today = dateKey();
  const [py, pm] = prevMonthOf(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1);
  localStorage.setItem(REPORT_SEEN_KEY, `${py}-${pad(pm + 1)}`);
  showReport(py, pm);
}

// =========================================================
// 6단계: 공유 이미지 (9:16, 1080 x 1920) - 캔버스로 직접 그려요
// =========================================================
const IMG_W = 1080, IMG_H = 1920;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// 감정 스티커를 캔버스에 그리기 (SVG와 같은 28 x 28 좌표를 키워서)
function drawSticker(g, cx, cy, size, emo) {
  const e = EMO[emo];
  const s = size / 28;
  g.save();
  g.translate(cx - size / 2, cy - size / 2);
  g.scale(s, s);
  g.beginPath(); g.arc(14, 14, 13, 0, Math.PI * 2);
  g.fillStyle = e.color; g.fill();
  g.lineWidth = 0.8; g.strokeStyle = '#3A3530'; g.stroke();
  g.fillStyle = '#3A3530';
  g.beginPath(); g.arc(10, 12, 1.4, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(18, 12, 1.4, 0, Math.PI * 2); g.fill();
  g.lineCap = 'round';
  if (e.brow) { g.lineWidth = 1.2; g.stroke(new Path2D(e.brow)); }
  g.lineWidth = 1.4; g.stroke(new Path2D(e.mouth));
  g.restore();
}

function drawVinyl(g, cx, cy, r, color) {
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = '#2E2A26'; g.fill();
  g.strokeStyle = '#4A4540'; g.lineWidth = 2;
  [0.62, 0.45].forEach(k => { g.beginPath(); g.arc(cx, cy, r * k, 0, Math.PI * 2); g.stroke(); });
  g.beginPath(); g.arc(cx, cy, r * 0.3, 0, Math.PI * 2); g.fillStyle = color; g.fill();
  g.beginPath(); g.arc(cx, cy, r * 0.06, 0, Math.PI * 2); g.fillStyle = '#2E2A26'; g.fill();
}

// 글자가 줄 너비를 넘으면 줄바꿈 (한글은 글자 단위로 끊음)
function wrapLines(g, text, maxWidth, maxLines) {
  const lines = [];
  let line = '';
  for (const ch of text.replace(/\s+/g, ' ')) {
    if (g.measureText(line + ch).width > maxWidth && line) {
      lines.push(line);
      line = ch === ' ' ? '' : ch;
      if (lines.length === maxLines) break;
    } else {
      line += ch;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && lines.join('').length < text.replace(/\s+/g, ' ').length) {
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
  }
  return lines;
}

function drawStamp(g, cx, cy, r, emo) {
  g.save();
  g.translate(cx, cy);
  g.rotate(-12 * Math.PI / 180);
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = 'rgba(251, 247, 239, 0.94)'; g.fill();
  g.lineWidth = 6; g.strokeStyle = '#B3443A'; g.stroke();
  g.fillStyle = '#B3443A';
  g.textAlign = 'center';
  g.font = "26px 'Gowun Dodum', sans-serif";
  g.fillText('오늘의 기분', 0, -r * 0.42);
  drawSticker(g, 0, -r * 0.02, r * 0.55, emo);
  g.fillStyle = '#B3443A';
  g.font = "bold 50px 'Gowun Batang', serif";
  g.fillText(EMO[emo].label, 0, r * 0.62);
  g.restore();
}

// 구글 폰트는 한글을 글자 묶음별로 나눠서 받아요.
// 화면에 한 번도 안 나온 글자는 아직 없을 수 있어서, 그릴 글자가 든 묶음을 먼저 받아둬요.
async function ensureFonts(jobs) {
  if (!document.fonts || !document.fonts.load) return;
  await Promise.all(jobs.map(([font, text]) => document.fonts.load(font, text || 'a').catch(() => {})));
  await document.fonts.ready;
}

async function makeCanvas(jobs = []) {
  await ensureFonts(jobs);
  const c = document.createElement('canvas');
  c.width = IMG_W;
  c.height = IMG_H;
  return c;
}

// 완성한 일기 → 공유 카드
async function drawDiaryCard(e) {
  const songText = e.song ? `${e.song.title} · ${e.song.artist}` : '';
  const c = await makeCanvas([
    ["16px 'Nanum Pen Script'", `오늘의 BGM 일기 오늘은 사진 없이 ${e.title}`],
    ["16px 'Gowun Batang'", `${e.body} 0123456789. SUNMOTUEWDHFRIA`],
    ["bold 16px 'Gowun Batang'", EMO[e.emotion].label],
    ["16px 'Gowun Dodum'", `오늘의 기분 TODAY'S BGM ${songText}`]
  ]);
  const g = c.getContext('2d');
  g.fillStyle = '#FBF7EF'; g.fillRect(0, 0, IMG_W, IMG_H);
  const pad88 = 88;

  // 위쪽: 날짜 + 로고
  g.fillStyle = '#3A3530';
  g.textBaseline = 'alphabetic';
  g.font = "34px 'Gowun Batang', serif";
  const [y, m, d] = e.date.split('-');
  g.fillText(`${y}. ${m}. ${d} ${['SUN','MON','TUE','WED','THU','FRI','SAT'][new Date(+y, +m - 1, +d).getDay()]}`, pad88, 130);
  g.textAlign = 'right';
  g.font = "56px 'Nanum Pen Script', cursive";
  g.fillText('오늘의 BGM 일기', IMG_W - pad88, 136);
  g.textAlign = 'left';
  g.setLineDash([8, 8]); g.strokeStyle = '#D8CFC2'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(pad88, 170); g.lineTo(IMG_W - pad88, 170); g.stroke(); g.setLineDash([]);

  // 폴라로이드 + 테이프 + 도장
  const pw = 640, px = (IMG_W - pw) / 2, py = 250, inner = pw - 48;
  g.save();
  g.translate(IMG_W / 2, py + (pw + 64) / 2);
  g.rotate(-3 * Math.PI / 180);
  g.translate(-IMG_W / 2, -(py + (pw + 64) / 2));
  g.fillStyle = '#FFFFFF'; g.fillRect(px, py, pw, pw + 64);
  g.strokeStyle = '#E6DED1'; g.lineWidth = 2; g.strokeRect(px, py, pw, pw + 64);
  if (e.photo) {
    const img = await loadImage(e.photo);
    const side = Math.min(img.width, img.height);
    g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, px + 24, py + 24, inner, inner);
  } else {
    g.fillStyle = '#F4EEE4'; g.fillRect(px + 24, py + 24, inner, inner);
    g.setLineDash([10, 8]); g.strokeStyle = '#D8CFC2'; g.lineWidth = 3;
    g.strokeRect(px + 26, py + 26, inner - 4, inner - 4); g.setLineDash([]);
    drawSticker(g, IMG_W / 2, py + 24 + inner / 2 - 30, 180, e.emotion);
    g.fillStyle = '#6F655B'; g.textAlign = 'center';
    g.font = "52px 'Nanum Pen Script', cursive";
    g.fillText('오늘은 사진 없이', IMG_W / 2, py + 24 + inner / 2 + 120);
    g.textAlign = 'left';
  }
  g.restore();
  g.save();
  g.translate(IMG_W / 2, py - 6); g.rotate(-4 * Math.PI / 180);
  g.fillStyle = 'rgba(214, 190, 150, 0.72)'; g.fillRect(-110, -26, 220, 52);
  g.restore();
  drawStamp(g, px + pw - 10, py + pw - 10, 118, e.emotion);

  // 제목 + 일기 한두 줄
  g.textAlign = 'center';
  g.fillStyle = '#3A3530';
  g.font = "92px 'Nanum Pen Script', cursive";
  wrapLines(g, e.title, IMG_W - 2 * pad88, 2).forEach((ln, i) => g.fillText(ln, IMG_W / 2, 1100 + i * 96));
  g.fillStyle = '#5E554C';
  g.font = "36px 'Gowun Batang', serif";
  wrapLines(g, e.body, IMG_W - 2 * 130, 3).forEach((ln, i) => g.fillText(ln, IMG_W / 2, 1290 + i * 62));
  g.textAlign = 'left';

  // 아래: 오늘의 노래
  if (e.song) {
    const bw = IMG_W - 2 * pad88, bx = pad88, by = IMG_H - 150 - 140;
    roundRect(g, bx, by, bw, 140, 70); g.fillStyle = '#3A3530'; g.fill();
    drawVinyl(g, bx + 70, by + 70, 50, EMO[e.emotion].color);
    g.fillStyle = '#D8CFC2'; g.font = "26px 'Gowun Dodum', sans-serif";
    g.fillText("TODAY'S BGM", bx + 146, by + 56);
    g.fillStyle = '#FBF7EF'; g.font = "38px 'Gowun Dodum', sans-serif";
    g.fillText(wrapLines(g, `${e.song.title} · ${e.song.artist}`, bw - 190, 1)[0] || '', bx + 146, by + 102);
  }
  return c;
}

// 월간 리포트 → 공유 카드
async function drawReportCard(r) {
  const label = EMO[r.top].label;
  const c = await makeCanvas([
    ["16px 'Nanum Pen Script'", '오늘의 BGM 일기'],
    ["bold 16px 'Gowun Batang'", `${r.month + 1}월의 나는 ${label}이가 가장 많았어요 0123456789편일곡`],
    ["16px 'Gowun Dodum'", `${r.year}년 ${r.month + 1}월 감정 리포트 한 달의 흐름 쓴 일기 ${label} 기분 고른 노래 월에 가장 많이 ${(r.tops[0] || {}).song || ''}`]
  ]);
  const g = c.getContext('2d');
  g.fillStyle = '#EBD9C0'; g.fillRect(0, 0, IMG_W, IMG_H);
  const P = 88;
  g.fillStyle = '#5E4A33'; g.font = "34px 'Gowun Dodum', sans-serif";
  g.fillText(`${r.year}년 ${r.month + 1}월 감정 리포트`, P, 140);
  g.textAlign = 'right'; g.fillStyle = '#3A3530';
  g.font = "56px 'Nanum Pen Script', cursive"; g.fillText('오늘의 BGM 일기', IMG_W - P, 144);
  g.textAlign = 'left';

  // 큰 제목 + 큰 스티커
  g.font = "bold 76px 'Gowun Batang', serif";
  g.fillStyle = '#3A3530';
  g.fillText(`${r.month + 1}월의 나는`, P, 330);
  const w = g.measureText(label).width;
  g.fillStyle = '#F7D774'; g.fillRect(P - 8, 362, w + 16, 92);
  g.fillStyle = '#3A3530';
  g.fillText(label + josa(label, '이', '가').slice(label.length) + ' 가장', P, 436);
  g.fillText('많았어요', P, 542);
  g.save(); g.translate(IMG_W - P - 150, 430); g.rotate(-8 * Math.PI / 180);
  drawSticker(g, 0, 0, 280, r.top); g.restore();

  // 한 달의 흐름 (스티커 달력)
  const boxY = 640, boxH = 560;
  roundRect(g, P, boxY, IMG_W - 2 * P, boxH, 36); g.fillStyle = '#FFFDF8'; g.fill();
  g.fillStyle = '#6F655B'; g.font = "32px 'Gowun Dodum', sans-serif";
  g.fillText('한 달의 흐름', P + 44, boxY + 70);
  const cols = 7, gap = 14, cellW = (IMG_W - 2 * P - 88 - gap * (cols - 1)) / cols;
  r.flow.forEach((f, i) => {
    const cx = P + 44 + (i % cols) * (cellW + gap) + cellW / 2;
    const cy = boxY + 130 + Math.floor(i / cols) * 84 + 30;
    if (f.emotion) drawSticker(g, cx, cy, 64, f.emotion);
    else { g.beginPath(); g.arc(cx, cy, 8, 0, Math.PI * 2); g.fillStyle = '#E2D8C9'; g.fill(); }
  });

  // 숫자 3칸
  const stats = [['쓴 일기', `${r.list.length}편`], [`${label} 기분`, `${r.counts[r.top] || 0}일`], ['고른 노래', `${r.songCount}곡`]];
  const sw = (IMG_W - 2 * P - 2 * 24) / 3;
  stats.forEach(([k, v], i) => {
    const sx = P + i * (sw + 24), sy = 1240;
    roundRect(g, sx, sy, sw, 190, 32); g.fillStyle = '#FFFDF8'; g.fill();
    g.textAlign = 'center';
    g.fillStyle = '#6F655B'; g.font = "30px 'Gowun Dodum', sans-serif"; g.fillText(k, sx + sw / 2, sy + 70);
    g.fillStyle = '#3A3530'; g.font = "bold 60px 'Gowun Batang', serif"; g.fillText(v, sx + sw / 2, sy + 148);
    g.textAlign = 'left';
  });

  // 가장 많이 들은 노래
  if (r.tops.length) {
    const t = r.tops[0], bw = IMG_W - 2 * P, by = IMG_H - 150 - 140;
    roundRect(g, P, by, bw, 140, 70); g.fillStyle = '#3A3530'; g.fill();
    drawVinyl(g, P + 70, by + 70, 50, EMO[t.emotion].color);
    g.fillStyle = '#D8CFC2'; g.font = "26px 'Gowun Dodum', sans-serif";
    g.fillText(`${r.month + 1}월에 가장 많이 고른 노래`, P + 146, by + 56);
    g.fillStyle = '#FBF7EF'; g.font = "38px 'Gowun Dodum', sans-serif";
    g.fillText(wrapLines(g, t.song, bw - 190, 1)[0] || '', P + 146, by + 102);
  }
  return c;
}

// 폰에서는 공유 창(인스타 등), 안 되면 PNG 파일로 내려받기
async function saveCanvas(canvas, filename, msgEl) {
  const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
  const file = new File([blob], filename, { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] }) && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
      await navigator.share({ files: [file], title: '오늘의 BGM 일기' });
      msgEl.textContent = '이미지를 공유했어요.';
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') { msgEl.textContent = ''; return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  msgEl.textContent = `${filename} 파일로 저장했어요.`;
}

async function shareDiaryImage() {
  if (!openedEntry) return;
  const btn = $('share-diary-btn');
  btn.disabled = true;
  $('done-msg').textContent = '이미지를 만드는 중이에요…';
  try {
    const c = await drawDiaryCard(openedEntry);
    await saveCanvas(c, `bgm-diary-${openedEntry.date}.png`, $('done-msg'));
  } catch (err) {
    console.error('[이미지 저장 오류]', err);
    $('done-msg').textContent = '이미지를 만들지 못했어요.';
  } finally {
    btn.disabled = false;
  }
}

async function shareReportImage() {
  if (!reportData) return;
  $('report-msg').textContent = '이미지를 만드는 중이에요…';
  try {
    const c = await drawReportCard(reportData);
    await saveCanvas(c, `bgm-report-${reportData.year}-${pad(reportData.month + 1)}.png`, $('report-msg'));
  } catch (err) {
    console.error('[이미지 저장 오류]', err);
    $('report-msg').textContent = '이미지를 만들지 못했어요.';
  }
}

// =========================================================
// 6단계: 재생 문제 안내 (곡마다 YouTube 링크 제공)
// =========================================================
function showPlayerIssue(message, song) {
  const note = $('player-note');
  note.textContent = '';
  note.classList.add('is-issue');
  const text = document.createElement('span');
  text.textContent = message;
  note.appendChild(text);
  if (song && song.videoId) {
    const a = document.createElement('a');
    a.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(song.videoId);
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'YouTube에서 열기 ↗';
    note.appendChild(a);
  }
}

// 동의 → 첫 설정 → 달력 순서로 시작
window.onload = async () => {
  $('diary-title').addEventListener('input', scheduleDraft);
  $('diary-body').addEventListener('input', () => { updateCount(); scheduleDraft(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeTodayDialog();
    closeMbti();
    closeDelete();
    closeRerecord();
    closeDeleteEntry();
  });
  $('onb-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') onbNext(); });
  $('onb-input').addEventListener('input', () => { $('setup-error').textContent = ''; });
  $('diary-body').addEventListener('input', () => { $('diary-error').textContent = ''; });
  applySettings();
  await fetchConfig();
  if (!loadConsent()) showConsent();
  else if (!loadProfile()) startOnboarding();
  else showCalendar();
};
