
(function () {
  /* 참여 완료 체크(localStorage) · 미참여만 보기 · 참여하기 클릭 수(N명 참여) · 필터·정렬 */
  var DONE_KEY = 'hanpun_done_ids';
  var HIT_KEY = 'hanpun_hit_ids';
  var HEAT_MIN = 5;        // 이 이상 눌린 이벤트만 'N명 참여' 배지를 보여 준다
  var HEAT_BATCH = 30;     // 한 번에 조회하는 키 수 (전용 카운터는 최대 100개까지 받는다)
  var HEAT_TIMEOUT = 9000;
  // 한푼줍줍 전용 카운터 — 유저 Google 계정(quicko888@gmail.com)의 Google Sheets + Apps Script 웹앱.
  // 시트 `한푼줍줍_클릭카운터`에 key|count|updated_at 로 쌓여 리셋되지 않는다.
  var HEAT_API = 'https://script.google.com/macros/s/AKfycbx1wd2I9elgmdZREEFL_XO1-Yo-TLj_4N114fOQhHSkkIrBt_YkOeffyUwV5M3NBnDd/exec';

  var cards = Array.prototype.slice.call(document.querySelectorAll('.card'));
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
  var input = document.getElementById('q');
  var sort = document.getElementById('sort');
  var regionSel = document.getElementById('region');
  var resultCount = document.getElementById('result-count');
  var resultTotal = document.getElementById('result-total');
  var empty = document.getElementById('empty');
  var grid = document.getElementById('cards');
  var onlyUndoneBtn = document.getElementById('only-undone');
  var doneSummary = document.getElementById('done-summary');
  var closedNote = document.getElementById('closed-note');
  var emptyDefault = empty ? (empty.textContent || '') : '';
  var moreBtn = document.getElementById('more');
  var moreWrap = document.getElementById('more-wrap');
  var PAGE_SIZE = 30;      // 처음 보이는 카드 수·'더 보기' 한 번에 추가할 카드 수
  var pageLimit = PAGE_SIZE;
  var activeFilter = 'all';
  var onlyUndone = false;
  // '미참여만 보기'는 다음 방문에도 이어진다(2026-12-11)
  try { onlyUndone = localStorage.getItem('hanpun_only_undone') === '1'; } catch (e) {}
  if (onlyUndone && onlyUndoneBtn) onlyUndoneBtn.setAttribute('aria-pressed', 'true');
  var showHidden = false;
  var hiddenToggle = document.getElementById('hidden-toggle');
  var hasTimer = (typeof setTimeout === 'function');
  var canFetch = (typeof fetch === 'function' && typeof Promise === 'function');

  // 안내 페이지의 헤더 검색창에서 넘어온 검색어(index.html?q=…)를 검색창에 채운다.
  try {
    var startQ = '';
    if (typeof location !== 'undefined' && location.search) {
      startQ = new URLSearchParams(location.search).get('q') || '';
    }
    if (startQ && input) input.value = startQ;
  } catch (e) {}

  function later(fn, ms) {
    if (hasTimer) return setTimeout(fn, ms);
    fn();
    return 0;
  }
  function nowMs() {
    try { return Date.now(); } catch (e) { return 0; }
  }

  /* ---------- 방문자 브라우저에만 남는 '참여 완료' ---------- */
  function store(kind) {
    try { return window[kind] || null; } catch (e) { return null; }
  }
  function loadMap(kind, key) {
    var map = {};
    try {
      var st = store(kind);
      var raw = st ? st.getItem(key) : null;
      var arr = raw ? JSON.parse(raw) : null;
      if (arr && arr.length) {
        for (var i = 0; i < arr.length; i += 1) {
          if (typeof arr[i] === 'string' && arr[i]) map[arr[i]] = true;
        }
      }
    } catch (e) { map = {}; }
    return map;
  }
  function saveMap(kind, key, map) {
    try {
      var st = store(kind);
      if (!st) return;
      var arr = [];
      for (var k in map) {
        if (Object.prototype.hasOwnProperty.call(map, k)) arr.push(k);
      }
      st.setItem(key, JSON.stringify(arr));
    } catch (e) {}
  }

  var doneMap = loadMap('localStorage', DONE_KEY);
  var sentMap = loadMap('sessionStorage', HIT_KEY);
  var HIDE_KEY = 'hanpun_skip_ids';   // 관심 없음으로 숨긴 이벤트 id (예전 제보 숨김 키와 따로 둔다 — 옛 값이 되살아나지 않게)
  var hiddenMap = loadMap('localStorage', HIDE_KEY);

  /* ---------- 제보 기록 ---------- */
  var REPORTED_KEY = 'hanpun_report_ids';   // {id: {reason:'…', ts:0}} — 하루 안 중복 제보 방지
  var REPORT_COOLDOWN = 24 * 60 * 60 * 1000;

  function loadObj(kind, key) {
    var out = {};
    try {
      var st = store(kind);
      var raw = st ? st.getItem(key) : null;
      var obj = raw ? JSON.parse(raw) : null;
      if (obj && typeof obj === 'object') {
        for (var k in obj) {
          if (Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
        }
      }
    } catch (e) { out = {}; }
    return out;
  }
  function saveObj(kind, key, obj) {
    try {
      var st = store(kind);
      if (!st) return;
      st.setItem(key, JSON.stringify(obj));
    } catch (e) {}
  }

  var reportedMap = loadObj('localStorage', REPORTED_KEY);

  function cardId(card) { return card.getAttribute('data-id') || ''; }
  function isDone(card) { var id = cardId(card); return !!(id && doneMap[id]); }
  function isHiddenCard(card) { var id = cardId(card); return !!(id && hiddenMap[id]); }
  function syncHidden() {
    var n = 0;
    for (var i = 0; i < cards.length; i += 1) {
      var on = isHiddenCard(cards[i]);
      if (on) n += 1;
      cards[i].classList.toggle('is-muted', on && showHidden);
      var hb = cards[i].querySelector('.hide-toggle');
      if (hb) {
        hb.setAttribute('aria-pressed', on ? 'true' : 'false');
        hb.setAttribute('aria-label', on ? '숨김 해제' : '관심 없음 — 목록에서 숨기기');
        hb.setAttribute('title', on ? '숨김 해제' : '관심 없음(목록에서 숨기기)');
      }
    }
    if (!n) showHidden = false;
    if (hiddenToggle) {
      hiddenToggle.hidden = !n;
      hiddenToggle.textContent = showHidden ? '✕ 다시 감추기' : '✕ 숨긴 글 ' + n;
      hiddenToggle.setAttribute('title', showHidden ? '숨긴 글을 다시 목록에서 뺍니다' : '숨긴 글 ' + n + '건을 흐리게 다시 봅니다');
    }
  }

  // '참여 완료'로 표시한 카드의 건수.
  function doneCount() {
    var n = 0;
    for (var i = 0; i < cards.length; i += 1) {
      if (isDone(cards[i])) n += 1;
    }
    return n;
  }

  function syncDone(card) {
    var on = isDone(card);
    card.classList.toggle('is-done', on);
    var btn = card.querySelector('.done-toggle');
    if (!btn) return;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? '참여 완료 해제' : '참여 완료로 표시');
    btn.setAttribute('title', on ? '참여 완료 해제' : '참여 완료로 표시');
  }
  function syncDoneSummary() {
    var n = doneCount();
    if (doneSummary) {
      doneSummary.textContent = n ? '내 참여: ' + n + '건' : '';
      doneSummary.classList.toggle('is-on', n > 0);
    }
    if (onlyUndoneBtn) onlyUndoneBtn.setAttribute('data-done', String(n));
    syncMineBadge();
  }

  function daysOf(card) {
    var v = card.getAttribute('data-days');
    return v === '' ? 9999 : parseInt(v, 10);
  }

  // 경쟁률(낮을수록 당첨 확률이 높다) — 빌드가 카드에 넣은 data-odds. 없으면 null.
  function oddsOf(card) {
    var raw = card.getAttribute('data-odds');
    if (raw === null || raw === '') return null;
    var n = Number(raw);
    return isFinite(n) ? n : null;
  }

  // 마감된 지 며칠 지났는지 (1이면 어제 마감). 마감순 정렬에만 쓴다.
  function closedDays(card) {
    var v = parseInt(card.getAttribute('data-closed-days') || '0', 10);
    return isFinite(v) ? v : 0;
  }

  function isClosedCard(card) {
    return card.getAttribute('data-closed') === '1';
  }

  /* ---------- 발표일 문자열 계산 — '내 활동'의 '내 발표일' 순서가 쓴다 ----------
     브라우저 Date 없이 'YYYY-MM-DD' 문자열만으로 날짜 차를 구한다(빌드일 기준 data-today). */
  function isoDays(iso) {
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(iso)) return null;
    var y = Number(iso.slice(0, 4));
    var m = Number(iso.slice(5, 7));
    var d = Number(iso.slice(8, 10));
    if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return null;
    y -= m <= 2 ? 1 : 0;
    var era = Math.floor(y / 400);
    var yoe = y - era * 400;
    var doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  function todayIso() {
    try { return grid ? (grid.getAttribute('data-today') || '') : ''; } catch (e) { return ''; }
  }
  // 확인 숫자(카운터 응답으로 받은 data-heat). 아직 못 받았으면 0으로 본다.
  function heatOf(card) {
    var v = Number(card.getAttribute('data-heat'));
    return isFinite(v) && v > 0 ? v : 0;
  }

  /* ---------- 🎛 상세 필터(2026-12-19) — 채널·방식·경품·새로 올라온·마감·당첨 인원·피할 조건·제외 단어 ----------
     고른 값은 주소(?ch=…)에 담겨 그대로 공유·즐겨찾기가 되고, '이 조건 저장'은 이 브라우저에만 남는다. */
  var advBox = document.getElementById('adv');
  var advN = document.getElementById('adv-n');
  var ADV_KEYS = ['ch', 'how', 'pcat', 'new', 'due', 'win', 'x', 'avoid'];
  var ADV_NAME = { ch: '참여 채널', how: '참여 방식', pcat: '경품 종류', 'new': '새로 올라온', due: '마감', win: '당첨 인원', x: '빼고 싶은 단어', avoid: '빼는 조건' };
  var adv = { ch: '', how: '', pcat: '', 'new': '', due: '', win: '', x: '', avoid: [] };
  var advEls = advBox ? Array.prototype.slice.call(advBox.querySelectorAll('[data-adv]')) : [];
  var advAvoidEls = advBox ? Array.prototype.slice.call(advBox.querySelectorAll('[data-adv-avoid]')) : [];
  var lastVisit = '';
  try {
    lastVisit = localStorage.getItem('hanpun_last_visit') || '';
    var nowIso = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 19);
    localStorage.setItem('hanpun_last_visit', nowIso);
  } catch (e) {}
  function hasTok(card, attr, v) { return (' ' + (card.getAttribute(attr) || '') + ' ').indexOf(' ' + v + ' ') !== -1; }
  function advMatch(card, skip) {
    if (adv.ch && skip !== 'ch' && card.getAttribute('data-ch') !== adv.ch) return false;
    if (adv.how && skip !== 'how' && !hasTok(card, 'data-how', adv.how)) return false;
    if (adv.pcat && skip !== 'pcat' && !hasTok(card, 'data-pcat', adv.pcat)) return false;
    if (adv['new'] && skip !== 'new') {
      var pub = card.getAttribute('data-published') || '';
      var t = todayIso();
      if (adv['new'] === 'today' && pub.slice(0, 10) !== t) return false;
      if (adv['new'] === '2d') {
        var dd = isoDays(t); var pd = isoDays(pub.slice(0, 10));
        if (dd === null || pd === null || dd - pd > 1) return false;
      }
      if (adv['new'] === 'visit' && (!lastVisit || pub <= lastVisit)) return false;
    }
    if (adv.due && skip !== 'due') {
      var dl = daysOf(card);
      if (adv.due === 'far') { if (dl <= 31) return false; }
      else if (dl > Number(adv.due)) return false;
    }
    if (adv.win && skip !== 'win') {
      var w = Number(card.getAttribute('data-winners')) || 0;
      var lo = Number(adv.win.split('-')[0]) || 0; var hiS = adv.win.split('-')[1]; var hi = hiS ? Number(hiS) : Infinity;
      if (w < lo || w > hi) return false;
    }
    if (adv.avoid.length && skip !== 'avoid') {
      for (var i = 0; i < adv.avoid.length; i += 1) if (hasTok(card, 'data-needs', adv.avoid[i])) return false;
    }
    if (adv.x && skip !== 'x') {
      var words = adv.x.toLowerCase().split(/[,\s]+/);
      var txt = (card.getAttribute('data-text') || '') + ' ' + (card.textContent || '').toLowerCase();
      for (var j = 0; j < words.length; j += 1) if (words[j] && txt.indexOf(words[j]) !== -1) return false;
    }
    return true;
  }
  function advActive() {
    var n = 0;
    ADV_KEYS.forEach(function (k) { if (k === 'avoid' ? adv.avoid.length : adv[k]) n += 1; });
    return n;
  }
  function advRead() {
    advEls.forEach(function (el) { adv[el.getAttribute('data-adv')] = (el.value || '').trim(); });
    adv.avoid = advAvoidEls.filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
  }
  function advWrite() {
    advEls.forEach(function (el) { el.value = adv[el.getAttribute('data-adv')] || ''; });
    advAvoidEls.forEach(function (c) { c.checked = adv.avoid.indexOf(c.value) !== -1; });
  }
  function advSyncUi() {
    var n = advActive();
    if (advN) { advN.hidden = !n; advN.textContent = n ? n + '개 켜짐' : ''; }
    if (advBox) advBox.classList.toggle('is-on', n > 0);
    try {
      var u = new URL(location.href);
      ADV_KEYS.forEach(function (k) {
        var v = k === 'avoid' ? adv.avoid.join(',') : adv[k];
        if (v) u.searchParams.set(k === 'new' ? 'nw' : k, v); else u.searchParams.delete(k === 'new' ? 'nw' : k);
      });
      history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash);
    } catch (e) {}
  }
  function advFromUrl() {
    try {
      var sp = new URLSearchParams(location.search);
      ADV_KEYS.forEach(function (k) {
        var v = sp.get(k === 'new' ? 'nw' : k) || '';
        if (k === 'avoid') adv.avoid = v ? v.split(',') : []; else adv[k] = v;
      });
    } catch (e) {}
    advWrite();
    if (advActive() && advBox) advBox.open = true;
  }
  function advReset() {
    adv = { ch: '', how: '', pcat: '', 'new': '', due: '', win: '', x: '', avoid: [] };
    advWrite(); advSyncUi();
  }
  // 결과가 0건이면 '이 조건을 빼면 N건' 안내
  function advZeroHint(filter, term) {
    var best = null;
    ADV_KEYS.forEach(function (k) {
      if (!(k === 'avoid' ? adv.avoid.length : adv[k])) return;
      var n = 0;
      for (var i = 0; i < cards.length; i += 1) if (matches(cards[i], filter, term, k)) n += 1;
      if (n && (!best || n > best.n)) best = { k: k, n: n };
    });
    if (prefOn()) {
      var pn = 0;
      for (var pi = 0; pi < cards.length; pi += 1) if (matches(cards[pi], filter, term, 'pref')) pn += 1;
      if (pn && (!best || pn > best.n)) best = { k: 'pref', n: pn };
    }
    if (best && best.k === 'pref') return '‘💾 내 조건’을 끄면 ' + best.n + '건이 있어요.';
    return best ? '‘' + ADV_NAME[best.k] + '’ 조건을 빼면 ' + best.n + '건이 있어요.' : '';
  }
  var ADV_SAVE_KEY = 'hanpun_adv_saved';
  function advSavedList() { try { return JSON.parse(localStorage.getItem(ADV_SAVE_KEY) || '[]') || []; } catch (e) { return []; } }
  function advRenderSaved() {
    var box = document.getElementById('adv-saved');
    if (!box) return;
    var list = advSavedList();
    box.innerHTML = list.map(function (it, i) {
      return '<span class="adv-preset"><button type="button" data-adv-load="' + i + '">' + String(it.name).replace(/[<>&"]/g, '') + '</button><button type="button" class="adv-del" data-adv-del="' + i + '" aria-label="지우기">×</button></span>';
    }).join('');
  }
  function advLabel() {
    var parts = [];
    advEls.forEach(function (el) {
      if (!el.value) return;
      if (el.tagName === 'SELECT') parts.push((el.options[el.selectedIndex].text || '').replace(/\s*\(\d+\)$/, ''));
      else parts.push('-' + el.value);
    });
    if (adv.avoid.length) parts.push('조건 ' + adv.avoid.length + '개 빼기');
    return parts.join(' · ').slice(0, 30) || '내 필터';
  }
  if (advBox) {
    advBox.addEventListener('change', function (e) {
      if (!e.target || !(e.target.hasAttribute('data-adv') || e.target.hasAttribute('data-adv-avoid'))) return;
      advRead(); advSyncUi();
      if (sort && sort.value === 'pick') sortCards();
      resetPaging(); apply();
    });
    var advX = document.getElementById('adv-x');
    if (advX) advX.addEventListener('input', function () { advRead(); advSyncUi(); resetPaging(); apply(); });
    var advClear = document.getElementById('adv-clear');
    if (advClear) advClear.addEventListener('click', function () { advReset(); resetPaging(); apply(); });
    var advSave = document.getElementById('adv-save');
    if (advSave) advSave.addEventListener('click', function () {
      if (!advActive()) return;
      var list = advSavedList();
      list.unshift({ name: advLabel(), v: JSON.parse(JSON.stringify(adv)) });
      try { localStorage.setItem(ADV_SAVE_KEY, JSON.stringify(list.slice(0, 3))); } catch (e) {}
      advRenderSaved();
    });
    var savedBox = document.getElementById('adv-saved');
    if (savedBox) savedBox.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.getAttribute) return;
      var list = advSavedList();
      var li = t.getAttribute('data-adv-load'); var di = t.getAttribute('data-adv-del');
      if (li !== null && list[li]) {
        var v = list[li].v || {};
        ADV_KEYS.forEach(function (k) { adv[k] = k === 'avoid' ? (v.avoid || []) : (v[k] || ''); });
        advWrite(); advSyncUi(); resetPaging(); apply();
      } else if (di !== null) {
        list.splice(Number(di), 1);
        try { localStorage.setItem(ADV_SAVE_KEY, JSON.stringify(list)); } catch (e) {}
        advRenderSaved();
      }
    });
    advRenderSaved();
  }
  advFromUrl();
  advSyncUi();

  /* ---------- 💾 내 조건(2026-12-25) — 켜 둔 조건은 이 브라우저(localStorage)에 남아 다음 방문에도 걸러 준다 ---------- */
  var PREF_KEY = 'hanpun_prefs';
  var prefs = {};
  try { (JSON.parse(localStorage.getItem(PREF_KEY) || '[]') || []).forEach(function (k) { prefs[k] = true; }); } catch (e) {}
  var prefBtns = Array.prototype.slice.call(document.querySelectorAll('[data-pref]'));
  function prefOn() { var n = 0; for (var k in prefs) if (prefs[k]) n += 1; return n; }
  function prefMatch(card) {
    if (prefs.noinsta && card.getAttribute('data-ch') === 'insta') return false;
    if (prefs.notag && hasTok(card, 'data-needs', 'tag')) return false;
    if (prefs.light && (hasTok(card, 'data-needs', 'auth') || hasTok(card, 'data-needs', 'signup') || hasTok(card, 'data-needs', 'app'))) return false;
    if (prefs.cash && !(hasTok(card, 'data-pcat', 'cash') || hasTok(card, 'data-pcat', 'voucher'))) return false;
    if (prefs.quick && card.getAttribute('data-easy') !== '1') return false;
    return true;
  }
  function prefSync() {
    prefBtns.forEach(function (b) { b.setAttribute('aria-pressed', prefs[b.getAttribute('data-pref')] ? 'true' : 'false'); });
    var note = document.getElementById('mp-note');
    if (note) { var n = prefOn(); note.hidden = !n; note.textContent = n ? n + '개 저장됨' : ''; }
  }
  prefBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      var k = b.getAttribute('data-pref');
      prefs[k] = !prefs[k];
      if (!prefs[k]) delete prefs[k];
      try { localStorage.setItem(PREF_KEY, JSON.stringify(Object.keys(prefs))); } catch (e) {}
      prefSync(); resetPaging(); apply();
    });
  });
  prefSync();

  function matches(card, filter, term, advSkip) {
    if (onlyUndone && isDone(card)) return false;
    if (!showHidden && isHiddenCard(card)) return false;
    if (!advMatch(card, advSkip)) return false;
    if (advSkip !== 'pref' && !prefMatch(card)) return false;
    // 빠른 필터: 정원 300명+ / 선착순·100%
    if (quickWide && (Number(card.getAttribute('data-winners')) || 0) < 300) return false;
    if (quickGuaranteed && card.getAttribute('data-guaranteed') !== '1') return false;
    // 안심·간편 참여: 새 가입·본인인증·앱 설치·결제 없이 참여하는 이벤트
    if (quickNoSignup && card.getAttribute('data-nosignup') !== '1') return false;
    if (quickEasy && card.getAttribute('data-easy') !== '1') return false;
    // 발표 확인됨(2026-12-07): 방문자가 발표 확인을 남긴 마감 이벤트만 — 탭과 상관없이 보여 준다.
    if (quickAnnounced) {
      if ((Number(card.getAttribute('data-ann-count')) || 0) < 1) return false;
      if (calMode) return calMatch(card);
      return true;
    }
    var text = card.getAttribute('data-text') || '';
    if (term && text.indexOf(term) === -1) return false;
    // 🗺️ 지역 고르기(2026-12-10): 그 시·도 이벤트만. 마감 탭·달력에도 똑같이 적용된다.
    if (regionSel && regionSel.value && card.getAttribute('data-region') !== regionSel.value) return false;
    // 마감된 이벤트는 '마감·발표확인' 탭을 골렀을 때만 보인다
    // ('전체'·'마감 임박'·'설문·퀴즈' 등 다른 탭에는 절대 섞이지 않는다).
    var closed = isClosedCard(card);
    // 달력 보기: 그 달(또는 고른 날짜)의 마감·발표 이벤트를 탭과 상관없이 보여 준다.
    if (calMode) return calMatch(card);
    if (filter === 'closed') return closed;
    if (closed) return false;
    if (filter === 'all') return true;
    if (filter === 'urgent') return daysOf(card) <= 3;
    if (filter === 'survey') {
      var k = card.getAttribute('data-kind');
      return k === 'survey' || k === 'quiz' || k === 'vote';
    }
    if (filter === 'sns') {
      var k2 = card.getAttribute('data-kind');
      return k2 === 'sns' || k2 === 'comment';
    }
    if (filter === 'quick' || filter === 'public' || filter === 'finance') {
      return (' ' + (card.getAttribute('data-group') || '') + ' ').indexOf(' ' + filter + ' ') !== -1;
    }
    if (filter === 'prize') {
      var prize = card.querySelector('.prize');
      return !!prize && prize.textContent.trim() !== '링크에서 확인';
    }
    return true;
  }

  // 현재 화면(DOM) 순서의 카드. 정렬은 DOM을 재배열하므로 페이지 한도도 이 순서를 따른다.
  function gridCards() {
    if (!grid) return cards.slice();
    var list = [];
    for (var i = 0; i < grid.children.length; i += 1) {
      var child = grid.children[i];
      if (child && child.classList && child.classList.contains('card')) list.push(child);
    }
    return list;
  }

  function syncMore(matched, shown) {
    if (!moreBtn) return;
    var remain = matched - shown;
    var next = remain > PAGE_SIZE ? PAGE_SIZE : remain;
    if (remain <= 0) {
      if (moreWrap) moreWrap.classList.add('is-hidden');
      moreBtn.setAttribute('hidden', 'hidden');
      return;
    }
    if (moreWrap) moreWrap.classList.remove('is-hidden');
    moreBtn.removeAttribute('hidden');
    moreBtn.textContent = '더 보기 (' + shown + ' / 전체 ' + matched + '건 · +' + next + '건)';
    moreBtn.setAttribute('aria-label', '이벤트 ' + next + '건 더 보기 (현재 ' + shown + '건 / 전체 ' + matched + '건)');
  }

  function resetPaging() {
    if (pageLimit !== PAGE_SIZE) pageLimit = PAGE_SIZE;
  }

  function apply() {
    var term = (input.value || '').trim().toLowerCase();
    var ordered = gridCards();
    var matched = 0;
    var rank = {};
    ordered.forEach(function (card) {
      if (!matches(card, activeFilter, term)) return;
      rank[cardId(card)] = matched;
      matched += 1;
    });
    var shown = calMode ? matched : (matched < pageLimit ? matched : pageLimit);
    ordered.forEach(function (card) {
      var idx = rank[cardId(card)];
      card.classList.toggle('is-hidden', !(typeof idx === 'number' && idx < shown));
    });
    if (resultCount) resultCount.textContent = String(shown);
    if (resultTotal) resultTotal.textContent = String(matched);
    if (empty) {
      empty.classList.toggle('show', matched === 0);
      if (matched === 0) {
        empty.textContent = onlyUndone
          ? '미참여 이벤트를 모두 확인했습니다. ‘미참여만 보기’를 끄면 완료한 이벤트도 볼 수 있어요.'
          : ((advActive() || prefOn()) ? (advZeroHint(activeFilter, term) || '고른 조건에 맞는 이벤트가 없어요. 조건을 하나 빼 보세요.') : emptyDefault);
      }
    }
    syncMore(matched, shown);
    syncResetBtn();
    // '마감·발표확인' 탭을 골렀을 때만 상단에 안내 한 줄을 보여 준다.
    if (closedNote) closedNote.hidden = activeFilter !== 'closed' || calMode;
    // 새로 보이게 된 카드의 확인 숫자를 모아서 한 번에 조회한다.
    queueVisibleHeat();
    var ad = grid ? grid.querySelector('.adslot.infeed') : null;
    if (ad) ad.classList.toggle('is-hidden', matched === 0);
    placeInfeed();
  }

  // 마감이 급한 목록을 볼 때는 추천 묶음보다 남은 날짜가 먼저다(2026-12-25 22:15 제안).
  function pickUrgent() {
    return activeFilter === 'urgent' || (typeof adv === 'object' && adv && (adv.due === '0' || adv.due === '3'));
  }
  function sortCards() {
    var mode = sort.value;
    var sorted = cards.slice().sort(function (a, b) {
      // 유료 노출(광고) 카드는 달력 보기가 아니면 늘 맨 위(2026-12-15)
      if (!calMode) {
        var sa = a.hasAttribute('data-sponsored'), sb = b.hasAttribute('data-sponsored');
        if (sa !== sb) return sa ? -1 : 1;
      }
      // 달력 보기에서는 날짜 순서(그달·그날의 마감·발표 순)로 세운다.
      if (calMode) {
        var ca = calSortDate(a);
        var cb = calSortDate(b);
        if (ca !== cb) return ca < cb ? -1 : 1;
        return (b.getAttribute('data-published') || '').localeCompare(a.getAttribute('data-published') || '');
      }
      // '내 발표일' 모드에서는 정렬 셀렉트와 상관없이 발표일 가까운 순으로 세운다.
      // 마감된 이벤트는 진행 중 카드 뒤로 모으고, 마감일이 최근인 것부터 세운다.
      var ac = isClosedCard(a);
      var bc = isClosedCard(b);
      if (ac !== bc) return ac ? 1 : -1;
      if (ac) {
        var cd = closedDays(a) - closedDays(b);
        if (cd !== 0) return cd;
        return (b.getAttribute('data-published') || '').localeCompare(a.getAttribute('data-published') || '');
      }
      if (mode === 'pick' && !pickUrgent()) {
        // 추천순: 당첨 50명+·설문·퀴즈·투표(0) → 보통(1) → 당첨 9명 이하 인스타(2), 묶음 안은 마감 임박순
        // (마감 임박 탭·'오늘 마감'·'3일 안' 필터를 켜면 묶음 없이 마감 임박순 — pickUrgent)
        var ta = Number(a.getAttribute('data-tier') || 1), tb = Number(b.getAttribute('data-tier') || 1);
        if (ta !== tb) return ta - tb;
      }
      if (mode === 'hot') {
        var h = heatOf(b) - heatOf(a);
        if (h !== 0) return h;
        var p = (b.getAttribute('data-published') || '').localeCompare(a.getAttribute('data-published') || '');
        if (p !== 0) return p;
        return daysOf(a) - daysOf(b);
      }
      if (mode === 'new') {
        return (b.getAttribute('data-published') || '').localeCompare(a.getAttribute('data-published') || '');
      }
      if (mode === 'winners') {
        var wd = (Number(b.getAttribute('data-winners')) || 0) - (Number(a.getAttribute('data-winners')) || 0);
        if (wd !== 0) return wd;
        return daysOf(a) - daysOf(b);
      }
      if (mode === 'ann') {
        var aa = a.getAttribute('data-ann') || '9999', ab = b.getAttribute('data-ann') || '9999';
        if (aa !== ab) return aa < ab ? -1 : 1;
        return daysOf(a) - daysOf(b);
      }
      if (mode === 'odds') {
        // 당첨 확률 높은 순 = 경쟁률 낮은 순. 경쟁률을 모르는 카드는 맨 뒤,
        // 같으면 마감 임박순 → 최신 등록순이다.
        var oa = oddsOf(a);
        var ob = oddsOf(b);
        if (oa !== ob) {
          if (oa === null) return 1;
          if (ob === null) return -1;
          return oa - ob;
        }
        var od = daysOf(a) - daysOf(b);
        if (od !== 0) return od;
        return (b.getAttribute('data-published') || '').localeCompare(a.getAttribute('data-published') || '');
      }
      var d = daysOf(a) - daysOf(b);
      if (d !== 0) return d;
      return (b.getAttribute('data-published') || '').localeCompare(a.getAttribute('data-published') || '');
    });
    sorted.forEach(function (card) { grid.appendChild(card); });
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      if (calMode) calSetMode(false);   // 탭을 고르면 목록 보기로 돌아간다
      activeFilter = tab.getAttribute('data-filter') || 'all';
      tabs.forEach(function (t) { t.setAttribute('aria-selected', String(t === tab)); });
      if (sort && sort.value === 'pick') sortCards();
      resetPaging();
      apply();
    });
  });

  if (onlyUndoneBtn) {
    onlyUndoneBtn.addEventListener('click', function () {
      onlyUndone = !onlyUndone;
      onlyUndoneBtn.setAttribute('aria-pressed', onlyUndone ? 'true' : 'false');
      try { localStorage.setItem('hanpun_only_undone', onlyUndone ? '1' : '0'); } catch (e) {}
      resetPaging();
      apply();
    });
  }

  if (hiddenToggle) {
    hiddenToggle.addEventListener('click', function () {
      showHidden = !showHidden;
      syncHidden();
      resetPaging();
      apply();
    });
  }

  if (moreBtn) {
    moreBtn.addEventListener('click', function () {
      pageLimit += PAGE_SIZE;
      apply();
    });
    // 스크롤 자동 불러오기(2026-12-10): '더 보기'가 화면 가까이 오면 다음 30건을 알아서 붙인다.
    // 버튼은 남겨 둔다(관찰 기능이 없는 브라우저·키보드 사용자용).
    if ('IntersectionObserver' in window && moreWrap) {
      var autoBusy = false;
      var autoMore = function () {
        if (autoBusy || moreBtn.hidden || moreBtn.hasAttribute('hidden')) return;
        if (moreWrap.getBoundingClientRect().top > window.innerHeight + 600) return;
        autoBusy = true;
        pageLimit += PAGE_SIZE;
        apply();
        // 붙인 뒤에도 아직 화면 가까이면(관찰 상태가 바뀌지 않아 다시 안 불린다) 한 번 더 확인한다.
        setTimeout(function () { autoBusy = false; autoMore(); }, 300);
      };
      new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) autoMore();
      }, { rootMargin: '0px 0px 600px 0px' }).observe(moreWrap);
    }
  }

  input.addEventListener('input', function () {
    resetPaging();
    syncPrizeChips();
    apply();
    showPeek();
  });

  /* 🔎 검색 미리보기(2026-12-15) — 글자를 넣으면 검색창 바로 아래에 맞는 이벤트 5건을 띄운다.
     누르면 그 카드로 스크롤(목록에 안 보이면 상세페이지로), 엔터는 첫 결과로 스크롤하고 키보드를 닫는다. */
  var peek = document.createElement('div');
  peek.className = 'q-peek';
  peek.hidden = true;
  if (input.parentNode) input.parentNode.appendChild(peek);
  function peekEsc(t) { return String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function peekMatches(term) {
    var out = [];
    gridCards().forEach(function (card) {
      if (!matches(card, activeFilter, term)) return;
      out.push(card);
    });
    if (!out.length && activeFilter !== 'all') {
      // 지금 고른 탭에 없으면 전체(진행 중)에서 찾는다
      gridCards().forEach(function (card) { if (matches(card, 'all', term)) out.push(card); });
    }
    return out;
  }
  function cardTitle(card) {
    var h = card.querySelector('.card-title');
    return h ? (h.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }
  function hidePeek() { peek.hidden = true; }
  function showPeek() {
    var term = (input.value || '').trim().toLowerCase();
    if (term.length < 1) { hidePeek(); return; }
    var found = peekMatches(term);
    var html = '';
    if (!found.length) {
      html = '<p class="q-peek-none">‘' + peekEsc(input.value.trim()) + '’ 이벤트가 없어요</p>';
    } else {
      html = '<ul>';
      found.slice(0, 5).forEach(function (card) {
        var prize = card.querySelector('.prize');
        var dl = card.querySelector('.deadline');
        html += '<li><button type="button" class="q-peek-item" data-id="' + peekEsc(cardId(card)) + '">'
          + '<b>' + peekEsc(cardTitle(card)) + '</b>'
          + '<span>' + peekEsc(prize ? prize.textContent.trim() : '') + (dl ? ' · ' + peekEsc(dl.textContent.trim()) : '') + '</span>'
          + '</button></li>';
      });
      html += '</ul><button type="button" class="q-peek-all">검색 결과 ' + found.length + '건 모두 보기</button>';
    }
    peek.innerHTML = html;
    peek.hidden = false;
  }
  function headerGap() {
    var h = document.querySelector('.site-header');
    return (h ? h.getBoundingClientRect().height : 0) + 12;
  }
  function scrollToCard(card) {
    if (!card) return;
    var y = card.getBoundingClientRect().top + (window.pageYOffset || 0) - headerGap();
    try { window.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, y); }
    card.classList.add('peek-flash');
    setTimeout(function () { card.classList.remove('peek-flash'); }, 1600);
  }
  function closeSearchUi() {
    hidePeek();
    try { input.blur(); } catch (e) {}
  }
  function goResults() {
    closeSearchUi();
    var first = null;
    gridCards().some(function (c) {
      if (!c.classList.contains('is-hidden')) { first = c; return true; }
      return false;
    });
    scrollToCard(first || empty || grid);
  }
  peek.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
  peek.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('.q-peek-item, .q-peek-all') : null;
    if (!t) return;
    if (t.classList.contains('q-peek-all')) { goResults(); return; }
    var id = t.getAttribute('data-id');
    var card = null;
    cards.some(function (c) { if (cardId(c) === id) { card = c; return true; } return false; });
    if (!card) return;
    if (card.classList.contains('is-hidden') || card.offsetParent === null) {
      var href = card.getAttribute('data-detail');
      if (href) { location.href = href; return; }
    }
    closeSearchUi();
    scrollToCard(card);
  });
  input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') {
      if (ev.preventDefault) ev.preventDefault();
      if ((input.value || '').trim()) goResults();
    } else if (ev.key === 'Escape') hidePeek();
  });
  input.addEventListener('focus', function () { if ((input.value || '').trim()) showPeek(); });
  input.addEventListener('blur', function () { setTimeout(hidePeek, 150); });
  sort.addEventListener('change', function () { sortCards(); resetPaging(); apply(); });
  // 2026-12-19 유저 지적('최신순이 계속 그대로'): 휴대폰 브라우저가 새로고침·뒤로 가기 때 정렬 칸 값만
  // 되살리고 카드는 기본(마감순) 그대로 두어, '최신 등록순'이라 적힌 채 마감순 목록이 보였다.
  // 첫 화면과 되돌아온 화면(pageshow) 모두 칸 값대로 다시 정렬한다.
  function syncSortFromSelect() { if (sort && sort.value !== 'pick') { sortCards(); resetPaging(); apply(); } }
  syncSortFromSelect();
  window.addEventListener('pageshow', function (e) { if (e && e.persisted) syncSortFromSelect(); });
  if (regionSel) regionSel.addEventListener('change', function () {
    try { localStorage.setItem('hanpun_region', regionSel.value); } catch (e) {}
    resetPaging(); apply();
  });
  // 지난번에 고른 지역을 기억한다(내 동네만 보는 사람이 매번 다시 고르지 않게).
  try {
    var savedRegion = localStorage.getItem('hanpun_region') || '';
    if (regionSel && savedRegion && regionSel.querySelector('option[value="' + savedRegion + '"]')) regionSel.value = savedRegion;
  } catch (e) {}

  /* ---------- 필터 초기화 — 조건이 하나라도 기본값과 다를 때만 보인다 ---------- */
  var resetBtn = document.getElementById('filter-reset');

  function filtersDirty() {
    var q = (input && input.value ? input.value : '').trim();
    if (q) return true;
    if (activeFilter !== 'all' || onlyUndone) return true;
    if (quickWide || quickGuaranteed || quickNoSignup || quickEasy || quickAnnounced) return true;
    if (calMode || calDate) return true;
    if (sort && sort.value !== 'pick') return true;
    if (regionSel && regionSel.value) return true;
    if (advActive()) return true;
    if (prefOn()) return true;
    return false;
  }

  function syncResetBtn() {
    if (!resetBtn) return;
    var on = filtersDirty();
    resetBtn.hidden = !on;
    if (on) resetBtn.removeAttribute('hidden');
    else resetBtn.setAttribute('hidden', 'hidden');
    resetBtn.setAttribute('aria-hidden', on ? 'false' : 'true');
  }

  function resetFilters() {
    if (calMode) calSetMode(false);
    if (input) input.value = '';
    activeFilter = 'all';
    tabs.forEach(function (t) {
      t.setAttribute('aria-selected', String(t.getAttribute('data-filter') === 'all'));
    });
    onlyUndone = false;
    if (onlyUndoneBtn) onlyUndoneBtn.setAttribute('aria-pressed', 'false');
    quickWide = false;
    quickGuaranteed = false;
    quickNoSignup = false;
    quickEasy = false;
    quickAnnounced = false;
    // 💾 내 조건도 함께 끈다(2026-12-25 22:15 제안)
    prefs = {};
    try { localStorage.removeItem(PREF_KEY); } catch (e) {}
    prefSync();
    if (fWide) fWide.setAttribute('aria-pressed', 'false');
    if (fGuaranteed) fGuaranteed.setAttribute('aria-pressed', 'false');
    if (fNoSignup) fNoSignup.setAttribute('aria-pressed', 'false');
    if (fEasy) fEasy.setAttribute('aria-pressed', 'false');
    if (fAnnounced) fAnnounced.setAttribute('aria-pressed', 'false');
    if (sort) { sort.value = 'pick'; sortCards(); }
    if (regionSel) { regionSel.value = ''; try { localStorage.removeItem('hanpun_region'); } catch (e) {} }
    advReset();
    syncPrizeChips();
    resetPaging();
    apply();
    if (input && input.focus) {
      try { input.focus(); } catch (e) {}
    }
  }

  if (resetBtn) resetBtn.addEventListener('click', resetFilters);

  // 인피드 광고: 데스크톱은 6번째 카드 뒤, 모바일은 4번째 카드 뒤 (광고 지면이 켜져 있을 때만)
  function placeInfeed() {
    var ad = grid ? grid.querySelector('.adslot.infeed') : null;
    if (!ad) return;
    var visible = Array.prototype.filter.call(grid.children, function (c) {
      return c.classList.contains('card') && !c.classList.contains('is-hidden');
    });
    var followIndex = window.innerWidth <= 720 ? 3 : 5;
    var anchor = visible[followIndex];
    if (!anchor) { grid.appendChild(ad); return; }
    if (anchor.nextSibling === ad) return;
    grid.insertBefore(ad, anchor.nextSibling);
  }
  window.addEventListener('resize', placeInfeed);

  /* ---------- N명 참여: 참여하기를 누른 수 (한푼줍줍 전용 카운터) ---------- */
  var heatSeen = {};       // 이미 조회를 요청한 키
  var heatWait = [];         // 잠시 모았다가 한 번에 조회할 카드
  var heatTimer = null;
  var heatStopped = false;

  function showHeat(card, value) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) return;
    // 인기순 정렬에 쓰도록 값은 배지 기준(5)보다 작아도 카드에 남겨 둔다.
    if (card.setAttribute) card.setAttribute('data-heat', String(n));
    if (n < HEAT_MIN) return;
    var el = card.querySelector('.heat');
    if (!el) return;
    var numEl = el.querySelector ? el.querySelector('.heat-n') : null;
    if (numEl) numEl.textContent = String(n);
    el.classList.add('is-on');
    if (el.removeAttribute) el.removeAttribute('hidden');
    el.setAttribute('aria-label', '참여하기를 누른 사람 ' + n + '명');
  }

  // 카운터는 GET만 쓴다(CORS preflight 없음). 응답은 {ok:true, counts:{키:값}} 또는 {ok:true, value:N}.
  function heatUrl(pairs) {
    return HEAT_API + '?' + pairs.join('&') + '&t=' + nowMs();
  }

  function heatRequest(url, keepalive) {
    if (!canFetch) return Promise.reject(new Error('unavailable'));
    var opts = {cache: 'no-store'};
    if (keepalive) opts.keepalive = true;
    var ctrl = null;
    var timer = null;
    if (typeof AbortController === 'function') {
      try {
        ctrl = new AbortController();
        opts.signal = ctrl.signal;
        timer = later(function () { try { ctrl.abort(); } catch (e) {} }, HEAT_TIMEOUT);
      } catch (e) {}
    }
    return fetch(url, opts).then(function (res) {
      if (timer && typeof clearTimeout === 'function') { try { clearTimeout(timer); } catch (e) {} }
      if (res.status === 429) { heatStopped = true; throw new Error('rate-limited'); }
      if (!res.ok) throw new Error('http ' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || data.ok !== true) throw new Error('bad payload');
      return data;
    });
  }

  // 키 한 묶음을 한 번의 요청으로 조회해 각 카드의 배지에 반영한다.
  function requestHeat(keys, batch) {
    var url = heatUrl(['mode=get', 'keys=' + encodeURIComponent(keys.join(','))]);
    heatRequest(url).then(function (data) {
      var counts = data.counts || {};
      for (var i = 0; i < batch.length; i += 1) {
        var key = batch[i].getAttribute('data-heat-key');
        if (keys.indexOf(key) === -1) continue;
        if (typeof counts[key] === 'number') showHeat(batch[i], counts[key]);
      }
      // 인기순을 보고 있으면 새로 받은 숫자대로 다시 줄을 세운다(보이는 카드는 그대로).
      if (sort && sort.value === 'hot') sortCards();
      syncTop();
    }).catch(function () {});
  }

  // 모아 둔 카드를 30개씩 끊어 요청한다.
  function flushHeat() {
    heatTimer = null;
    var batch = heatWait;
    heatWait = [];
    if (!batch.length || heatStopped) return;
    var keys = [];
    for (var i = 0; i < batch.length; i += 1) {
      var key = batch[i].getAttribute('data-heat-key');
      if (key && keys.indexOf(key) === -1) keys.push(key);
    }
    while (keys.length) requestHeat(keys.splice(0, HEAT_BATCH), batch);
  }

  function queueHeat(card) {
    if (!canFetch || heatStopped) return;
    var key = card.getAttribute('data-heat-key');
    if (!key || heatSeen[key]) return;
    heatSeen[key] = true;
    heatWait.push(card);
    if (heatTimer !== null) return;
    heatTimer = 1;
    var fire = function () { flushHeat(); };
    if (hasTimer) setTimeout(fire, 120); else fire();
  }

  // 화면에 보이는(숨김 아닌) 카드를 조회 대상으로 모은다. 필터·더 보기 뒤에 apply()가 부른다.
  function queueVisibleHeat() {
    if (!canFetch || heatStopped) return;
    var ordered = gridCards();
    for (var i = 0; i < ordered.length; i += 1) {
      if (!ordered[i].classList.contains('is-hidden')) queueHeat(ordered[i]);
    }
  }

  // 카운터는 세션당 한 번만 올린다(같은 사람이 여러 번 눌러도 숫자가 부풀지 않게).
  function countHit(card) {
    if (!canFetch || heatStopped) return;
    var id = cardId(card);
    var key = card.getAttribute('data-heat-key');
    if (!id || !key || sentMap[id]) return;
    sentMap[id] = true;
    saveMap('sessionStorage', HIT_KEY, sentMap);
    heatRequest(heatUrl(['mode=hit', 'key=' + encodeURIComponent(key)]), true).then(function (data) {
      if (typeof data.value === 'number') showHeat(card, data.value);
    }).catch(function () {});
  }

  /* ---------- 🎯 경쟁률 낮은 꿀통 TOP (2026-12-07) ----------
     항목을 누르면 목록의 그 카드로 데려가고, '전체 보기'는 확률순 정렬로 바꾼다. */
  (function bindOddsTop() {
    Array.prototype.slice.call(document.querySelectorAll('.odds-card')).forEach(function (el) {
      el.addEventListener('click', function (ev) {
        var id = el.getAttribute('data-id') || '';
        if (!id) return;
        if (focusCard(id) && ev && ev.preventDefault) ev.preventDefault();
      });
    });
    var allBtn = document.getElementById('odds-all');
    if (!allBtn) return;
    allBtn.addEventListener('click', function () {
      if (sort) { sort.value = 'odds'; sortCards(); resetPaging(); apply(); }
      var bar = document.querySelector('.toolbar');
      if (bar && bar.scrollIntoView) {
        try { bar.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
      }
    });
  })();

  /* ---------- 카드별 1초 공유 (문구 복사) ---------- */
  function legacyCopy(text) {
    try {
      if (typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) return false;
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      if (area.setSelectionRange) { try { area.setSelectionRange(0, text.length); } catch (e) {} }
      var ok = document.execCommand ? document.execCommand('copy') : false;
      document.body.removeChild(area);
      return !!ok;
    } catch (e) { return false; }
  }

  // 버튼 글자를 '복사됨!'으로 바꿔 잠깐 보여 주고 되돌린다.
  function shareToast(btn, ok) {
    if (btn) {
      btn.textContent = ok ? '복사됨!' : '복사 실패';
      if (btn.classList) {
        btn.classList.toggle('is-copied', ok);
        btn.classList.toggle('is-failed', !ok);
      }
    }
    later(function () {
      if (!btn) return;
      btn.textContent = '공유';
      if (btn.classList) { btn.classList.remove('is-copied'); btn.classList.remove('is-failed'); }
    }, 1600);
  }

  function shareCard(btn) {
    var text = (btn && btn.getAttribute) ? (btn.getAttribute('data-share') || '') : '';
    if (!text) return;
    // 1) 모바일 네이티브 공유 시트(Web Share API) — 아이폰·안드로이드 기본 공유창이 아래에서 올라온다.
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        var res = navigator.share({ title: '한푼줍줍 오늘의 이벤트', text: text, url: 'https://hanpun.xyz/' });
        if (res && typeof res.then === 'function') {
          res.then(function () {}, function (err) {
            // 사용자가 공유 시트를 그냥 닫은 경우(AbortError)에는 복사 토스트를 띄우지 않는다.
            if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) return;
            copyShare(btn, text);
          });
        }
        return;
      } catch (e) { /* 공유 API 사용 불가 → 복사로 대체 */ }
    }
    copyShare(btn, text);
  }

  // 2) PC·공유 API 미지원: 클립보드 복사 → '복사됨!' 피드백
  function copyShare(btn, text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        navigator.clipboard.writeText(text).then(function () {
          shareToast(btn, true);
        }, function () {
          shareToast(btn, legacyCopy(text));
        });
        return;
      } catch (e) {}
    }
    if (legacyCopy(text)) { shareToast(btn, true); return; }
    shareToast(btn, false);
  }

  /* ---------- 지금 인기 TOP 3 (빌드 때 넣은 순위 + 화면에서 한 번 갱신) ---------- */
  var TOP_LIMIT = 3;
  var TOP_MIN = 1;
  var TOP_ITEMS = window.__hp_TOP_ITEMS;   // 빌드가 넣은 후보(최대 10): {key, id, title, count}
  var topBox = document.getElementById('hot-top3');
  var topList = document.getElementById('hot-list');
  var cardByKey = {};
  cards.forEach(function (card) {
    var k = card.getAttribute('data-heat-key');
    if (k) cardByKey[k] = card;
  });

  function reportButton(card) {
    return card && card.querySelector ? card.querySelector('.report') : null;
  }

  // 인기 순위 제목 — 목록 카드가 있으면 카드에 보이는 제목을 그대로 쓴다(같은 이벤트로 보이게).
  function topTitle(item, card) {
    if (card) {
      var h = card.querySelector ? card.querySelector('.card-title') : null;
      var t = h ? (h.textContent || '').trim() : '';
      if (t) return t;
    }
    if (item.title) return item.title;
    var rep = reportButton(card);
    return rep ? (rep.getAttribute('data-report-title') || '') : '';
  }

  // TOP 3에서 누르면 필터를 풀고 그 카드를 화면 가운데로 데려간다.
  function focusCard(id) {
    var target = null;
    for (var i = 0; i < cards.length; i += 1) {
      if (cardId(cards[i]) === id) { target = cards[i]; break; }
    }
    if (!target) return false;
    onlyUndone = false;
    if (onlyUndoneBtn) onlyUndoneBtn.setAttribute('aria-pressed', 'false');
    quickWide = false;
    quickGuaranteed = false;
    if (fWide) fWide.setAttribute('aria-pressed', 'false');
    if (fGuaranteed) fGuaranteed.setAttribute('aria-pressed', 'false');
    activeFilter = 'all';
    tabs.forEach(function (t) {
      t.setAttribute('aria-selected', String(t.getAttribute('data-filter') === 'all'));
    });
    if (input) input.value = '';
    syncPrizeChips();
    if (sort) { sort.value = 'pick'; sortCards(); }
    pageLimit = 100000;
    apply();
    if (target.scrollIntoView) {
      try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    }
    if (target.classList) target.classList.add('is-focus');
    later(function () { if (target.classList) target.classList.remove('is-focus'); }, 2600);
    return true;
  }

  function renderTop(items) {
    if (!topBox || !topList) return;
    var shown = 0;
    topList.innerHTML = '';
    for (var i = 0; i < items.length && shown < TOP_LIMIT; i += 1) {
      var item = items[i];
      var n = Number(item.count) || 0;
      if (n < TOP_MIN) continue;
      var card = cardByKey[item.key];
      var cid = card ? cardId(card) : (item.id || '');
      shown += 1;

      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.setAttribute('type', 'button');
      btn.className = 'hot-item';
      btn.setAttribute('data-id', cid);
      btn.setAttribute('aria-label', shown + '위 ' + (item.title || '') + ' 카드로 이동');

      var rank = document.createElement('span');
      rank.className = 'hot-rank' + (shown === 2 ? ' r2' : (shown === 3 ? ' r3' : ''));
      rank.setAttribute('aria-hidden', 'true');
      rank.textContent = shown + '위';

      var text = document.createElement('span');
      text.className = 'hot-text';
      var nm = document.createElement('span');
      nm.className = 'hot-name';
      nm.textContent = topTitle(item, card);
      var meta = document.createElement('span');
      meta.className = 'hot-meta';
      meta.textContent = '참여하기를 누른 사람';
      text.appendChild(nm);
      text.appendChild(meta);

      var cnt = document.createElement('span');
      cnt.className = 'hot-count';
      cnt.textContent = n + '회';

      btn.appendChild(rank);
      btn.appendChild(text);
      btn.appendChild(cnt);
      // `var cid`는 함수 스코프라 그대로 두면 세 버튼이 마지막 카드 id를 함께 쓰게 된다
      // (모든 순위가 3위 카드로 이동하던 버그). 순번마다 값을 따로 붙잡아 둔다.
      (function (targetId) {
        btn.addEventListener('click', function () { focusCard(targetId); });
      })(cid);
      li.appendChild(btn);
      topList.appendChild(li);
    }
    topBox.hidden = shown === 0;
  }

  // 받아 둔 클릭 수(카드의 data-heat)로 순위를 다시 메긴다. 아직 모르면 빌드 값 그대로.
  function syncTop() {
    if (!TOP_ITEMS.length) return;
    var items = [];
    for (var i = 0; i < TOP_ITEMS.length; i += 1) {
      var it = TOP_ITEMS[i];
      var card = cardByKey[it.key];
      var raw = card ? card.getAttribute('data-heat') : null;
      var n = (raw === null || raw === '') ? (Number(it.count) || 0) : Number(raw);
      if (!isFinite(n) || n < 1) continue;
      items.push({ key: it.key, id: it.id, title: it.title, count: n });
    }
    items.sort(function (a, b) { return b.count - a.count; });
    renderTop(items);
  }

  // 빌드가 넣은 순위를 바로 보여 주고, 잠시 뒤(첫 묶음 조회 다음에) 아직 모르는 후보만 한 묶음으로 갱신한다.
  function loadTop() {
    if (!topBox || !topList || !TOP_ITEMS.length) return;
    syncTop();
    if (!canFetch || heatStopped) return;
    later(function () { refreshTopHeat(); }, 700);
  }

  function refreshTopHeat() {
    if (!canFetch || heatStopped) return;
    var keys = [];
    var batch = [];
    for (var i = 0; i < TOP_ITEMS.length; i += 1) {
      var k = TOP_ITEMS[i].key;
      var card = cardByKey[k];
      if (!card || heatSeen[k] || keys.indexOf(k) !== -1) continue;
      heatSeen[k] = true;   // 같은 카운터를 두 번 조회하지 않도록 표시
      keys.push(k);
      batch.push(card);
    }
    if (!keys.length) return;
    requestHeat(keys, batch);
  }

  /* ---------- 인기 경품 칩 · 빠른 필터 ---------- */
  var prizeChips = Array.prototype.slice.call(document.querySelectorAll('.pchip'));
  var quickWide = false;
  var quickGuaranteed = false;
  var quickNoSignup = false;
  var quickEasy = false;
  // 발표 확인됨(2026-12-07) — 마감 이벤트 중 방문자가 '발표 확인'을 남긴 것만.
  var quickAnnounced = false;
  var fWide = document.getElementById('f-wide');
  var fGuaranteed = document.getElementById('f-guaranteed');
  var fNoSignup = document.getElementById('f-nosignup');
  var fEasy = document.getElementById('f-easy');
  var fAnnounced = document.getElementById('f-announced');

  function syncPrizeChips() {
    var q = (input && input.value ? input.value : '').trim();
    prizeChips.forEach(function (chip) {
      var on = !!q && q === (chip.getAttribute('data-keyword') || '');
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (chip.classList) chip.classList.toggle('is-on', on);
    });
  }

  prizeChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      var kw = chip.getAttribute('data-keyword') || '';
      if (!kw || !input) return;
      input.value = ((input.value || '').trim() === kw) ? '' : kw;
      syncPrizeChips();
      resetPaging();
      apply();
    });
  });

  if (fWide) {
    fWide.addEventListener('click', function () {
      quickWide = !quickWide;
      fWide.setAttribute('aria-pressed', quickWide ? 'true' : 'false');
      resetPaging();
      apply();
    });
  }
  if (fGuaranteed) {
    fGuaranteed.addEventListener('click', function () {
      quickGuaranteed = !quickGuaranteed;
      fGuaranteed.setAttribute('aria-pressed', quickGuaranteed ? 'true' : 'false');
      resetPaging();
      apply();
    });
  }
  if (fNoSignup) {
    fNoSignup.addEventListener('click', function () {
      quickNoSignup = !quickNoSignup;
      fNoSignup.setAttribute('aria-pressed', quickNoSignup ? 'true' : 'false');
      resetPaging();
      apply();
    });
  }
  if (fEasy) {
    fEasy.addEventListener('click', function () {
      quickEasy = !quickEasy;
      fEasy.setAttribute('aria-pressed', quickEasy ? 'true' : 'false');
      resetPaging();
      apply();
    });
  }
  if (fAnnounced) {
    fAnnounced.addEventListener('click', function () {
      quickAnnounced = !quickAnnounced;
      fAnnounced.setAttribute('aria-pressed', quickAnnounced ? 'true' : 'false');
      if (calMode) calSetMode(false);
      resetPaging();
      apply();
    });
  }

  /* ---------- 마감·발표 달력 뷰 (2026-12-07) ---------- */
  var CAL_TODAY = "2027-01-03";
  var calMode = false;
  var calMonth = CAL_TODAY.slice(0, 7);
  var calDate = '';
  var calDays = {};
  var calOpenOnly = false;   // '참여 가능만' — 마감된 카드는 달력 숫자·목록에서 뺀다(2027-01-01 제안)
  var calOpenBtn = document.getElementById('cal-open');
  var calKind = 'ann';   // 달력에 보이는 날짜 종류 — 'ann'(발표일) | 'end'(마감일). 둘을 섞어 쓰면 헷갈린다(2026-12-15)
  var calKindBtns = Array.prototype.slice.call(document.querySelectorAll('.cal-kind-btn'));
  var calHelp = document.getElementById('cal-help');
  var calRoot = document.getElementById('cal-panel');
  var calGrid = document.getElementById('cal-grid');
  var calTitle = document.getElementById('cal-title');
  var calSummary = document.getElementById('cal-summary');
  var calClear = document.getElementById('cal-clear');
  var vmBtns = Array.prototype.slice.call(document.querySelectorAll('.vm-btn'));

  function calTwo(n) { return (n < 10 ? '0' : '') + n; }
  function calDaysIn(y, m) {
    if (m === 2) return ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 29 : 28;
    return (m === 4 || m === 6 || m === 9 || m === 11) ? 30 : 31;
  }
  // 그레고리력 요일(0=일요일) — Date 객체 없이 계산한다.
  function calWeekday(y, m, d) {
    var t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    var yy = m < 3 ? y - 1 : y;
    return (yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) + t[m - 1] + d) % 7;
  }
  function calShift(ym, delta) {
    var y = parseInt(ym.slice(0, 4), 10);
    var m = parseInt(ym.slice(5, 7), 10) + delta;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    return y + '-' + calTwo(m);
  }

  // 카드의 data-end(마감일)·data-ann(발표일)로 날짜별 건수를 센다.
  function calBucket(date) {
    var b = calDays[date];
    if (!b) { b = { end: 0, ann: 0, endOpen: 0, annOpen: 0 }; calDays[date] = b; }
    return b;
  }
  function calBuild() {
    calDays = {};
    for (var i = 0; i < cards.length; i += 1) {
      var e = cards[i].getAttribute('data-end') || '';
      var a = cards[i].getAttribute('data-ann') || '';
      var open = cards[i].getAttribute('data-closed') !== '1';
      if (e) { calBucket(e).end += 1; if (open) calBucket(e).endOpen += 1; }
      if (a) { calBucket(a).ann += 1; if (open) calBucket(a).annOpen += 1; }
    }
  }
  function calCount(date, kind) {
    var b = calDays[date];
    return b ? (b[kind] || 0) : 0;
  }
  function calOpenCount(date, kind) {
    var b = calDays[date];
    return b ? (b[kind + 'Open'] || 0) : 0;
  }

  function calRender() {
    if (!calGrid) return;
    var y = parseInt(calMonth.slice(0, 4), 10);
    var m = parseInt(calMonth.slice(5, 7), 10);
    if (calTitle) calTitle.textContent = y + '년 ' + m + '월';
    var total = calDaysIn(y, m);
    var lead = calWeekday(y, m, 1);
    var names = ['일', '월', '화', '수', '목', '금', '토'];
    var html = '';
    var i;
    for (i = 0; i < 7; i += 1) {
      html += '<span class="cal-wd' + (i === 0 ? ' is-sun' : (i === 6 ? ' is-sat' : '')) + '">' + names[i] + '</span>';
    }
    for (i = 0; i < lead; i += 1) {
      html += '<span class="cal-cell is-blank" aria-hidden="true"></span>';
    }
    var monthAll = 0;
    var monthOpen = 0;
    for (var d = 1; d <= total; d += 1) {
      var ds = calMonth + '-' + calTwo(d);
      var nAll = calCount(ds, calKind);
      var nOpen = calOpenCount(ds, calKind);
      monthAll += nAll;
      monthOpen += nOpen;
      var nk = calOpenOnly ? nOpen : nAll;
      var has = nk > 0;
      var on = ds === calDate;
      var cls = 'cal-cell' + (on ? ' is-on' : '') + (ds === CAL_TODAY ? ' is-today' : '') + (has ? ' has' : '');
      var label = m + '월 ' + d + '일' + (has ? (calKind === 'end' ? ' · 마감 ' : ' · 발표 ') + nk + '건' + (!calOpenOnly && nOpen < nAll ? '(참여 가능 ' + nOpen + ')' : '') : ' · 일정 없음');
      html += '<button class="' + cls + '" type="button" data-date="' + ds + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + label + '" title="' + label + '">'
        + '<span class="cal-d">' + d + '</span>'
        + '<span class="cal-c">'
        + (nk ? '<span class="' + (calKind === 'end' ? 'cal-e' : 'cal-a') + '">' + nk + '건</span>' : '')
        + (nk && !calOpenOnly && nOpen < nAll ? '<span class="cal-o">가능 ' + nOpen + '</span>' : '')
        + '</span></button>';
    }
    var used = (lead + total) % 7;
    for (i = used ? 7 - used : 0; i > 0; i -= 1) {
      html += '<span class="cal-cell is-blank" aria-hidden="true"></span>';
    }
    calGrid.innerHTML = html;
    var word = calKind === 'end' ? '마감' : '당첨자 발표';
    // 발표 숫자에는 이미 마감된 이벤트(결과 확인용)도 섞여 있어, 지금 응모할 수 있는 건수를 같이 적는다(2027-01-01 제안)
    var split = function (all, open) {
      if (calOpenOnly) return open + '건(참여 가능)';
      return all + '건' + (open < all ? ' · 참여 가능 ' + open + ' / 마감 ' + (all - open) : '');
    };
    var text = m + '월 ' + word + ' ' + split(monthAll, monthOpen);
    if (calDate) {
      var dm = parseInt(calDate.slice(5, 7), 10);
      var dd = parseInt(calDate.slice(8, 10), 10);
      var isToday = calDate === CAL_TODAY;
      text = (isToday ? '오늘(' + dm + '/' + dd + ') ' : dm + '월 ' + dd + '일 ') + word + ' ' + split(calCount(calDate, calKind), calOpenCount(calDate, calKind));
      if (calKind === 'ann' && !calOpenOnly && calOpenCount(calDate, calKind) < calCount(calDate, calKind)) text += ' — 마감된 건 결과 확인용이에요';
    }
    if (calHelp) {
      calHelp.textContent = calKind === 'end'
        ? '날짜마다 그날 응모가 끝나는 이벤트 수예요. 날짜를 누르면 그 이벤트만 아래에 모여요.'
        : '날짜마다 그날 당첨자를 발표하는 이벤트 수예요(원문에 발표일이 적힌 것만). 날짜를 누르면 그 이벤트만 아래에 모여요.';
    }
    if (calSummary) calSummary.textContent = text;
    if (calClear) {
      calClear.hidden = !calDate;
      if (calDate) calClear.removeAttribute('hidden');
      else calClear.setAttribute('hidden', 'hidden');
    }
  }

  // 달력에서 고른 날짜(없으면 그 달 전체)로 카드를 거른다. 발표일·마감일 어느 쪽이든 걸린다.
  function calMatch(card) {
    var e = card.getAttribute('data-end') || '';
    var a = card.getAttribute('data-ann') || '';
    var v = calKind === 'end' ? e : a;
    if (calOpenOnly && card.getAttribute('data-closed') === '1') return false;
    if (calDate) return v === calDate;
    if (!calMonth) return true;
    return !!v && v.slice(0, 7) === calMonth;
  }

  // 달력 모드에서는 날짜 순서로 세운다(같은 날은 최신 등록·마감 순).
  function calSortDate(card) {
    var e = card.getAttribute('data-end') || '';
    var a = card.getAttribute('data-ann') || '';
    return calKind === 'end' ? e : a;
  }

  function calSetMode(on) {
    calMode = !!on;
    if (calRoot) calRoot.hidden = !calMode;
    for (var i = 0; i < vmBtns.length; i += 1) {
      var want = vmBtns[i].getAttribute('data-view') === (calMode ? 'calendar' : 'list');
      vmBtns[i].setAttribute('aria-pressed', want ? 'true' : 'false');
      if (vmBtns[i].classList) vmBtns[i].classList.toggle('is-on', want);
    }
    if (calMode) {
      calBuild();
      if (!calMonth) calMonth = CAL_TODAY.slice(0, 7);
      calRender();
      if (activeFilter !== 'all') {
        activeFilter = 'all';
        tabs.forEach(function (t) {
          t.setAttribute('aria-selected', String(t.getAttribute('data-filter') === 'all'));
        });
      }
    } else {
      calDate = '';
    }
    resetPaging();
    apply();
  }

  calKindBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      calKind = btn.getAttribute('data-kind') === 'end' ? 'end' : 'ann';
      calKindBtns.forEach(function (b) {
        var on = b === btn;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (b.classList) b.classList.toggle('is-on', on);
      });
      calDate = '';
      calRender();
      if (typeof resetPaging === 'function') resetPaging();
      apply();
    });
  });
  vmBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      calSetMode(btn.getAttribute('data-view') === 'calendar');
    });
  });

  if (calGrid) {
    calGrid.addEventListener('click', function (ev) {
      var cell = (ev && ev.target && ev.target.closest) ? ev.target.closest('.cal-cell') : null;
      if (!cell) return;
      var ds = cell.getAttribute('data-date') || '';
      if (!ds) return;
      calDate = (calDate === ds) ? '' : ds;
      calRender();
      resetPaging();
      apply();
    });
  }

  var calPrev = document.getElementById('cal-prev');
  if (calPrev) calPrev.addEventListener('click', function () {
    calMonth = calShift(calMonth, -1);
    calDate = '';
    calRender();
    resetPaging();
    apply();
  });
  var calNext = document.getElementById('cal-next');
  if (calNext) calNext.addEventListener('click', function () {
    calMonth = calShift(calMonth, 1);
    calDate = '';
    calRender();
    resetPaging();
    apply();
  });
  var calTodayBtn = document.getElementById('cal-today');
  if (calTodayBtn) calTodayBtn.addEventListener('click', function () {
    calMonth = CAL_TODAY.slice(0, 7);
    calDate = '';
    calRender();
    resetPaging();
    apply();
  });
  if (calOpenBtn) calOpenBtn.addEventListener('click', function () {
    calOpenOnly = !calOpenOnly;
    calOpenBtn.setAttribute('aria-pressed', calOpenOnly ? 'true' : 'false');
    calRender();
    resetPaging();
    apply();
  });
  // 🧾 '오늘 발표 N' 알약: 달력을 열고 그 날짜(오늘)를 바로 골라 알약 숫자만큼만 보이게 한다(2027-01-01 제안)
  window.HanpunCalPick = function (date, kind) {
    if (!calMode) calSetMode(true);
    calKind = kind === 'end' ? 'end' : 'ann';
    calKindBtns.forEach(function (b) {
      var on = b.getAttribute('data-kind') === calKind;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (b.classList) b.classList.toggle('is-on', on);
    });
    calMonth = (date || CAL_TODAY).slice(0, 7);
    calDate = date || CAL_TODAY;
    calBuild();
    calRender();
    resetPaging();
    apply();
  };
  if (calClear) calClear.addEventListener('click', function () {
    calDate = '';
    calRender();
    resetPaging();
    apply();
  });


  /* ---------- 제보: 한 번 누르면 전송되는 바텀시트 ---------- */
  var reportModal = document.getElementById('report-modal');
  var reportTitleEl = document.getElementById('report-ev-title');
  var reportMetaEl = document.getElementById('report-ev-meta');
  var reportTarget = null;
  var reportBtn = null;

  function toast(message) {
    var el = document.getElementById('hp-toast');
    if (!el) return;
    el.textContent = message;
    if (el.classList) el.classList.add('is-show');
    el.__toastTimer = later(function () { if (el.classList) el.classList.remove('is-show'); }, 3400);
  }

  function openReport(card, btn) {
    if (!reportModal || !card) return;
    reportTarget = card;
    reportBtn = btn;
    if (reportTitleEl) reportTitleEl.textContent = btn ? (btn.getAttribute('data-report-title') || '') : '';
    var parts = [];
    var host = btn ? (btn.getAttribute('data-report-host') || '') : '';
    var due = btn ? (btn.getAttribute('data-report-deadline') || '') : '';
    if (host) parts.push(host);
    if (due) parts.push(due);
    if (reportMetaEl) reportMetaEl.textContent = parts.join(' · ');
    reportModal.hidden = false;
    if (reportModal.classList) reportModal.classList.add('is-open');
    if (document.body && document.body.classList) document.body.classList.add('report-open');
    document.addEventListener('keydown', onReportKey);
  }

  function onReportKey(ev) {
    if (ev && ev.key === 'Escape') closeReport();
  }

  function closeReport() {
    if (!reportModal) return;
    reportModal.hidden = true;
    if (reportModal.classList) reportModal.classList.remove('is-open');
    if (document.body && document.body.classList) document.body.classList.remove('report-open');
    document.removeEventListener('keydown', onReportKey);
    reportTarget = null;
    reportBtn = null;
  }

  var REPORT_RELAY_URL = 'https://script.google.com/macros/s/AKfycbwY6ZZ6DudlbVZPjegatFCwNIx5cuHuqzb9409d5-bMTa8M2OjYQd7SGwA59H-F-2I/exec';
  var REPORT_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSfhvjHha4F_w7B2uVMHuwI-fwDT1lLzg0HrV3N00OotjUpYSg/formResponse';
  // 시트 열: timestamp(자동) | 이벤트 ID | 이벤트 제목 | 제보 항목 | 카운터 키
  var REPORT_FIELD = {
    id: 'entry.1615049595',
    title: 'entry.1649588140',
    reason: 'entry.1152726583',
    key: 'entry.1428976139'
  };

  // 제보는 공개 Google 설문지(formResponse)로 보낸다 — 응답은 소유자 시트에만 쌓인다.
  // no-cors라 결과 페이지는 못 읽지만, 네트워크 오류만 예외로 떨어진다.
  function postReport(id, title, reason, key) {
    if (!canFetch || typeof fetch !== 'function') return Promise.reject(new Error('unavailable'));
    var body = REPORT_FIELD.id + '=' + encodeURIComponent(id)
      + '&' + REPORT_FIELD.title + '=' + encodeURIComponent(title)
      + '&' + REPORT_FIELD.reason + '=' + encodeURIComponent(reason)
      + '&' + REPORT_FIELD.key + '=' + encodeURIComponent(key)
      + '&fvv=1&pageHistory=0';
    // 운영자 텔레그램 알림용 사본(2026-12-12): 구독 웹앱의 '제보' 탭 → 봇 report_relay.py가 발행 회차마다 전달.
    // 실패해도 설문지 전송 결과만 본다(사본은 덤).
    try {
      fetch(REPORT_RELAY_URL, {
        method: 'POST', mode: 'no-cors', cache: 'no-store', keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'report', id: id, title: title, reason: reason, key: key, page: location.pathname })
      }).catch(function () {});
    } catch (e) { /* 무시 */ }
    return fetch(REPORT_URL, {
      method: 'POST',
      mode: 'no-cors',
      cache: 'no-store',
      keepalive: true,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: body
    });
  }

  function sendReport(card, btn, reason) {
    var id = cardId(card);
    var key = card.getAttribute('data-heat-key');
    var seen = reportedMap[id];
    if (seen && nowMs() - Number(seen.ts || 0) < REPORT_COOLDOWN) {
      toast('이미 제보한 이벤트예요. 확인하고 있어요.');
      closeReport();
      return;
    }
    if (!key) {
      toast('제보를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      return;
    }
    var title = btn ? (btn.getAttribute('data-report-title') || '') : '';
    postReport(id, title, reason, key).then(function () {
      reportedMap[id] = { reason: reason, ts: nowMs() };
      saveObj('localStorage', REPORTED_KEY, reportedMap);
      closeReport();
      toast('제보가 접수되었어요! 확인 후 바로 반영할게요.');
    }).catch(function () {
      toast('제보를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    });
  }

  if (reportModal) {
    Array.prototype.slice.call(reportModal.querySelectorAll('.report-reason')).forEach(function (b) {
      b.addEventListener('click', function () {
        if (!reportTarget) return;
        sendReport(reportTarget, reportBtn, b.getAttribute('data-reason') || '기타');
      });
    });
    var reportX = document.getElementById('report-x');
    if (reportX) reportX.addEventListener('click', closeReport);
    reportModal.addEventListener('click', function (ev) {
      if (ev && ev.target === reportModal) closeReport();
    });
  }

  /* ---------- AI 답안: 실시간 Gemini(Apps Script) → 한도·오류면 조합형 문장 ---------- */
  // Apps Script 웹앱(hanpun-ai-reply)이 Gemini를 대신 불러 주는 주소. 키는 그 프로젝트의 스크립트 속성에만 있다.
  var AI_API = 'https://script.google.com/macros/s/AKfycbzYxJtwcJEQQe1y7CFM8m5jXyUcWla2Tq6AKZkjBIk679ekkEKF7v2f8Fg0vdtRU8Wa/exec';
  var AI_TIMEOUT = 6000;      // 이 시간 안에 답이 없으면 기다리지 않고 기본 문장으로 넘어간다(2026-12-07: 4.5초→6초, 응답이 늦어 기본 문장으로 새던 경우를 줄임)
  var AI_COPY_LABEL = '복사하기';

  var aiModal = document.getElementById('ai-modal');
  var aiEv = document.getElementById('ai-ev');
  var aiLoading = document.getElementById('ai-loading');
  var aiTextBox = document.getElementById('ai-text');
  var aiNote = document.getElementById('ai-note');
  var aiCopyBtn = document.getElementById('ai-copy');
  var aiAgainBtn = document.getElementById('ai-again');
  var aiState = { card: null, btn: null, info: null, text: '', tries: 0, seq: 0 };

  // 조합형 폴백 엔진 — 이벤트 제목·참여방법·세부내용에서 '무엇에 대한 댓글인지(주제)'와
  // '무엇을 해 달라는지(응원·기대평·추천·감상…)'를 먼저 뽑고, 그 주제에 붙는 문장만 조합한다.
  // (2026-12-07: 이벤트와 동떨어진 일반 인사말이 나오지 않게 개편)
  var AI_LANG = (function () {
    // '댓글로·남기고·쓰고…' 앞까지가 댓글 주제다.
    var ASK_CUT = /댓글|남기|남겨|쓰고|써서|적어|적고|작성|올려|올리|짓고|달고|말하고|추천하고|투표|태그|참여|응모/;
    // 이벤트가 실제로 요구하는 참여 성격 — 위에서부터 먼저 걸리는 것을 쓴다.
    var ASKS = [
      { key: '응원', words: ['응원', '격려', '힘내', '수고', '파이팅'] },
      { key: '축하', words: ['축하', '주년', '개관', '개원', '오픈', '출시', '합격'] },
      { key: '덕담', words: ['덕담', '소원', '소망', '새해', '연말', '안부'] },
      { key: '기대', words: ['기대평', '기대', '개봉', '공연'] },
      { key: '감상', words: ['감상', '소감', '후기', '시청', '영상', '보고'] },
      { key: '추천', words: ['추천', '맛집', '명소', '여행지', '노래', '곡', '콘텐츠', '강좌', '제안', '팁'] },
      { key: '취향', words: ['취향', '디자인', '색', '번호', '조합', '메뉴', '레시피'] },
      { key: '퀴즈', words: ['퀴즈', '정답', '초성'] }
    ];
    var BODY = {
      응원: [
        '%T% 이야기 읽고 응원하고 싶어서 왔어요',
        '%T% 잘 되시길 바라는 마음으로 한마디 남깁니다',
        '%T% 끝까지 응원할게요, 힘내세요'
      ],
      축하: [
        '%T% 소식에 저도 기분이 좋아지네요, 축하드려요',
        '%T% 축하의 마음 담아 남겨 봅니다',
        '%T% 앞으로도 좋은 소식 기대할게요'
      ],
      덕담: [
        '%T% 이야기가 참 따뜻하네요, 마음 담아 남겨요',
        '%T% 소식에 마음이 훈훈해졌어요',
        '%T% 저도 같은 마음으로 한마디 보탭니다'
      ],
      기대: [
        '%T% 소식에 벌써 기대가 됩니다',
        '%T% 기다려지는 마음으로 남겨 봅니다',
        '%T% 언제 만나 볼 수 있을지 궁금하네요'
      ],
      감상: [
        '%T% 궁금해서 찾아보고 있어요',
        '%T% 이야기가 인상적이라 오래 기억에 남네요',
        '%T% 한 번 챙겨 봐야겠다는 생각이 들어요'
      ],
      추천: [
        '%T% 고민이던 차에 반가운 이벤트네요',
        '%T% 하나 배워 갑니다, 참고할게요',
        '%T% 찾아보니 더 궁금해지네요'
      ],
      취향: [
        '%T% 고르는 재미가 있네요',
        '%T% 이야기 보니 저도 끌리는 게 생겼어요',
        '%T% 하나씩 비교해 보게 되네요'
      ],
      퀴즈: [
        '%T% 정답 확인하러 왔어요',
        '%T% 맞히는 재미가 있겠네요',
        '%T% 정답이 궁금해서 들여다봅니다'
      ],
      일반: [
        '%T% 내용 잘 봤어요',
        '%T% 소식 반가워서 남겨 봅니다',
        '%T% 자세히 읽어 봤습니다'
      ]
    };
    var CLOSERS = [
      '좋은 결과 있으면 좋겠네요.',
      '기대하고 기다려 볼게요.',
      '다른 분들 댓글도 궁금하네요.',
      '좋은 이벤트 마련해 주셔서 감사해요.',
      '마감 전에 다시 확인해 볼게요.',
      '이런 소식 자주 전해 주세요.'
    ];
    function pick(list, n) { return list[((n % list.length) + list.length) % list.length]; }
    function textOf(info) { return [info.title, info.desc, info.steps].join(' '); }
    function askOf(info) {
      var text = textOf(info);
      for (var i = 0; i < ASKS.length; i += 1) {
        for (var j = 0; j < ASKS[i].words.length; j += 1) {
          if (text.indexOf(ASKS[i].words[j]) !== -1) return ASKS[i].key;
        }
      }
      return '일반';
    }
    function topicOf(info) {
      var title = (info.title || '')
        .replace(/^\[[^\]]+\]\s*/, '')
        .replace(/^【[^】]+】\s*/, '')
        .replace(/\s*이벤트\s*[!！~]*\s*$/, '');
      var cut = title.search(ASK_CUT);
      if (cut > 1) title = title.slice(0, cut);
      title = title.replace(/[\s,·~!]+$/, '');
      title = title.replace(/(?:에게|한테|께서|께|에서|으로|로|를|을|이|가|의|에|와|과|도)$/, '');
      if (title.length > 22) title = title.slice(0, 22).replace(/\s+\S*$/, '');
      title = title.trim().replace(/[\s,·~!]+$/, '');
      return title.length >= 2 ? title : '';
    }
    function build(info, seed) {
      var t = topicOf(info);
      var lines = BODY[askOf(info)] || BODY['일반'];
      var head = pick(lines, seed);
      if (t) {
        head = head.split('%T%').join(t);
      } else {
        // 주제어를 못 뽑는 카드(제목이 짧거나 일반적) — 문장이 어색해지지 않게 주제 어구만 덜어 낸다.
        head = head.split('%T% ').join('').split('%T%').join('');
        head = head.charAt(0).toUpperCase() + head.slice(1);
      }
      return head + '. ' + pick(CLOSERS, seed * 3 + 1);
    }
    return { build: build };
  })();

  function aiInfoOf(btn) {
    function get(name) { return btn && btn.getAttribute ? (btn.getAttribute(name) || '').trim() : ''; }
    var title = get('data-ai-title');
    return {
      title: title,
      short: title.length > 18 ? title.slice(0, 18).replace(/[\s,.;:!?~…&·+/|-]+$/, '') : title,
      host: get('data-ai-host'),
      kind: get('data-ai-kind'),
      usualKind: ['설문', '퀴즈', '투표', '댓글', 'SNS', '출석'].indexOf(get('data-ai-kind')) !== -1,
      prize: get('data-ai-prize'),
      tip: get('data-ai-tip'),
      steps: get('data-ai-steps'),
      desc: get('data-ai-desc')
    };
  }

  function aiSetLoading(on) {
    if (aiLoading) aiLoading.hidden = !on;
    if (on && aiTextBox) aiTextBox.hidden = true;
    if (aiAgainBtn) aiAgainBtn.disabled = !!on;
    if (aiCopyBtn) aiCopyBtn.disabled = !!on || !aiState.text;
  }

  function aiRender(text, note) {
    aiState.text = text || '';
    if (aiLoading) aiLoading.hidden = true;
    if (aiTextBox) { aiTextBox.textContent = aiState.text; aiTextBox.hidden = !aiState.text; }
    if (aiNote) aiNote.textContent = note || '';
    if (aiAgainBtn) aiAgainBtn.disabled = false;
    if (aiCopyBtn) aiCopyBtn.disabled = !aiState.text;
  }

  // 기본 문장으로 바로 넘어간다 — 누를 때마다 앞과 다른 조합을 고른다.
  function aiFallback() {
    var info = aiState.info || {};
    var seed = aiState.tries * 7919 + (info && info.title ? info.title.length : 0) + Math.floor(Math.random() * 997) + 3;
    var text = AI_LANG.build(aiState.info || {}, seed);
    var guard = 0;
    while (text === aiState.text && guard < 12) {
      seed += 1;
      text = AI_LANG.build(aiState.info || {}, seed);
      guard += 1;
    }
    aiRender(text, '지금은 AI 대신 기본 문장으로 만들었어요. 다시 뽑기를 누르면 다른 문장이 나와요.');
  }

  function aiRequest() {
    var info = aiState.info || {};
    aiState.tries += 1;
    aiSetLoading(true);
    var seq = aiState.seq + 1;
    aiState.seq = seq;
    var settled = false;
    var timer = 0;
    function finish(fn) {
      if (settled) return;
      settled = true;
      if (hasTimer && timer && typeof clearTimeout === 'function') clearTimeout(timer);
      fn();
    }
    // AI 답안은 제목이 있어야 만들 수 있다. 없거나 fetch를 못 쓰면 바로 기본 문장.
    if (!canFetch || !info.title) { finish(aiFallback); return; }
    if (hasTimer) timer = later(function () { finish(function () { if (seq === aiState.seq) aiFallback(); }); }, AI_TIMEOUT);
    var qs = '?n=' + aiState.tries
      + '&title=' + encodeURIComponent(info.title)
      + '&organizer=' + encodeURIComponent(info.host)
      + '&kind=' + encodeURIComponent(info.kind)
      + '&prize=' + encodeURIComponent(info.prize)
      + '&tip=' + encodeURIComponent(info.tip)
      + '&steps=' + encodeURIComponent(info.steps || '')
      + '&desc=' + encodeURIComponent((info.desc || '').slice(0, 200))
      + '&avoid=' + encodeURIComponent((aiState.text || '').slice(0, 120));
    fetch(AI_API + qs, { cache: 'no-store' }).then(function (res) {
      return res && typeof res.json === 'function' ? res.json() : null;
    }).then(function (data) {
      finish(function () {
        if (seq !== aiState.seq) return;
        if (data && data.ok && data.text) {
          aiRender(data.text, 'AI가 만든 답안이에요. 확인하고 한두 군데만 바꿔 쓰면 더 자연스러워요.');
        } else {
          aiFallback();
        }
      });
    })['catch'](function () {
      finish(function () { if (seq === aiState.seq) aiFallback(); });
    });
  }

  function onAiKey(ev) { if (ev && ev.key === 'Escape') closeAi(); }

  function openAi(card, btn) {
    if (!aiModal || !btn) return;
    aiState.card = card;
    aiState.btn = btn;
    aiState.info = aiInfoOf(btn);
    aiState.text = '';
    aiState.tries = 0;
    var bits = [];
    if (aiState.info.host) bits.push(aiState.info.host);
    if (aiState.info.kind) bits.push(aiState.info.kind);
    if (aiState.info.prize) bits.push(aiState.info.prize);
    if (aiEv) aiEv.textContent = bits.join(' · ');
    if (aiTextBox) { aiTextBox.textContent = ''; aiTextBox.hidden = true; }
    if (aiNote) aiNote.textContent = '';
    aiModal.hidden = false;
    if (document.body && document.body.classList) document.body.classList.add('ai-open');
    document.addEventListener('keydown', onAiKey);
    if (btn.classList) btn.classList.add('is-loading');
    aiRequest();
  }

  function closeAi() {
    if (!aiModal) return;
    aiState.seq += 1;   // 늦게 도착한 응답은 버린다
    aiModal.hidden = true;
    if (document.body && document.body.classList) document.body.classList.remove('ai-open');
    document.removeEventListener('keydown', onAiKey);
    if (aiState.btn && aiState.btn.classList) aiState.btn.classList.remove('is-loading');
    aiState.card = null;
    aiState.btn = null;
  }

  function copyAi() {
    if (!aiState.text) return;
    var label = aiCopyBtn && aiCopyBtn.querySelector ? aiCopyBtn.querySelector('span') : null;
    function flash(word) {
      if (label) label.textContent = word;
      later(function () { if (label) label.textContent = AI_COPY_LABEL; }, 1600);
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        navigator.clipboard.writeText(aiState.text).then(function () {
          flash('복사했어요!');
          toast('댓글을 복사했어요. 붙여 넣어 확인해 보세요.');
        }, function () {
          flash(legacyCopy(aiState.text) ? '복사했어요!' : '복사 실패');
        });
        return;
      } catch (e) {}
    }
    flash(legacyCopy(aiState.text) ? '복사했어요!' : '복사 실패');
  }

  if (aiModal) {
    var aiX = document.getElementById('ai-x');
    if (aiX) aiX.addEventListener('click', closeAi);
    aiModal.addEventListener('click', function (ev) {
      if (ev && ev.target === aiModal) closeAi();
    });
    if (aiCopyBtn) aiCopyBtn.addEventListener('click', copyAi);
    if (aiAgainBtn) aiAgainBtn.addEventListener('click', function () {
      if (!aiState.info) return;
      aiRequest();
    });
  }

  /* ---------- ⭐ 내 활동 (찜·내 발표일·참여·당첨 — site_mine.MINE_JS) ---------- */

  /* ==================================================================
     ⭐ 내 활동 — 찜(localStorage) · 내 발표일 · 참여·당첨 기록 (2026-12-07)
     ================================================================== */
  var MINE_DATA = window.__hp_MINE_DATA;
  var FAV_KEY = 'hanpun_favs';
  var ATTEST_KEY = 'hanpun_attest_v1';
  var favMap = loadMap('localStorage', FAV_KEY);
  var mineView = false;
  var minePanel = document.getElementById('my-activity');
  var browseWrap = document.getElementById('browse-wrap');
  var MINE_BY_ID = null;

  function mineById() {
    if (MINE_BY_ID) return MINE_BY_ID;
    MINE_BY_ID = {};
    if (!MINE_DATA || !MINE_DATA.length) return MINE_BY_ID;
    for (var i = 0; i < MINE_DATA.length; i += 1) {
      var e = MINE_DATA[i];
      if (e && e.i) MINE_BY_ID[e.i] = e;
    }
    return MINE_BY_ID;
  }

  function mineEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function mineMD(iso) {
    var v = String(iso || '').slice(0, 10);
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)) return '';
    return Number(v.slice(5, 7)) + '/' + Number(v.slice(8, 10));
  }
  function mineHidden(el, on) {
    if (!el) return;
    el.hidden = !!on;
    if (on) { if (el.setAttribute) el.setAttribute('hidden', 'hidden'); }
    else if (el.removeAttribute) el.removeAttribute('hidden');
  }
  function mineText(el, text) {
    if (el && el.textContent !== undefined) el.textContent = String(text);
  }

  /* 내가 당첨 인증한 이벤트 — 발표 확인·당첨 인증 스크립트(site_attest)가 남긴 기록 */
  function mineWins() {
    var out = {};
    try {
      var raw = localStorage.getItem(ATTEST_KEY);
      var map = raw ? JSON.parse(raw) : null;
      if (map && typeof map === 'object') {
        for (var k in map) {
          if (Object.prototype.hasOwnProperty.call(map, k) && map[k] && map[k].win) out[k] = true;
        }
      }
    } catch (e) {}
    return out;
  }

  /* 🏆 당첨 기록장 저장소 — 결과(미당첨)·당첨 금액. 모두 이 브라우저에만 남는다. */
  var RESULT_KEY = 'hanpun_result_v1';   // {id: 'lose'}
  var AMOUNT_KEY = 'hanpun_win_amt_v1';  // {id: 원}
  function mineJson(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '{}'); return (v && typeof v === 'object') ? v : {}; }
    catch (e) { return {}; }
  }
  function mineSave(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function mineResults() { return mineJson(RESULT_KEY); }
  function mineAmounts() { return mineJson(AMOUNT_KEY); }
  function mineWon(n) { n = Math.round(Number(n) || 0); return n >= 10000 && n % 1000 === 0 ? (n / 10000) + '만 원' : n.toLocaleString('ko-KR') + '원'; }
  /* 경품 글에서 금액을 짐작한다: '5,000원', '1만 원', '3천원'. 여러 개면 첫 번째. */
  function mineGuessAmount(prize) {
    var t = String(prize || '');
    var m = t.match(/([0-9][0-9,]*)\s*만\s*([0-9]?)\s*천?\s*원/);
    if (m) return parseInt(m[1].replace(/,/g, ''), 10) * 10000 + (m[2] ? parseInt(m[2], 10) * 1000 : 0);
    m = t.match(/([0-9][0-9,]*)\s*천\s*원/);
    if (m) return parseInt(m[1].replace(/,/g, ''), 10) * 1000;
    m = t.match(/([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{3,})\s*원/);
    return m ? parseInt(m[1].replace(/,/g, ''), 10) : 0;
  }
  function mineSetWin(id, on) {
    var map = mineJson(ATTEST_KEY);
    var cur = map[id] || {};
    if (on) cur.win = 1; else delete cur.win;
    if (Object.keys(cur).length) map[id] = cur; else delete map[id];
    mineSave(ATTEST_KEY, map);
  }
  function mineAskAmount(id, row) {
    var amts = mineAmounts();
    var guess = amts[id] || mineGuessAmount(row && row.p);
    var raw = window.prompt('받은 경품을 돈으로 치면 얼마쯤인가요? (원, 숫자만)', guess ? String(guess) : '');
    if (raw === null) return;
    var n = parseInt(String(raw).replace(/[^0-9]/g, ''), 10);
    if (n > 0) amts[id] = n; else delete amts[id];
    mineSave(AMOUNT_KEY, amts);
  }

  /* ---------- 정렬 ---------- */
  function mineSortDue(a, b) {
    var ac = a.c ? 1 : 0;
    var bc = b.c ? 1 : 0;
    if (ac !== bc) return ac - bc;            // 진행 중 → 마감
    if (!ac) {
      var ad = (typeof a.d === 'number' && a.d >= 0) ? a.d : 9999;
      var bd = (typeof b.d === 'number' && b.d >= 0) ? b.d : 9999;
      if (ad !== bd) return ad - bd;          // 마감 임박 순
    } else {
      var ae = String(a.e || '');
      var be = String(b.e || '');
      if (ae !== be) return ae < be ? 1 : -1; // 최근 마감 먼저
    }
    return String(a.t || '').localeCompare(String(b.t || ''));
  }
  function mineAnnDelta(e) {
    var a = isoDays(String(e.a || '').trim());
    var t = isoDays(todayIso());
    if (a === null || t === null) return null;
    return a - t;
  }
  function mineAnnRank(e) {
    var d = mineAnnDelta(e);
    if (d === null) {
      var en = isoDays(String(e.e || '').trim());
      return 900000 + (en === null ? 999999 : en);
    }
    if (d === 0) return 0;
    if (d > 0) return 1000 + d;
    return 500000 + (-d);
  }
  function mineAnnChip(e) {
    var d = mineAnnDelta(e);
    if (d === null) return '<span class="m-chip none">발표일 미기재</span>';
    if (d === 0) return '<span class="m-chip today">발표 오늘</span>';
    if (d > 0) return '<span class="m-chip soon">발표 D-' + d + '</span>';
    return '<span class="m-chip past">발표 ' + mineEsc(mineMD(e.a)) + ' 지남</span>';
  }

  /* ---------- 한 줄(row) 그리기 ---------- */
  function mineRow(e, opts) {
    opts = opts || {};
    var id = e.i;
    var href = e.l || e.u || '';
    var title = href
      ? '<a class="mrow-title" href="' + mineEsc(href) + '">' + mineEsc(e.t) + '</a>'
      : '<span class="mrow-title">' + mineEsc(e.t) + '</span>';
    var meta = [];
    if (e.h) meta.push('<span class="mrow-host" title="' + mineEsc(e.h) + '">' + mineEsc(e.h) + '</span>');
    if (e.p) meta.push('<span class="mrow-prize">' + mineEsc(e.p) + '</span>');
    if (e.e) meta.push('<span class="mrow-due">~' + mineEsc(mineMD(e.e)) + ' 마감</span>');
    else meta.push('<span class="mrow-due">상시</span>');
    if (opts.ann) meta.push(mineAnnChip(e));
    if (opts.win) meta.push('<span class="m-chip win">당첨</span>');
    if (opts.done) meta.push('<span class="m-chip done">✓ 참여완료</span>');

    var favOn = !!favMap[id];
    var doneOn = !!doneMap[id];
    var acts = [];
    acts.push('<button class="mrow-btn mrow-fav" type="button" data-mact="fav" data-id="' + mineEsc(id) + '" aria-pressed="' + (favOn ? 'true' : 'false') + '" aria-label="' + (favOn ? '찜 해제' : '찜하기') + '">⭐ 찜</button>');
    acts.push('<button class="mrow-btn mrow-done" type="button" data-mact="done" data-id="' + mineEsc(id) + '" aria-pressed="' + (doneOn ? 'true' : 'false') + '" aria-label="' + (doneOn ? '참여 완료 해제' : '참여 완료로 표시') + '">✓ 참여완료</button>');
    if (e.u) {
      var joinLabel = e.c ? '원문 확인' : '참여하기';
      acts.push('<a class="mrow-btn mrow-join" data-mjoin="' + mineEsc(id) + '" href="' + mineEsc(e.u) + '" target="_blank" rel="noopener noreferrer">' + joinLabel + '</a>');
    }
    /* 🏆 당첨 기록장(2026-12-12): 발표일이 지난 참여 건에 '당첨됐나요?'를 묻고, 당첨이면 금액을 쌓는다. */
    var res = mineResults()[id];
    var ask = '';
    var annD = mineAnnDelta(e);
    if (opts.win) {
      var amt = mineAmounts()[id];
      ask = '<p class="mrow-ask is-won">🏆 당첨 기록' + (amt ? ' · <b>' + mineWon(amt) + '</b>' : '')
        + (amt ? ' <button type="button" class="mrow-ask-btn is-small" data-mact="amt" data-id="' + mineEsc(id) + '">금액 고치기</button>' : '') + '</p>';
    } else if (res === 'lose') {
      ask = '<p class="mrow-ask is-lost">아쉽지만 미당첨 <button type="button" class="mrow-ask-btn" data-mact="undo" data-id="' + mineEsc(id) + '">되돌리기</button></p>';
    } else if (doneOn && ((annD !== null && annD <= 0) || (annD === null && e.c))) {
      ask = '<p class="mrow-ask">당첨됐나요? '
        + '<button type="button" class="mrow-ask-btn is-yes" data-mact="win" data-id="' + mineEsc(id) + '">🏆 당첨</button>'
        + '<button type="button" class="mrow-ask-btn" data-mact="lose" data-id="' + mineEsc(id) + '">미당첨</button></p>';
    }
    return '<div class="mrow' + (opts.win ? ' is-win' : '') + (e.c ? ' is-closed' : '') + '" data-id="' + mineEsc(id) + '" data-closed="' + (e.c ? '1' : '0') + '">'
      + '<div class="mrow-main">' + title
      + '<p class="mrow-meta">' + meta.join('') + '</p>' + ask + '</div>'
      + '<div class="mrow-acts">' + acts.join('') + '</div></div>';
  }

  /* ---------- 📅 내 발표일 타임라인 한 줄(2026-12-25) ---------- */
  function mineAnnKind(e) {
    var d = mineAnnDelta(e);
    if (d === null) return 'none';
    if (d === 0) return 'today';
    return d > 0 ? 'soon' : 'past';
  }
  function mineTlRow(e, won) {
    var id = e.i;
    var kind = mineAnnKind(e);
    var d = mineAnnDelta(e);
    var pill = kind === 'none' ? '발표일<small>미기재</small>'
      : mineEsc(mineMD(e.a)) + '<small>' + (kind === 'today' ? '오늘' : (kind === 'soon' ? 'D-' + d : '지남')) + '</small>';
    var href = e.l || e.u || '';
    var title = href
      ? '<a class="mrow-title" href="' + mineEsc(href) + '">' + mineEsc(e.t) + '</a>'
      : '<span class="mrow-title">' + mineEsc(e.t) + '</span>';
    var sub = [];
    if (e.h) sub.push(mineEsc(e.h));
    if (e.p) sub.push(mineEsc(e.p));
    var ask = '';
    var res = mineResults()[id];
    if (won) {
      var amt = mineAmounts()[id];
      ask = '<p class="mrow-ask is-won">🏆 당첨' + (amt ? ' · <b>' + mineWon(amt) + '</b>' : '') + '</p>';
    } else if (res === 'lose') {
      ask = '<p class="mrow-ask is-lost">아쉽지만 미당첨 <button type="button" class="mrow-ask-btn" data-mact="undo" data-id="' + mineEsc(id) + '">되돌리기</button></p>';
    } else if (kind === 'past' || (kind === 'none' && e.c)) {
      ask = '<p class="mrow-ask">당첨됐나요? '
        + '<button type="button" class="mrow-ask-btn is-yes" data-mact="win" data-id="' + mineEsc(id) + '">🏆 당첨</button>'
        + '<button type="button" class="mrow-ask-btn" data-mact="lose" data-id="' + mineEsc(id) + '">미당첨</button></p>';
    }
    var btn = e.u ? '<a class="tl-btn" data-mjoin="' + mineEsc(id) + '" href="' + mineEsc(e.u) + '" target="_blank" rel="noopener noreferrer" title="원문에서 발표를 확인합니다">확인</a>' : '';
    return '<div class="mrow tl-row is-' + kind + (won ? ' is-win' : '') + '" data-id="' + mineEsc(id) + '" data-ann="' + kind + '">'
      + '<span class="tl-date is-' + kind + '">' + pill + '</span>'
      + '<div class="mrow-main">' + title + (sub.length ? '<p class="tl-sub">' + sub.join(' · ') + '</p>' : '') + ask + '</div>'
      + btn + '</div>';
  }
  var mineTlFilter = '';
  // 📆 캘린더(.ics) — 발표일이 적힌 참여완료 건만, 하루 종일 일정으로 내보낸다.
  function mineIcs(rows) {
    function esc(t) { return String(t || '').replace(/\\/g, '\\\\').replace(/[,;]/g, function (c) { return '\\' + c; }).replace(/\r?\n/g, ' '); }
    function ymd(iso) { return String(iso).replace(/-/g, ''); }
    function next(iso) {
      var p = String(iso).split('-');
      var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + 1));
      return dt.getUTCFullYear() + ('0' + (dt.getUTCMonth() + 1)).slice(-2) + ('0' + dt.getUTCDate()).slice(-2);
    }
    var out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//hanpun.xyz//my-announce//KO', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:한푼줍줍 내 발표일'];
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    var n = 0;
    rows.forEach(function (e) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.a || ''))) return;
      var dl = mineAnnDelta(e);
      if (dl === null || dl < 0) return;  // 지난 발표는 넣지 않는다
      n += 1;
      out.push('BEGIN:VEVENT', 'UID:ann-' + esc(e.i) + '@hanpun.xyz', 'DTSTAMP:' + stamp,
        'DTSTART;VALUE=DATE:' + ymd(e.a), 'DTEND;VALUE=DATE:' + next(e.a),
        'SUMMARY:' + esc('[발표] ' + e.t),
        'DESCRIPTION:' + esc([e.h, e.p].filter(Boolean).join(' · ') + (e.u ? ' ' + e.u : '')),
        e.u ? 'URL:' + esc(e.u) : '', 'END:VEVENT');
    });
    out.push('END:VCALENDAR');
    return n ? out.filter(Boolean).join('\r\n') + '\r\n' : '';
  }
  function mineIcsDownload(rows) {
    var text = mineIcs(rows);
    if (!text) { if (toast) toast('앞으로 발표할 참여완료 건이 없어요.'); return; }
    try {
      var blob = new Blob([text], {type: 'text/calendar;charset=utf-8'});
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = 'hanpun-my-announce.ics';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
    } catch (e) { if (toast) toast('이 브라우저에서는 캘린더 파일을 만들 수 없어요.'); }
  }
  var mineAnnAll = [];

  function mineRows(rows, opts) {
    var html = '';
    for (var i = 0; i < rows.length; i += 1) html += mineRow(rows[i], opts);
    return html;
  }

  /* ---------- 배지(상단 메뉴 ⭐ 내 활동) ---------- */
  function mineBadgeCount() {
    var by = mineById();
    var seen = {};
    var n = 0;
    for (var id in favMap) {
      if (Object.prototype.hasOwnProperty.call(favMap, id) && !seen[id]) { seen[id] = 1; n += 1; }
    }
    for (var d in doneMap) {
      if (Object.prototype.hasOwnProperty.call(doneMap, d) && !seen[d]) { seen[d] = 1; n += 1; }
    }
    var wins = mineWins();
    for (var w in wins) {
      if (Object.prototype.hasOwnProperty.call(wins, w) && !seen[w]) { seen[w] = 1; n += 1; }
    }
    return n;
  }
  function syncMineBadge() {
    var el = document.getElementById('nav-mine-n');
    if (!el) return;
    var n = mineBadgeCount();
    mineText(el, n ? String(n) : '');
    mineHidden(el, !n);
    var Nav = window.HanpunNav;
    var item = Nav && Nav.nav && Nav.nav.querySelector ? Nav.nav.querySelector('[data-nav="mine"]') : null;
    if (item && item.querySelector) mineText(item.querySelector('.nav-badge'), n ? String(n) : '');
    // 📅 아래 메뉴 '발표일' 배지 — 참여완료 건 중 오늘·앞으로 발표할 건수(2026-12-25)
    var annBadge = document.getElementById('tab-ann-n');
    if (annBadge) {
      var by2 = mineById();
      var up2 = 0;
      for (var aid in doneMap) {
        if (!Object.prototype.hasOwnProperty.call(doneMap, aid) || !doneMap[aid] || !by2[aid]) continue;
        var dd = mineAnnDelta(by2[aid]);
        if (dd !== null && dd >= 0) up2 += 1;
      }
      mineText(annBadge, up2 ? String(up2) : '');
      mineHidden(annBadge, !up2);
    }
  }

  /* ---------- 탭(찜 · 발표일 · 참여·당첨) — 한 번에 한 목록만, 8건 넘으면 '더 보기'(2026-12-15) ---------- */
  var MINE_TAB_KEY = 'hanpun_mine_tab';
  var MINE_PAGE = 8;
  var mineTab = 'fav';
  try { mineTab = sessionStorage.getItem(MINE_TAB_KEY) || 'fav'; } catch (e) {}
  function mineShowTab(key) {
    if (key !== 'ann' && key !== 'done') key = 'fav';
    mineTab = key;
    try { sessionStorage.setItem(MINE_TAB_KEY, key); } catch (e) {}
    var hdr = document.querySelector('.site-header');
    if (hdr && hdr.offsetHeight && document.documentElement.style) {
      document.documentElement.style.setProperty('--mtabs-top', (hdr.offsetHeight + 6) + 'px');
    }
    if (mineView && window.HanpunTabbar) window.HanpunTabbar(key === 'ann' ? 'ann' : 'mine');
    var names = ['fav', 'ann', 'done'];
    for (var i = 0; i < names.length; i += 1) {
      var sec = document.getElementById('msec-' + names[i]);
      if (sec && sec.classList) sec.classList.toggle('is-off', names[i] !== key);
    }
    var tabs = document.querySelectorAll('.mtab');
    for (var t = 0; t < tabs.length; t += 1) {
      var on = tabs[t].getAttribute('data-mtab') === key;
      tabs[t].setAttribute('aria-selected', on ? 'true' : 'false');
      if (tabs[t].classList) tabs[t].classList.toggle('is-on', on);
    }
    var stats = document.querySelectorAll('.mstat');
    for (var m = 0; m < stats.length; m += 1) {
      var j = stats[m].getAttribute('data-mjump');
      if (stats[m].classList) stats[m].classList.toggle('is-on', j === key);
    }
  }
  function mineClamp(listId) {
    var list = document.getElementById(listId);
    if (!list) return;
    var rows = list.children || [];
    var extra = 0;
    for (var i = 0; i < rows.length; i += 1) {
      var more = i >= MINE_PAGE;
      if (rows[i].classList) rows[i].classList.toggle('is-more', more);
      if (more) extra += 1;
    }
    var btn = document.getElementById(listId + '-more');
    if (!btn && list.parentNode) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mmore';
      btn.id = listId + '-more';
      btn.addEventListener('click', function () {
        var open = !list.classList.contains('is-open');
        list.classList.toggle('is-open', open);
        btn.textContent = open ? '접기' : ('더 보기 (' + btn.getAttribute('data-extra') + '건)');
      });
      list.parentNode.insertBefore(btn, list.nextSibling);
    }
    if (!btn) return;
    btn.setAttribute('data-extra', String(extra));
    btn.hidden = !extra;
    if (extra) btn.textContent = list.classList.contains('is-open') ? '접기' : ('더 보기 (' + extra + '건)');
  }

  /* ---------- 패널 전체 그리기 ---------- */
  function renderMine() {
    if (!minePanel) return;
    var by = mineById();
    var wins = mineWins();
    /* 📊 연간 리포트 — 참여완료로 처음 본 날을 따로 적어 둔다(hanpun_done_at, 이 브라우저에만).
       목록 데이터는 최근 이벤트만 담으므로, 건수는 저장소의 id 전체로 센다. */
    function mineReport(doneMap, wins, by) {
      var box = document.getElementById('myact-report');
      if (!box) return;
      var today = new Date();
      var ymd = today.getFullYear() + '-' + ('0' + (today.getMonth() + 1)).slice(-2) + '-' + ('0' + today.getDate()).slice(-2);
      var year = String(today.getFullYear());
      var at = {};
      try { at = JSON.parse(localStorage.getItem('hanpun_done_at') || '{}') || {}; } catch (e) { at = {}; }
      var changed = false;
      var ids = {};
      for (var k in doneMap) if (Object.prototype.hasOwnProperty.call(doneMap, k) && doneMap[k]) ids[k] = 1;
      for (var w in wins) if (Object.prototype.hasOwnProperty.call(wins, w) && wins[w]) ids[w] = 1;
      var joined = 0, won = 0, oddsSum = 0, oddsN = 0, winnersSum = 0;
      for (var id in ids) {
        if (!at[id]) { at[id] = ymd; changed = true; }
        if (String(at[id]).slice(0, 4) !== year) continue;
        joined += 1;
        if (wins[id]) won += 1;
        var row = by[id];
        if (row && row.o) { oddsSum += row.o; oddsN += 1; }
        if (row && row.w) winnersSum += row.w;
      }
      if (changed) { try { localStorage.setItem('hanpun_done_at', JSON.stringify(at)); } catch (e) {} }
      if (!joined) { box.hidden = true; box.setAttribute('hidden', 'hidden'); return; }
      box.hidden = false; box.removeAttribute('hidden');
      var h = document.getElementById('mrep-h');
      if (h) h.textContent = '📊 ' + year + '년 내 기록';
      var big = document.getElementById('mrep-big');
      if (big) big.innerHTML = '<b>' + joined + '건</b> 참여하고 <b>' + won + '건</b> 당첨' + (won ? '! 🎉' : '');
      var bits = [];
      if (won) bits.push('당첨률 ' + (Math.round(won / joined * 1000) / 10) + '%');
      var amts = mineAmounts(), money = 0;
      for (var aid in amts) {
        if (Object.prototype.hasOwnProperty.call(amts, aid) && wins[aid] && String(at[aid] || year).slice(0, 4) === year) money += Number(amts[aid]) || 0;
      }
      if (money) bits.unshift('받은 경품 약 ' + mineWon(money));
      if (oddsN) bits.push('참여한 이벤트 평균 경쟁률 약 ' + (Math.round(oddsSum / oddsN * 10) / 10) + ':1');
      if (!won && joined >= 5) bits.push('경쟁률 낮은 꿀통 TOP부터 노려 보세요');
      var sub = document.getElementById('mrep-sub');
      if (sub) sub.textContent = bits.join(' · ') || '참여완료를 누를수록 기록이 쌓여요.';
    }
    var favRows = [], doneRows = [], winRows = [], annRows = [];
    for (var i = 0; i < MINE_DATA.length; i += 1) {
      var e = MINE_DATA[i];
      if (!e || !e.i) continue;
      if (favMap[e.i]) favRows.push(e);
      if (doneMap[e.i]) { doneRows.push(e); annRows.push(e); }
      if (wins[e.i]) { winRows.push(e); if (!doneMap[e.i]) doneRows.push(e); }
    }
    favRows.sort(mineSortDue);
    doneRows.sort(mineSortDue);
    winRows.sort(mineSortDue);
    annRows.sort(function (a, b) {
      var r = mineAnnRank(a) - mineAnnRank(b);
      return r !== 0 ? r : mineSortDue(a, b);
    });

    var favList = document.getElementById('fav-list');
    if (favList) favList.innerHTML = mineRows(favRows, {});
    var annList = document.getElementById('ann-list');
    mineAnnAll = annRows;
    var tlCount = {all: annRows.length, today: 0, soon: 0, past: 0};
    for (var tk = 0; tk < annRows.length; tk += 1) {
      var kd = mineAnnKind(annRows[tk]);
      if (tlCount[kd] !== undefined) tlCount[kd] += 1;
    }
    if (mineTlFilter && !tlCount[mineTlFilter]) mineTlFilter = '';
    if (annList) {
      var annHtml = '';
      for (var ai = 0; ai < annRows.length; ai += 1) {
        if (mineTlFilter && mineAnnKind(annRows[ai]) !== mineTlFilter) continue;
        annHtml += mineTlRow(annRows[ai], !!wins[annRows[ai].i]);
      }
      annList.innerHTML = annHtml;
    }
    var tlBox = document.getElementById('tl-filter');
    if (tlBox) {
      mineHidden(tlBox, annRows.length < 2);
      ['all', 'today', 'soon', 'past'].forEach(function (k) { mineText(document.getElementById('tlf-' + k), tlCount[k] ? String(tlCount[k]) : ''); });
      var fbs = tlBox.querySelectorAll('[data-tlf]');
      for (var fb = 0; fb < fbs.length; fb += 1) {
        var fk = fbs[fb].getAttribute('data-tlf');
        if (fbs[fb].classList) fbs[fb].classList.toggle('is-on', fk === mineTlFilter);
        fbs[fb].disabled = !!fk && !tlCount[fk];
      }
    }
    var icsBtn = document.getElementById('tl-ics');
    if (icsBtn) mineHidden(icsBtn, !(tlCount.today + tlCount.soon));
    var doneList = document.getElementById('done-list');
    if (doneList) {
      var doneHtml = '';
      for (var j = 0; j < doneRows.length; j += 1) {
        doneHtml += mineRow(doneRows[j], {win: !!wins[doneRows[j].i], done: !!doneMap[doneRows[j].i]});
      }
      doneList.innerHTML = doneHtml;
    }

    mineText(document.getElementById('mstat-fav'), favRows.length);
    mineText(document.getElementById('mstat-done'), doneRows.length);
    mineText(document.getElementById('mstat-win'), winRows.length);
    mineReport(doneMap, wins, by);

    mineHidden(document.getElementById('fav-empty'), favRows.length > 0);
    var playFav = document.getElementById('play-fav');
    if (playFav) {
      var favTodo = favRows.filter(function (r) { return !r.c && !doneMap[r.i]; }).length;
      mineHidden(playFav, favTodo < 1);
      mineText(playFav, '▶ ' + favTodo + '건 이어서 참여');
    }
    mineHidden(document.getElementById('ann-empty'), annRows.length > 0);
    mineHidden(document.getElementById('done-empty'), doneRows.length > 0);

    var favN = document.getElementById('msec-fav-n');
    if (favN) { mineText(favN, String(favRows.length)); mineHidden(favN, !favRows.length); }
    var annN = document.getElementById('msec-ann-n');
    if (annN) { mineText(annN, String(annRows.length)); mineHidden(annN, !annRows.length); }
    var doneN = document.getElementById('msec-done-n');
    if (doneN) { mineText(doneN, String(doneRows.length)); mineHidden(doneN, !doneRows.length); }
    mineText(document.getElementById('mtab-fav-n'), favRows.length ? String(favRows.length) : '');
    mineText(document.getElementById('mtab-ann-n'), annRows.length ? String(annRows.length) : '');
    mineText(document.getElementById('mtab-done-n'), doneRows.length ? String(doneRows.length) : '');
    mineClamp('fav-list');
    mineClamp('ann-list');
    mineClamp('done-list');
    mineShowTab(mineTab);

    // 내 발표일 머리말 — 참여 건수·오늘 발표·예정·지난 발표·미기재
    var note = document.getElementById('msec-ann-note');
    if (note) {
      var todayN = 0, soonN = 0, pastN = 0, noneN = 0;
      for (var k = 0; k < annRows.length; k += 1) {
        var d = mineAnnDelta(annRows[k]);
        if (d === null) noneN += 1;
        else if (d === 0) todayN += 1;
        else if (d > 0) soonN += 1;
        else pastN += 1;
      }
      var bits = [];
      if (annRows.length) {
        bits.push('참여 ' + annRows.length + '건');
        if (todayN) bits.push('오늘 발표 ' + todayN + '건');
        if (soonN) bits.push('발표 예정 ' + soonN + '건');
        if (pastN) bits.push('지난 발표 ' + pastN + '건');
        if (noneN) bits.push('발표일 미기재 ' + noneN + '건');
      }
      mineText(note, bits.join(' · '));
      mineHidden(note, !annRows.length);
    }
    syncMineBadge();
  }

  /* ---------- 카드의 ⭐ 찜 버튼 ---------- */
  function syncFav(card) {
    var id = cardId(card);
    var on = !!(id && favMap[id]);
    if (card.classList) card.classList.toggle('is-fav', on);
    var btn = card.querySelector ? card.querySelector('.fav-toggle') : null;
    if (!btn) return;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? '찜 해제' : '찜하기');
    btn.setAttribute('title', on ? '찜 해제' : '찜하기');
  }
  function syncFavAll() {
    for (var i = 0; i < cards.length; i += 1) syncFav(cards[i]);
  }

  function mineToggleFav(id) {
    if (!id) return;
    var on = !!favMap[id];
    if (on) delete favMap[id]; else favMap[id] = true;
    saveMap('localStorage', FAV_KEY, favMap);
    syncFavAll();
    renderMine();
    if (toast) toast(on ? '찜을 해제했어요.' : '⭐ 찜했어요. [내 활동]에서 모아 볼 수 있어요.');
  }
  function mineToggleDone(id, quiet) {
    if (!id) return;
    var on = !!doneMap[id];
    if (on) delete doneMap[id]; else doneMap[id] = true;
    saveMap('localStorage', DONE_KEY, doneMap);
    for (var i = 0; i < cards.length; i += 1) {
      if (cardId(cards[i]) === id) syncDone(cards[i]);
    }
    syncDoneSummary();
    apply();
    renderMine();
    if (toast && !quiet) toast(on ? '참여완료 표시를 해제했어요.' : '✓ 참여완료로 표시했어요. [내 활동]에 모았습니다.');
  }

  /* ---------- 내 활동 화면 열기/닫기 ---------- */
  function setMineView(on) {
    if (!minePanel || !browseWrap) return;
    mineView = !!on;
    minePanel.hidden = !mineView;
    // 📱 아래 고정 메뉴의 밝힘도 같이 옮긴다(2026-12-10).
    if (window.HanpunTabbar) window.HanpunTabbar(mineView ? (mineTab === 'ann' ? 'ann' : 'mine') : 'events');
    if (mineView) {
      if (minePanel.removeAttribute) minePanel.removeAttribute('hidden');
    } else if (minePanel.setAttribute) {
      minePanel.setAttribute('hidden', 'hidden');
    }
    browseWrap.hidden = mineView;
    if (document.body && document.body.classList) document.body.classList.toggle('mine-view', mineView);
    if (mineView) {
      renderMine();
      var Nav = window.HanpunNav;
      var item = Nav && Nav.nav && Nav.nav.querySelector ? Nav.nav.querySelector('[data-nav="mine"]') : null;
      if (item && Nav.setActive) Nav.setActive(item, true);
      try {
        var top = minePanel.getBoundingClientRect ? minePanel.getBoundingClientRect().top + (window.pageYOffset || 0) - 70 : 0;
        if (window.scrollTo) {
          try { window.scrollTo({top: top, behavior: 'smooth'}); } catch (e) { window.scrollTo(0, top); }
        }
      } catch (e) {}
    }
  }

  window.HanpunMine = {
    open: function (tab) { if (tab) mineShowTab(tab); setMineView(true); },
    close: function () { setMineView(false); },
    isOpen: function () { return mineView; },
    render: renderMine,
    syncBadge: syncMineBadge
  };

  if (minePanel && minePanel.addEventListener) {
    minePanel.addEventListener('click', function (ev) {
      var t = ev ? ev.target : null;
      function up(node, test) {
        while (node && node !== document) {
          if (node.nodeType === 9) return null;
          if (test(node)) return node;
          node = node.parentNode || node.parent;
        }
        return null;
      }
      var back = up(t, function (n) { return n.getAttribute && n.getAttribute('id') === 'myact-back'; });
      if (back) {
        if (ev && ev.preventDefault) ev.preventDefault();
        setMineView(false);
        return;
      }
      var tabBtn = up(t, function (n) { return n.getAttribute && n.getAttribute('data-mtab'); });
      var jump = tabBtn || up(t, function (n) { return n.getAttribute && n.getAttribute('data-mjump'); });
      if (jump) {
        if (ev && ev.preventDefault) ev.preventDefault();
        mineShowTab(jump.getAttribute('data-mtab') || jump.getAttribute('data-mjump'));
        if (!tabBtn) {
          var bar = document.querySelector('.mtabs');
          if (bar && bar.scrollIntoView) { try { bar.scrollIntoView({behavior: 'smooth', block: 'start'}); } catch (e) {} }
        }
        return;
      }
      var tlf = up(t, function (n) { return n.getAttribute && n.getAttribute('data-tlf') !== null && n.getAttribute('data-tlf') !== undefined; });
      if (tlf) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (!tlf.disabled) { mineTlFilter = tlf.getAttribute('data-tlf') || ''; renderMine(); }
        return;
      }
      if (up(t, function (n) { return n.getAttribute && n.getAttribute('id') === 'tl-ics'; })) {
        if (ev && ev.preventDefault) ev.preventDefault();
        mineIcsDownload(mineAnnAll);
        return;
      }
      var btn = up(t, function (n) { return n.getAttribute && n.getAttribute('data-mact'); });
      if (!btn) return;
      if (ev && ev.preventDefault) ev.preventDefault();
      var act = btn.getAttribute('data-mact');
      var id = btn.getAttribute('data-id') || '';
      if (act === 'fav') mineToggleFav(id);
      else if (act === 'done') mineToggleDone(id);
      else if (act === 'win' || act === 'lose' || act === 'undo' || act === 'amt') {
        var results = mineResults();
        if (act === 'win') {
          delete results[id];
          mineSave(RESULT_KEY, results);
          mineSetWin(id, true);
          // 금액은 묻지 않고 경품 글에서 짐작한 값을 넣는다(틀리면 '금액 고치기'). 2026-12-12
          var guessAmt = mineGuessAmount((mineById()[id] || {}).p);
          if (guessAmt) { var amtMap = mineAmounts(); if (!amtMap[id]) { amtMap[id] = guessAmt; mineSave(AMOUNT_KEY, amtMap); } }
          if (toast) toast('🎉 축하해요! 당첨 기록에 넣었어요.');
        } else if (act === 'lose') {
          results[id] = 'lose';
          mineSave(RESULT_KEY, results);
        } else if (act === 'undo') {
          delete results[id];
          mineSave(RESULT_KEY, results);
        } else {
          mineAskAmount(id, mineById()[id]);
        }
        renderMine();
      }
    });
  }

  // 카드의 ⭐ 찜 버튼 연결 + 저장된 찜 상태 반영
  cards.forEach(function (card) {
    var btn = card.querySelector ? card.querySelector('.fav-toggle') : null;
    if (btn) {
      btn.addEventListener('click', function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (ev && ev.stopPropagation) ev.stopPropagation();
        mineToggleFav(cardId(card));
      });
    }
    syncFav(card);
  });
  renderMine();

  /* ▶ 연속 참여 모드(2026-12-25) — 30초 컷·찜 목록을 한 건씩 넘기며 [참여하러 가기] → [완료하고 다음].
     완료는 카드의 ✓ 참여완료와 같은 기록(hanpun_done_ids)에 남는다. */
  var play = {ids: [], i: 0, label: '', doneN: 0, el: null};
  function playEl() {
    if (play.el) return play.el;
    var el = document.createElement('div');
    el.className = 'play';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '연속 참여');
    el.hidden = true;
    el.innerHTML = '<div class="play-sheet"></div>';
    el.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t === el) { playClose(); return; }
      var b = t && t.closest ? t.closest('[data-pl]') : null;
      if (!b) return;
      var act = b.getAttribute('data-pl');
      if (act === 'x') return playClose();
      if (act === 'go') {
        var gid = play.ids[play.i];
        for (var c = 0; c < cards.length; c += 1) {
          if (cardId(cards[c]) === gid) { if (typeof countHit === 'function') countHit(cards[c]); break; }
        }
        return;  // 링크는 새 창으로 그대로 열린다
      }
      if (ev.preventDefault) ev.preventDefault();
      if (act === 'prev' && play.i > 0) play.i -= 1;
      else if (act === 'skip') play.i += 1;
      else if (act === 'done') {
        var id = play.ids[play.i];
        if (id && !doneMap[id]) { mineToggleDone(id, true); play.doneN += 1; }
        play.i += 1;
      } else if (act === 'again') { play.i = 0; play.doneN = 0; }
      playDraw();
    });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && play.el && !play.el.hidden) playClose(); });
    document.body.appendChild(el);
    play.el = el;
    return el;
  }
  function playClose() {
    if (!play.el) return;
    play.el.hidden = true;
    document.documentElement.style.overflow = '';
  }
  function playDraw() {
    var el = playEl();
    var box = el.querySelector('.play-sheet');
    var n = play.ids.length;
    var top = '<div class="play-top"><span class="play-n">' + Math.min(play.i + 1, n) + ' / ' + n + '</span><span>' + mineEsc(play.label) + '</span>'
      + '<button type="button" class="play-x" data-pl="x" aria-label="닫기">✕</button></div>'
      + '<div class="play-bar"><i style="width:' + Math.round(Math.min(play.i, n) / n * 100) + '%"></i></div>';
    if (play.i >= n) {
      box.innerHTML = top + '<div class="play-end">🎉<b>' + n + '건 다 봤어요</b><p>이번에 참여완료 ' + play.doneN + '건을 기록했어요. 발표일은 [발표일] 탭에서 모아 볼 수 있어요.</p>'
        + '<div class="play-acts" style="grid-template-columns:1fr 1fr"><button type="button" data-pl="again">처음부터</button><button type="button" class="is-main" data-pl="x">닫기</button></div></div>';
      return;
    }
    var e = mineById()[play.ids[play.i]] || {};
    var done = !!doneMap[play.ids[play.i]];
    var meta = [];
    meta.push(e.e ? '~' + mineEsc(mineMD(e.e)) + ' 마감' : '상시');
    if (e.a) meta.push('발표 ' + mineEsc(mineMD(e.a)));
    if (done) meta.push('<span class="m-chip done">✓ 이미 참여완료</span>');
    box.innerHTML = top
      + (e.h ? '<p class="play-host">' + mineEsc(e.h) + '</p>' : '')
      + '<h3 class="play-title">' + mineEsc(e.t || '이벤트') + '</h3>'
      + (e.p ? '<p class="play-prize">🎁 ' + mineEsc(e.p) + '</p>' : '')
      + '<p class="play-meta">' + meta.join(' · ') + '</p>'
      + (e.u ? '<a class="play-go" data-pl="go" href="' + mineEsc(e.u) + '" target="_blank" rel="noopener noreferrer">참여하러 가기 ↗</a>' : '')
      + '<div class="play-acts"><button type="button" data-pl="prev"' + (play.i ? '' : ' disabled') + '>← 이전</button>'
      + '<button type="button" data-pl="skip">건너뛰기</button>'
      + '<button type="button" class="is-main" data-pl="done">' + (done ? '다음 →' : '✓ 완료하고 다음') + '</button></div>'
      + (e.l ? '<a class="play-detail" href="' + mineEsc(e.l) + '">참여 방법 자세히 보기</a>' : '');
  }
  function playStart(ids, label) {
    var by = mineById();
    ids = ids.filter(function (id) { return id && by[id] && !by[id].c; });
    if (!ids.length) { if (toast) toast('이어서 할 이벤트가 없어요.'); return; }
    play.ids = ids; play.i = 0; play.label = label; play.doneN = 0;
    playDraw();
    play.el.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    var go = play.el.querySelector('.play-go, [data-pl="done"]');
    if (go && go.focus) { try { go.focus({preventScroll: true}); } catch (e) {} }
  }
  window.HanpunPlay = playStart;
  document.addEventListener('click', function (ev) {
    var b = ev.target && ev.target.closest ? ev.target.closest('[data-play]') : null;
    if (!b) return;
    if (ev.preventDefault) ev.preventDefault();
    var kind = b.getAttribute('data-play');
    var ids = [];
    if (kind === 'quick') {
      var q = document.querySelectorAll('.quick-list [data-id]');
      for (var i = 0; i < q.length; i += 1) ids.push(q[i].getAttribute('data-id'));
      playStart(ids, '⚡ 30초 컷');
    } else if (kind === 'fav') {
      var rows = document.querySelectorAll('#fav-list .mrow');
      for (var j = 0; j < rows.length; j += 1) {
        var rid = rows[j].getAttribute('data-id');
        if (!doneMap[rid]) ids.push(rid);
      }
      playStart(ids, '⭐ 찜');
    }
  });

  /* 🏆 발표 확인 알림 줄(2026-12-11) — 참여완료로 표시한 이벤트가 최근 3일 안에 발표됐으면
     목록 위에 한 줄로 알려 준다(팝업 아님). 당첨 인증을 남긴 건은 빼고, 닫으면 그날은 다시 안 뜬다. */
  (function annBar() {
    if (!grid || !grid.parentNode) return;
    var by = mineById();
    var now = new Date();
    function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
    var today = ymd(now);
    var from = ymd(new Date(now.getTime() - 2 * 86400000));
    try { if (localStorage.getItem('hanpun_annbar_closed') === today) return; } catch (e) {}
    var wins = mineWins();
    var hits = [];
    for (var id in doneMap) {
      if (!Object.prototype.hasOwnProperty.call(doneMap, id) || !doneMap[id]) continue;
      var e = by[id];
      if (!e || !e.a || e.a < from || e.a > today) continue;
      if (wins[id]) continue;
      hits.push(e);
    }
    if (!hits.length) return;
    // 발표일이 오늘인 건 아직 안 났을 수 있다(대개 저녁 발표) — 지난 날짜가 하나라도 있으면 그것만 '났어요',
    // 오늘 것뿐이면 '오늘 발표 예정'으로 쓴다(2026-12-13).
    var past = hits.filter(function (h) { return h.a < today; });
    var announced = past.length > 0;
    if (announced) hits = past;
    var bar = document.createElement('div');
    bar.className = 'ann-bar';
    bar.setAttribute('role', 'status');
    var first = hits[0].t.length > 22 ? hits[0].t.slice(0, 21) + '…' : hits[0].t;
    var label = hits.length > 1 ? '‘' + first + '’ 외 ' + (hits.length - 1) + '건' : '‘' + first + '’';
    bar.innerHTML = '<span>' + (announced ? '🏆 참여한 ' : '📅 참여한 ') + label.replace(/</g, '&lt;')
      + (announced ? ' 발표가 났어요' : ' 오늘 발표 예정이에요') + '</span>' +
      '<a href="#ann">' + (announced ? '당첨 확인하기' : '발표일 보기') + '</a><button type="button" aria-label="오늘은 그만 보기">✕</button>';
    bar.querySelector('button').addEventListener('click', function () {
      bar.parentNode.removeChild(bar);
      try { localStorage.setItem('hanpun_annbar_closed', today); } catch (e) {}
    });
    grid.parentNode.insertBefore(bar, grid);
  })();

  /* ⭐ 찜 마감 알림 줄(2026-12-15) — 찜했지만 아직 참여완료가 아닌 이벤트가 오늘·내일 마감이면
     목록 위에 한 줄로 알려 준다. 닫으면 그날은 다시 안 뜬다. (이 브라우저의 찜 기록만 쓴다) */
  (function favDueBar() {
    if (!grid || !grid.parentNode) return;
    var by = mineById();
    var now = new Date();
    function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
    var today = ymd(now);
    var tomorrow = ymd(new Date(now.getTime() + 86400000));
    try { if (localStorage.getItem('hanpun_favbar_closed') === today) return; } catch (e) {}
    var hits = [];
    for (var id in favMap) {
      if (!Object.prototype.hasOwnProperty.call(favMap, id) || !favMap[id]) continue;
      if (doneMap[id]) continue;
      var e = by[id];
      if (!e || e.c || !e.e || e.e < today || e.e > tomorrow) continue;
      hits.push(e);
    }
    if (!hits.length) return;
    var todayN = hits.filter(function (h) { return h.e === today; }).length;
    var first = hits[0].t.length > 20 ? hits[0].t.slice(0, 19) + '…' : hits[0].t;
    var label = hits.length > 1 ? '‘' + first + '’ 외 ' + (hits.length - 1) + '건' : '‘' + first + '’';
    var bar = document.createElement('div');
    bar.className = 'ann-bar fav-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>⭐ 찜한 ' + label.replace(/</g, '&lt;') + (todayN ? ' 오늘 마감이에요' : ' 내일 마감이에요') + '</span>'
      + '<a href="#mine">찜 보기</a><button type="button" aria-label="오늘은 그만 보기">✕</button>';
    bar.querySelector('button').addEventListener('click', function () {
      bar.parentNode.removeChild(bar);
      try { localStorage.setItem('hanpun_favbar_closed', today); } catch (e) {}
    });
    bar.querySelector('a').addEventListener('click', function () {
      try { sessionStorage.setItem('hanpun_mine_tab', 'fav'); } catch (e) {}
    });
    grid.parentNode.insertBefore(bar, grid);
  })();

  /* 📱 다른 기기와 맞추기(2026-12-12) — 6자리 코드로 찜·참여완료·당첨 기록을 합친다.
     서버(구독 웹앱 '동기화' 탭)는 코드별로 합집합만 쌓는다. 지우기는 기기마다 따로. */
  (function mineSync() {
    var URL = 'https://script.google.com/macros/s/AKfycbwY6ZZ6DudlbVZPjegatFCwNIx5cuHuqzb9409d5-bMTa8M2OjYQd7SGwA59H-F-2I/exec';
    var CODE_KEY = 'hanpun_sync_code';
    var ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var box = document.getElementById('msync');
    if (!box || !window.fetch) return;
    function $(id) { return document.getElementById(id); }
    function code() { try { return localStorage.getItem(CODE_KEY) || ''; } catch (e) { return ''; } }
    function arr(key) { try { var v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
    function pack() {
      var att = mineJson(ATTEST_KEY), wins = [];
      for (var k in att) if (Object.prototype.hasOwnProperty.call(att, k) && att[k] && att[k].win) wins.push(k);
      return { f: arr(FAV_KEY), d: arr(DONE_KEY), w: wins, r: mineResults(), a: mineAmounts() };
    }
    function union(key, ids) {
      var cur = arr(key), seen = {}, added = 0;
      cur.forEach(function (x) { seen[x] = 1; });
      (ids || []).forEach(function (x) { if (typeof x === 'string' && x && !seen[x]) { seen[x] = 1; cur.push(x); added += 1; } });
      if (added) { try { localStorage.setItem(key, JSON.stringify(cur)); } catch (e) {} }
      return added;
    }
    function mergeObj(key, obj) {
      var cur = mineJson(key), added = 0;
      for (var k in (obj || {})) if (Object.prototype.hasOwnProperty.call(obj, k) && cur[k] === undefined) { cur[k] = obj[k]; added += 1; }
      if (added) mineSave(key, cur);
      return added;
    }
    function unpack(data) {
      if (!data) return 0;
      var n = union(FAV_KEY, data.f) + union(DONE_KEY, data.d);
      (data.w || []).forEach(function (id) { if (!(mineJson(ATTEST_KEY)[id] || {}).win) { mineSetWin(id, true); n += 1; } });
      return n + mergeObj(RESULT_KEY, data.r) + mergeObj(AMOUNT_KEY, data.a);
    }
    function call(c) {
      return fetch(URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'sync', code: c, data: pack() }) }).then(function (r) { return r.json(); });
    }
    function note(t) { var el = $('msync-note'); if (el) el.textContent = t; }
    function view() {
      var c = code();
      mineHidden($('msync-off'), !!c);
      mineHidden($('msync-on'), !c);
      mineText($('msync-mine'), c);
    }
    function run(c, quiet) {
      if (!quiet) note('맞추는 중…');
      return call(c).then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || 'fail');
        try { localStorage.setItem(CODE_KEY, c); } catch (e) {}
        var added = unpack(res.data);
        view();
        note('맞췄어요. 다른 기기에서 코드 ' + c + '를 넣으면 같은 기록이 보여요.');
        if (added && !sessionStorage.getItem('hanpun_sync_reload')) {
          sessionStorage.setItem('hanpun_sync_reload', '1');
          location.reload();
        }
      }).catch(function () { if (!quiet) note('지금은 맞추지 못했어요. 잠시 뒤 다시 눌러 주세요.'); });
    }
    $('msync-new').addEventListener('click', function () {
      var c = '';
      for (var i = 0; i < 6; i += 1) c += ABC.charAt(Math.floor(Math.random() * ABC.length));
      run(c);
    });
    $('msync-join').addEventListener('click', function () {
      var c = String(($('msync-code') || {}).value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length !== 6) { note('코드 6자리를 넣어 주세요.'); return; }
      run(c);
    });
    $('msync-now').addEventListener('click', function () { if (code()) run(code()); });
    $('msync-off-btn').addEventListener('click', function () {
      try { localStorage.removeItem(CODE_KEY); } catch (e) {}
      view(); note('이 기기의 연결을 끊었어요. 기록은 이 기기에 그대로 남아요.');
    });
    view();
    if (code()) {
      run(code(), true);
      setTimeout(function () { sessionStorage.removeItem('hanpun_sync_reload'); }, 5000);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && code()) call(code()).catch(function () {}); });
    }
  })();


  /* ---------- 카드별 연결 ---------- */
  cards.forEach(function (card) {
    var btn = card.querySelector('.done-toggle');
    if (btn) {
      btn.addEventListener('click', function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        var id = cardId(card);
        if (!id) return;
        if (doneMap[id]) delete doneMap[id]; else doneMap[id] = true;
        saveMap('localStorage', DONE_KEY, doneMap);
        syncDone(card);
        syncDoneSummary();
        renderMine();   // 내 활동 패널이 열려 있으면 바로 반영
        apply();
      });
    }
    var hideBtn = card.querySelector('.hide-toggle');
    if (hideBtn) {
      hideBtn.addEventListener('click', function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        var id = cardId(card);
        if (!id) return;
        if (hiddenMap[id]) delete hiddenMap[id]; else hiddenMap[id] = true;
        saveMap('localStorage', HIDE_KEY, hiddenMap);
        syncHidden();
        apply();
      });
    }
    var join = card.querySelector('.join');
    if (join) join.addEventListener('click', function () { countHit(card); });
    if (!window.__hpActsDoc) {
      window.__hpActsDoc = true;
      document.addEventListener('click', function (ev) {
        var t = ev && ev.target;
        if (t && t.closest && t.closest('.acts-more')) return;
        var pops = document.querySelectorAll('.acts-pop');
        for (var pi = 0; pi < pops.length; pi += 1) pops[pi].hidden = true;
        var togs = document.querySelectorAll('.acts-toggle');
        for (var ti = 0; ti < togs.length; ti += 1) togs[ti].setAttribute('aria-expanded', 'false');
      });
    }
    var actsBtn = card.querySelector('.acts-toggle');
    var actsPop = card.querySelector('.acts-pop');
    if (actsBtn && actsPop) {
      actsBtn.addEventListener('click', function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var open = actsPop.hidden;
        var pops = document.querySelectorAll('.acts-pop');
        for (var pi = 0; pi < pops.length; pi += 1) pops[pi].hidden = true;
        var togs = document.querySelectorAll('.acts-toggle');
        for (var ti = 0; ti < togs.length; ti += 1) togs[ti].setAttribute('aria-expanded', 'false');
        actsPop.hidden = !open;
        actsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      actsPop.addEventListener('click', function () {
        setTimeout(function () { actsPop.hidden = true; actsBtn.setAttribute('aria-expanded', 'false'); }, 0);
      });
    }
    var shareBtn = card.querySelector('.share');
    if (shareBtn) {
      shareBtn.addEventListener('click', function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        shareCard(shareBtn);
      });
    }
    var repBtn = card.querySelector('.report');
    if (repBtn) {
      repBtn.addEventListener('click', function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        openReport(card, repBtn);
      });
    }
    var aiBtn = card.querySelector('.ai-btn');
    if (aiBtn) {
      aiBtn.addEventListener('click', function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        openAi(card, aiBtn);
      });
    }
    // 카드 바탕을 눌러도 상세페이지로 간다 — 버튼·링크·접이식 팁은 그대로 동작한다.
    card.addEventListener('click', function (ev) {
      var href = card.getAttribute ? card.getAttribute('data-detail') : '';
      if (!href) return;
      var t = ev && ev.target;
      if (!t || !t.closest) return;
      if (t.closest('a,button,summary,details,input,select,textarea,label')) return;
      try { window.location.href = href; } catch (e) {}
    });
    syncDone(card);
  });
  syncDoneSummary();
  syncHidden();

  // '간단 참여 30초 컷' 칩을 누르면 원문으로 가면서 '참여하기'와 같은 카운터를 올린다.
  Array.prototype.slice.call(document.querySelectorAll('.quick-card')).forEach(function (chip) {
    if (chip && chip.addEventListener) chip.addEventListener('click', function () { countHit(chip); });
  });

  sortCards();
  apply();
  syncPrizeChips();
  loadTop();
})();
