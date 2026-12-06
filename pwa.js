/* 한푼줍줍 웹 푸시(PWA) 알림 — 버튼 · 구독 · 안내 모달
 *
 * 서버비 0원 구조: 구독 정보는 Google Apps Script 웹앱이 Google Sheets에 저장하고,
 * 발송은 서버의 web_push_sender.py가 한다. 여기서는 브라우저 구독만 만든다.
 */
(function () {
  'use strict';

  var VAPID_PUBLIC_KEY = 'BBjtupXRkMo7014_oN8rxHLUX-4PjJSxcZt7knbf__EeMyjXbQ8mRmX4TTjQ8Y_BOoYv82iUX-rP3kqyAxQDK5w';
  var SUBSCRIBE_URL = 'https://script.google.com/macros/s/AKfycbwY6ZZ6DudlbVZPjegatFCwNIx5cuHuqzb9409d5-bMTa8M2OjYQd7SGwA59H-F-2I/exec';
  var STATE_KEY = 'hanpun_push_state';   // {on:true, subId:'', ts:0}
  var PENDING_KEY = 'hanpun_push_pending'; // 서버 등록 실패 시 재시도용 JSON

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
  function setState(on, denied) {
    triggers.forEach(function (btn) {
      var label = btn.querySelector('.push-btn-label');
      var icon = btn.querySelector('.push-btn-ico');
      var offText = btn.getAttribute('data-off') || '알림 받기';
      btn.hidden = false;
      btn.classList.toggle('is-on', !!on);
      btn.classList.toggle('is-denied', !!denied);
      if (label) {
        label.textContent = on ? (btn.getAttribute('data-on') || '알림 켜짐')
          : (denied ? '알림 차단됨' : offText);
      }
      if (icon) icon.textContent = denied && !on ? '🔕' : '🔔';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = on ? '알림이 켜져 있어요. 다시 누르면 끌 수 있어요.'
        : (denied ? '브라우저에서 알림이 차단되어 있어요.' : '새 이벤트 알림을 받아 보세요.');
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
    el._t = setTimeout(function () { el.classList.remove('is-show'); }, 3200);
  }

  function modal(opts) {
    closeModal();
    var wrap = document.createElement('div');
    wrap.className = 'push-modal';
    wrap.id = 'push-modal';
    var card = document.createElement('div');
    card.className = 'push-modal-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'push-modal-title');

    var h = document.createElement('h2');
    h.className = 'push-modal-title';
    h.id = 'push-modal-title';
    h.textContent = opts.title;
    card.appendChild(h);

    var body = document.createElement('div');
    body.className = 'push-modal-body';
    body.innerHTML = opts.html || '';
    card.appendChild(body);

    var actions = document.createElement('div');
    actions.className = 'push-modal-actions';
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'push-modal-btn' + (a.primary ? ' is-primary' : '');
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
    var first = actions.querySelector('.is-primary') || actions.firstChild;
    if (first && first.focus) first.focus();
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

  /* ---------------------------------------------------------------- 안내 문구 */
  function guideIOS() {
    modal({
      title: '아이폰은 홈 화면에 추가한 뒤 켤 수 있어요',
      html: '<p>사파리 하단의 공유 버튼 <b>⬆️</b>을 누르고 <b>‘홈 화면에 추가’</b>를 선택해 주세요.</p>' +
        '<p>홈 화면의 <b>한푼줍줍</b> 앱을 열고 <b>[🔔 알림 받기]</b>를 누르면 푸시 알림을 받을 수 있어요.</p>' +
        '<p class="push-muted">iOS 16.4 이상에서 지원됩니다. (구버전은 알림을 받을 수 없어요.)</p>',
      actions: [{ text: '알겠어요', primary: true }]
    });
  }

  function guideDenied() {
    modal({
      title: '브라우저에서 알림이 꺼져 있어요',
      html: '<p>주소창 옆의 자물쇠(또는 <b>aA</b>) 버튼 → <b>알림</b>에서 <b>허용</b>으로 바꿔 주세요.</p>' +
        '<p>아이폰은 <b>설정 → 알림 → 한푼줍줍</b>에서 알림을 켤 수 있어요.</p>' +
        '<p class="push-muted">바꾼 뒤 페이지를 새로 고치고 다시 눌러 주세요.</p>',
      actions: [{ text: '확인', primary: true }]
    });
  }

  function guideUnsupported() {
    modal({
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

  function saveSubscription(sub) {
    var payload = {
      action: 'subscribe',
      endpoint: sub.endpoint,
      keys: { p256dh: b64url(sub.getKey('p256dh')), auth: b64url(sub.getKey('auth')) },
      ua: ua.slice(0, 380)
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

  function subscribe() {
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
        return saveSubscription(sub).then(function (sent) {
          setLocal({ on: true, ts: Date.now(), endpoint: sub.endpoint });
          setState(true, false);
          toast(sent
            ? '알림을 켰어요! 새 이벤트가 올라오면 알려 드릴게요.'
            : '알림은 켜졌어요. 서버 등록은 조금 뒤 다시 시도할게요.');
          return sent;
        });
      });
  }

  function unsubscribe(sub) {
    return sub.unsubscribe()
      .then(function () {
        var body = { action: 'unsubscribe', endpoint: sub.endpoint };
        return post(body).catch(function () {});
      })
      .then(function () {
        setLocal({ on: false, ts: Date.now() });
        setState(false, false);
        toast('알림을 껐어요.');
      })
      .catch(function () {
        toast('알림을 끄지 못했어요. 잠시 뒤 다시 시도해 주세요.');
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
      if (sub && Notification.permission === 'granted') {
        busy = false;
        setBusy(false);
        modal({
          title: '알림이 켜져 있어요',
          html: '<p>새 이벤트가 올라오면 이 브라우저로 알려 드려요.</p>' +
            '<p class="push-muted">알림을 그만 받으려면 ‘알림 끄기’를 눌러 주세요.</p>',
          actions: [
            { text: '알림 끄기', onClick: function () { unsubscribe(sub); } },
            { text: '그대로 두기', primary: true }
          ]
        });
        return null;
      }
      var perm = Notification.requestPermission();
      return Promise.resolve(perm).then(function (result) {
        if (result !== 'granted') {
          busy = false;
          setBusy(false);
          setState(false, result === 'denied');
          if (result === 'denied') guideDenied();
          else toast('알림을 허용해야 새 이벤트를 알려 드릴 수 있어요.');
          return null;
        }
        return subscribe()
          .catch(function (err) {
            toast('알림을 켜지 못했어요: ' + (err && err.message ? err.message : '알 수 없는 오류'));
          })
          .then(function () {
            busy = false;
            setBusy(false);
          });
      });
    }).catch(function () {
      busy = false;
      setBusy(false);
    });
  }

  function setBusy(state) {
    triggers.forEach(function (el) { el.classList.toggle('is-busy', !!state); });
  }

  triggers.forEach(function (el) { el.addEventListener('click', onClick); });

  /* ---------------------------------------------------------------- 초기화 */
  if (!supported && !isIOS) {
    triggers.forEach(function (el) { el.hidden = true; });
    return;
  }
  if (!supported && isIOS) {
    setState(false, false);
    return;
  }

  setState(!!getLocal().on, Notification.permission === 'denied');

  existingSubscription().then(function (sub) {
    var on = !!sub && Notification.permission === 'granted';
    if (on) setLocal({ on: true, ts: getLocal().ts || Date.now(), endpoint: sub.endpoint });
    setState(on, Notification.permission === 'denied');
    /* 이전 등록이 실패해 남아 있으면 조용히 한 번 더 시도 */
    var pending = null;
    try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) {}
    if (pending && on) {
      post(pending).then(function () {
        try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
      }).catch(function () {});
    }
  });

  /* ---------------------------------------------------------------- 스타일 */
  function injectStyles() {
    if (document.getElementById('push-styles')) return;
    var css = ''
      + '.push-btn{flex-shrink:0;display:inline-flex;align-items:center;gap:6px;padding:9px 14px;border-radius:999px;'
      + 'border:1px solid #dcd9fb;background:#fff;color:#4f46e5;font:inherit;font-size:13px;font-weight:700;'
      + 'letter-spacing:-0.01em;white-space:nowrap;cursor:pointer;transition:background .15s,border-color .15s,color .15s,box-shadow .15s}'
      + '.push-btn:hover{background:#f5f4ff;border-color:#c7c2f9}'
      + '.push-btn:focus-visible{outline:3px solid rgba(79,70,229,.45);outline-offset:2px}'
      + '.push-btn .push-btn-ico{font-size:14px;line-height:1}'
      + '.push-btn.is-on{background:linear-gradient(135deg,#4f46e5,#6d4bd8);border-color:transparent;color:#fff;'
      + 'box-shadow:0 8px 16px -10px rgba(67,56,202,.85)}'
      + '.push-btn.is-on:hover{filter:brightness(1.05);background:linear-gradient(135deg,#4f46e5,#6d4bd8)}'
      + '.push-btn.is-denied{color:#767c8c;border-color:#e2e4ec;background:#f7f8fc}'
      + '.push-btn.is-busy{opacity:.7;cursor:progress}'
      + '.push-btn-wide{display:flex;width:100%;justify-content:center;gap:7px;padding:11px 14px;border-radius:12px;'
      + 'border-color:transparent;background:linear-gradient(135deg,#4f46e5,#6d4bd8);color:#fff;font-size:13px;'
      + 'box-shadow:0 10px 20px -14px rgba(67,56,202,.9)}'
      + '.push-btn-wide:hover{filter:brightness(1.06);background:linear-gradient(135deg,#4f46e5,#6d4bd8)}'
      + '.push-btn-wide.is-on{background:#fff;border-color:#cfd0fb;color:#4f46e5;box-shadow:none}'
      + '.push-btn-wide.is-on:hover{background:#f7f7ff}'
      + '.push-btn-wide.is-denied{background:#f7f8fc;border-color:#e2e4ec;color:#767c8c;box-shadow:none}'
      + '.push-btn-wide .push-btn-ico{font-size:15px}'
      + '@media (max-width:720px){.push-btn{padding:9px 12px;font-size:12px;margin-left:auto;min-height:40px;min-width:40px;justify-content:center}'
      + ' .push-btn .push-btn-label{display:none}'
      + ' .push-btn.is-on .push-btn-label{display:inline}'
      + ' .push-btn-wide{margin-left:0;width:100%;padding:11px 14px}'
      + ' .push-btn-wide .push-btn-label{display:inline}}'
      + '@media (max-width:380px){.push-btn:not(.push-btn-wide) .push-btn-label{display:none!important}}'
      + '.push-toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,16px);z-index:1200;max-width:min(92vw,420px);'
      + 'padding:12px 18px;border-radius:14px;background:#15171c;color:#fff;font-size:13.5px;line-height:1.45;'
      + 'font-weight:600;letter-spacing:-0.01em;box-shadow:0 18px 40px -18px rgba(0,0,0,.6);opacity:0;'
      + 'pointer-events:none;transition:opacity .2s ease,transform .2s ease;text-align:center}'
      + '.push-toast.is-show{opacity:1;transform:translate(-50%,0)}'
      + '.push-modal{position:fixed;inset:0;z-index:1300;display:grid;place-items:center;padding:18px;'
      + 'background:rgba(15,17,26,.52);backdrop-filter:blur(2px);animation:push-fade .16s ease}'
      + '.push-modal-card{width:min(100%,360px);background:#fff;border-radius:20px;padding:22px 20px 18px;'
      + 'box-shadow:0 30px 60px -30px rgba(12,14,25,.6);animation:push-pop .18s ease}'
      + '.push-modal-title{margin:0 0 10px;font-size:16.5px;font-weight:800;letter-spacing:-0.03em;color:#15171c;line-height:1.35}'
      + '.push-modal-body p{margin:0 0 9px;font-size:13.5px;line-height:1.65;color:#3f4451;letter-spacing:-0.01em}'
      + '.push-modal-body p:last-child{margin-bottom:0}'
      + '.push-modal-body b{color:#15171c}'
      + '.push-modal-body .push-muted{font-size:12.5px;color:#767c8c}'
      + '.push-modal-actions{display:flex;gap:8px;margin-top:16px;justify-content:flex-end;flex-wrap:wrap}'
      + '.push-modal-btn{flex:1 1 auto;min-width:104px;padding:11px 14px;border-radius:12px;border:1px solid #e6e8ef;'
      + 'background:#fff;color:#3f4451;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer}'
      + '.push-modal-btn:hover{background:#f7f8fc}'
      + '.push-modal-btn.is-primary{border-color:transparent;background:linear-gradient(135deg,#4f46e5,#6d4bd8);color:#fff}'
      + '.push-modal-btn:focus-visible{outline:3px solid rgba(79,70,229,.45);outline-offset:2px}'
      + 'body.push-modal-open{overflow:hidden}'
      + '@keyframes push-fade{from{opacity:0}to{opacity:1}}'
      + '@keyframes push-pop{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}'
      + '@media (prefers-reduced-motion:reduce){.push-modal,.push-modal-card{animation:none}}';
    var style = document.createElement('style');
    style.id = 'push-styles';
    style.textContent = css;
    document.head.appendChild(style);
  }
})();
