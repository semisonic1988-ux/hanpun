
(function () {
  var AI_API = 'https://script.google.com/macros/s/AKfycbzYxJtwcJEQQe1y7CFM8m5jXyUcWla2Tq6AKZkjBIk679ekkEKF7v2f8Fg0vdtRU8Wa/exec';
  var AI_TIMEOUT = 6000;
  var toastEl = document.getElementById('hp-toast');
  var toastTimer = 0;

  function later(fn, ms) { return setTimeout(fn, ms); }
  function toast(text) {
    if (!toastEl) return;
    toastEl.textContent = text;
    if (toastEl.classList) toastEl.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = later(function () {
      if (toastEl.classList) toastEl.classList.remove('is-show');
    }, 2200);
  }

  /* ---------- 참여 카운터(목록 카드와 같은 Google Sheets 카운터) ---------- */
  var body = document.body;
  var heatKey = body ? (body.getAttribute('data-heat-key') || '') : '';
  var eventId = body ? (body.getAttribute('data-event-id') || '') : '';
  function readSeen() {
    try {
      return JSON.parse(sessionStorage.getItem('hanpun_hit_ids') || '[]') || [];
    } catch (e) { return []; }
  }
  function countHit() {
    if (!heatKey || !window.fetch) return;
    var seen = readSeen();
    if (seen.indexOf(eventId) !== -1) return;
    seen.push(eventId);
    try { sessionStorage.setItem('hanpun_hit_ids', JSON.stringify(seen)); } catch (e) {}
    var url = 'https://script.google.com/macros/s/AKfycbx1wd2I9elgmdZREEFL_XO1-Yo-TLj_4N114fOQhHSkkIrBt_YkOeffyUwV5M3NBnDd/exec?mode=hit&key=' + encodeURIComponent(heatKey) + '&t=' + Date.now();
    try { fetch(url, { cache: 'no-store' })['catch'](function () {}); } catch (e) {}
  }
  var join = document.querySelector('.ev-join');
  if (join) join.addEventListener('click', countHit);

  /* ---------- ⭐ 찜 — 목록 카드와 같은 localStorage('hanpun_favs') ---------- */
  var FAV_KEY = 'hanpun_favs';
  var DONE_KEY = 'hanpun_done_ids';
  function readIds(key) {
    try {
      var arr = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function writeIds(key, arr) {
    try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {}
  }
  // 상단 메뉴 '⭐ 내 활동' 배지 — 찜·참여완료를 합친 이벤트 수(목록 페이지와 같은 규칙).
  function updateMineBadge() {
    var el = document.getElementById('nav-mine-n');
    if (!el) return;
    var seen = {};
    var n = 0;
    readIds(FAV_KEY).concat(readIds(DONE_KEY)).forEach(function (id) {
      if (id && !seen[id]) { seen[id] = 1; n += 1; }
    });
    el.textContent = n ? String(n) : '';
    if (n) { el.hidden = false; if (el.removeAttribute) el.removeAttribute('hidden'); }
    else { el.hidden = true; if (el.setAttribute) el.setAttribute('hidden', 'hidden'); }
  }
  var favBtn = document.querySelector('.ev-fav');
  if (favBtn) {
    var favId = favBtn.getAttribute('data-fav-id') || eventId;
    var syncFav = function () {
      var on = readIds(FAV_KEY).indexOf(favId) !== -1;
      favBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      favBtn.setAttribute('aria-label', on ? '찜 해제' : '찜하기');
      favBtn.setAttribute('title', on ? '찜 해제' : '찜하기');
      var label = favBtn.querySelector('span');
      if (label) label.textContent = on ? '찜함' : '찜';
    };
    favBtn.addEventListener('click', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      var arr = readIds(FAV_KEY);
      var at = arr.indexOf(favId);
      if (at >= 0) arr.splice(at, 1); else arr.push(favId);
      writeIds(FAV_KEY, arr);
      syncFav();
      updateMineBadge();
      toast(at >= 0 ? '찜을 해제했어요.' : '⭐ 찜했어요. [내 활동]에서 모아 볼 수 있어요.');
    });
    syncFav();
  }
  /* ---------- ✓ 참여 완료 — 목록 카드와 같은 localStorage('hanpun_done_ids') ---------- */
  var doneBtn = document.querySelector('.ev-done');
  if (doneBtn) {
    var doneId = doneBtn.getAttribute('data-done-id') || eventId;
    var syncDone = function () {
      var on = readIds(DONE_KEY).indexOf(doneId) !== -1;
      doneBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      doneBtn.setAttribute('aria-label', on ? '참여 완료 해제' : '참여 완료로 표시');
      doneBtn.setAttribute('title', on ? '참여 완료 해제' : '참여 완료로 표시 (내 브라우저에만 저장)');
      var label = doneBtn.querySelector('span');
      if (label) label.textContent = on ? '참여함' : '참여완료';
    };
    doneBtn.addEventListener('click', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      var arr = readIds(DONE_KEY);
      var at = arr.indexOf(doneId);
      if (at >= 0) arr.splice(at, 1); else arr.push(doneId);
      writeIds(DONE_KEY, arr);
      syncDone();
      updateMineBadge();
      toast(at >= 0 ? '참여 완료 표시를 해제했어요.' : '✓ 참여 완료로 표시했어요. 목록에서 [미참여만 보기]로 아직 안 한 이벤트만 볼 수 있어요.');
    });
    syncDone();
  }
  updateMineBadge();

  /* ---------- 공유 ---------- */
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }
  var shareBtn = document.querySelector('.ev-share');
  if (shareBtn) shareBtn.addEventListener('click', function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var text = shareBtn.getAttribute('data-share') || '';
    function done(ok) {
      var label = shareBtn.querySelector('span');
      if (label) {
        var old = label.textContent;
        label.textContent = ok ? '복사됨!' : '복사 실패';
        later(function () { label.textContent = old; }, 1600);
      }
      toast(ok ? '공유 문구를 복사했어요.' : '복사하지 못했어요.');
    }
    if (navigator.share) {
      try {
        navigator.share({ title: document.title, text: text }).then(function () {}, function () {
          done(legacyCopy(text));
        });
        return;
      } catch (e) {}
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(legacyCopy(text)); });
      return;
    }
    done(legacyCopy(text));
  });

  /* ---------- AI 답안 ---------- */
  var aiBtn = document.querySelector('.ev-ai');
  var aiModal = document.getElementById('ai-modal');
  var aiEv = document.getElementById('ai-ev');
  var aiLoading = document.getElementById('ai-loading');
  var aiTextBox = document.getElementById('ai-text');
  var aiNote = document.getElementById('ai-note');
  var aiCopyBtn = document.getElementById('ai-copy');
  var aiAgainBtn = document.getElementById('ai-again');
  var aiState = { info: null, text: '', tries: 0, seq: 0 };

  // 실패했을 때 쓰는 기본 문장 — 이벤트가 요구하는 성격(응원·축하·기대·감상·추천·일반)에
  // 맞춰 제목 주제어에 붙인다(목록 카드의 조합형 폴백과 같은 결).
  var ASKS = [
    { key: '응원', words: ['응원', '격려', '힘내', '수고', '파이팅'], lines: ['%T% 잘 되시길 바라는 마음으로 한마디 남깁니다', '%T% 끝까지 응원할게요, 힘내세요'] },
    { key: '축하', words: ['축하', '주년', '개관', '개원', '오픈', '출시', '합격'], lines: ['%T% 소식에 저도 기분이 좋아지네요, 축하드려요', '%T% 앞으로도 좋은 소식 기대할게요'] },
    { key: '기대', words: ['기대평', '기대', '개봉', '공연'], lines: ['%T% 소식에 벌써 기대가 됩니다', '%T% 기다려지는 마음으로 남겨 봅니다'] },
    { key: '감상', words: ['감상', '소감', '후기', '시청', '영상', '보고'], lines: ['%T% 궁금해서 찾아보고 있어요', '%T% 이야기가 인상적이라 오래 기억에 남네요'] },
    { key: '추천', words: ['추천', '맛집', '명소', '여행지', '노래', '곡', '콘텐츠', '강좌'], lines: ['%T% 고민이던 차에 반가운 이벤트네요', '%T% 하나 배워 갑니다, 참고할게요'] },
    { key: '일반', words: [], lines: ['%T% 내용 잘 봤어요', '%T% 소식 반가워서 남겨 봅니다'] }
  ];
  var CLOSERS = [
    '좋은 결과 있으면 좋겠네요.',
    '기대하고 기다려 볼게요.',
    '다른 분들 댓글도 궁금하네요.',
    '좋은 이벤트 마련해 주셔서 감사해요.',
    '마감 전에 다시 확인해 볼게요.'
  ];
  function aiFallback() {
    var info = aiState.info || {};
    var text = [info.title, info.desc, info.steps].join(' ');
    var ask = ASKS[ASKS.length - 1];
    for (var i = 0; i < ASKS.length; i += 1) {
      for (var j = 0; j < ASKS[i].words.length; j += 1) {
        if (text.indexOf(ASKS[i].words[j]) !== -1) { ask = ASKS[i]; i = ASKS.length; break; }
      }
    }
    var topic = (info.title || '').replace(/^\[[^\]]+\]\s*/, '').replace(/\s*이벤트\s*[!！~]*\s*$/, '');
    topic = topic.replace(/[\s,·~!]+$/, '');
    if (topic.length > 22) topic = topic.slice(0, 22).replace(/\s+\S*$/, '');
    var seed = aiState.tries * 7 + topic.length + 3;
    var head = ask.lines[seed % ask.lines.length];
    head = topic ? head.split('%T%').join(topic) : head.split('%T% ').join('').split('%T%').join('');
    var line = head + '. ' + CLOSERS[seed % CLOSERS.length];
    if (line === aiState.text && ask.lines.length > 1) {
      head = ask.lines[(seed + 1) % ask.lines.length];
      head = topic ? head.split('%T%').join(topic) : head.split('%T% ').join('').split('%T%').join('');
      line = head + '. ' + CLOSERS[(seed + 2) % CLOSERS.length];
    }
    aiRender(line, '지금은 AI 대신 기본 문장으로 만들었어요. 다시 뽑기를 누르면 다른 문장이 나와요.');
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
      if (timer) clearTimeout(timer);
      fn();
    }
    if (!window.fetch || !info.title) { finish(aiFallback); return; }
    timer = later(function () { finish(function () { if (seq === aiState.seq) aiFallback(); }); }, AI_TIMEOUT);
    var qs = '?n=' + aiState.tries
      + '&title=' + encodeURIComponent(info.title)
      + '&organizer=' + encodeURIComponent(info.host || '')
      + '&kind=' + encodeURIComponent(info.kind || '')
      + '&prize=' + encodeURIComponent(info.prize || '')
      + '&tip=' + encodeURIComponent(info.tip || '')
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
  function closeAi() {
    if (!aiModal) return;
    aiState.seq += 1;
    aiModal.hidden = true;
    if (document.body && document.body.classList) document.body.classList.remove('ai-open');
    document.removeEventListener('keydown', onAiKey);
    if (aiBtn && aiBtn.classList) aiBtn.classList.remove('is-loading');
  }
  function onAiKey(ev) { if (ev && ev.key === 'Escape') closeAi(); }
  function openAi() {
    if (!aiModal || !aiBtn) return;
    function get(name) { return (aiBtn.getAttribute(name) || '').trim(); }
    aiState.info = {
      title: get('data-ai-title'), host: get('data-ai-host'), kind: get('data-ai-kind'),
      prize: get('data-ai-prize'), tip: get('data-ai-tip'),
      steps: get('data-ai-steps'), desc: get('data-ai-desc')
    };
    aiState.text = '';
    aiState.tries = 0;
    var bits = [];
    if (aiState.info.host) bits.push(aiState.info.host);
    if (aiState.info.kind) bits.push(aiState.info.kind);
    if (aiState.info.prize) bits.push(aiState.info.prize);
    if (aiEv) aiEv.textContent = bits.join(' · ');
    if (aiTextBox) { aiTextBox.textContent = ''; aiTextBox.hidden = true; }
    if (aiNote) aiNote.textContent = '';
    if (aiAgainBtn) aiAgainBtn.disabled = false;
    if (aiCopyBtn) aiCopyBtn.disabled = true;
    aiModal.hidden = false;
    if (document.body && document.body.classList) document.body.classList.add('ai-open');
    document.addEventListener('keydown', onAiKey);
    if (aiBtn.classList) aiBtn.classList.add('is-loading');
    aiRequest();
  }
  function copyAi() {
    if (!aiState.text) return;
    var label = aiCopyBtn ? aiCopyBtn.querySelector('span') : null;
    function flash(ok) {
      if (label) {
        label.textContent = ok ? '복사했어요!' : '복사 실패';
        later(function () { label.textContent = '복사하기'; }, 1600);
      }
      if (ok) toast('댓글을 복사했어요. 붙여 넣어 확인해 보세요.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(aiState.text).then(function () { flash(true); }, function () { flash(legacyCopy(aiState.text)); });
      return;
    }
    flash(legacyCopy(aiState.text));
  }
  if (aiBtn && aiModal) {
    aiBtn.addEventListener('click', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      openAi();
    });
    var aiX = document.getElementById('ai-x');
    if (aiX) aiX.addEventListener('click', closeAi);
    aiModal.addEventListener('click', function (ev) { if (ev && ev.target === aiModal) closeAi(); });
    if (aiCopyBtn) aiCopyBtn.addEventListener('click', copyAi);
    if (aiAgainBtn) aiAgainBtn.addEventListener('click', function () { aiRequest(); });
  }
})();
