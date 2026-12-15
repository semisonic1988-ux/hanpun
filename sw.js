/* 한푼줍줍 서비스 워커 — 웹 푸시 수신·알림 클릭 처리
 * 구독 등록은 pwa.js가 담당하고, 여기서는 알림 표시와 클릭 이동만 한다.
 */
'use strict';

var VAPID_PUBLIC_KEY = 'BBjtupXRkMo7014_oN8rxHLUX-4PjJSxcZt7knbf__EeMyjXbQ8mRmX4TTjQ8Y_BOoYv82iUX-rP3kqyAxQDK5w';
var SUBSCRIBE_URL = 'https://script.google.com/macros/s/AKfycbwY6ZZ6DudlbVZPjegatFCwNIx5cuHuqzb9409d5-bMTa8M2OjYQd7SGwA59H-F-2I/exec';

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

function urlB64ToUint8Array(base64String) {
  var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  var raw = atob(base64);
  var out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; ++i) out[i] = raw.charCodeAt(i);
  return out;
}

self.addEventListener('push', function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    try {
      var text = event.data ? event.data.text() : '';
      data = text ? { body: text } : {};
    } catch (e2) {
      data = {};
    }
  }
  var title = data.title || '한푼줍줍';
  var options = {
    body: data.body || '새 이벤트가 올라왔어요.',
    icon: data.icon || '/icon-192.png',
    badge: data.badge || '/icon-192.png',
    lang: 'ko',
    data: { url: data.url || '/' }
  };
  if (data.tag) options.tag = data.tag;
  // ⭐ 저녁 '마감 임박' 알림(2026-12-10): data.closing = {'오늘': [이벤트id…], '내일': [이벤트id…]}.
  // 찜한 이벤트가 끼어 있으면 '찜한 이벤트 N건 오늘 마감'으로 바꿔 보여 주고 ⭐ 내 활동 화면을 연다
  // (찜 목록은 pwa.js가 Cache Storage에 복사해 둔다 — 서비스 워커는 localStorage를 못 읽는다).
  if (data.closing && typeof data.closing === 'object') {
    event.waitUntil(
      caches.open('hanpun-state')
        .then(function (cache) {
          // 찜 중에서 이미 참여완료로 표시한 이벤트는 빼고 센다(2026-12-15)
          return Promise.all([cache.match('/__hanpun_favs'), cache.match('/__hanpun_done')]);
        })
        .then(function (res) {
          return Promise.all(res.map(function (r) { return r ? r.json().catch(function () { return []; }) : []; }));
        })
        .catch(function () { return [[], []]; })
        .then(function (lists) {
          var done = Array.isArray(lists[1]) ? lists[1] : [];
          var favs = (Array.isArray(lists[0]) ? lists[0] : []).filter(function (id) { return done.indexOf(id) < 0; });
          var days = ['오늘', '내일'];
          for (var d = 0; d < days.length; d++) {
            var ids = data.closing[days[d]] || [];
            var hits = favs.filter(function (id) { return ids.indexOf(id) >= 0; });
            if (hits.length) {
              title = '⭐ 찜한 이벤트 ' + hits.length + '건 ' + days[d] + ' 마감';
              options.body = '찜해 둔 이벤트가 ' + days[d] + ' 마감돼요 — 잊지 말고 참여하세요!';
              options.data = { url: '/#mine' };
              break;
            }
          }
          return self.registration.showNotification(title, options);
        })
    );
    return;
  }
  // 🏆 아침 알림의 오늘 발표 목록(2026-12-11): data.announce = [이벤트id…].
  // 참여완료로 표시한 이벤트가 끼어 있으면 '참여한 이벤트 N건 오늘 발표'로 바꿔 보여 준다.
  if (Array.isArray(data.announce) && data.announce.length) {
    event.waitUntil(
      caches.open('hanpun-state')
        .then(function (cache) {
          // 참여완료 + 찜(2026-12-12) — 둘 중 하나라도 표시한 이벤트
          return Promise.all([cache.match('/__hanpun_done'), cache.match('/__hanpun_favs')]);
        })
        .then(function (res) {
          return Promise.all(res.map(function (r) { return r ? r.json().catch(function () { return []; }) : []; }));
        })
        .catch(function () { return [[], []]; })
        .then(function (lists) {
          var mine = [];
          lists.forEach(function (l) { (Array.isArray(l) ? l : []).forEach(function (id) { if (mine.indexOf(id) < 0) mine.push(id); }); });
          var hits = mine.filter(function (id) { return data.announce.indexOf(id) >= 0; });
          if (hits.length) {
            title = '🏆 내 이벤트 ' + hits.length + '건 오늘 발표';
            options.body = '당첨됐는지 확인해 보세요 — 내 활동에서 바로 볼 수 있어요.';
            options.data = { url: '/#mine' };
          }
          return self.registration.showNotification(title, options);
        })
    );
    return;
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || '/';
  try {
    target = new URL(target, self.location.origin).href;
  } catch (e) {
    target = self.location.origin + '/';
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var client = list[i];
        if ('focus' in client) {
          try {
            if (new URL(client.url).origin === self.location.origin) {
              if ('navigate' in client) return client.navigate(target).then(function (c) { return c.focus(); });
              return client.focus();
            }
          } catch (e) { /* ignore */ }
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
      return undefined;
    })
  );
});

/* 푸시 서비스가 구독을 갱신/폐기하면 새 구독을 만들어 서버에 다시 알린다. */
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    self.registration.pushManager
      .subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlB64ToUint8Array(VAPID_PUBLIC_KEY)
      })
      .then(function (sub) {
        return fetch(SUBSCRIBE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'subscribe',
            endpoint: sub.endpoint,
            keys: {
              p256dh: btoa(String.fromCharCode.apply(null, new Uint8Array(sub.getKey('p256dh'))))
                .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
              auth: btoa(String.fromCharCode.apply(null, new Uint8Array(sub.getKey('auth'))))
                .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
            },
            ua: 'sw-resubscribe'
          })
        });
      })
      .catch(function () { /* 다음 방문에서 pwa.js가 다시 시도한다 */ })
  );
});
