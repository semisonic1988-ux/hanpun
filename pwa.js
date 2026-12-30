/* 한푼줍줍 웹 푸시(PWA) 알림 — 버튼 · 구독 · 알림 빈도 선택 · 안내 모달(바텀시트)
 *
 * 서버비 0원 구조: 구독 정보는 Google Apps Script 웹앱이 Google Sheets에 저장하고,
 * 발송은 서버의 web_push_sender.py가 한다. 여기서는 브라우저 구독만 만든다.
 *
 * 알림 빈도(mode): 'daily'(하루 2번 요약, 기본) | 'realtime'(새 이벤트 즉시)
 */
(function () {
  'use strict';

  var VAPID_PUBLIC_KEY = 'BBjtupXRkMo7014_oN8rxHLUX-4PjJSxcZt7knbf__EeMyjXbQ8mRmX4TTjQ8Y_BOoYv82iUX-rP3kqyAxQDK5w';
  var SUBSCRIBE_URL = 'https://script.google.com/macros/s/AKfycbwY6ZZ6DudlbVZPjegatFCwNIx5cuHuqzb9409d5-bMTa8M2OjYQd7SGwA59H-F-2I/exec';
  var STATE_KEY = 'hanpun_push_state';   // {on:true, mode:'daily'|'realtime', subId:'', ts:0}
  var PENDING_KEY = 'hanpun_push_pending'; // 서버 등록 실패 시 재시도용 JSON
  var KEYWORDS_KEY = 'hanpun_push_keywords'; // 관심 키워드(쉼표로 이은 문자열, 2026-12-11)

  /* 관심 키워드: 새 글 제목·경품에 이 단어가 있으면 '하루 2번 요약' 구독자에게도 바로 알린다.
   * 쉼표로 나눠 최대 5개, 한 단어 1~15자. 구독 정보와 함께 구독 시트에 저장된다(알림 보내는 데만 쓴다). */
  function normalizeKeywords(text) {
    var out = [];
    String(text || '').split(/[,，]/).forEach(function (w) {
      w = w.replace(/[<>"'&]/g, '').trim();
      if (w && w.length <= 15 && out.indexOf(w) < 0 && out.length < 5) out.push(w);
    });
    return out.join(',');
  }
  function getKeywords() {
    try { return normalizeKeywords(localStorage.getItem(KEYWORDS_KEY) || ''); } catch (e) { return ''; }
  }
  function rememberKeywords() {
    var input = document.getElementById('push-kw');
    if (!input) return;
    try { localStorage.setItem(KEYWORDS_KEY, normalizeKeywords(input.value)); } catch (e) {}
    var urgent = document.getElementById('push-urgent');
    if (urgent) { try { localStorage.setItem(URGENT_KEY, urgent.checked ? '1' : '0'); } catch (e) {} }
  }

  /* ⏰ 급한 선착순 즉시 알림(2026-12-13): 인원이 적거나 여는 시각이 정해진 선착순은 '하루 2번 요약'이어도
   * 바로 알린다(밤 10시~아침 8시 제외, 하루 3번까지). 기본은 켬, 끄면 '0'. */
  var URGENT_KEY = 'hanpun_push_urgent';
  function getUrgent() {
    try { return localStorage.getItem(URGENT_KEY) !== '0'; } catch (e) { return true; }
  }

  var MODE_DAILY = 'daily';
  var MODE_REALTIME = 'realtime';
  var MODES = {};
  MODES[MODE_DAILY] = {
    title: '하루 2번 요약',
    desc: '오전 9시 오늘의 3분 컷 · 오후 6시 마감 임박',
    toast: '알림을 하루 2번 요약으로 설정했어요.'
  };
  MODES[MODE_REALTIME] = {
    title: '새 이벤트 즉시 알림',
    desc: '새 이벤트가 올라올 때마다 바로 알림',
    toast: '알림을 새 이벤트 즉시 알림으로 설정했어요.'
  };

  /* ⭐ 찜 목록을 서비스 워커가 읽을 수 있는 곳(Cache Storage)에 복사한다(2026-12-10).
   * 서비스 워커는 localStorage를 못 읽는다 — 저녁 '마감 임박' 알림에서 찜한 이벤트를 골라 알려 주려고. */
  function syncFavs() {
    if (!('caches' in window)) return;
    var favs = '[]';
    try { favs = localStorage.getItem('hanpun_favs') || '[]'; } catch (e) { return; }
    // 참여완료 id도 함께 — 아침 알림의 '참여한 이벤트 오늘 발표'에 쓴다(2026-12-11)
    var done = '[]';
    try { done = localStorage.getItem('hanpun_done_ids') || '[]'; } catch (e) { /* 무시 */ }
    caches.open('hanpun-state').then(function (cache) {
      return Promise.all([
        cache.put('/__hanpun_favs', new Response(favs, { headers: { 'Content-Type': 'application/json' } })),
        cache.put('/__hanpun_done', new Response(done, { headers: { 'Content-Type': 'application/json' } }))
      ]);
    }).catch(function () { /* 저장 불가 환경 무시 */ });
  }
  syncFavs();
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.fav-toggle, [data-fav], .done-toggle, [data-mact]')) setTimeout(syncFavs, 60);
  }, true);
  document.addEventListener('visibilitychange', function () { if (document.hidden) syncFavs(); });

  var triggers = Array.prototype.slice.call(document.querySelectorAll('[data-push-toggle]'));
  if (!triggers.length) return;

  var ua = navigator.userAgent || '';
  var isIOS = /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isStandalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  var supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  var busy = false;

  injectStyles();

  /* ---------------------------------------------------------------- 상태 표시 */
  function normalizeMode(mode) {
    return String(mode || '').toLowerCase() === MODE_REALTIME ? MODE_REALTIME : MODE_DAILY;
  }

  function setState(on, denied, mode) {
    var current = normalizeMode(mode === undefined ? getLocal().mode : mode);
    triggers.forEach(function (btn) {
      var label = btn.querySelector('.push-btn-label');
      var offText = btn.getAttribute('data-off') || '알림 받기';
      btn.hidden = false;
      btn.classList.toggle('is-on', !!on);
      btn.classList.toggle('is-denied', !on && !!denied);
      btn.setAttribute('data-mode', on ? current : '');
      if (label) {
        label.textContent = on ? (btn.getAttribute('data-on') || '알림 켜짐')
          : (denied ? '알림 차단됨' : offText);
      }
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = on
        ? '알림이 켜져 있어요 · ' + MODES[current].title + '. 다시 누르면 빈도 변경·해지할 수 있어요.'
        : (denied ? '브라우저에서 알림이 차단되어 있어요.'
          : '새 이벤트 알림을 받아 보세요. 하루 2번 요약 또는 즉시 알림 중 고를 수 있어요.');
    });
  }

  function getLocal() {
    try { return JSON.parse(localStorage.getItem(STATE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function setLocal(obj) {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(obj)); } catch (e) { /* 저장 불가 환경 무시 */ }
  }

  function urlB64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; ++i) out[i] = raw.charCodeAt(i);
    return out;
  }

  function b64url(buffer) {
    var bytes = new Uint8Array(buffer);
    var str = '';
    for (var i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
    return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function post(body) {
    return fetch(SUBSCRIBE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (res) { return res.ok ? res.text() : Promise.reject(new Error('HTTP ' + res.status)); });
  }

  /* ---------------------------------------------------------------- 토스트 · 모달 */
  function toast(message) {
    var el = document.getElementById('push-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'push-toast';
      el.className = 'push-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('is-show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('is-show'); }, 3400);
  }

  /* opts: {title, html, actions:[{text, primary, danger, variant, onClick, close}], sheet, onMount(card)} */
  function modal(opts) {
    closeModal();
    var wrap = document.createElement('div');
    wrap.className = 'push-modal' + (opts.sheet ? ' is-sheet' : '');
    wrap.id = 'push-modal';

    var card = document.createElement('div');
    card.className = 'push-modal-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'push-modal-title');

    var handle = document.createElement('div');
    handle.className = 'push-sheet-handle';
    handle.setAttribute('aria-hidden', 'true');
    card.appendChild(handle);

    var h = document.createElement('h2');
    h.className = 'push-modal-title';
    h.id = 'push-modal-title';
    h.textContent = opts.title;
    card.appendChild(h);

    if (opts.html) {
      var body = document.createElement('div');
      body.className = 'push-modal-body';
      body.innerHTML = opts.html;
      card.appendChild(body);
    }

    var actions = document.createElement('div');
    actions.className = 'push-modal-actions';
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'push-modal-btn'
        + (a.primary ? ' is-primary' : '')
        + (a.danger ? ' is-danger' : '');
      b.textContent = a.text;
      b.addEventListener('click', function () {
        if (a.onClick) a.onClick();
        if (a.close !== false) closeModal();
      });
      actions.appendChild(b);
    });
    if (!opts.actions || !opts.actions.length) {
      var ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'push-modal-btn is-primary';
      ok.textContent = '확인';
      ok.addEventListener('click', closeModal);
      actions.appendChild(ok);
    }
    card.appendChild(actions);
    wrap.appendChild(card);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeModal(); });
    document.body.appendChild(wrap);
    document.addEventListener('keydown', onKey);
    if (opts.onMount) opts.onMount(card);
    var first = actions.querySelector('.is-primary') || actions.firstChild;
    if (first && first.focus) { try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); } }
    document.body.classList.add('push-modal-open');
  }

  function onKey(e) {
    if (e.key === 'Escape') closeModal();
  }

  function closeModal() {
    var el = document.getElementById('push-modal');
    if (el && el.parentNode) el.parentNode.removeChild(el);
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('push-modal-open');
  }

  /* ---------------------------------------------------------------- 알림 빈도 선택 */
  function modeOptionsHtml(selected) {
    var html = '<div class="push-modes" role="radiogroup" aria-label="알림 받는 빈도">';
    [MODE_DAILY, MODE_REALTIME].forEach(function (mode) {
      var info = MODES[mode];
      var on = selected === mode;
      html += '<button type="button" class="push-mode" role="radio" data-mode="' + mode + '"'
        + ' aria-checked="' + (on ? 'true' : 'false') + '" tabindex="' + (on ? '0' : '-1') + '">'
        + '<span class="push-mode-radio" aria-hidden="true"></span>'
        + '<span class="push-mode-text"><b>' + info.title + '</b><span>' + info.desc + '</span></span>'
        + (mode === MODE_DAILY ? '<span class="push-mode-badge">추천</span>' : '')
        + '</button>';
    });
    html += '</div>';
    return html;
  }

  function openModeSheet(sub) {
    var current = normalizeMode(getLocal().mode);
    var subscribed = !!sub;
    var picked = { mode: current };

    modal({
      sheet: true,
      title: subscribed ? '알림 설정' : '어떻게 알려 드릴까요?',
      html: '<p class="push-lead">' + (subscribed
        ? '지금 <b>' + MODES[current].title + '</b>(으)로 켜져 있어요. 빈도를 바꾸거나 알림을 끌 수 있어요.'
        : '원하는 방식 하나만 고르면 돼요. 나중에 언제든 바꿀 수 있어요.')
        + '</p>' + modeOptionsHtml(current)
        + '<label class="push-kw"><b>관심 키워드 <small>(선택)</small></b>'
        + '<span>새 이벤트 제목·경품에 이 단어가 있으면 빈도와 상관없이 바로 알려 드려요. 쉼표로 구분, 최대 5개.</span>'
        + '<input id="push-kw" type="text" maxlength="80" autocomplete="off" placeholder="예: 스타벅스, 네이버페이" value="'
        + getKeywords().replace(/,/g, ', ') + '"></label>'
        + '<label class="push-urgent"><input id="push-urgent" type="checkbox"' + (getUrgent() ? ' checked' : '') + '>'
        + '<span><b>⏰ 급한 선착순은 바로 받기</b>'
        + '<small>인원이 적어 금방 끝나는 선착순은 하루 2번 요약이어도 바로 알려 드려요. 밤 10시~아침 8시는 빼고, 하루 3번까지만.</small></span></label>'
        // 시험 알림용 '알림 번호'(구독 주소 끝 12글자). 홈 화면 앱은 주소창이 없어 여기서 보여 준다(2026-12-13).
        // 평소엔 숨기고, 창 제목을 5번 연달아 누르면 보인다(운영자 점검용).
        + (subscribed ? '<p class="push-code" hidden>알림 번호 <b>' + sub.endpoint.slice(-12).replace(/[<>&"]/g, '') + '</b></p>' : ''),
      actions: subscribed ? [
        { text: '알림 끄기', danger: true, onClick: function () { unsubscribe(sub); } },
        { text: '저장', primary: true, onClick: function () { rememberKeywords(); applyMode(sub, picked.mode); } }
      ] : [
        { text: '나중에' },
        { text: '알림 켜기', primary: true, onClick: function () { rememberKeywords(); requestAndSubscribe(picked.mode); } }
      ],
      onMount: function (card) {
        wireModeButtons(card, picked, current);
        var code = card.querySelector('.push-code');
        var title = card.querySelector('.push-modal-title');
        if (code && title) {
          var taps = 0, tapTimer = 0;
          title.addEventListener('click', function () {
            taps += 1;
            clearTimeout(tapTimer);
            tapTimer = setTimeout(function () { taps = 0; }, 1500);
            if (taps >= 5) code.hidden = false;
          });
        }
      }
    });
  }

  function wireModeButtons(card, picked, current) {
    var buttons = Array.prototype.slice.call(card.querySelectorAll('.push-mode'));
    function select(mode) {
      picked.mode = mode;
      buttons.forEach(function (b) {
        var on = b.getAttribute('data-mode') === mode;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.setAttribute('tabindex', on ? '0' : '-1');
      });
    }
    buttons.forEach(function (b, idx) {
      b.addEventListener('click', function () { select(b.getAttribute('data-mode')); });
      b.addEventListener('keydown', function (ev) {
        if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
        if (ev.preventDefault) ev.preventDefault();
        var next = buttons[(idx + (ev.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length];
        select(next.getAttribute('data-mode'));
        if (next.focus) next.focus();
      });
    });
    select(current);
  }

  /* ---------------------------------------------------------------- 안내 문구 */
  function guideIOS() {
    modal({
      sheet: true,
      title: '아이폰은 홈 화면에 추가한 뒤 켤 수 있어요',
      html: '<p>사파리 하단의 공유 버튼 <b>⬆️</b>을 누르고 <b>‘홈 화면에 추가’</b>를 선택해 주세요.</p>' +
        '<p>홈 화면의 <b>한푼줍줍</b> 앱을 열고 <b>[알림 받기]</b>를 누르면 하루 2번 요약 또는 새 이벤트 즉시 알림을 고를 수 있어요.</p>' +
        '<p class="push-muted">iOS 16.4 이상에서 지원됩니다. (구버전은 알림을 받을 수 없어요.)</p>',
      actions: [{ text: '알겠어요', primary: true }]
    });
  }

  function guideDenied() {
    modal({
      sheet: true,
      title: '브라우저에서 알림이 꺼져 있어요',
      html: '<p>주소창 옆의 자물쇠(또는 <b>aA</b>) 버튼 → <b>알림</b>에서 <b>허용</b>으로 바꿔 주세요.</p>' +
        '<p>아이폰은 <b>설정 → 알림 → 한푼줍줍</b>에서 알림을 켤 수 있어요.</p>' +
        '<p class="push-muted">바꾼 뒤 페이지를 새로 고치고 다시 눌러 주세요.</p>',
      actions: [{ text: '확인', primary: true }]
    });
  }

  function guideUnsupported() {
    modal({
      sheet: true,
      title: '이 브라우저에서는 알림을 켤 수 없어요',
      html: '<p>크롬·엣지·삼성 인터넷·사파리(iOS 16.4+)에서 알림을 받을 수 있어요.</p>' +
        '<p>지금은 텔레그램 채널 <b>@eventhanpun</b>으로도 새 이벤트 알림을 받아 볼 수 있어요.</p>',
      actions: [{ text: '확인', primary: true }]
    });
  }

  /* ---------------------------------------------------------------- 구독 흐름 */
  function registerSW() {
    return navigator.serviceWorker.register('/sw.js').then(function (reg) {
      return navigator.serviceWorker.ready.then(function () { return reg; });
    });
  }

  function existingSubscription() {
    if (!supported) return Promise.resolve(null);
    return registerSW()
      .then(function (reg) { return reg.pushManager.getSubscription(); })
      .catch(function () { return null; });
  }

  function saveSubscription(sub, mode) {
    var payload = {
      action: 'subscribe',
      endpoint: sub.endpoint,
      keys: { p256dh: b64url(sub.getKey('p256dh')), auth: b64url(sub.getKey('auth')) },
      ua: ua.slice(0, 380),
      mode: normalizeMode(mode),
      keywords: getKeywords(),
      urgent: getUrgent() ? '1' : '0'
    };
    return post(payload)
      .then(function () {
        try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
        return true;
      })
      .catch(function () {
        try { localStorage.setItem(PENDING_KEY, JSON.stringify(payload)); } catch (e) {}
        return false;
      });
  }

  function subscribe(mode) {
    var chosen = normalizeMode(mode);
    return registerSW()
      .then(function (reg) {
        return reg.pushManager.getSubscription().then(function (sub) {
          if (sub) return sub;
          return reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlB64ToUint8Array(VAPID_PUBLIC_KEY)
          });
        });
      })
      .then(function (sub) {
        return saveSubscription(sub, chosen).then(function (sent) {
          setLocal({ on: true, mode: chosen, ts: Date.now(), endpoint: sub.endpoint });
          setState(true, false, chosen);
          toast(sent
            ? '알림을 켰어요! ' + MODES[chosen].title + '(으)로 알려 드릴게요.'
            : '알림은 켜졌어요. 서버 등록은 조금 뒤 다시 시도할게요.');
          return sent;
        });
      });
  }

  function applyMode(sub, mode) {
    var chosen = normalizeMode(mode);
    return saveSubscription(sub, chosen).then(function (sent) {
      setLocal({ on: true, mode: chosen, ts: Date.now(), endpoint: sub.endpoint });
      setState(true, false, chosen);
      toast(sent ? MODES[chosen].toast : '설정은 저장했어요. 서버 반영은 조금 뒤 다시 시도할게요.');
      return sent;
    });
  }

  function unsubscribe(sub) {
    return sub.unsubscribe()
      .then(function () {
        var body = { action: 'unsubscribe', endpoint: sub.endpoint };
        return post(body).catch(function () {});
      })
      .then(function () {
        setLocal({ on: false, mode: normalizeMode(getLocal().mode), ts: Date.now() });
        setState(false, false);
        toast('알림을 껐어요.');
      })
      .catch(function () {
        toast('알림을 끄지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      });
  }

  function requestAndSubscribe(mode) {
    var chosen = normalizeMode(mode);
    var perm = Notification.requestPermission();
    return Promise.resolve(perm).then(function (result) {
      if (result !== 'granted') {
        setState(false, result === 'denied');
        if (result === 'denied') guideDenied();
        else toast('알림을 허용해야 새 이벤트를 알려 드릴 수 있어요.');
        return null;
      }
      return subscribe(chosen).catch(function (err) {
        toast('알림을 켜지 못했어요: ' + (err && err.message ? err.message : '알 수 없는 오류'));
      });
    });
  }

  function onClick() {
    if (busy) return;

    /* 아이폰 사파리(앱으로 열지 않은 상태): 홈 화면 추가 안내 */
    if (isIOS && !isStandalone) {
      guideIOS();
      return;
    }
    if (!supported) {
      guideUnsupported();
      return;
    }
    if (Notification.permission === 'denied') {
      guideDenied();
      return;
    }

    busy = true;
    setBusy(true);
    existingSubscription().then(function (sub) {
      busy = false;
      setBusy(false);
      openModeSheet(sub && Notification.permission === 'granted' ? sub : null);
    }).catch(function () {
      busy = false;
      setBusy(false);
      openModeSheet(null);
    });
  }

  function setBusy(state) {
    triggers.forEach(function (el) { el.classList.toggle('is-busy', !!state); });
  }

  triggers.forEach(function (el) { el.addEventListener('click', onClick); });

  /* 🔔 찜·참여완료를 누른 순간 알림을 권한다(2026-12-12) — 다시 올 이유를 만든다.
   * 첫 화면을 가리는 팝업이 아니라 화면 아래 작은 줄. 알림이 이미 켜져 있거나 차단됐거나,
   * 7일 안에 한 번 권했으면 띄우지 않는다. '알림 받기'는 기존 알림 설정 창을 연다. */
  var OFFER_KEY = 'hanpun_push_offer_at';
  function annLabel(btn) {
    var card = btn.closest ? btn.closest('.card') : null;
    var raw = card ? (card.getAttribute('data-ann') || '') : '';
    if (!card) {
      var dd = document.querySelector('.ev-meta dd.announce, dd.announce');
      raw = dd ? (dd.textContent || '').trim() : '';
    }
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    return m ? (+m[2]) + '/' + (+m[3]) : raw.slice(0, 12);
  }
  // 주소에 ?pushdebug 를 붙이면 권유 줄이 안 뜬 이유를 화면 아래에 보여 준다(휴대폰 점검용)
  var DEBUG = /pushdebug/.test(location.search + location.hash);
  // 시험 알림용(2026-12-13): ?pushdebug 화면 맨 위에 이 기기의 '내 알림 번호'(구독 주소 끝 12글자)를 보여 준다.
  // 스타일 주입·서비스 워커 준비와 상관없이 늘 뜨도록 인라인 스타일로 그리고, 4초 안에 답이 없으면 그렇다고 적는다.
  function showDebugCode() {
    var box = document.createElement('div');
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(8px + env(safe-area-inset-top,0px));z-index:2147483647;'
      + 'padding:12px 14px;border-radius:12px;background:#111827;color:#fff;font:600 15px/1.5 system-ui,sans-serif;'
      + 'text-align:center;user-select:all;-webkit-user-select:all;box-shadow:0 10px 30px rgba(0,0,0,.35)';
    box.textContent = '알림 번호 확인 중…';
    document.body.appendChild(box);
    function say(text) { box.textContent = text; }
    if (!supported) {
      say(isIOS ? '이 화면에서는 알림을 쓸 수 없어요. 홈 화면에 추가한 한푼줍줍 앱에서 이 주소를 열어 주세요.'
                : '이 브라우저는 웹 알림을 지원하지 않아요.');
      return;
    }
    var done = false;
    setTimeout(function () { if (!done) say('알림 정보를 4초 안에 못 읽었어요. 새로고침해 주세요.'); }, 4000);
    navigator.serviceWorker.getRegistration('/').then(function (reg) {
      return reg ? reg.pushManager.getSubscription() : null;
    }).then(function (sub) {
      done = true;
      say(sub ? '내 알림 번호: ' + sub.endpoint.slice(-12) : '이 기기는 알림이 꺼져 있어요. 알림을 켠 뒤 다시 열어 주세요.');
    }).catch(function (err) {
      done = true;
      say('알림 정보를 못 읽었어요: ' + (err && err.message || err));
    });
  }
  if (DEBUG) {
    if (document.body) showDebugCode();
    else document.addEventListener('DOMContentLoaded', showDebugCode);
  }
  function skipOffer(reason) {
    if (!DEBUG) return;
    var box = document.createElement('div');
    box.className = 'push-offer';
    box.textContent = '[알림 권유 안 뜸] ' + reason;
    document.body.appendChild(box);
    setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 6000);
  }
  function offerPush(btn, isDone) {
    if (getLocal().on) return skipOffer('이 브라우저에서 알림이 이미 켜져 있음');
    if (supported && Notification.permission === 'denied') return skipOffer('알림 권한이 차단됨');
    if (!supported && !isIOS) return skipOffer('이 브라우저는 웹 알림 미지원');
    try {
      var last = +(localStorage.getItem(OFFER_KEY) || 0);
      if (!DEBUG && Date.now() - last < 7 * 86400000) return skipOffer('7일 안에 이미 한 번 권함');
      localStorage.setItem(OFFER_KEY, String(Date.now()));
    } catch (e) { return; }
    var ann = annLabel(btn);
    var text = ann
      ? '🏆 발표일(' + ann + ') 아침에 "당첨 확인하세요" 알려 드릴까요?'
      : (isDone ? '🏆 발표가 나면 아침에 알려 드릴까요?' : '⏰ 찜한 이벤트가 마감되기 전날 저녁에 알려 드릴까요?');
    var bar = document.getElementById('push-offer');
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
    bar = document.createElement('div');
    bar.id = 'push-offer';
    bar.className = 'push-offer';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span></span><button type="button" class="po-yes">알림 받기</button><button type="button" class="po-no" aria-label="닫기">괜찮아요</button>';
    bar.querySelector('span').textContent = text;
    bar.querySelector('.po-yes').addEventListener('click', function () {
      if (bar.parentNode) bar.parentNode.removeChild(bar);
      onClick();
    });
    bar.querySelector('.po-no').addEventListener('click', function () {
      if (bar.parentNode) bar.parentNode.removeChild(bar);
    });
    document.body.appendChild(bar);
    setTimeout(function () { if (bar.parentNode) bar.parentNode.removeChild(bar); }, 15000);
  }
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('.fav-toggle, .ev-fav, .ev-done, .done-toggle, [data-mact]') : null;
    if (!btn) return;
    setTimeout(function () {
      // 켜는 쪽으로 누른 경우만(해제할 때는 권하지 않는다)
      if (btn.getAttribute('aria-pressed') !== 'true') return skipOffer('찜/완료를 끄는 쪽으로 누름 (aria-pressed=' + btn.getAttribute('aria-pressed') + ')');
      offerPush(btn, /done/.test(btn.className) || btn.getAttribute('data-mact') === 'done');
    }, 120);
  }, true);  // 찜 버튼이 전파를 막으므로 캡처 단계에서 듣는다

  /* ---------------------------------------------------------------- 초기화 */
  if (!supported && !isIOS) {
    triggers.forEach(function (el) { el.hidden = true; });
    return;
  }
  if (!supported && isIOS) {
    setState(false, false);
    return;
  }

  var local = getLocal();
  setState(!!local.on, Notification.permission === 'denied', local.mode);

  existingSubscription().then(function (sub) {
    var on = !!sub && Notification.permission === 'granted';
    if (on) setLocal({ on: true, mode: normalizeMode(local.mode), ts: local.ts || Date.now(), endpoint: sub.endpoint });
    setState(on, Notification.permission === 'denied', local.mode);
    /* 이전 등록이 실패해 남아 있으면 조용히 한 번 더 시도 */
    var pending = null;
    try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) {}
    if (pending && on) {
      post(pending).then(function () {
        try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
        if (pending.mode) {
          setLocal({ on: true, mode: normalizeMode(pending.mode), ts: Date.now(), endpoint: sub.endpoint });
          setState(true, false, pending.mode);
        }
      }).catch(function () {});
    }
  });

  /* ---------------------------------------------------------------- 스타일 */
  function injectStyles() {
    if (document.getElementById('push-styles')) return;
    var css = ''
      /* --- 버튼 공통 --- */
      + '.push-btn{flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;gap:6px;'
      + 'padding:0 13px;min-height:36px;border-radius:999px;border:1px solid #ddd9fb;background:#fff;color:#4f46e5;'
      + 'font:inherit;font-size:12.5px;font-weight:700;letter-spacing:-0.01em;white-space:nowrap;cursor:pointer;'
      + 'box-shadow:0 1px 2px rgba(18,20,29,.04);transition:background .16s,border-color .16s,color .16s,box-shadow .16s}'
      + '.push-btn:hover{background:#f6f5ff;border-color:#c9c4f8;box-shadow:0 2px 6px -3px rgba(79,70,229,.35)}'
      + '.push-btn:focus-visible{outline:3px solid rgba(79,70,229,.45);outline-offset:2px}'
      + '.push-btn .push-btn-ico{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;flex:0 0 auto}'
      + '.push-btn .pbi{display:block;width:16px;height:16px}'
      + '.push-btn .pbi-on,.push-btn .pbi-off{display:none}'
      + '.push-btn.is-on{background:linear-gradient(135deg,#4f46e5,#6d4bd8);border-color:transparent;color:#fff;'
      + 'box-shadow:0 8px 16px -10px rgba(67,56,202,.85)}'
      + '.push-btn.is-on:hover{filter:brightness(1.05);background:linear-gradient(135deg,#4f46e5,#6d4bd8)}'
      + '.push-btn.is-on .pbi-bell{display:none}'
      + '.push-btn.is-on .pbi-on{display:block}'
      + '.push-btn.is-denied{color:#6b7280;border-color:#e4e6ee;background:#f5f6fa;box-shadow:none}'
      + '.push-btn.is-denied:hover{background:#eef0f6;border-color:#d8dbe6;color:#4b5563}'
      + '.push-btn.is-denied .pbi-bell{display:none}'
      + '.push-btn.is-denied .pbi-off{display:block}'
      + '.push-btn.is-busy{opacity:.72;cursor:progress}'
      /* --- 사이드바 카드용 넓은 버튼 --- */
      + '.push-btn-wide{display:flex;width:100%;min-height:40px;justify-content:center;gap:7px;padding:0 14px;border-radius:10px;'
      + 'border-color:transparent;background:linear-gradient(135deg,#4f46e5,#6d4bd8);color:#fff;font-size:12.5px;'
      + 'box-shadow:0 10px 20px -14px rgba(67,56,202,.9)}'
      + '.push-btn-wide:hover{filter:brightness(1.06);background:linear-gradient(135deg,#4f46e5,#6d4bd8)}'
      + '.push-btn-wide.is-on{background:#f5f4ff;border-color:#cfc9fb;color:#4338ca;box-shadow:none}'
      + '.push-btn-wide.is-on:hover{background:#eeecff}'
      + '.push-btn-wide.is-denied{background:#f5f6fa;border-color:#e4e6ee;color:#6b7280;box-shadow:none}'
      + '.push-btn-wide .push-btn-ico,.push-btn-wide .pbi{width:15px;height:15px}'
      /* --- 모바일 헤더: 컴팩트 필 --- */
      + '@media (max-width:720px){.push-btn{padding:0 11px;min-height:34px;font-size:12px;gap:5px}'
      + '.push-btn .push-btn-ico,.push-btn .pbi{width:15px;height:15px}'
      + '.push-btn-wide{min-height:42px;padding:0 14px;border-radius:11px;font-size:13px;width:100%}}'
      + '@media (max-width:360px){.push-btn{padding:0 9px}}'
      + '@media (max-width:340px){.push-btn:not(.push-btn-wide) .push-btn-label{display:none}'
      + '.push-btn:not(.push-btn-wide){width:36px;padding:0}}'
      /* --- 토스트 --- */
      + '.push-toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,16px);z-index:1200;max-width:min(92vw,420px);'
      + 'padding:12px 18px;border-radius:14px;background:#15171c;color:#fff;font-size:13.5px;line-height:1.45;'
      + 'font-weight:600;letter-spacing:-0.01em;box-shadow:0 18px 40px -18px rgba(0,0,0,.6);opacity:0;'
      + 'pointer-events:none;transition:opacity .2s ease,transform .2s ease;text-align:center}'
      + '.push-toast.is-show{opacity:1;transform:translate(-50%,0)}'
      /* --- 모달(데스크톱은 중앙, 모바일은 바텀시트) --- */
      + '.push-modal{position:fixed;inset:0;z-index:1300;display:grid;place-items:center;padding:18px;'
      + 'background:rgba(15,17,26,.52);backdrop-filter:blur(2px);animation:push-fade .16s ease}'
      + '.push-modal-card{width:min(100%,380px);max-height:88vh;overflow:auto;background:#fff;border-radius:20px;padding:22px 20px 18px;'
      + 'box-shadow:0 30px 60px -30px rgba(12,14,25,.6);animation:push-pop .18s ease}'
      + '.push-sheet-handle{display:none;width:42px;height:4.5px;border-radius:999px;background:#dcdfe8;margin:0 auto 14px}'
      + '.push-modal.is-sheet{place-items:end center;padding:0}'
      + '.push-modal.is-sheet .push-modal-card{width:min(100%,520px);border-radius:22px 22px 0 0;'
      + 'padding:10px 20px calc(16px + env(safe-area-inset-bottom));animation:push-sheet-up .28s cubic-bezier(.22,.9,.24,1)}'
      + '.push-modal.is-sheet .push-sheet-handle{display:block}'
      + '.push-modal-title{margin:0 0 10px;font-size:16.5px;font-weight:800;letter-spacing:-0.03em;color:#15171c;line-height:1.35}'
      + '.push-modal-body p{margin:0 0 9px;font-size:13.5px;line-height:1.65;color:#3f4451;letter-spacing:-0.01em}'
      + '.push-modal-body p:last-child{margin-bottom:0}'
      + '.push-modal-body b{color:#15171c}'
      + '.push-modal-body .push-muted{font-size:12.5px;color:#767c8c}'
      + '.push-lead{margin:0 0 4px!important;color:#4b5160!important;font-size:13px!important;line-height:1.6!important}'
      + '.push-modes{display:flex;flex-direction:column;gap:8px;margin:12px 0 2px}'
      + '.push-offer{position:fixed;left:50%;bottom:calc(76px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:8px;'
      + 'width:min(560px,calc(100% - 24px));padding:10px 12px;border-radius:14px;background:#1f2233;color:#fff;font-size:13px;font-weight:700;line-height:1.4;box-shadow:0 8px 24px rgba(20,20,40,.25)}'
      + '.push-offer span{flex:1 1 auto;min-width:0}'
      + '.push-offer button{flex:0 0 auto;border:0;border-radius:9px;font:inherit;font-size:12.5px;font-weight:800;cursor:pointer;padding:7px 10px}'
      + '.push-offer .po-yes{background:#fff;color:#1f2233}'
      + '.push-offer .po-no{background:transparent;color:#c9ccda;padding:7px 4px}'
      + '.push-kw{display:flex;flex-direction:column;gap:4px;margin:14px 0 2px;font-size:13px}'
      + '.push-urgent{display:flex;gap:10px;align-items:flex-start;margin:12px 0 2px;font-size:13px;cursor:pointer}'
      + '.push-urgent input{width:20px;height:20px;margin:1px 0 0;flex:none;accent-color:#4f46e5}'
      + '.push-urgent span{display:flex;flex-direction:column;gap:3px}'
      + '.push-urgent small{color:#6b7080;font-size:12px;line-height:1.45;font-weight:400}'
      + '.push-code{margin:12px 0 0;font-size:11.5px;color:#8a8fa0;text-align:center}'
      + '.push-code b{font-family:ui-monospace,monospace;letter-spacing:.04em;user-select:all;-webkit-user-select:all}'
      + '.push-kw span{color:#6b7080;font-size:12px;line-height:1.45}'
      + '.push-kw small{color:#8a8fa0;font-weight:600}'
      + '.push-kw input{height:40px;padding:0 12px;border:1px solid #d9dce6;border-radius:10px;font:inherit;font-size:14px}'
      + '.push-mode{display:flex;align-items:flex-start;gap:10px;width:100%;padding:12px 13px;border:1px solid #e5e7f0;'
      + 'border-radius:14px;background:#fff;text-align:left;font:inherit;cursor:pointer;'
      + 'transition:border-color .15s,background .15s,box-shadow .15s}'
      + '.push-mode:hover{background:#f9f9ff;border-color:#d3d1f8}'
      + '.push-mode:focus-visible{outline:3px solid rgba(79,70,229,.35);outline-offset:2px}'
      + '.push-mode-radio{position:relative;flex:0 0 auto;width:18px;height:18px;margin-top:1px;border-radius:50%;'
      + 'border:1.5px solid #cdd1dd;background:#fff;transition:border-color .15s,background .15s}'
      + '.push-mode[aria-checked="true"]{border-color:#4f46e5;background:#f5f4ff;box-shadow:0 0 0 3px rgba(79,70,229,.10)}'
      + '.push-mode[aria-checked="true"] .push-mode-radio{border-color:#4f46e5;background:#4f46e5}'
      + '.push-mode[aria-checked="true"] .push-mode-radio::after{content:"";position:absolute;left:50%;top:50%;'
      + 'width:6px;height:6px;border-radius:50%;background:#fff;transform:translate(-50%,-50%)}'
      + '.push-mode-text{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}'
      + '.push-mode-text b{font-size:13.5px;font-weight:800;color:#15171c;letter-spacing:-0.02em;line-height:1.4}'
      + '.push-mode-text span{font-size:12px;line-height:1.5;color:#6b7280;letter-spacing:-0.01em}'
      + '.push-mode-badge{flex:0 0 auto;align-self:center;padding:3px 7px;border-radius:999px;background:#eef2ff;'
      + 'color:#4338ca;font-size:10.5px;font-weight:800;letter-spacing:-0.01em}'
      + '.push-modal-actions{display:flex;gap:8px;margin-top:16px;justify-content:flex-end;flex-wrap:wrap}'
      + '.push-modal-btn{flex:1 1 auto;min-width:104px;min-height:44px;padding:11px 14px;border-radius:12px;border:1px solid #e6e8ef;'
      + 'background:#fff;color:#3f4451;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer}'
      + '.push-modal-btn:hover{background:#f7f8fc}'
      + '.push-modal-btn.is-primary{border-color:transparent;background:linear-gradient(135deg,#4f46e5,#6d4bd8);color:#fff}'
      + '.push-modal-btn.is-danger{border-color:#f2d4d4;background:#fff;color:#b91c1c}'
      + '.push-modal-btn.is-danger:hover{background:#fef4f4}'
      + '.push-modal-btn:focus-visible{outline:3px solid rgba(79,70,229,.45);outline-offset:2px}'
      + 'body.push-modal-open{overflow:hidden}'
      + '@keyframes push-fade{from{opacity:0}to{opacity:1}}'
      + '@keyframes push-pop{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}'
      + '@keyframes push-sheet-up{from{transform:translateY(102%)}to{transform:none}}'
      /* 모바일은 어떤 모달이든 바텀시트로 */
      + '@media (max-width:720px){.push-modal{place-items:end center;padding:0}'
      + '.push-modal .push-modal-card{width:100%;max-width:560px;border-radius:22px 22px 0 0;'
      + 'padding:10px 18px calc(16px + env(safe-area-inset-bottom));animation:push-sheet-up .28s cubic-bezier(.22,.9,.24,1)}'
      + '.push-modal .push-sheet-handle{display:block}'
      + '.push-modal-title{font-size:16px;padding-right:4px}}'
      + '@media (prefers-reduced-motion:reduce){.push-modal,.push-modal-card{animation:none}}';
    var style = document.createElement('style');
    style.id = 'push-styles';
    style.textContent = css;
    document.head.appendChild(style);
  }
})();
