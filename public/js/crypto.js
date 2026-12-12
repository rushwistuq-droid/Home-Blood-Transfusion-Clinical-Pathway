/* ブラウザ内の暗号化（AES-256-GCM）。合言葉と鍵はサーバーに送らない。
 * - 合言葉 → PBKDF2(SHA-256, 60万回, サーバーの salt) → AES鍵（取り出し不可の形でこの端末に保存）
 * - 症例ごとに、症例ID を認証付きデータ（AAD）に含める＝別の症例の暗号文とすり替えても復号できない
 */
(function (root) {
  'use strict';
  var subtle = root.crypto.subtle;
  var te = new TextEncoder(), td = new TextDecoder();
  var ITER = 600000;

  function b64(buf) { var b = new Uint8Array(buf), s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var bin = atob(s), o = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; }

  function deriveKey(passphrase, saltB64) {
    return subtle.importKey('raw', te.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: ITER }, base,
        { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); // extractable=false：鍵そのものは取り出せない
    });
  }
  function encrypt(key, obj, aad) {
    var iv = root.crypto.getRandomValues(new Uint8Array(12));
    return subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: te.encode(aad) }, key, te.encode(JSON.stringify(obj))).then(function (ct) {
      return 'v1.' + b64(iv) + '.' + b64(ct);
    });
  }
  function decrypt(key, str, aad) {
    var p = String(str).split('.');
    if (p.length !== 3 || p[0] !== 'v1') return Promise.reject(new Error('format'));
    return subtle.decrypt({ name: 'AES-GCM', iv: unb64(p[1]), additionalData: te.encode(aad) }, key, unb64(p[2])).then(function (pt) {
      return JSON.parse(td.decode(pt));
    });
  }

  // 合言葉が合っているかの確認用（サーバーに「暗号化した既知の文」を1つ置く）
  var CHECK_AAD = 'meta-check';
  function makeCheck(key) { return encrypt(key, { ok: 'htx-key-check' }, CHECK_AAD); }
  function verifyCheck(key, check) {
    return decrypt(key, check, CHECK_AAD).then(function (o) { return !!o && o.ok === 'htx-key-check'; }, function () { return false; });
  }

  // 端末への鍵の保存（IndexedDB。ブラウザのない環境では何もしない）
  function idb() {
    return new Promise(function (res, rej) {
      if (!root.indexedDB) return rej(new Error('no idb'));
      var q = root.indexedDB.open('htx-keys', 1);
      q.onupgradeneeded = function () { q.result.createObjectStore('k'); };
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { rej(q.error); };
    });
  }
  function idbDo(mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction('k', mode), r = fn(tx.objectStore('k'));
        tx.oncomplete = function () { res(r && r.result); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  function saveKey(key) { return idbDo('readwrite', function (s) { return s.put(key, 'main'); }).catch(function () {}); }
  function loadKey() { return idbDo('readonly', function (s) { return s.get('main'); }).then(function (k) { return k || null; }, function () { return null; }); }
  function clearKey() { return idbDo('readwrite', function (s) { return s.delete('main'); }).catch(function () {}); }

  root.HTXCrypto = { deriveKey: deriveKey, encrypt: encrypt, decrypt: decrypt, makeCheck: makeCheck, verifyCheck: verifyCheck, saveKey: saveKey, loadKey: loadKey, clearKey: clearKey };
})(typeof window !== 'undefined' ? window : globalThis);
