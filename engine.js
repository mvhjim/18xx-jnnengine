/*!
 * JNN-Engine — a game window for 18xx.games that can also make your moves
 * Copyright (C) 2026 jimiste
 * https://github.com/mvhjim/18xx-jnnengine
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of
 * the GNU General Public License as published by the Free Software Foundation, either version 3
 * of the License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
 * without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
 * See the GNU General Public License for more details: <https://www.gnu.org/licenses/>.
 *
 * Runs on an 18xx.games game page (started from a bookmark) and opens its own window.
 * It contains no game logic of its own: it loads the released 18xx-JNNstats code (JNN-API)
 * and the site's own rules engine. Moves are tried on a copy of the game first and sent to
 * 18xx.games only when sending is switched on, it is your move, and you confirm.
 *
 * Map of this file, top to bottom:
 *   start-up      which release to run, then load 18xx-JNNstats as a library (JNN-API)
 *   helpers       Opal helpers: talking to the rules engine (Ruby compiled to JavaScript)
 *   moves         every choice the rules allow now, built as a move the site accepts
 *   learning      what a move changes, warnings, help texts
 *   sending       the send switch, the request to 18xx.games, working beside 18xx-JNNstats
 *   reports       problem reports and the automatic option test
 *   board         board moves, the board drawing, its extra views, routes and tile earnings
 *   window        confirm and message boxes, drawing the window, the live loop
 */
(function () {
  'use strict';
  var VERSION = '0.9.0';
  // Started from @main (an older bookmark)? The CDN can keep serving an old copy of @main for hours, so ask
  // version.js which release is current and load exactly that one (a release at a fixed version never goes stale).
  var ME = (document.currentScript && document.currentScript.src) || '';
  if (/18xx-jnnengine@main\//.test(ME) && window.__jnnEngineHop !== 2) {
    var tgt0 = window.__jnnEngineTarget,
      CDN0 = 'https://cdn.jsdelivr.net/gh/mvhjim/18xx-jnnengine@';
    var add0 = function (src, hop) {
      window.__jnnEngineHop = hop;
      window.__jnnEngineTarget = tgt0;
      var s0 = document.createElement('script');
      s0.src = src;
      s0.onerror = function () {
        if (hop === 3) add0(ME, 2);
      };
      document.head.appendChild(s0);
    };
    var v0 = document.createElement('script');
    v0.src = CDN0 + 'main/version.js?t=' + Date.now();
    v0.onload = function () {
      var sha = window.__jnnEngineSha;
      if (sha && /^[0-9a-f]{7,40}$/.test(sha) && window.__jnnEngineLatest && window.__jnnEngineLatest !== VERSION)
        add0(CDN0 + sha + '/engine.js', 3);
      else add0(ME, 2);
    };
    v0.onerror = function () {
      add0(ME, 2);
    };
    document.head.appendChild(v0);
    return;
  }
  window.__jnnEngineHop = 0;
  var API_MAJOR = '1'; // the JNN-API major version this code is written for
  var API_MIN = '1.1'; // the oldest minor version it can use
  var FALLBACK_SHA = '8317a841c453a876c4bd25d8b8a7efc5e017885b'; // an 18xx-JNNstats release known to work, used if the latest is incompatible
  var STATS_CDN = 'https://cdn.jsdelivr.net/gh/mvhjim/18xx-jnnstats@';
  var REFRESH_MS = 60000; // backup check only; new moves arrive through the site's own push channel
  // Titles tested with JNN-Engine. Others are shown, but sending moves (in later versions) stays off.
  var SUPPORTED = ['1817', '1846', '1862', 'The Old Prince 1871', '1849: Kingdom of the Two Sicilies'];

  var E = (window.__jnnEngine = window.__jnnEngine || {});
  if (E.timer) clearInterval(E.timer);
  var w = window.__jnnEngineTarget || E.win;
  window.__jnnEngineTarget = null;
  var m = /\/game\/(\d+)/.exec(location.pathname),
    gid = m && m[1];
  if (!gid || typeof Opal === 'undefined' || !Opal.Engine) {
    alert('JNN-Engine: open a game on 18xx.games first, then click the bookmark.');
    return;
  }
  // On a phone JNN-Engine covers the game page instead of opening a window: phones pause pages in background
  // tabs, and the game page is what brings in the live moves. The bookmark asks for this on touch screens.
  var OVERLAY = !!window.__jnnEngineOverlay,
    TOUCH = !!(window.matchMedia && matchMedia('(pointer:coarse)').matches);
  window.__jnnEngineOverlay = false;
  if (OVERLAY && (!w || w.closed || !w.frameElement)) w = makeOverlay();
  E.overlay = OVERLAY;
  if (!w || w.closed) {
    alert('JNN-Engine: the window was blocked. Allow pop-ups for 18xx.games and click the bookmark again.');
    return;
  }
  E.win = w;
  E.gid = gid;

  // a full-screen layer over the game page, holding JNN-Engine's own document
  function makeOverlay() {
    var old = document.getElementById('jnn-overlay');
    if (old) old.remove();
    var f = document.createElement('iframe');
    f.id = 'jnn-overlay';
    f.title = 'JNN-Engine';
    f.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;z-index:2147483647;background:#fff';
    document.body.appendChild(f);
    document.documentElement.style.overflow = 'hidden'; // the game page behind does not scroll
    return f.contentWindow;
  }
  // close the layer and stop following the game; the 18xx.games page is underneath, as it was
  function closeOverlay() {
    [E.timer, E.leanTimer, E.bTimer].forEach(function (x) {
      if (x) clearInterval(x);
    });
    E.timer = null;
    try {
      if (E.subFn && window.MessageBus) window.MessageBus.unsubscribe('/game/' + gid, E.subFn);
    } catch (e) {}
    E.subFn = null;
    if (E.visFn) document.removeEventListener('visibilitychange', E.visFn);
    E.visFn = null;
    var f = document.getElementById('jnn-overlay');
    if (f) f.remove();
    document.documentElement.style.overflow = '';
    E.win = null;
  }

  // text made safe to put inside HTML
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  // load a script from a URL; resolves when it has run, rejects when it fails to load
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = function () {
        rej(new Error('could not load ' + src));
      };
      document.head.appendChild(s);
    });
  }
  // true when an 18xx-JNNstats API version (for example "1.2") is one this JNN-Engine can use
  function apiOk(v) {
    if (!v) return false;
    var p = String(v).split('.'),
      q = API_MIN.split('.');
    return p[0] === API_MAJOR && (+p[1] || 0) >= (+q[1] || 0);
  }
  // "I am", stored where 18xx-JNNstats keeps it (18xx-JNNstats 0.38.1+ maps a privacy alias back to the real name)
  function setMe(J, v) {
    try {
      if (J.setMyName) J.setMyName(v);
      else localStorage.setItem('xxStats.me', v);
    } catch (e) {}
  }
  // A watchdog inside this window: when the game page is reloaded or closed, the script that drives this window
  // is gone, so the window says so and stops taking clicks instead of quietly showing an old position.
  var WATCHDOG =
    'if(!window.__jnnWd)window.__jnnWd=setInterval(function(){var ok=false;try{var o=window.opener||(window.parent!==window?window.parent:null);ok=!!o&&!o.closed&&!!o.__jnnEngine&&o.__jnnEngine.token===window.__jnnToken&&!!o.__jnnEngine.timer;}catch(e){}' +
    'var b=document.getElementById("jnn-paused");if(!ok&&!b&&document.body){b=document.createElement("div");b.id="jnn-paused";b.textContent="\u23f8 Updates paused: the game page was reloaded or closed, so this window no longer follows the game and its buttons do nothing. Go back to the game on 18xx.games and click the JNN-Engine bookmark again.";document.body.appendChild(b);document.body.classList.add("jnnp");if(document.title.indexOf("\u23f8")!==0)document.title="\u23f8 paused \u00b7 "+document.title;}' +
    'else if(ok&&b){b.parentNode.removeChild(b);document.body.classList.remove("jnnp");document.title=document.title.replace(/^\u23f8 paused \u00b7 /,"");}},2000);';
  E.token = Date.now() + '-' + Math.random();
  try {
    w.__jnnToken = E.token;
    if (!w.__jnnWd) {
      var sc0 = w.document.createElement('script');
      sc0.textContent = WATCHDOG;
      (w.document.head || w.document.documentElement).appendChild(sc0);
    }
  } catch (e) {} // an inline script, as the page allows (eval is not allowed)
  // replace the whole window with one line of text (loading, errors)
  function status(msg) {
    try {
      w.document.body.innerHTML = '<p style="font:15px system-ui;padding:24px">' + esc(msg) + '</p>';
    } catch (e) {}
  }

  // 1. Which 18xx-JNNstats release to use: the latest, if its API fits; otherwise the known-good one
  function pickStats() {
    if (E.statsSha) return Promise.resolve(E.statsSha);
    if (window.__jnnStatsShaOverride && /^[0-9a-f]{7,40}$/.test(window.__jnnStatsShaOverride))
      return Promise.resolve((E.statsSha = window.__jnnStatsShaOverride));
    return loadScript(STATS_CDN + 'main/version.js?t=' + Date.now()).then(
      function () {
        E.statsLatest = window.__xxLatest;
        E.statsApi = window.__xxApi;
        var fits = apiOk(window.__xxApi) && !!window.__xxSha;
        E.statsSha = fits ? window.__xxSha : FALLBACK_SHA;
        E.pinned = !fits;
        return E.statsSha;
      },
      function () {
        E.pinned = true;
        return (E.statsSha = FALLBACK_SHA);
      }
    );
  }
  // 2. Load it as a library (its own state; an 18xx-JNNstats window on this page is not touched)
  // if the CDN cannot deliver that version (it happens, e.g. after an outage), try the known-good one, then the latest
  function loadStats(sha) {
    if (E.J && E.J.__sha === sha) return Promise.resolve(E.J);
    var tries = [sha, FALLBACK_SHA, 'main'].filter(function (x, i, A) {
        return x && A.indexOf(x) === i;
      }),
      i = 0;
    var next = function (err) {
      if (i >= tries.length) return Promise.reject(err);
      var s2 = tries[i++];
      return loadStats1(s2).then(function (J) {
        if (s2 !== sha) {
          E.statsSha = s2;
          E.pinned = s2 === FALLBACK_SHA;
        }
        return J;
      }, next);
    };
    return next(new Error('could not load 18xx-JNNstats'));
  }
  // load one 18xx-JNNstats release in library mode and wait for its ready signal
  function loadStats1(sha) {
    return new Promise(function (res, rej) {
      var done = function (ev) {
        window.removeEventListener('jnnstats:ready', done);
        var J = ev.detail;
        J.__sha = sha;
        E.J = J;
        res(J);
      };
      window.addEventListener('jnnstats:ready', done);
      window.__jnnLibrary = true;
      loadScript(STATS_CDN + sha + '/stats.js').then(
        function () {
          window.__jnnLibrary = false;
        },
        function (e) {
          window.__jnnLibrary = false;
          window.removeEventListener('jnnstats:ready', done);
          rej(e);
        }
      );
    }).then(function (J) {
      if (!apiOk(J.apiVersion))
        throw new Error(
          '18xx-JNNstats ' +
            J.version +
            ' has API ' +
            J.apiVersion +
            '; JNN-Engine ' +
            VERSION +
            ' needs ' +
            API_MAJOR +
            '.x (at least ' +
            API_MIN +
            ')'
        );
      return J;
    });
  }
  // 3. Load and replay the game, then keep it up to date
  function load(J) {
    if (E.fixed) {
      // test preview of an earlier position: fetched once, never sends
      if (E.game && E.game.fixed === E.fixed) return Promise.resolve();
      var fx = E.fixed;
      return J.fetchGameText(fx.id).then(function (text) {
        var raw = JSON.parse(text);
        return J.ensureTitle(raw.title).then(function () {
          raw.actions = raw.actions.slice(0, fx.n);
          raw.status = 'active';
          delete raw.result;
          var t2 = JSON.stringify(raw);
          E.game = { g: J.loadGame(t2), raw: raw, fixed: fx };
        });
      });
    }
    return J.fetchGameText(gid).then(function (text) {
      var raw = JSON.parse(text);
      if (!raw.actions) throw new Error('game ' + gid + ' not found');
      return J.ensureTitle(raw.title).then(function () {
        if (E.fixed) return; // a test preview started meanwhile: keep it
        if (
          E.game &&
          E.game.raw.actions.length &&
          raw.actions.length > E.game.raw.actions.length &&
          raw.actions[E.game.raw.actions.length - 1].id === E.game.raw.actions[E.game.raw.actions.length - 1].id
        ) {
          if (J.applyActions(E.game.g, raw.actions.slice(E.game.raw.actions.length))) {
            E.game.raw = raw;
            return;
          }
        }
        if (!E.game || E.game.raw.actions.length !== raw.actions.length) E.game = { g: J.loadGame(text), raw: raw };
        else E.game.raw = raw;
      });
    });
  }

  // ---------- Moves: every choice the rules allow now, built as a move the site accepts ----------
  // Every choice is asked from the site's own rules engine, the same way the 18xx.games page does,
  // then tried on a copy of the game before anything is sent.
  function nil(o) {
    return o == null || o === Opal.nil;
  }
  // Opal helpers. The rules engine is Ruby compiled to JavaScript (Opal): nil is an object, methods start with $,
  // and every object answers every method name, so these ask carefully and turn the answers into plain JavaScript values.
  function truthy(o) {
    return !(o == null || o === false || o === Opal.nil);
  } // Ruby truth: only nil and false are false
  function os(o) {
    return nil(o) ? '' : String(o);
  }
  // Opal defines a stub for every method name on every object, so ask the object itself (respond_to?)
  function has(o, m) {
    if (nil(o)) return false;
    try {
      if (typeof o['$respond_to?'] === 'function') return !!o['$respond_to?'](m);
    } catch (e) {}
    return typeof o['$' + m] === 'function';
  }
  function call(o, m) {
    var a = Array.prototype.slice.call(arguments, 2);
    if (!has(o, m)) return null;
    try {
      var r = o['$' + m].apply(o, a);
      return nil(r) ? null : r;
    } catch (e) {
      return null;
    }
  }
  function arr(o) {
    if (nil(o)) return [];
    if (Array.isArray(o)) return o;
    if (has(o, 'to_a')) return o.$to_a();
    return [];
  }
  function num(o) {
    var v = nil(o) ? null : Number(o);
    return v == null || isNaN(v) ? null : v;
  }
  function hget(h, k) {
    if (nil(h)) return null;
    try {
      var v = h['$[]'](k);
      if (nil(v) && Opal.Symbol) v = null;
      return nil(v) ? null : v;
    } catch (e) {
      return null;
    }
  }
  var SENDABLE = [
    'pass',
    'bid',
    'par',
    'buy_shares',
    'sell_shares',
    'dividend',
    'buy_train',
    'take_loan',
    'payoff_loan',
    'short',
    'convert',
    'merge',
    'choose',
    'assign',
    'remove_token',
    'discard_train',
    'offer',
    'split',
    'buy_company',
    'purchase_train',
    'bankrupt'
  ];
  // the options for one entity in the current step; each is { group, label, h: action JSON (without id), amount?: {min, max, key} }
  function moveOptions(g, entity, acts) {
    var out = [],
      round = g.$round(),
      active = round.$active_step(),
      step = active,
      id = os(call(entity, 'id')),
      etype = truthy(call(entity, 'player?'))
        ? 'player'
        : truthy(call(entity, 'corporation?'))
          ? 'corporation'
          : truthy(call(entity, 'minor?'))
            ? 'minor'
            : call(entity, 'company?')
              ? 'company'
              : 'player';
    var base = function (type) {
      return { type: type, entity: isNaN(+id) ? id : +id, entity_type: etype };
    };
    var money = function (v) {
      try {
        return os(g.$format_currency(v));
      } catch (e) {
        return String(v);
      }
    };
    var add = function (group, label, h, amount) {
      out.push({ group: group, label: label, h: h, amount: amount || null });
    };
    var mk = function (cls, opts) {
      var A = Opal.Engine.Action[cls];
      if (!A) return null;
      var h = A.$new(entity, Opal.hash(opts || {}))
        .$to_h()
        .$to_n();
      delete h.id;
      delete h.created_at;
      delete h.user;
      return h;
    };
    var nm = function (o) {
      return os(call(o, 'name')) || os(call(o, 'id'));
    };
    var can = function (a) {
      if (acts.indexOf(a) < 0) return false;
      var st = null;
      try {
        st = round.$step_for(entity, a);
      } catch (e) {}
      step = nil(st) ? active : st;
      return true;
    };
    if (can('pass')) add('Pass', 'Pass', base('pass'));
    if (can('buy_shares')) {
      g.$corporations().forEach(function (c) {
        // like the site: shares are offered only for companies that have been started (a new company is started with "Start a company")
        if (!truthy(call(c, 'ipoed')) && !truthy(call(c, 'floated?'))) return;
        var cn = os(c.$name()),
          seen = {};
        var tryShare = function (sh, src) {
          if (nil(sh)) return;
          var b = sh.$to_bundle(),
            pct = num(b.$percent()),
            key = src + pct;
          if (seen[key]) return;
          try {
            if (!truthy(step['$can_buy?'](entity, b))) return;
          } catch (e) {
            return;
          }
          seen[key] = 1;
          var h = base('buy_shares');
          h.shares = [os(sh.$id())];
          h.percent = pct;
          h.share_price = num(call(b, 'share_price')) || undefined;
          add('Buy shares', 'Buy ' + pct + '% of ' + cn + ' from the ' + src + ' (' + money(b.$price()) + ')', h);
        };
        try {
          arr(c.$ipo_shares())
            .filter(function (s) {
              return call(s, 'buyable') !== false;
            })
            .forEach(function (s) {
              tryShare(s, os(g.$ipo_name(c)) || 'IPO');
            });
        } catch (e) {}
        try {
          arr(g.$share_pool().$shares_by_corporation()['$[]'](c)).forEach(function (s) {
            tryShare(s, 'market');
          });
        } catch (e) {}
        try {
          if (!truthy(call(c, 'ipo_is_treasury?')))
            arr(call(c, 'treasury_shares'))
              .filter(function (s) {
                return call(s, 'buyable') !== false;
              })
              .forEach(function (s) {
                tryShare(s, 'treasury');
              });
        } catch (e) {}
      });
      // buying for someone else (The Old Prince 1871: for the Union Bank, with your own money)
      if (etype === 'player' && has(step, 'can_buy_for')) {
        try {
          arr(step.$can_buy_for(entity)).forEach(function (tgt) {
            var tn = nm(tgt),
              seen2 = {};
            g.$corporations().forEach(function (c) {
              if (!truthy(call(c, 'ipoed')) && !truthy(call(c, 'floated?'))) return;
              var srcs = [
                [arr(c.$ipo_shares()), os(g.$ipo_name(c)) || 'IPO'],
                [arr(g.$share_pool().$shares_by_corporation()['$[]'](c)), 'market'],
                [truthy(call(c, 'ipo_is_treasury?')) ? [] : arr(call(c, 'treasury_shares')), 'treasury']
              ];
              srcs.forEach(function (sx) {
                sx[0].forEach(function (sh) {
                  if (call(sh, 'buyable') === false) return;
                  var b = sh.$to_bundle(),
                    pct = num(b.$percent()),
                    k3 = os(c.$name()) + sx[1] + pct;
                  if (seen2[k3]) return;
                  try {
                    if (!truthy(step['$can_buy?'](tgt, b, Opal.hash({ borrow_from: entity })))) return;
                  } catch (e) {
                    return;
                  }
                  seen2[k3] = 1;
                  var hb = mk('BuyShares', { shares: sh, percent: pct, purchase_for: tgt, borrow_from: entity });
                  add(
                    'Buy for ' + tn,
                    'Buy ' +
                      pct +
                      '% of ' +
                      os(c.$name()) +
                      ' for ' +
                      tn +
                      ' from the ' +
                      sx[1] +
                      ' (' +
                      money(b.$price()) +
                      ', your money)',
                    hb
                  );
                });
              });
            });
          });
        } catch (e) {}
      }
      // a private company exchanged for a share
      if (etype === 'company') {
        try {
          var ab = g.$abilities(entity, 'exchange');
          if (!nil(ab)) {
            var from = arr(call(ab, 'from')).map(os),
              own = call(entity, 'owner'),
              exs = {};
            var tryEx = function (sh, src) {
              if (!sh || nil(sh)) return;
              try {
                if (!has(step, 'can_gain?') || !truthy(step['$can_gain?'](own, sh, Opal.hash({ exchange: true }))))
                  return;
              } catch (e) {
                return;
              }
              var hh = mk('BuyShares', { shares: sh });
              var k2 = os(sh.$corporation().$name()) + src;
              if (exs[k2]) return;
              exs[k2] = 1;
              add(
                'Use ' + nm(entity),
                'Exchange ' + nm(entity) + ' for a ' + os(sh.$corporation().$name()) + ' ' + src + ' share',
                hh
              );
            };
            arr(g.$exchange_corporations(ab)).forEach(function (c) {
              var ss = arr(c.$shares());
              if (from.indexOf('ipo') >= 0)
                tryEx(
                  ss.filter(function (x) {
                    return !truthy(call(x, 'president'));
                  })[0],
                  os(g.$ipo_name(c)) || 'IPO'
                );
              if (from.indexOf('market') >= 0)
                tryEx(arr(g.$share_pool().$shares_by_corporation()['$[]'](c))[0], 'market');
              if (from.indexOf('reserved') >= 0) tryEx(arr(call(c, 'reserved_shares'))[0], 'reserved');
            });
          }
        } catch (e) {}
      }
      // a company buying back (redeeming) its own shares
      if (etype === 'corporation' && has(step, 'redeemable_shares')) {
        try {
          arr(step.$redeemable_shares(entity)).forEach(function (b) {
            var h = base('buy_shares');
            h.shares = arr(b.$shares()).map(function (x) {
              return os(x.$id());
            });
            h.percent = num(b.$percent());
            add('Buy back shares', 'Buy back ' + h.percent + '% (' + money(b.$price()) + ')', h);
          });
        } catch (e) {}
      }
    }
    if (can('sell_shares') && etype === 'corporation' && has(step, 'issuable_shares')) {
      // a company issuing its own shares
      try {
        arr(step.$issuable_shares(entity)).forEach(function (b) {
          var h = base('sell_shares');
          h.shares = arr(b.$shares()).map(function (x) {
            return os(x.$id());
          });
          h.percent = num(b.$percent());
          var sp = num(call(b, 'share_price'));
          if (sp != null) h.share_price = sp;
          add('Issue shares', 'Issue ' + h.percent + '% (' + money(b.$price()) + ')', h);
        });
      } catch (e) {}
    } else if (can('sell_shares')) {
      g.$corporations().forEach(function (c) {
        var bundles = [];
        try {
          bundles = arr(
            has(step, 'sellable_bundles') ? step.$sellable_bundles(entity, c) : g.$sellable_bundles(entity, c)
          );
        } catch (e) {}
        bundles.forEach(function (b) {
          var h = base('sell_shares');
          h.shares = arr(b.$shares()).map(function (s) {
            return os(s.$id());
          });
          h.percent = num(b.$percent());
          var sp = num(call(b, 'share_price'));
          if (sp != null) h.share_price = sp;
          add('Sell shares', 'Sell ' + h.percent + '% of ' + os(c.$name()) + ' (' + money(b.$price()) + ')', h);
        });
      });
    }
    if (can('par')) {
      g.$corporations().forEach(function (c) {
        try {
          if (!truthy(g['$can_par?'](c, entity))) return;
        } catch (e) {
          return;
        }
        var prices = [];
        try {
          prices = arr(step.$get_par_prices(entity, c));
        } catch (e) {}
        prices.forEach(function (sp) {
          var h = base('par');
          h.corporation = os(c.$id());
          h.share_price = os(sp.$id());
          add('Start a company', 'Start ' + os(c.$name()) + ' at ' + money(sp.$price()), h);
          out[out.length - 1].par = { c: os(c.$name()), p: money(sp.$price()) }; // for the one-row-per-company menu
        });
      });
    }
    if (can('dividend')) {
      var opts = null;
      try {
        opts = step.$dividend_options(entity);
      } catch (e) {}
      var types = [];
      try {
        types = arr(step.$dividend_types()).map(os);
      } catch (e) {}
      if (opts && has(opts, 'keys')) {
        var ok = arr(opts.$keys()).map(os);
        if (ok.length)
          types = types.filter(function (t) {
            return ok.indexOf(t) >= 0;
          });
      }
      types
        .filter(function (t) {
          return t !== 'variable';
        })
        .forEach(function (t) {
          var o = opts ? hget(opts, t) || hget(opts, Opal.Symbol ? t : t) : null,
            per = o ? num(hget(o, 'per_share')) : null;
          var h = base('dividend');
          h.kind = t;
          var dn = '';
          try {
            if (has(step, 'dividend_name')) dn = os(step.$dividend_name(t));
          } catch (e) {}
          add(
            'Pay out or withhold',
            ({ payout: 'Pay out', withhold: 'Withhold', half: 'Pay half' }[t] || dn || t) +
              (per != null && t !== 'withhold' ? ' (' + money(per) + ' per share)' : ''),
            h
          );
        });
    }
    if (can('buy_train')) {
      var trains = [];
      try {
        trains = arr(step.$buyable_trains(entity));
      } catch (e) {}
      var depot = g.$depot(),
        seenT = {},
        cheapest = Infinity;
      trains.forEach(function (t) {
        var o0 = call(t, 'owner');
        if (o0 === depot || (o0 && os(call(o0, 'name')) === 'The Depot')) {
          var vs0 = call(t, 'variants');
          (vs0 ? vs0.$keys() : []).forEach(function (vn) {
            var p0 = num(hget(vs0['$[]'](vn), 'price'));
            if (p0 != null && p0 < cheapest) cheapest = p0;
          });
        }
      });
      trains.forEach(function (t) {
        var owner = call(t, 'owner'),
          fromDepot = owner === depot || (owner && os(call(owner, 'name')) === 'The Depot');
        if (fromDepot) {
          var allowed = [];
          try {
            allowed = arr(step.$buyable_train_variants(t, entity));
          } catch (e) {}
          var vs = call(t, 'variants');
          (vs ? vs.$keys() : []).forEach(function (vn) {
            var v = vs['$[]'](vn);
            if (allowed.length && allowed.indexOf(v) < 0) return;
            var price = num(hget(v, 'price')),
              key = 'd' + os(vn) + price;
            if (seenT[key]) return;
            // like the site: a train the company cannot pay for is only offered when it must buy one (the president then helps, for the cheapest)
            var bp = null;
            try {
              bp = num(g.$buying_power(entity));
            } catch (e) {}
            if (bp == null) bp = num(call(entity, 'cash'));
            if (bp != null && price > bp) {
              var must = false,
                helps = true;
              try {
                must = truthy(step['$must_buy_train?'](entity));
              } catch (e) {}
              try {
                if (has(step, 'president_may_contribute?')) helps = truthy(step['$president_may_contribute?'](entity));
              } catch (e) {}
              // most titles then allow only the cheapest train; some (1846) allow any, and the rules engine says which
              var onlyCheapest = true;
              try {
                if (has(step, 'ebuy_offer_only_cheapest_depot_train?'))
                  onlyCheapest = truthy(step['$ebuy_offer_only_cheapest_depot_train?']());
              } catch (e) {}
              if (!must || !helps || (onlyCheapest && price > cheapest)) return;
            }
            seenT[key] = 1;
            var h = base('buy_train');
            h.train = os(t.$id());
            h.price = price;
            h.variant = os(vn);
            var wmax = 0;
            try {
              if (has(step, 'warranty_max')) wmax = num(step.$warranty_max()) || 0;
            } catch (e) {}
            var cashNow = num(call(entity, 'cash')),
              needMore =
                cashNow != null &&
                price > cashNow &&
                !(function () {
                  try {
                    return truthy(step['$must_buy_train?'](entity));
                  } catch (e) {
                    return false;
                  }
                })();
            if (needMore) {
              add(
                'Buy a train',
                'Buy a ' +
                  os(vn) +
                  ' from the bank (' +
                  money(price) +
                  '; more than its cash, so raise money first, for example with a loan)',
                h
              );
              out[out.length - 1].unsure = true;
              return;
            }
            if (wmax > 0) {
              var wc = 0;
              try {
                wc = num(step.$warranty_cost());
              } catch (e) {}
              h.warranties = 0;
              add(
                'Buy a train',
                'Buy a ' +
                  os(vn) +
                  ' from the bank (' +
                  money(price) +
                  ') with this many warranties' +
                  (wc ? ' (' + money(wc) + ' each)' : ''),
                h,
                { key: 'warranties', min: 0, max: wmax }
              );
            } else add('Buy a train', 'Buy a ' + os(vn) + ' from the bank (' + money(price) + ')', h);
          });
        } else {
          var on = os(call(owner, 'name')),
            key2 = 'o' + on + os(t.$name());
          if (seenT[key2]) return;
          seenT[key2] = 1;
          var h2 = base('buy_train');
          h2.train = os(t.$id());
          h2.price = 1;
          add('Buy a train', 'Buy ' + on + "'s " + os(t.$name()) + ' for an agreed price', h2, {
            key: 'price',
            min: 1,
            max: num(call(entity, 'cash')) || 1
          });
        }
      });
    }
    if (can('bid')) {
      var cos = [];
      try {
        cos = arr(
          has(step, 'available')
            ? step.$available()
            : has(step, 'visible_corporations')
              ? step.$visible_corporations()
              : has(step, 'companies')
                ? step.$companies()
                : []
        );
      } catch (e) {}
      if (!cos.length && has(step, 'auctioning_corporation')) {
        // an auction of a company: the one being auctioned, or (when none is) the companies not yet started
        var au = null;
        try {
          au = step.$auctioning_corporation();
        } catch (e) {}
        if (!nil(au)) cos = [au];
        else
          g.$corporations().forEach(function (c) {
            if (!truthy(call(c, 'ipoed')) && !truthy(call(c, 'closed?'))) cos.push(c);
          });
      }
      cos.forEach(function (co) {
        var tp = truthy(call(co, 'company?')) ? 'company' : truthy(call(co, 'minor?')) ? 'minor' : 'corporation',
          h = base('bid');
        h[tp] = os(co.$id());
        if (has(step, 'min_bid')) {
          var min = null,
            max = null;
          try {
            min = num(step.$min_bid(co));
          } catch (e) {}
          try {
            max = num(step.$max_bid(entity, co));
          } catch (e) {}
          if (min == null) return;
          h.price = min;
          if (max != null && max < min) return;
          add('Bid', 'Bid on ' + os(co.$name()) + ' (at least ' + money(min) + ')', h, {
            key: 'price',
            min: min,
            max: max != null ? max : min
          });
        } else {
          // a draft: take the company at its own price
          var pr = num(call(co, 'value'));
          if (pr == null) pr = 0;
          h.price = pr;
          add('Take a company', 'Take ' + os(co.$name()) + (pr ? ' (' + money(pr) + ')' : ''), h);
        }
      });
    }
    // ---------- special moves: loans, shorts, conversions, mergers, choices, assignments, tokens, discards
    if (can('take_loan')) {
      try {
        var ln = arr(g.$loans())[0];
        var hl = mk('TakeLoan', ln ? { loan: ln } : {});
        var lv = num(call(g, 'loan_value'));
        if (hl)
          add(
            'Loans',
            has(step, 'take_loan_text')
              ? os(step.$take_loan_text())
              : 'Take a loan' + (lv ? ' (' + money(lv) + ')' : ''),
            hl
          );
      } catch (e) {}
    }
    if (can('payoff_loan')) {
      try {
        var pl = arr(call(entity, 'loans'))[0];
        var hp = mk('PayoffLoan', pl ? { loan: pl } : {});
        if (hp) add('Loans', has(step, 'payoff_loan_text') ? os(step.$payoff_loan_text()) : 'Pay off a loan', hp);
      } catch (e) {}
    }
    if (can('short')) {
      g.$corporations().forEach(function (c) {
        try {
          if (truthy(step['$can_short?'](entity, c)))
            add('Short a share', 'Short ' + nm(c) + ' (sell a share you do not own)', mk('Short', { corporation: c }));
        } catch (e) {}
      });
    }
    if (can('convert')) {
      try {
        add(
          'Convert',
          'Convert ' +
            nm(entity) +
            (num(call(entity, 'total_shares')) ? ' (now ' + num(entity.$total_shares()) + ' shares)' : ''),
          mk('Convert', {})
        );
      } catch (e) {}
    }
    if (can('merge')) {
      var subj = has(step, 'auctioning_corporation') ? step.$auctioning_corporation() : entity,
        targets = [];
      try {
        targets = arr(has(step, 'mergeable') ? step.$mergeable(nil(subj) ? entity : subj) : []);
      } catch (e) {}
      var mname = 'Merge';
      try {
        if (has(step, 'merge_name')) mname = os(step.$merge_name(entity)) || mname;
      } catch (e) {}
      targets.forEach(function (t) {
        try {
          var key = truthy(call(t, 'minor?')) ? 'minor' : 'corporation',
            o = {};
          o[key] = t;
          add(
            mname,
            /^acquire$/i.test(mname) && !nil(subj) && subj !== entity
              ? nm(t) + ' acquires ' + nm(subj)
              : mname + ' with ' + nm(t),
            mk('Merge', o)
          );
        } catch (e) {}
      });
    }
    if (can('buy_company')) {
      // a company buys a private company from a player (or the bank), at a price between the company's limits
      var buyer = entity;
      try {
        if (has(step, 'spender')) {
          var sp0 = step.$spender(entity);
          if (!nil(sp0)) buyer = sp0;
        }
      } catch (e) {}
      var pcs = [];
      try {
        pcs = arr(g.$purchasable_companies(entity));
      } catch (e) {
        try {
          pcs = arr(g.$purchasable_companies());
        } catch (e2) {}
      }
      pcs.forEach(function (co) {
        try {
          var mn = num(call(co, 'min_price')),
            mx = null;
          try {
            mx = num(co.$max_price(buyer));
          } catch (e) {
            mx = num(call(co, 'max_price'));
          }
          var cash = num(call(buyer, 'cash'));
          if (cash != null && (mx == null || cash < mx)) mx = cash;
          if (mn == null || mx == null || mx < mn) return;
          var own = call(co, 'owner'),
            on = own ? nm(own) : '';
          add(
            'Buy a private company',
            'Buy ' + nm(co) + (on ? ' from ' + on : '') + ' (' + money(mn) + ' to ' + money(mx) + ')',
            mk('BuyCompany', { company: co, price: mx }),
            { key: 'price', min: mn, max: mx }
          );
        } catch (e) {}
      });
    }
    if (can('purchase_train')) {
      // a private company's power to buy the next train (The Old Prince 1871: the Hunslet)
      try {
        var ct = has(step, 'current_train') ? step.$current_train() : null;
        add(
          'Use ' + nm(entity),
          'Close ' +
            nm(entity) +
            ' to buy the next train' +
            (ct && !nil(ct) ? ' (a ' + nm(ct) + ' for ' + money(num(call(ct, 'price'))) + ')' : ''),
          mk('PurchaseTrain', {})
        );
      } catch (e) {}
    }
    if (can('offer')) {
      // The Old Prince 1871: put a private company up for auction
      var oc = [];
      try {
        oc = arr(has(step, 'companies') ? step.$companies() : has(step, 'available') ? step.$available() : []);
      } catch (e) {}
      oc.forEach(function (co) {
        try {
          add(
            'Offer a company',
            'Put ' + nm(co) + ' up for auction (value ' + money(num(call(co, 'value'))) + ')',
            mk('Offer', { company: co })
          );
        } catch (e) {}
      });
    }
    if (can('split')) {
      g.$corporations().forEach(function (c) {
        try {
          if (truthy(g['$can_split?'](c, entity)))
            add('Split a company', 'Split ' + nm(c) + ' into two companies', mk('Split', { corporation: c }));
        } catch (e) {}
      });
    }
    if (can('choose')) {
      try {
        var ch = step.$choices(),
          cname = has(step, 'choice_name') ? os(step.$choice_name()) : 'Choose';
        var mkC = function (v) {
          return mk('Choose', { choice: v });
        };
        if (has(step, 'choice_is_amount?') && truthy(step['$choice_is_amount?']())) {
          var mm = arr(ch);
          add(cname, cname, mkC(mm[0]), { key: 'choice', min: num(mm[0]), max: num(mm[1]) });
        } else if (has(ch, 'keys'))
          arr(ch.$keys()).forEach(function (k) {
            add(cname || 'Choose', os(ch['$[]'](k)) || os(k), mkC(k));
          });
        else
          arr(ch).forEach(function (k) {
            add(cname || 'Choose', os(k), mkC(k));
          });
      } catch (e) {}
    }
    if (can('assign') && etype === 'company') {
      // a private company's power: assigned to a hex (a bridge, a port, ...) or to a company
      var bridge = /bridge/i.test(nm(entity));
      try {
        arr(g.$hexes()).forEach(function (hx) {
          try {
            if (bridge && truthy(hx['$assigned?']('bridge'))) return;
            if (has(step, 'available_hex') && truthy(step.$available_hex(entity, hx)))
              add(
                'Use ' + nm(entity),
                'Assign ' +
                  nm(entity) +
                  ' to ' +
                  os(hx.$id()) +
                  (os(call(hx, 'location_name')) ? ' (' + os(hx.$location_name()) + ')' : ''),
                mk('Assign', { target: hx })
              );
          } catch (e2) {}
        });
      } catch (e) {}
      try {
        if (has(step, 'assignable_corporations'))
          arr(step.$assignable_corporations(entity)).forEach(function (c) {
            add('Use ' + nm(entity), 'Assign ' + nm(entity) + ' to ' + nm(c), mk('Assign', { target: c }));
          });
      } catch (e) {}
    } else if (can('assign')) {
      var tg = [];
      try {
        tg = has(step, 'available_subsidiaries')
          ? arr(step.$available_subsidiaries(entity))
          : has(step, 'auctioning_corporation') && !nil(step.$auctioning_corporation())
            ? [step.$auctioning_corporation()]
            : [];
      } catch (e) {}
      tg.forEach(function (t) {
        try {
          var v = num(call(t, 'value'));
          add(
            'Assign',
            truthy(call(t, 'company?'))
              ? 'Put ' + nm(t) + ' into the new company (' + money(v) + ')'
              : 'Offer ' + nm(t) + ' for sale',
            mk('Assign', { target: t })
          );
        } catch (e) {}
      });
    }
    if (can('remove_token')) {
      // after a merger the surviving company may remove its own stations or those of the companies it took over
      var toks = arr(call(entity, 'tokens'));
      try {
        if (has(step, 'acquired_corps'))
          arr(step.$acquired_corps()).forEach(function (c) {
            toks = toks.concat(arr(call(c, 'tokens')));
          });
      } catch (e) {}
      toks.forEach(function (t) {
        try {
          var c = call(t, 'city');
          if (!c || !truthy(call(t, 'used'))) return;
          var hx = os(call(call(c, 'hex'), 'id'));
          if (has(step, 'available_hex')) {
            try {
              if (!truthy(step.$available_hex(entity, c.$hex()))) return;
            } catch (e3) {}
          }
          var tc = call(t, 'corporation');
          hx += tc && tc !== entity ? ' (' + nm(tc) + "'s)" : '';
          add(
            'Remove a station',
            'Remove the station in ' + hx,
            mk('RemoveToken', { city: c, slot: arr(c.$tokens()).indexOf(t) })
          );
        } catch (e) {}
      });
    }
    if (can('discard_train')) {
      arr(call(entity, 'trains')).forEach(function (t) {
        try {
          add('Discard a train', 'Discard the ' + nm(t) + ' train', mk('DiscardTrain', { train: t }));
        } catch (e) {}
      });
    }
    // last, and on purpose at the end: allowed by the rules but rarely wise
    if (can('bankrupt')) {
      // only when the rules would accept it (the site lists it in many steps but refuses it unless there is no way to pay)
      try {
        var sb = g.$round().$step_for(entity, 'bankrupt'),
          sa = g.$round().$active_step(),
          okB =
            !nil(sb) &&
            has(sb, 'process_bankrupt') &&
            /Train|Cash|Emergency|Crisis|Liquidat|Bankrupt/i.test(os(sa.$class().$name()));
        if (okB && has(g, 'can_go_bankrupt?')) {
          var bkPlayer = truthy(call(entity, 'player?')) ? entity : call(entity, 'owner');
          okB = truthy(g['$can_go_bankrupt?'](bkPlayer, truthy(call(entity, 'corporation?')) ? entity : Opal.nil));
        }
        if (okB) add('Last resort', 'Declare bankruptcy', mk('Bankrupt', {}));
      } catch (e) {}
    }
    out.forEach(function (o) {
      Object.keys(o.h).forEach(function (k) {
        if (o.h[k] === undefined) delete o.h[k];
      });
    });
    return out;
  }
  // Try a move on a fresh copy of the game: the new log lines, the JSON the page would send, or the engine's reason it is not allowed
  function dryRun(J, text, h) {
    var g = J.loadGame(text),
      before = arr(g.$log()).length,
      s0 = null,
      actor = null;
    try {
      s0 = snap(g);
      var ent0 = g.$get(h.entity_type, h.entity);
      actor = truthy(call(ent0, 'player?'))
        ? os(ent0.$name())
        : call(ent0, 'owner') && truthy(call(ent0.$owner(), 'player?'))
          ? os(ent0.$owner().$name())
          : null;
    } catch (e) {}
    var action = Opal.Engine.Action.Base.$action_from_h(Opal.JSON.$parse(JSON.stringify(h)), g);
    var g2 = g.$process_action(action, Opal.hash({ add_auto_actions: true }));
    var ex = call(g2, 'exception');
    if (ex) throw new Error(os(call(ex, 'message')) || os(ex));
    var log = arr(g2.$log())
      .slice(before)
      .map(function (l) {
        return os(call(l, 'message'));
      })
      .filter(Boolean);
    var json = action.$to_h().$to_n(),
      actors = [];
    try {
      actors = arr(g.$valid_actors(action)).map(function (p) {
        return num(p.$id());
      });
    } catch (e) {}
    var warns = [];
    try {
      if (s0) warns = moveWarnings(g2, s0, snap(g2), h, actor);
    } catch (e) {}
    return { log: log, json: json, actors: actors, warns: warns };
  }
  // ---------- Learning mode and warnings: what a move changes, and what to watch out for ----------
  // A snapshot of what matters before and after a move, so the confirmation can say what it really changes.
  function snap(g) {
    var s = { phase: '', players: {}, corps: {} };
    try {
      s.phase = os(g.$phase().$name());
    } catch (e) {}
    arr(g.$players()).forEach(function (p) {
      var lim = null;
      try {
        lim = num(g.$cert_limit(p));
      } catch (e) {
        try {
          lim = num(g.$cert_limit());
        } catch (e2) {}
      }
      var certs = null;
      try {
        certs = num(g.$num_certs(p));
      } catch (e) {}
      s.players[os(p.$name())] = { cash: num(p.$cash()), certs: certs, limit: lim };
    });
    arr(g.$corporations()).forEach(function (c) {
      if (truthy(call(c, 'closed?'))) return;
      var sp = call(c, 'share_price'),
        own = call(c, 'owner');
      s.corps[os(c.$name())] = {
        price: sp ? num(call(sp, 'price')) : null,
        zone: sp ? arr(call(sp, 'types')).map(os) : [],
        cash: num(call(c, 'cash')),
        trains: arr(call(c, 'trains')).map(function (t) {
          return os(call(t, 'name'));
        }),
        pres: own && truthy(call(own, 'player?')) ? os(own.$name()) : null,
        loans: arr(call(c, 'loans')).length,
        interest: (function () {
          try {
            return num(g.$interest_owed(c));
          } catch (e) {
            return null;
          }
        })(),
        floated: truthy(call(c, 'floated?'))
      };
    });
    return s;
  }
  // What a move changes that a player could easily miss. level 'warn' = think twice, 'info' = good to know.
  function moveWarnings(g, a, b, h, actor) {
    var out = [],
      money = function (v) {
        try {
          return os(g.$format_currency(v));
        } catch (e) {
          return String(v);
        }
      },
      W = function (lv, t) {
        out.push({ lv: lv, t: t });
      };
    if (b.phase && a.phase && b.phase !== a.phase)
      W('info', 'The phase changes from ' + a.phase + ' to ' + b.phase + '.');
    Object.keys(a.corps).forEach(function (n) {
      var x = a.corps[n],
        y = b.corps[n];
      if (!y) {
        W('warn', n + ' closes.');
        return;
      }
      var lost = x.trains.slice();
      y.trains.forEach(function (t) {
        var i = lost.indexOf(t);
        if (i >= 0) lost.splice(i, 1);
      });
      if (lost.length && h.type === 'buy_train' && String(h.entity) !== n)
        W(
          x.pres === actor ? 'warn' : 'info',
          n +
            ' loses ' +
            (lost.length === 1 ? 'its ' + lost[0] + ' train' : lost.length + ' trains (' + lost.join(', ') + ')') +
            (y.trains.length ? '' : ' and is left with no train') +
            '.'
        );
      else if (
        lost.length &&
        h.type === 'buy_train' &&
        String(h.entity) === n &&
        lost.length > 0 &&
        y.trains.length <= x.trains.length
      )
        W('warn', n + ' loses ' + lost.join(', ') + ' in the same purchase.');
      if (x.pres && y.pres && x.pres !== y.pres)
        W(
          x.pres === actor ? 'warn' : 'info',
          y.pres + ' becomes the president of ' + n + (x.pres === actor ? ' (you lose it)' : '') + '.'
        );
      if (x.price != null && y.price != null && y.price !== x.price)
        W(
          y.price < x.price && x.pres === actor ? 'warn' : 'info',
          n +
            "'s share price " +
            (y.price > x.price ? 'rises' : 'falls') +
            ' from ' +
            money(x.price) +
            ' to ' +
            money(y.price) +
            '.'
        );
      var bad = ['liquidation', 'acquisition', 'close'].filter(function (z) {
        return y.zone.indexOf(z) >= 0 && x.zone.indexOf(z) < 0;
      });
      if (bad.length)
        W(
          'warn',
          n +
            "'s price enters the " +
            bad[0] +
            ' zone' +
            (bad[0] === 'acquisition'
              ? ': it can be bought by another company'
              : bad[0] === 'liquidation'
                ? ': it can be liquidated'
                : '') +
            '.'
        );
      if (y.loans > x.loans)
        W(
          'info',
          n +
            ' will have ' +
            y.loans +
            ' loan' +
            (y.loans > 1 ? 's' : '') +
            (y.interest != null ? ', ' + money(y.interest) + ' interest each operating round' : '') +
            '.'
        );
      if (y.floated && x.trains.length && !y.trains.length && h.type !== 'buy_train')
        W('warn', n + ' is left with no train.');
    });
    var p0 = a.players[actor],
      p1 = b.players[actor];
    if (p0 && p1) {
      if (p1.cash < 0) W('warn', actor + ' would be in debt (' + money(p1.cash) + ').');
      else if (h.type === 'buy_train' && p1.cash < p0.cash)
        W('warn', actor + ' pays ' + money(p0.cash - p1.cash) + ' of their own money toward the train.');
      else if (p1.cash === 0 && p0.cash > 0) W('info', actor + ' has no cash left after this.');
      if (p1.limit != null && p1.certs != null) {
        if (p1.certs > p1.limit)
          W('warn', actor + ' goes over the certificate limit (' + p1.certs + ' of ' + p1.limit + ').');
        else if (p1.certs === p1.limit && p0.certs < p1.limit)
          W('info', actor + ' reaches the certificate limit (' + p1.limit + ').');
      }
    }
    if (h.type === 'bankrupt')
      W(
        'warn',
        'Bankruptcy is final in most titles: you (or the company) leave the game, and in some titles it ends the game for everyone. Read what will happen below.'
      );
    if (h.type === 'short')
      W(
        'info',
        "While you hold a short you pay that company's dividends on the share, and you must buy it back later."
      );
    if (h.type === 'dividend' && h.kind === 'withhold')
      W('info', 'Withholding keeps the money in the company, but the share price usually falls.');
    if (h.type === 'pass' && /auction|bid/i.test(os(call(call(g.$round(), 'active_step'), 'class'))))
      W('info', 'Passing in an auction usually means you are out of this auction.');
    return out;
  }
  // a one-line explanation for each kind of move, shown in Learning mode
  var HELP = {
    pass: 'Pass: do nothing now. In a stock round, if everyone passes in a row the round ends.',
    bid: 'An auction: the highest bid wins. You need the money for your bid.',
    par: "Start a company: choose its first share price; you buy the president's certificate at that price.",
    buy_shares: 'Buying shares: more shares mean more dividends, and the biggest holder runs the company.',
    sell_shares: 'Selling shares: money now, but the price usually falls and you may lose a presidency.',
    dividend:
      'Pay out: shareholders get the money and the price rises. Withhold: the company keeps it and the price usually falls.',
    buy_train:
      'A company needs a train to earn money. The first train of a new kind can change the phase and make older trains rust.',
    lay_tile: 'Tiles extend and upgrade the track; better track lets trains reach more and richer stops.',
    place_token: 'A station lets the company run trains from that city and can block others.',
    run_routes: 'Each train runs a route between stations and cities; the revenue is paid out or kept.',
    take_loan: 'A loan gives cash now; the company pays interest every operating round.',
    payoff_loan: 'Paying off a loan stops its interest.',
    short: 'A short is a bet that the price will fall: you sell a share you do not own and must buy it back later.',
    convert: 'Converting gives a company more shares (and new shares to sell).',
    merge: 'Merging joins two companies into one.',
    choose: 'The rules need a choice from you here.',
    assign: 'Assigning puts a private company (or its power) to use.',
    remove_token: 'After a merger a company may have too many stations; choose which to give up.',
    discard_train: 'The company has more trains than it may keep; choose one to give up.',
    bankrupt:
      'Bankruptcy is the last resort when you cannot pay what the rules require; it is listed so that every legal move is here.',
    buy_company:
      'A company may buy a private company from a player, at a price within the limits; the money goes to the seller.',
    offer: 'Offering puts a private company up for auction; the other players bid on it.',
    split: 'Splitting divides a big company into two; you then choose how.'
  };
  // the 18xx.games user who is logged in on this page (id and name), or null
  function pageUser() {
    try {
      var sc =
        Array.prototype.map
          .call(document.scripts, function (s) {
            return s.textContent;
          })
          .filter(function (t) {
            return t.indexOf("Opal.App.$attach('app'") >= 0;
          })[0] || '';
      var i = sc.lastIndexOf('"user",');
      if (i < 0) return null;
      var mm = /^"user",Opal\.hash\("id",(\d+),"name","([^"]*)"/.exec(sc.slice(i));
      return mm ? { id: +mm[1], name: mm[2] } : null;
    } catch (e) {
      return null;
    }
  }
  // whether moves are really sent (the switch in the header); off means test mode
  function sendOn() {
    try {
      return localStorage.getItem('jnnEngine.send') === '1';
    } catch (e) {
      return false;
    }
  }
  function setSend(v) {
    try {
      localStorage.setItem('jnnEngine.send', v ? '1' : '0');
    } catch (e) {}
  }
  // send one move to 18xx.games the way the page itself does, and report the answer
  function postAction(json) {
    var body = {};
    Object.keys(json).forEach(function (k) {
      body[k] = json[k];
    });
    // An id of its own, like a second browser tab. The 18xx.games page ignores live updates that carry its own
    // id (it assumes it made those moves itself), so sending with the page's id would leave the page showing
    // the old position until it is reloaded. With a different id the page applies the move like anyone else's.
    if (!E.clientId)
      E.clientId =
        'jnn' +
        Array.prototype.map
          .call(crypto.getRandomValues(new Uint8Array(15)), function (x) {
            return ('0' + x.toString(16)).slice(-2);
          })
          .join('')
          .slice(0, 29);
    body._client_id = E.clientId;
    return fetch('/api/game/' + gid + '/action', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
      .catch(function (e) {
        // the connection failed: the move may or may not have reached the server
        var err = new Error(
          'the connection failed while sending (' + (e && e.message ? e.message : 'network error') + ')'
        );
        err.uncertain = true;
        throw err;
      })
      .then(function (r) {
        return r.text().then(function (t) {
          var j = null;
          try {
            j = JSON.parse(t);
          } catch (e) {}
          if (!r.ok || (j && j.error)) throw new Error((j && j.error) || t.slice(0, 200) || 'HTTP ' + r.status);
          return j;
        });
      });
  }
  // Self-test: walk through a finished game and check that every move of a supported kind was among the options offered
  function selfTest(J, text) {
    var raw = JSON.parse(text),
      eff = J.effectiveActions(raw),
      j0 = JSON.parse(text);
    j0.actions = [];
    j0.status = 'active';
    delete j0.result;
    var g = J.loadGame(JSON.stringify(j0)),
      ok = 0,
      miss = [],
      n = 0,
      byType = {},
      checks = [],
      k = -1,
      unsup = {};
    // two moves are the same if they buy or sell the same size of share of the same company from the same place,
    // even when the engine picks a different certificate number
    var shareKey = function (ids) {
      return (ids || [])
        .map(function (id) {
          try {
            var sh = g.$share_by_id(id),
              own = sh.$owner();
            return (
              os(sh.$corporation().$id()) +
              ':' +
              num(sh.$percent()) +
              ':' +
              (own === g.$share_pool() ? 'm' : own === sh.$corporation() ? 'i' : 'o')
            );
          } catch (e) {
            return id;
          }
        })
        .sort()
        .join(',');
    };
    var same = function (h, a, o) {
      if (o && o.amount) {
        var v = a[o.amount.key];
        if (v == null || +v < o.amount.min || +v > o.amount.max) return false;
        h = JSON.parse(JSON.stringify(h));
        h[o.amount.key] = v;
      }
      if (h.type !== a.type || String(h.entity) !== String(a.entity)) return false;
      var keys =
        {
          buy_shares: ['shares', 'purchase_for'],
          sell_shares: ['shares'],
          par: ['corporation', 'share_price'],
          dividend: ['kind'],
          buy_train: ['train', 'variant'],
          bid: ['company', 'minor', 'corporation'],
          pass: [],
          take_loan: [],
          payoff_loan: [],
          short: ['corporation'],
          convert: [],
          merge: ['corporation', 'minor'],
          choose: ['choice'],
          offer: ['company'],
          buy_company: ['company'],
          purchase_train: [],
          bankrupt: [],
          split: ['corporation'],
          assign: ['target', 'target_type'],
          remove_token: ['city'],
          discard_train: ['train']
        }[h.type] || [];
      return keys.every(function (k) {
        var x = h[k],
          y = a[k];
        if (k === 'shares') return shareKey(x) === shareKey(y);
        if (k === 'variant' && (y == null || x === y)) return true;
        return (x == null && y == null) || String(x) === String(y);
      });
    };
    eff.forEach(function (a) {
      k++;
      if (
        SENDABLE.indexOf(a.type) < 0 &&
        MAPACTS.indexOf(a.type) < 0 &&
        ['undo', 'redo', 'message', 'end_game', 'log'].indexOf(a.type) < 0 &&
        !/^program_/.test(a.type)
      )
        unsup[a.type] = (unsup[a.type] || 0) + 1;
      if (a.type === 'lay_tile' || a.type === 'place_token') {
        n++;
        try {
          var why = mapCheck(g, g.$get(a.entity_type, a.entity), a);
          if (!why) ok++;
          else {
            byType[a.type] = (byType[a.type] || 0) + 1;
            if (miss.length < 12) miss.push(a.id + ' ' + a.type + ' ' + why + ' ' + JSON.stringify(a).slice(0, 120));
          }
        } catch (e) {
          byType[a.type] = (byType[a.type] || 0) + 1;
          if (miss.length < 12) miss.push(a.id + ' ' + a.type + ' error: ' + e.message);
        }
      } else if (SENDABLE.indexOf(a.type) >= 0 && a.type !== 'message') {
        n++;
        try {
          var ent = g.$get(a.entity_type, a.entity),
            acts = arr(g.$round().$actions_for(ent)).map(os);
          var match = moveOptions(g, ent, acts).filter(function (o) {
              return same(o.h, a, o);
            })[0],
            found = !!match;
          if (found && checks.length < 10 && n % 15 === 1) {
            var hh = JSON.parse(JSON.stringify(match.h));
            if (match.amount) hh[match.amount.key] = a[match.amount.key];
            checks.push({ k: k, h: hh, a: a });
          }
          if (found) ok++;
          else byType[a.type] = (byType[a.type] || 0) + 1;
          if (!found && miss.length < 12) miss.push(a.id + ' ' + a.type + ' ' + JSON.stringify(a).slice(0, 160));
        } catch (e) {
          byType[a.type] = (byType[a.type] || 0) + 1;
          if (miss.length < 12) miss.push(a.id + ' ' + a.type + ' error: ' + e.message);
        }
      }
      g = g.$process_action(Opal.JSON.$parse(JSON.stringify(a)));
    });
    // replay a sample both ways: the move JNN-Engine builds must do exactly what the real move did
    var same2 = 0,
      diff = [];
    checks.forEach(function (c) {
      var jt = JSON.parse(text);
      jt.actions = eff.slice(0, c.k);
      jt.status = 'active';
      delete jt.result;
      var t2 = JSON.stringify(jt);
      var real = {};
      Object.keys(c.a).forEach(function (x) {
        if (['id', 'user', 'created_at', 'auto_actions'].indexOf(x) < 0) real[x] = c.a[x];
      });
      try {
        var r1 = dryRun(J, t2, c.h),
          r2 = dryRun(J, t2, real);
        if (JSON.stringify(r1.log) === JSON.stringify(r2.log)) same2++;
        else diff.push(c.a.id + ': ' + r1.log.join(' / ') + ' ≠ ' + r2.log.join(' / '));
      } catch (e) {
        diff.push(c.a.id + ': ' + e.message);
      }
    });
    return {
      title: raw.title,
      moves: n,
      found: ok,
      missingByType: byType,
      missing: miss,
      replayed: same2 + '/' + checks.length,
      replayDiffs: diff,
      notInEngine: unsup
    };
  }
  E._qgame = function () {
    return qgame(E.J);
  };
  E._moveOptions = moveOptions;
  E._mapTargets = mapTargets;
  E._hexOptions = hexOptions;
  E._curEntity = curEntity;
  // ---------- Working beside 18xx-JNNstats ----------
  // When the 18xx-JNNstats window is open, JNN-Engine shows only what you need to act; the board, market,
  // players, companies and explanations are in 18xx-JNNstats. Opened alone, it shows everything.
  function statsWin() {
    try {
      var S = window.__xxStats;
      return S && S.win && !S.win.closed ? S.win : null;
    } catch (e) {
      return null;
    }
  }
  // put the two windows side by side: JNN-Engine on the left, 18xx-JNNstats on the right
  function arrange(both) {
    try {
      var sc = w.screen || screen,
        aw = sc.availWidth,
        ah = sc.availHeight,
        al = sc.availLeft || 0,
        at = sc.availTop || 0,
        half = Math.round(aw / 2);
      w.resizeTo(half, ah);
      w.moveTo(al, at);
      var sw2 = statsWin();
      if (both && sw2) {
        sw2.resizeTo(aw - half, ah);
        sw2.moveTo(al + half, at);
      }
    } catch (e) {}
  }
  // for testing: show game id at its first n moves (sending is always off), or null to go back
  E.preview = function (id, n) {
    E.fixed = id ? { id: id, n: n } : null;
    E.game = null;
    E.q = null;
    return cycle(true);
  };
  // ---------- Problem reports ----------
  E.errors = E.errors || [];
  // remember an error (time, place, message) for the problem report
  function noteError(where, e) {
    E.errors.push(
      new Date().toISOString().slice(11, 19) + ' ' + where + ': ' + String((e && e.message) || e).slice(0, 200)
    );
    if (E.errors.length > 15) E.errors.shift();
  }
  // a plain-text report of versions, settings, the position and recent errors, to paste when something goes wrong
  function problemReport(withGame) {
    var gm = E.game,
      g = gm && gm.g,
      L = [];
    L.push('JNN-Engine problem report');
    L.push(
      'JNN-Engine ' +
        VERSION +
        ', 18xx-JNNstats ' +
        (E.J ? E.J.version + ' (API ' + E.J.apiVersion + ')' : '?') +
        (E.pinned ? ', pinned fallback' : '')
    );
    if (gm) {
      L.push(
        'Title: ' +
          gm.raw.title +
          (withGame ? ', game ' + gid : '') +
          ', ' +
          gm.raw.actions.length +
          ' moves, status ' +
          gm.raw.status
      );
      try {
        L.push(
          'Round: ' +
            os(g.$round().$name()) +
            ' ' +
            os(g.$turn()) +
            '.' +
            os(call(g.$round(), 'round_num')) +
            ', phase ' +
            os(g.$phase().$name())
        );
      } catch (e) {}
      try {
        var st = g.$round().$active_step(),
          ent = curEntity(g);
        L.push(
          'Step: ' +
            os(st.$class().$name()) +
            ', to act: ' +
            (truthy(call(ent, 'player?')) ? 'a player' : os(call(ent, 'name'))) +
            ', allowed: ' +
            arr(g.$round().$actions_for(ent))
              .map(os)
              .filter(function (a) {
                return !/^program_|^(log|message|end_game)$/.test(a);
              })
              .join(' ')
        );
      } catch (e) {}
    }
    L.push(
      'Sending: ' +
        (sendOn() ? 'on' : 'off (test mode)') +
        ', Learning mode: ' +
        ((E.J && E.J.learnLevel()) || 'off') +
        ', privacy: ' +
        (E.J && E.J.privacyOn() ? 'on' : 'off')
    );
    L.push('Browser: ' + navigator.userAgent);
    L.push('Recent errors: ' + (E.errors.length ? '' : 'none'));
    E.errors.forEach(function (x) {
      L.push('  ' + x);
    });
    L.push('What happened (please write a line or two):');
    return L.join('\n');
  }
  // the box that shows the problem report with a button to copy it
  function reportBox() {
    var doc = w.document,
      old = doc.getElementById('cbox');
    if (old) old.remove();
    var box = doc.createElement('div');
    box.id = 'cbox';
    doc.body.appendChild(box);
    var fill = function () {
      var t = problemReport(doc.getElementById('rp-g') && doc.getElementById('rp-g').checked);
      box.innerHTML =
        '<div class="cb"><h3>Problem report</h3><p class="note">Player names are left out where possible, but error messages can contain them: read the text before you share it. Add the game number only if you want the reader to open the game.</p>' +
        '<label class="ack"><input type="checkbox" id="rp-g"> Include the game number</label><textarea id="rp-t" style="width:100%;height:220px;font:12px ui-monospace,monospace">' +
        esc(t) +
        '</textarea>' +
        '<div class="cbb"><button class="pill go" id="rp-c">Copy</button><button class="pill" id="cb-x">Close</button></div></div>';
      doc.getElementById('cb-x').onclick = function () {
        box.remove();
      };
      doc.getElementById('rp-g').onchange = function () {
        var on = this.checked;
        fill();
        doc.getElementById('rp-g').checked = on;
        doc.getElementById('rp-t').value = problemReport(on);
      };
      doc.getElementById('rp-c').onclick = function () {
        var ta = doc.getElementById('rp-t'),
          b = this;
        var done = function () {
          b.textContent = 'Copied';
        };
        try {
          w.navigator.clipboard.writeText(ta.value).then(done, function () {
            ta.select();
            doc.execCommand('copy');
            done();
          });
        } catch (e) {
          ta.select();
          try {
            doc.execCommand('copy');
            done();
          } catch (e2) {}
        }
      };
    };
    fill();
  }

  // ---------- Automatic option test (a tool for testing, not used while playing) ----------
  // At sampled positions of a game, try every choice JNN-Engine offers on a copy and check the rules engine accepts it.
  // This finds the opposite mistake to selfTest: offering a move that is not allowed.
  // yield to the page without timers (browsers run timers only about once a minute in hidden windows)
  function soon(fn) {
    try {
      var mc = new MessageChannel();
      mc.port1.onmessage = function () {
        fn();
      };
      mc.port2.postMessage(0);
    } catch (e) {
      setTimeout(fn, 0);
    }
  }
  // test tool: at several positions of a finished game, try every choice the window offers on a copy and list the ones the rules refuse
  function optionTest(J, text, cfg) {
    cfg = cfg || {};
    var positions = cfg.positions || 8,
      maxOpts = cfg.maxOpts || 14;
    var raw = JSON.parse(text),
      acts0 = raw.actions || [],
      cand = [];
    acts0.forEach(function (a, i) {
      if (i > 0 && ['undo', 'redo', 'message'].indexOf(a.type) < 0) cand.push(i);
    });
    var picks = [];
    for (var q = 0; q < positions && cand.length; q++) {
      var v = cand[Math.floor(((q + 0.5) * cand.length) / positions)];
      if (picks.indexOf(v) < 0) picks.push(v);
    }
    var res = { title: raw.title, positions: 0, tried: 0, ok: 0, bad: [], byType: {}, ms: 0 },
      t0 = Date.now(),
      jobs = [];
    picks.forEach(function (k) {
      var jt = JSON.parse(text);
      jt.actions = acts0.slice(0, k);
      jt.status = 'active';
      delete jt.result;
      var tk = JSON.stringify(jt);
      var g;
      try {
        g = J.loadGame(tk);
      } catch (e) {
        return;
      }
      if (truthy(call(g, 'finished'))) return;
      var ent = curEntity(g);
      if (!ent) return;
      res.positions++;
      var acts = [];
      try {
        acts = arr(g.$round().$actions_for(ent)).map(os);
      } catch (e) {}
      var opts = [];
      try {
        opts = moveOptions(g, ent, acts).concat(
          extraOptions(g, ent).filter(function (o) {
            return !o.mapUse;
          })
        );
      } catch (e) {
        res.bad.push({ k: k, label: 'reading the choices', err: e.message });
      }
      try {
        var tg = mapTargets(g, ent, acts),
          hx = Object.keys(tg);
        [hx[0], hx[Math.floor(hx.length / 2)], hx[hx.length - 1]]
          .filter(function (x, i, A) {
            return x && A.indexOf(x) === i;
          })
          .forEach(function (id) {
            var ho = hexOptions(g, ent, id, tg[id]);
            opts = opts.concat(ho.slice(0, 2), ho.slice(-1));
          });
      } catch (e) {
        res.bad.push({ k: k, label: 'reading the map choices', err: e.message });
      }
      // a spread of the choices, so big lists (many shares, many bids) are still covered
      if (opts.length > maxOpts) {
        var o2 = [];
        for (var z = 0; z < maxOpts; z++) o2.push(opts[Math.floor((z * opts.length) / maxOpts)]);
        opts = o2;
      }
      opts.forEach(function (o) {
        jobs.push({ k: k, text: tk, o: o });
      });
    });
    // run the dry runs one at a time with short breaks, so the page stays responsive
    return new Promise(function (resolve) {
      var i = 0;
      (function next() {
        // work in slices of about half a second (browsers slow down timers in hidden windows)
        var until = Date.now() + 500;
        while (i < jobs.length && Date.now() < until) {
          var jb = jobs[i++],
            h = JSON.parse(JSON.stringify(jb.o.h));
          if (jb.o.amount) h[jb.o.amount.key] = jb.o.amount.min;
          res.tried++;
          try {
            dryRun(J, jb.text, h);
            res.ok++;
          } catch (e) {
            var em = e.message || String(e);
            if (
              h.type === 'lay_tile' &&
              /must use new track|new track must|must be city tile or use new track/i.test(em)
            ) {
              res.late = (res.late || 0) + 1;
              continue;
            }
            if (jb.o.unsure) {
              res.late = (res.late || 0) + 1;
              continue;
            }
            res.byType[h.type] = (res.byType[h.type] || 0) + 1;
            if (res.bad.length < 25)
              res.bad.push({
                k: jb.k,
                label: jb.o.label,
                err: (e.message || String(e)).slice(0, 160),
                h: JSON.stringify(h).slice(0, 200)
              });
          }
        }
        if (i >= jobs.length) {
          res.ms = Date.now() - t0;
          resolve(res);
          return;
        }
        soon(next);
      })();
    });
  }
  E.optionTest = function (id, cfg) {
    return pickStats()
      .then(loadStats)
      .then(function (J) {
        return J.fetchGameText(id || gid).then(function (t) {
          var raw = JSON.parse(t);
          return J.ensureTitle(raw.title).then(function () {
            return optionTest(J, t, cfg);
          });
        });
      });
  };
  // both tests on one finished game, with a single fetch
  E.testGame = function (id, cfg) {
    return pickStats()
      .then(loadStats)
      .then(function (J) {
        return J.fetchGameText(id).then(function (t) {
          var raw = JSON.parse(t);
          return J.ensureTitle(raw.title).then(function () {
            var st = selfTest(J, t);
            return optionTest(J, t, cfg).then(function (ot) {
              return { title: raw.title, status: raw.status, self: st, options: ot };
            });
          });
        });
      });
  };
  E.selfTest = function (id) {
    return pickStats()
      .then(loadStats)
      .then(function (J) {
        return J.fetchGameText(id || gid).then(function (t) {
          var raw = JSON.parse(t);
          return J.ensureTitle(raw.title).then(function () {
            return selfTest(J, t);
          });
        });
      });
  };

  // ---------- Moves on the board: tiles, stations, routes ----------
  var MAPACTS = ['lay_tile', 'place_token', 'run_routes'];
  // a throwaway copy of the game for questions that change tiles (rotations) or run the auto-router
  // the working copy: replaying a long game takes seconds, so new moves are applied to the copy one by one when possible
  function qgame(J) {
    var acts = E.game.raw.actions,
      n = acts.length,
      q = E.q;
    if (q && q.n === n && q.lastId === (n ? acts[n - 1].id : 0)) return q.g;
    if (
      q &&
      q.n < n &&
      q.n > 0 &&
      acts[q.n - 1] &&
      acts[q.n - 1].id === q.lastId &&
      J.applyActions(q.g, acts.slice(q.n))
    ) {
      q.n = n;
      q.lastId = acts[n - 1].id;
      return q.g;
    }
    E.q = { n: n, lastId: n ? acts[n - 1].id : 0, g: J.loadGame(JSON.stringify(E.game.raw)) };
    return E.q.g;
  }
  // the entity whose map moves are shown: the one to act, or a private company whose power is being used
  function mapEntity(g) {
    var c = curEntity(g);
    if (!E.mapEnt) return c;
    try {
      var e2 = g.$get(E.mapEnt.type, E.mapEnt.id);
      if (
        !nil(e2) &&
        arr(g.$round().$actions_for(e2))
          .map(os)
          .some(function (a) {
            return MAPACTS.indexOf(a) >= 0;
          })
      )
        return e2;
    } catch (e) {}
    E.mapEnt = null;
    return c;
  }
  // moves the player can make for others right now: the companies they run (1817 loans and buy-backs in a
  // stock round, for example) and the powers of private companies they or their company own
  function extraOptions(g, ent) {
    var out = [],
      round = g.$round(),
      seen = {};
    var meta = function (a) {
      return ['end_game', 'message', 'undo', 'redo', 'log', 'pass', 'bankrupt'].indexOf(a) >= 0 || /^program_/.test(a);
    };
    var others = [];
    if (truthy(call(ent, 'player?')))
      arr(g.$corporations()).forEach(function (c) {
        if (call(c, 'owner') === ent) others.push(c);
      });
    var owners = [ent];
    var pres = call(ent, 'owner');
    if (pres && truthy(call(pres, 'player?'))) owners.push(pres);
    owners.forEach(function (o) {
      arr(call(o, 'companies')).forEach(function (co) {
        others.push(co);
      });
    });
    others.forEach(function (x) {
      var key = os(call(x, 'id'));
      if (seen[key]) return;
      seen[key] = 1;
      var acts = [];
      try {
        acts = arr(round.$actions_for(x))
          .map(os)
          .filter(function (a) {
            return !meta(a);
          });
      } catch (e) {}
      if (!acts.length) return;
      var isCo = truthy(call(x, 'company?')),
        who = os(call(x, 'name'));
      moveOptions(
        g,
        x,
        acts.filter(function (a) {
          return MAPACTS.indexOf(a) < 0;
        })
      ).forEach(function (o) {
        if (o.h.type === 'pass') return;
        // a private company "buying" a share is an exchange: the company is given up for the share
        if (isCo && o.h.type === 'buy_shares' && /^Buy /.test(o.label)) {
          o.label = 'Exchange ' + who + ' for ' + o.label.replace(/^Buy /, '').replace(/ \(\D?[\d.,]+\)$/, '');
          o.group = 'Use ' + who;
        } else
          o.group = o.group.indexOf('Use ' + who) === 0 ? o.group : (isCo ? 'Use ' : 'For ') + who + ': ' + o.group;
        out.push(o);
      });
      if (
        acts.some(function (a) {
          return MAPACTS.indexOf(a) >= 0;
        })
      )
        out.push({
          group: (isCo ? 'Use ' : 'For ') + who,
          label: isCo ? 'Use ' + who + ' on the map' : 'Show ' + who + "'s map moves",
          h: {},
          mapUse: { type: isCo ? 'company' : 'corporation', id: key, key: key }
        });
    });
    if (E.mapEnt) out.push({ group: 'Map', label: 'Back to the normal map moves', h: {}, mapUse: {} });
    return out;
  }
  // the company or player whose turn it is, or null
  function curEntity(g) {
    try {
      return g.$round().$active_step().$current_entity();
    } catch (e) {
      return null;
    }
  }
  // small lookups on the rules engine: the step that handles a move, the JSON that names who moves
  function stepFor(g, ent, act) {
    try {
      var st = g.$round().$step_for(ent, act);
      return nil(st) ? null : st;
    } catch (e) {
      return null;
    }
  }
  function entJson(ent) {
    var id = os(call(ent, 'id'));
    return {
      entity: isNaN(+id) ? id : +id,
      entity_type: truthy(call(ent, 'player?'))
        ? 'player'
        : truthy(call(ent, 'corporation?'))
          ? 'corporation'
          : truthy(call(ent, 'minor?'))
            ? 'minor'
            : 'company'
    };
  }
  // whether a company can reach a city with its network, so a station placed there is usable
  function tokConnected(g, ent, c) {
    if (truthy(call(ent, 'company?'))) return true; // special powers can place without a connection; the dry run checks
    // a home station needs no connection: no station placed yet, or a home-station step
    try {
      if (
        !arr(call(ent, 'tokens')).some(function (t) {
          return truthy(call(t, 'used'));
        })
      )
        return true;
    } catch (e) {}
    try {
      var st = g.$round().$active_step();
      if (/Home/i.test(os(st.$class().$name()))) return true;
    } catch (e) {}
    try {
      var nodes = g.$token_graph_for_entity(ent).$connected_nodes(ent);
      return truthy(nodes['$[]'](c));
    } catch (e) {
      return true;
    }
  }
  // who owns the stations a company places (some titles place for another company), and the cities on a hex
  function tokOwner(g, ent) {
    try {
      var o = g.$token_owner(ent);
      return nil(o) ? ent : o;
    } catch (e) {
      return ent;
    }
  }
  function tileCities(hex) {
    var t = call(hex, 'tile');
    return t ? arr(call(t, 'cities')) : [];
  }
  // which hexes take a tile or a station now
  function mapTargets(g, ent, acts) {
    var out = {},
      ts = acts.indexOf('lay_tile') >= 0 ? stepFor(g, ent, 'lay_tile') : null,
      tk = acts.indexOf('place_token') >= 0 ? stepFor(g, ent, 'place_token') : null;
    arr(g.$hexes()).forEach(function (hex) {
      var id = os(hex.$id()),
        k = '';
      var mine = false;
      try {
        mine = truthy(hex['$assigned?']('mine'));
      } catch (e) {}
      if (ts && !mine) {
        try {
          if (truthy(ts.$available_hex(ent, hex)) && arr(ts.$upgradeable_tiles(ent, hex)).length) k += 't';
        } catch (e) {}
      }
      if (tk) {
        try {
          if (
            truthy(tk.$available_hex(ent, hex)) &&
            tileCities(hex).some(function (c) {
              try {
                return (
                  truthy(c['$tokenable?'](tokOwner(g, ent))) ||
                  (truthy(call(ent, 'company?')) &&
                    arr(c.$tokens()).some(function (x) {
                      return nil(x);
                    }))
                );
              } catch (e2) {
                return false;
              }
            })
          )
            k += 's';
        } catch (e) {}
      }
      if (k) out[id] = k;
    });
    return out;
  }
  // the legal tiles (with their legal rotations) and station spots of one hex, as options
  function hexOptions(g, ent, hexId, kinds) {
    var hex = g.$hex_by_id(hexId),
      out = [],
      ej = entJson(ent),
      money = function (v) {
        try {
          return os(g.$format_currency(v));
        } catch (e) {
          return String(v);
        }
      };
    if (kinds.indexOf('t') >= 0) {
      var ts = stepFor(g, ent, 'lay_tile'),
        tiles = [];
      try {
        tiles = arr(ts.$upgradeable_tiles(ent, hex));
      } catch (e) {}
      tiles.forEach(function (tile) {
        // the same rotations the site offers; its "new track" rule is only checked when the tile is laid (the confirmation shows it)
        var rots = arr(call(tile, 'legal_rotations')).map(num);
        // terrain and upgrade costs: a lay the company cannot pay for is shown with a note (a private company could still pay or discount it)
        var cost = null,
          bp = null,
          costNote = '',
          tooDear = false;
        // the terrain on the hex (mountains, water); some titles charge less for some tiles, so this is the most it costs
        try {
          cost = arr(call(hex.$tile(), 'upgrades')).reduce(function (a, u) {
            return a + (num(call(u, 'cost')) || 0);
          }, 0);
        } catch (e) {}
        try {
          bp = num(g.$buying_power(ent));
        } catch (e) {
          bp = num(call(ent, 'cash'));
        }
        if (cost) {
          costNote = ' (terrain ' + money(cost) + (bp != null && cost > bp ? ', more than the company has' : '') + ')';
          tooDear = bp != null && cost > bp;
        }
        rots.forEach(function (r) {
          var h = {
            type: 'lay_tile',
            entity: ej.entity,
            entity_type: ej.entity_type,
            hex: hexId,
            tile: os(tile.$id()),
            rotation: r
          };
          out.push({
            group: 'Tile on ' + hexId,
            label: 'Tile ' + os(tile.$name()) + ' on ' + hexId + costNote,
            h: h,
            svg: tileSvg(tile, r, os(call(hex, 'layout')) || 'flat'),
            unsure: tooDear
          });
        });
      });
    }
    if (kinds.indexOf('s') >= 0) {
      var tk = stepFor(g, ent, 'place_token'),
        toks = [];
      try {
        toks = arr(tk.$available_tokens(ent));
      } catch (e) {}
      var owner = null;
      try {
        owner = g.$token_owner(ent);
      } catch (e) {}
      tileCities(hex).forEach(function (c, ci) {
        try {
          if (
            !(
              truthy(c['$tokenable?'](tokOwner(g, ent))) ||
              (truthy(call(ent, 'company?')) &&
                arr(c.$tokens()).some(function (x) {
                  return nil(x);
                }))
            )
          )
            return;
        } catch (e) {
          return;
        }
        var slot = null;
        try {
          slot = c.$get_slot(owner || ent);
          slot = nil(slot) ? null : num(slot);
        } catch (e) {}
        if (slot == null) {
          try {
            slot = arr(c.$tokens()).findIndex(function (x) {
              return nil(x);
            });
          } catch (e) {}
          if (slot < 0) slot = 0;
        }
        var h = { type: 'place_token', entity: ej.entity, entity_type: ej.entity_type, city: os(c.$id()), slot: slot };
        if (owner) h.tokener = os(owner.$id());
        var tt = toks[0] ? os(call(toks[0], 'type')) : '';
        if (tt && tt !== 'normal') h.token_type = tt;
        var name = os(call(hex, 'location_name')) || hexId;
        var conn = tokConnected(g, ent, c);
        out.push({
          group: 'Station on ' + hexId,
          label:
            'Place a station in ' +
            name +
            (tileCities(hex).length > 1 ? ' (city ' + (ci + 1) + ')' : '') +
            (conn ? '' : ' (not connected by track: the rules may refuse it)'),
          h: h,
          unsure: !conn
        });
      });
    }
    return out;
  }
  // a small drawing of a tile at a rotation, from the engine's track data (drawn here, not copied from the site)
  var TILE_COL = {
    yellow: '#f2d25a',
    green: '#6dbb4b',
    brown: '#c47a45',
    gray: '#b9b9b9',
    grey: '#b9b9b9',
    white: '#f4f1e8',
    blue: '#7fb2dd'
  };
  // a tile drawn on its own (for the tile buttons): its colour, track and stops, turned the given way
  function tileSvg(tile, rot, layout) {
    try {
      tile['$rotate!'](rot);
    } catch (e) {}
    var col = TILE_COL[os(call(tile, 'color'))] || '#ddd';
    var pts = '100,0 50,86.6 -50,86.6 -100,0 -50,-86.6 50,-86.6';
    return (
      '<svg viewBox="-110 -112 220 224" width="74" height="76"><g transform="' +
      (layout === 'pointy' ? 'rotate(30)' : '') +
      '"><polygon points="' +
      pts +
      '" fill="' +
      col +
      '" stroke="#555" stroke-width="3"/>' +
      trackSvg(tile, true) +
      '</g>' +
      '<text x="0" y="108" text-anchor="middle" font-size="26" font-weight="600" fill="currentColor">' +
      esc(os(call(tile, 'name'))) +
      '</text></svg>'
    );
  }
  // the track and stops of a tile, in a hex of radius 100 (flat orientation); stops can be left out where the board already draws them
  function trackSvg(tile, withStops, ink, thin) {
    ink = ink || '#000';
    var tw = thin ? 0.7 : 1,
      G = tileGeom(tile),
      paths = G.paths;
    var lines = paths
      .map(function (p) {
        var d = G.pathD(p);
        if (!d) return '';
        var tr = os(call(p, 'track')),
          sty =
            tr === 'narrow'
              ? ' stroke-width="' + 7 * tw + '" stroke-dasharray="14 7"'
              : tr === 'dual'
                ? ' stroke-width="' + 13 * tw + '" stroke-dasharray="20 5"'
                : ' stroke-width="' + 13 * tw + '"';
        return '<path d="' + d + '" stroke="' + ink + '" fill="none"' + sty + '/>';
      })
      .join('');
    var dots = G.dots;
    return lines + (withStops ? dots : '');
  }
  // where a tile's exits, cities and towns sit (hex of radius 100, flat orientation), and the line of each of its paths
  function tileGeom(tile) {
    var R = 86.6,
      ep = function (e) {
        var a = (e * Math.PI) / 3;
        return [-Math.sin(a) * R, Math.cos(a) * R];
      },
      f = function (v) {
        return v.toFixed(1);
      };
    var paths = arr(call(tile, 'paths'));
    // where each city or town sits: in the middle if it is the only one, otherwise towards its own exits
    var allN = arr(call(tile, 'nodes'));
    if (!allN.length) allN = arr(call(tile, 'cities')).concat(arr(call(tile, 'towns')));
    var nodes = allN.map(function (n) {
      return { o: n, city: truthy(call(n, 'city?')), town: truthy(call(n, 'town?')) };
    });
    nodes.forEach(function (n) {
      var ex = [],
        nid = os(call(n.o, 'id'));
      paths.forEach(function (p) {
        if (
          arr(call(p, 'nodes')).some(function (x) {
            return x === n.o || (nid && os(call(x, 'id')) === nid);
          })
        )
          arr(call(p, 'exits')).forEach(function (e) {
            ex.push(num(e));
          });
      });
      if (!ex.length)
        arr(call(n.o, 'paths')).forEach(function (p) {
          arr(call(p, 'exits')).forEach(function (e) {
            ex.push(num(e));
          });
        });
      n.ex = ex;
    });
    // an exit every city shares (Chicago's track to the west in 1846) says nothing about where each city sits
    var shared =
      nodes.length > 1
        ? (nodes[0].ex || []).filter(function (e) {
            return nodes.every(function (n) {
              return (n.ex || []).indexOf(e) >= 0;
            });
          })
        : [];
    nodes.forEach(function (n) {
      var ex = (n.ex || []).filter(function (e) {
        return shared.indexOf(e) < 0;
      });
      if (!ex.length) ex = n.ex || [];
      if (nodes.length === 1) {
        n.x = 0;
        n.y = 0;
        return;
      }
      if (!ex.length) {
        var k = nodes.indexOf(n),
          a0 = (k * 2 * Math.PI) / nodes.length;
        n.x = Math.cos(a0) * 40;
        n.y = Math.sin(a0) * 40;
        return;
      }
      var sx = 0,
        sy = 0;
      ex.forEach(function (e) {
        var q = ep(e);
        sx += q[0];
        sy += q[1];
      });
      n.x = (sx / ex.length) * 0.5;
      n.y = (sy / ex.length) * 0.5;
    });
    var at = function (o) {
      var oid = os(call(o, 'id'));
      for (var i = 0; i < nodes.length; i++)
        if (nodes[i].o === o || (oid && os(call(nodes[i].o, 'id')) === oid)) return [nodes[i].x, nodes[i].y];
      return [0, 0];
    };
    var pathD = function (p) {
      var ends = arr(call(p, 'exits'))
        .map(function (e) {
          return ep(num(e));
        })
        .concat(arr(call(p, 'nodes')).map(at));
      if (ends.length < 2) {
        if (!ends.length) return '';
        ends.push([0, 0]);
      }
      var a = ends[0],
        b = ends[1];
      // curves between two edges bend gently towards the middle (a sharp curve stays near its corner)
      if (arr(call(p, 'exits')).length === 2) {
        var cx = ((a[0] + b[0]) / 2) * 0.55,
          cy = ((a[1] + b[1]) / 2) * 0.55;
        return 'M' + f(a[0]) + ' ' + f(a[1]) + ' Q' + f(cx) + ' ' + f(cy) + ' ' + f(b[0]) + ' ' + f(b[1]);
      }
      return 'M' + f(a[0]) + ' ' + f(a[1]) + ' L' + f(b[0]) + ' ' + f(b[1]);
    };
    var dots = nodes
      .map(function (n) {
        return n.city
          ? '<circle cx="' +
              f(n.x) +
              '" cy="' +
              f(n.y) +
              '" r="' +
              (nodes.length > 1 ? 19 : 24) +
              '" fill="#fff" stroke="#000" stroke-width="4"/>'
          : n.town
            ? '<circle cx="' + f(n.x) + '" cy="' + f(n.y) + '" r="10" fill="#000"/>'
            : '<circle cx="' + f(n.x) + '" cy="' + f(n.y) + '" r="7" fill="#000"/>';
      })
      .join('');
    return { paths: paths, nodes: nodes, f: f, at: at, pathD: pathD, dots: dots };
  }

  // the board with the hexes you can click outlined
  // ---------- The board: track, names, values and terrain; zoom and pan; the ghost tile ----------
  function mapState(J) {
    var g = qgame(J),
      ent = mapEntity(g);
    if (!ent) return { targets: {}, ma: [], ent: null };
    var acts = [];
    try {
      acts = arr(g.$round().$actions_for(ent)).map(os);
    } catch (e) {}
    var ma = MAPACTS.filter(function (a) {
        return acts.indexOf(a) >= 0;
      }),
      t = {};
    if (ma.indexOf('lay_tile') >= 0 || ma.indexOf('place_token') >= 0) {
      try {
        t = mapTargets(g, ent, acts);
      } catch (e) {}
    }
    return { targets: t, ma: ma, ent: ent, acts: acts };
  }
  // the value a stop pays, e.g. "20" or "30/50/60" for an off-board area
  function stopValue(n) {
    try {
      var r = call(n, 'revenue');
      if (r == null || nil(r)) return '';
      if (typeof r === 'number') return r ? String(r) : '';
      if (has(r, 'values')) {
        var v = arr(r.$values())
          .map(num)
          .filter(function (x, i, A) {
            return A.indexOf(x) === i;
          });
        return v.join('/');
      }
    } catch (e) {}
    return '';
  }
  // the board: the 18xx-JNNstats board drawing with our layers on top (network, distances, targets, ghost tile, routes)
  function mapSvg(J, d, targets) {
    var svg = J.boardSvg(d, null, [], 1400),
      P = J.hexPositions(d, 26),
      u = 26,
      flat = P.flat,
      ov = [],
      g = qgame(J),
      dark = J.isDark(w);
    var ink = dark ? '#d8d3c6' : '#1b1b1b',
      sc = (u / 100).toFixed(4);
    var poly = function (cx, cy, r) {
      var q = [];
      for (var a = 0; a < 6; a++) {
        var rad = (((flat ? 0 : 30) + a * 60) * Math.PI) / 180;
        q.push((cx + r * Math.cos(rad)).toFixed(1) + ',' + (cy + r * Math.sin(rad)).toFixed(1));
      }
      return q.join(' ');
    };
    var place = function (c) {
      return (
        'translate(' + c[0].toFixed(1) + ',' + c[1].toFixed(1) + ') scale(' + sc + ')' + (flat ? '' : ' rotate(30)')
      );
    };
    var tr = [],
      det = [];
    arr(g.$hexes()).forEach(function (hx) {
      var id = os(hx.$id()),
        c = P.pos[id],
        tl = call(hx, 'tile');
      if (!c || !tl) return;
      if (E.ghost && E.ghost.hex === id) return; // the ghost tile is drawn instead
      if (arr(call(tl, 'paths')).length)
        tr.push('<g transform="' + place(c) + '">' + trackSvg(tl, false, ink, true) + '</g>');
      // names, values and terrain costs: details that grow readable as you zoom in
      var nm = os(call(hx, 'location_name'));
      if (nm)
        det.push(
          '<text class="dn" x="' +
            c[0].toFixed(1) +
            '" y="' +
            (c[1] + u * 0.78).toFixed(1) +
            '" text-anchor="middle">' +
            esc(nm) +
            '</text>'
        );
      var nodes = arr(call(tl, 'cities')).concat(arr(call(tl, 'towns'))),
        off = arr(call(tl, 'offboards')),
        v = '';
      if (nodes.length) v = stopValue(nodes[0]);
      else if (off.length) v = stopValue(off[0]);
      if (v)
        det.push(
          '<g class="dv"><rect x="' +
            (c[0] - u * 0.62).toFixed(1) +
            '" y="' +
            (c[1] - u * 0.78).toFixed(1) +
            '" width="' +
            (4 + v.length * 3.6).toFixed(1) +
            '" height="8" rx="2"/><text x="' +
            (c[0] - u * 0.62 + 2).toFixed(1) +
            '" y="' +
            (c[1] - u * 0.78 + 6.2).toFixed(1) +
            '">' +
            esc(v) +
            '</text></g>'
        );
      var cost = 0,
        kind = '';
      try {
        arr(call(tl, 'upgrades')).forEach(function (up) {
          cost += num(call(up, 'cost')) || 0;
          var tt = arr(call(up, 'terrains')).map(os).join(' ');
          if (/water|river|lake|sea/.test(tt)) kind = '≈';
          else if (/mountain|hill/.test(tt) && !kind) kind = '▲';
        });
      } catch (e) {}
      if (cost)
        det.push(
          '<text class="dc" x="' +
            (c[0] + u * 0.42).toFixed(1) +
            '" y="' +
            (c[1] + u * 0.42).toFixed(1) +
            '" text-anchor="middle">' +
            (kind || '$') +
            cost +
            '</text>'
        );
    });
    var trk = '<g class="trk" pointer-events="none">' + tr.join('') + '</g>',
      ci = svg.indexOf('<circle');
    if (ci > 0) svg = svg.slice(0, ci) + trk + svg.slice(ci);
    else ov.push(trk);
    ov.push('<g class="det" pointer-events="none">' + det.join('') + '</g>');
    // network: dim what the acting company cannot reach, ring its stations
    var ne = netEntity();
    E.net = null;
    if (ne && E.netOn) {
      E.net = networkHexes(g, ne);
      var dimmed = [];
      Object.keys(P.pos).forEach(function (id) {
        if (!E.net[id]) dimmed.push('<polygon points="' + poly(P.pos[id][0], P.pos[id][1], u) + '"/>');
      });
      var ccol = '#2e9e5b';
      try {
        (d.corps || []).forEach(function (cc) {
          if (cc.name === os(ne.$name())) ccol = cc.color || ccol;
        });
      } catch (e) {}
      ov.push('<g class="dim" pointer-events="none">' + dimmed.join('') + '</g>');
      ov.push(
        '<g pointer-events="none">' +
          Object.keys(E.net)
            .filter(function (id) {
              return E.net[id] === 2 && P.pos[id];
            })
            .map(function (id) {
              return (
                '<polygon points="' +
                poly(P.pos[id][0], P.pos[id][1], u - 3) +
                '" fill="none" stroke="' +
                ccol +
                '" stroke-width="3"/>'
              );
            })
            .join('') +
          '</g>'
      );
    }
    // stations with letters, readable when zoomed in (and in any colour)
    var tk = [];
    arr(g.$hexes()).forEach(function (hx) {
      var id = os(hx.$id()),
        c = P.pos[id];
      if (!c) return;
      arr(call(call(hx, 'tile'), 'cities')).forEach(function (ct, ci, A) {
        var names = arr(call(ct, 'tokens'))
          .filter(function (t) {
            return !nil(t);
          })
          .map(function (t) {
            return os(call(call(t, 'corporation'), 'name'));
          });
        if (!names.length) return;
        tk.push(
          '<text class="tl" x="' +
            c[0].toFixed(1) +
            '" y="' +
            (c[1] + u * 0.42 + ci * 5).toFixed(1) +
            '" text-anchor="middle">' +
            esc((A.length > 1 ? ci + 1 + ': ' : '') + names.join(' · ')) +
            '</text>'
        );
      });
    });
    ov.push('<g class="det" pointer-events="none">' + tk.join('') + '</g>');
    // distances in hexes from a chosen hex
    if (E.distFrom && P.pos[E.distFrom]) {
      var mx = longestH(g) || 6,
        dd = hexDistances(P, E.distFrom, mx);
      ov.push(
        '<g class="dist" pointer-events="none">' +
          Object.keys(dd)
            .map(function (id) {
              var c = P.pos[id];
              return dd[id]
                ? '<circle cx="' +
                    (c[0] + u * 0.5).toFixed(1) +
                    '" cy="' +
                    (c[1] - u * 0.45).toFixed(1) +
                    '" r="5.2"/><text x="' +
                    (c[0] + u * 0.5).toFixed(1) +
                    '" y="' +
                    (c[1] - u * 0.45 + 2).toFixed(1) +
                    '" text-anchor="middle">' +
                    dd[id] +
                    '</text>'
                : '<polygon class="from" points="' + poly(c[0], c[1], u - 2) + '"/>';
            })
            .join('') +
          '</g>'
      );
    }
    // an invisible area per hex, for details on hover
    ov.push(
      '<g class="his">' +
        Object.keys(P.pos)
          .map(function (id) {
            return (
              '<polygon class="hi" data-hex="' + esc(id) + '" points="' + poly(P.pos[id][0], P.pos[id][1], u) + '"/>'
            );
          })
          .join('') +
        '</g>'
    );
    Object.keys(targets || {}).forEach(function (id) {
      var c = P.pos[id];
      if (!c) return;
      ov.push(
        '<polygon class="hx' +
          (E.selHex === id ? ' sel' : '') +
          '" data-hex="' +
          esc(id) +
          '" data-k="' +
          targets[id] +
          '" points="' +
          poly(c[0], c[1], u - 2) +
          '"><title>' +
          esc(
            id + (targets[id].indexOf('t') >= 0 ? ': tile' : '') + (targets[id].indexOf('s') >= 0 ? ': station' : '')
          ) +
          '</title></polygon>'
      );
    });
    // the ghost: the chosen tile, in the chosen rotation, where it would go
    if (E.ghost && P.pos[E.ghost.hex]) {
      try {
        var gh = E.ghost,
          o = E.opts[gh.rots[gh.ri]],
          tile = null;
        if (!o || !o.h || o.h.tile !== gh.tile || o.h.hex !== gh.hex) throw new Error('stale');
        arr(g.$tiles()).forEach(function (t) {
          if (!tile && os(t.$id()) === o.h.tile) tile = t;
        });
        if (tile) {
          tile['$rotate!'](o.h.rotation);
          var c2 = P.pos[gh.hex];
          ov.push(
            '<g class="ghost" pointer-events="none" transform="' +
              place(c2) +
              '"><polygon points="100,0 50,86.6 -50,86.6 -100,0 -50,-86.6 50,-86.6" fill="' +
              (TILE_COL[os(call(tile, 'color'))] || '#ddd') +
              '" fill-opacity=".92" stroke="#2e9e5b" stroke-width="9"/>' +
              trackSvg(tile, true) +
              '</g>'
          );
        }
      } catch (e) {}
    }
    ov.push(routesSvg(P, place));
    svg = svg.replace(/<\/svg>\s*$/, ov.join('') + '</svg>');
    // one map element we can zoom and pan
    var vb = (svg.match(/viewBox="([^"]+)"/) || [])[1];
    E.mapFull = vb ? vb.split(/\s+/).map(Number) : null;
    return svg.replace(/^<svg /, '<svg id="jmap" ').replace(/style="max-width:[^"]*"/, '');
  }
  // ---------- The board's extra views: network, hex details, distances, station letters ----------
  function netEntity() {
    var e = E.ms && E.ms.ent;
    return e && truthy(call(e, 'corporation?')) ? e : null;
  }
  // hexes the acting company can reach with its track from its stations
  function networkHexes(g, ent) {
    var out = {};
    try {
      var gr = has(g, 'token_graph_for_entity') ? g.$token_graph_for_entity(ent) : g.$graph();
      arr(gr.$connected_hexes(ent).$keys()).forEach(function (h) {
        out[os(h.$id())] = 1;
      });
    } catch (e) {}
    try {
      arr(call(ent, 'tokens')).forEach(function (t) {
        var c = call(t, 'city');
        if (c && truthy(call(t, 'used'))) out[os(call(call(c, 'hex'), 'id'))] = 2;
      });
    } catch (e) {}
    return out;
  }
  // neighbours by position, for distances counted in hexes (H trains in The Old Prince 1871)
  function hexDistances(P, from, max) {
    var ids = Object.keys(P.pos),
      d = {},
      q = [from],
      lim = 26 * Math.sqrt(3) * 1.15;
    d[from] = 0;
    while (q.length) {
      var a = q.shift();
      if (d[a] >= max) continue;
      var pa = P.pos[a];
      ids.forEach(function (b) {
        if (d[b] != null) return;
        var pb = P.pos[b];
        if (Math.abs(pa[0] - pb[0]) + Math.abs(pa[1] - pb[1]) > lim * 1.5) return;
        if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) <= lim) {
          d[b] = d[a] + 1;
          q.push(b);
        }
      });
    }
    return d;
  }
  // the longest train in the game, in stops (the distance view stops counting there)
  function longestH(g) {
    var m = 0;
    try {
      arr(g.$depot().$trains())
        .concat(
          [].concat.apply(
            [],
            arr(g.$corporations()).map(function (c) {
              return arr(call(c, 'trains'));
            })
          )
        )
        .forEach(function (t) {
          var n = os(call(t, 'name')),
            mm = /^(\d+)\s*H$/i.exec(n);
          if (mm) m = Math.max(m, +mm[1]);
        });
    } catch (e) {}
    return m;
  }
  // everything worth knowing about one hex, in plain words
  function hexInfo(g, id) {
    var hx = g.$hex_by_id(id),
      tl = call(hx, 'tile'),
      money = function (v) {
        try {
          return os(g.$format_currency(v));
        } catch (e) {
          return String(v);
        }
      },
      L = [];
    var nm = os(call(hx, 'location_name'));
    L.push('<b>' + esc(id + (nm ? ' ' + nm : '')) + '</b>');
    if (tl) {
      var col = os(call(tl, 'color'));
      L.push('Tile ' + esc(os(call(tl, 'name'))) + (col ? ' (' + esc(col) + ')' : ''));
    }
    arr(call(tl, 'cities')).forEach(function (c, i, A) {
      var v = stopValue(c),
        toks = arr(call(c, 'tokens')).map(function (t) {
          return nil(t) ? null : os(call(call(t, 'corporation'), 'name'));
        });
      var free = toks.filter(function (x) {
          return x === null;
        }).length,
        taken = toks.filter(Boolean),
        res = arr(call(c, 'reservations'))
          .filter(function (r) {
            return !nil(r);
          })
          .map(function (r) {
            return os(call(r, 'name'));
          });
      L.push(
        (A.length > 1 ? 'City ' + (i + 1) : 'City') +
          (v ? ': pays ' + esc(v) : '') +
          ' · stations: ' +
          (taken.length ? esc(taken.join(', ')) : 'none') +
          (free ? ' · ' + free + ' free' : ' · full') +
          (res.length ? ' · kept for ' + esc(res.join(', ')) : '')
      );
    });
    arr(call(tl, 'towns')).forEach(function (t) {
      var v = stopValue(t);
      L.push('Town' + (v ? ': pays ' + esc(v) : ''));
    });
    arr(call(tl, 'offboards')).forEach(function (o) {
      var v = stopValue(o);
      L.push('Off-board area' + (v ? ': pays ' + esc(v) + ' (by phase)' : ''));
    });
    var cost = 0,
      kinds = [];
    try {
      arr(call(tl, 'upgrades')).forEach(function (u) {
        cost += num(call(u, 'cost')) || 0;
        kinds = kinds.concat(arr(call(u, 'terrains')).map(os));
      });
    } catch (e) {}
    if (cost)
      L.push('Building here costs ' + esc(money(cost)) + (kinds.length ? ' (' + esc(kinds.join(', ')) + ')' : ''));
    var k = (E.targets || {})[id];
    if (k)
      L.push(
        '<span class="ok">Now: ' +
          (k.indexOf('t') >= 0 ? 'you can lay a tile here' : '') +
          (k.indexOf('t') >= 0 && k.indexOf('s') >= 0 ? ' or ' : '') +
          (k.indexOf('s') >= 0 ? 'you can place a station here' : '') +
          '</span>'
      );
    var ne = netEntity();
    if (ne && E.netOn)
      L.push(
        E.net && E.net[id]
          ? E.net[id] === 2
            ? esc(os(call(ne, 'name'))) + ' has a station here'
            : esc(os(call(ne, 'name'))) + ' can reach this hex'
          : esc(os(call(ne, 'name'))) + ' cannot reach this hex yet'
      );
    return L.join('<br>');
  }
  // the board card: the controls, the board and the box for hex details
  function mapView(J, d, targets) {
    var ne = netEntity();
    if (E.netOn == null) E.netOn = true;
    return (
      '<div class="mapw"><div id="hinfo" class="hinfo" hidden></div><div class="mapz">' +
      (ne
        ? '<button class="pill' +
          (E.netOn ? ' on' : '') +
          '" id="m-net" title="Dim what ' +
          esc(os(ne.$name())) +
          ' cannot reach; ring its stations">🕸 ' +
          esc(os(ne.$name())) +
          "'s network</button>"
        : '') +
      (E.distFrom
        ? '<button class="pill on" id="m-dist" title="Hide the distances">📏 from ' + esc(E.distFrom) + ' ✕</button>'
        : '') +
      '<button class="pill" data-z="in" title="Zoom in (or scroll on the map)">+</button><button class="pill" data-z="out" title="Zoom out">−</button><button class="pill" data-z="fit" title="Whole map">Fit</button><span class="note">' +
      (TOUCH
        ? 'pinch to zoom · drag to move · zoom in for names, values and station letters · tap a hex for details'
        : 'scroll to zoom · drag to move · zoom in for names, values and station letters · point at a hex for details, click one for more') +
      '</span></div>' +
      mapSvg(J, d, targets) +
      '</div>'
    );
  }
  // redraw only the controls above the board (zoom, network, distances)
  function refreshControls() {
    var doc = w.document,
      z = doc.querySelector('.mapz');
    if (!z || !E.J || !E.d) return;
    var tmp = doc.createElement('div');
    tmp.innerHTML = mapView(E.J, E.d, E.targets || {});
    var nz = tmp.querySelector('.mapz');
    z.parentNode.replaceChild(nz, z);
    bindMap();
  }
  // redraw only the board, keeping the zoom and the place you are looking at
  function refreshMap() {
    var doc = w.document,
      el = doc.getElementById('jmap');
    if (!el || !E.J || !E.d) return;
    var tmp = doc.createElement('div');
    tmp.innerHTML = mapSvg(E.J, E.d, E.targets || {});
    el.parentNode.replaceChild(tmp.firstChild, el);
    bindMap();
  }
  // zoom and pan: the view box is kept per game, so redraws do not jump
  function bindMap() {
    var doc = w.document,
      el = doc.getElementById('jmap');
    if (!el || !E.mapFull) return;
    var F = E.mapFull,
      key = gid + ':' + (E.fixed ? E.fixed.id : '');
    if (!E.vb || E.vbKey !== key) {
      E.vb = F.slice();
      E.vbKey = key;
    }
    var apply = function () {
      el.setAttribute(
        'viewBox',
        E.vb
          .map(function (x) {
            return x.toFixed(1);
          })
          .join(' ')
      );
      el.classList.toggle('zd', E.vb[2] < F[2] / 1.7);
    };
    var zoom = function (f, cx, cy) {
      var nw = Math.max(F[2] / 8, Math.min(F[2], E.vb[2] * f)),
        nh = (nw * F[3]) / F[2];
      if (cx == null) {
        cx = E.vb[0] + E.vb[2] / 2;
        cy = E.vb[1] + E.vb[3] / 2;
      }
      var rx = (cx - E.vb[0]) / E.vb[2],
        ry = (cy - E.vb[1]) / E.vb[3];
      E.vb = [cx - rx * nw, cy - ry * nh, nw, nh];
      clamp();
      apply();
    };
    var clamp = function () {
      E.vb[0] = Math.max(F[0] - E.vb[2] * 0.25, Math.min(F[0] + F[2] - E.vb[2] * 0.75, E.vb[0]));
      E.vb[1] = Math.max(F[1] - E.vb[3] * 0.25, Math.min(F[1] + F[3] - E.vb[3] * 0.75, E.vb[1]));
    };
    var toSvg = function (ev) {
      var r = el.getBoundingClientRect();
      return [
        E.vb[0] + ((ev.clientX - r.left) / r.width) * E.vb[2],
        E.vb[1] + ((ev.clientY - r.top) / r.height) * E.vb[3]
      ];
    };
    apply();
    var box = el.parentNode.querySelector('#hinfo'),
      lastHex = null;
    if (!el.__jb) {
      el.__jb = 1;
      el.addEventListener(
        'wheel',
        function (ev) {
          ev.preventDefault();
          var p = toSvg(ev);
          zoom(ev.deltaY > 0 ? 1.2 : 1 / 1.2, p[0], p[1]);
        },
        { passive: false }
      );
      var drag = null,
        fingers = {},
        pinch = null;
      // two fingers on the map zoom it around the point between them
      var pinchStart = function () {
        var ps = Object.keys(fingers).map(function (k) {
          return fingers[k];
        });
        if (ps.length !== 2) {
          pinch = null;
          return;
        }
        pinch = {
          d: Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) || 1,
          mid: toSvg({ clientX: (ps[0].x + ps[1].x) / 2, clientY: (ps[0].y + ps[1].y) / 2 }),
          vb: E.vb.slice()
        };
        drag = null;
        E.dragged = Date.now(); // a pinch is not a tap
      };
      el.addEventListener('pointerdown', function (ev) {
        if (ev.pointerType === 'touch') {
          fingers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
          if (Object.keys(fingers).length === 2) {
            pinchStart();
            return;
          }
        }
        drag = { x: ev.clientX, y: ev.clientY, vb: E.vb.slice(), moved: false };
      });
      el.addEventListener('pointermove', function (ev) {
        if (!fingers[ev.pointerId]) return;
        fingers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
        if (!pinch) return;
        var ps = Object.keys(fingers).map(function (k) {
            return fingers[k];
          }),
          d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) || 1;
        E.vb = pinch.vb.slice();
        zoom(pinch.d / d, pinch.mid[0], pinch.mid[1]);
        E.dragged = Date.now();
      });
      var lift = function (ev) {
        delete fingers[ev.pointerId];
        if (pinch && Object.keys(fingers).length < 2) pinch = null;
      };
      el.addEventListener('pointerup', lift);
      el.addEventListener('pointercancel', lift);
      var showInfo = function (id, ev, pin) {
        if (!box) return;
        if (!id) {
          if (!E.pinInfo) box.hidden = true;
          lastHex = null;
          return;
        }
        if (id !== lastHex || pin) {
          lastHex = id;
          var g = qgame(E.J);
          box.innerHTML =
            hexInfo(g, id) +
            (pin
              ? '<div class="cbb"><button class="pill" data-dist="' +
                esc(id) +
                '">📏 Distances from here</button><button class="pill" id="hi-x">Close</button></div>'
              : '');
        }
        var r = el.parentNode.getBoundingClientRect();
        box.hidden = false;
        var x = ev.clientX - r.left + 14,
          y = ev.clientY - r.top + 14,
          bw = box.offsetWidth || 260,
          bh = box.offsetHeight || 120;
        if (x > r.width - bw - 4) x = ev.clientX - r.left - bw - 14;
        // keep the whole box inside the map, also on a narrow phone screen
        x = Math.max(4, Math.min(x, r.width - bw - 4));
        y = Math.max(4, Math.min(y, Math.max(4, r.height - bh - 4)));
        box.style.left = x + 'px';
        box.style.top = y + 'px';
      };
      el.addEventListener('pointermove', function (ev) {
        if (drag && drag.moved) return;
        if (E.pinInfo || ev.pointerType === 'touch') return; // on a touch screen a tap opens the hex instead
        var t = ev.target.closest && ev.target.closest('[data-hex]');
        showInfo(t && t.getAttribute('data-hex'), ev);
      });
      el.addEventListener('mouseleave', function () {
        if (!E.pinInfo && box) box.hidden = true;
      });
      el.addEventListener('click', function (ev) {
        if (E.dragged && Date.now() - E.dragged < 250) return;
        var t = ev.target.closest && ev.target.closest('.hi');
        if (!t || ev.target.closest('.hx')) return;
        E.pinInfo = t.getAttribute('data-hex');
        showInfo(E.pinInfo, ev, true);
      });
      if (box && !box.__jb) {
        box.__jb = 1;
        box.addEventListener('click', function (ev) {
          var dz = ev.target.getAttribute && ev.target.getAttribute('data-dist');
          if (dz) {
            E.distFrom = dz;
            E.pinInfo = null;
            box.hidden = true;
            refreshMap();
            refreshControls();
            return;
          }
          if (ev.target.id === 'hi-x') {
            E.pinInfo = null;
            box.hidden = true;
          }
        });
      }
      el.addEventListener('pointermove', function (ev) {
        if (!drag || pinch) return;
        var dx = ev.clientX - drag.x,
          dy = ev.clientY - drag.y;
        if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
        drag.moved = true;
        var r = el.getBoundingClientRect();
        E.vb = [
          drag.vb[0] - (dx / r.width) * drag.vb[2],
          drag.vb[1] - (dy / r.height) * drag.vb[3],
          drag.vb[2],
          drag.vb[3]
        ];
        clamp();
        apply();
      });
      var end = function () {
        if (drag && drag.moved) E.dragged = Date.now();
        drag = null;
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointerleave', end);
    }
    Array.prototype.forEach.call(el.parentNode.querySelectorAll('[data-z]'), function (b) {
      b.onclick = function () {
        var z = b.getAttribute('data-z');
        if (z === 'fit') {
          E.vb = F.slice();
          apply();
        } else zoom(z === 'in' ? 1 / 1.4 : 1.4);
      };
    });
    // show a set of hexes (e.g. the routes) with some room around them
    E.zoomToHexes = function (ids) {
      var P = E.J.hexPositions(E.d, 26),
        pts = ids
          .map(function (id) {
            return P.pos[id];
          })
          .filter(Boolean);
      if (!pts.length) return;
      var x0 =
          Math.min.apply(
            null,
            pts.map(function (p) {
              return p[0];
            })
          ) - 40,
        x1 =
          Math.max.apply(
            null,
            pts.map(function (p) {
              return p[0];
            })
          ) + 40;
      var y0 =
          Math.min.apply(
            null,
            pts.map(function (p) {
              return p[1];
            })
          ) - 40,
        y1 =
          Math.max.apply(
            null,
            pts.map(function (p) {
              return p[1];
            })
          ) + 40;
      var ar = F[2] / F[3],
        ww = Math.max(x1 - x0, (y1 - y0) * ar, F[2] / 8);
      ww = Math.min(ww, F[2]);
      var hh = ww / ar;
      E.vb = [(x0 + x1) / 2 - ww / 2, (y0 + y1) / 2 - hh / 2, ww, hh];
      clamp();
      apply();
    };
    E.zoomTo = function (id) {
      var P = E.J.hexPositions(E.d, 26),
        c = P.pos[id];
      if (!c) return;
      if (E.vb[2] > F[2] / 2) {
        var nw = F[2] / 2.5,
          nh = (nw * F[3]) / F[2];
        E.vb = [c[0] - nw / 2, c[1] - nh / 2, nw, nh];
      } else {
        E.vb[0] = c[0] - E.vb[2] / 2;
        E.vb[1] = c[1] - E.vb[3] / 2;
      }
      clamp();
      apply();
    };
  }
  // ghost tile controls: pick a tile, see it on the map, turn it, then lay it
  function ghostControls() {
    var gh = E.ghost;
    if (!gh) return '';
    var o = E.opts[gh.rots[gh.ri]];
    var gn = E.gains && E.gains[gh.rots[gh.ri]],
      gtxt =
        gn == null
          ? ''
          : gn > 0
            ? ' · this way the best routes earn about ' + gn + ' more this round'
            : " · this way adds nothing to this round's best routes";
    return (
      '<div class="ghc"><b>' +
      esc(o.label.replace(/, turned \d+ of \d+/, '').replace(/ on [A-Z]+\d+/, '')) +
      '</b> on ' +
      esc(gh.hex) +
      (gh.rots.length > 1 ? ' · way ' + (gh.ri + 1) + ' of ' + gh.rots.length + ' it can be turned' : '') +
      esc(gtxt) +
      '<div class="cbb">' +
      (gh.rots.length > 1
        ? '<button class="pill" id="gh-l" title="Turn (← or R)">⟲</button><button class="pill" id="gh-r" title="Turn (→ or R)">⟳</button>'
        : '') +
      '<button class="pill go" id="gh-ok" title="Enter">Lay this tile</button><button class="pill" id="gh-x" title="Esc">Cancel</button>' +
      (w.document.getElementById('tg-run') && gn == null
        ? '<button class="pill" id="gh-earn" title="About 15 seconds">💰 This way</button>'
        : '') +
      '</div><p class="note">Turn it with the buttons, the arrow keys or R; Enter lays it, Esc cancels. You will still see what happens before anything is sent.</p></div>'
    );
  }
  // turn the ghost tile to the next (or previous) legal way
  function turnGhost(dir) {
    var gh = E.ghost;
    if (!gh || gh.rots.length < 2) return;
    gh.ri = (gh.ri + dir + gh.rots.length) % gh.rots.length;
    setGhost(E.J, gh);
  }
  // show (or clear) the ghost tile and the controls under it
  function setGhost(J, gh) {
    if (gh) {
      var o = E.opts[gh.rots[gh.ri]];
      gh.tile = o.h.tile;
      gh.rot = o.h.rotation;
    }
    E.ghost = gh;
    refreshMap();
    var box = w.document.getElementById('ghbox');
    if (box) box.innerHTML = ghostControls();
    // on a narrow screen the tile controls become a bar at the bottom: bring the board into view above it
    if (gh && w.innerWidth <= 900) {
      var jm = w.document.getElementById('jmap');
      if (jm && jm.scrollIntoView) jm.scrollIntoView({ block: 'center' });
    }
    if (gh && E.zoomTo) {
      var r = w.document.getElementById('jmap');
      if (r && E.vb && E.mapFull && E.vb[2] > E.mapFull[2] / 1.7) E.zoomTo(gh.hex);
    }
  }
  // routes: the site's own auto-router, on a copy
  function findRoutes(J, done) {
    var g = J.loadGame(JSON.stringify(E.game.raw)),
      ent = curEntity(g),
      finished = false;
    var stop = setTimeout(function () {
      if (!finished) {
        finished = true;
        done(null, 'the route search took too long');
      }
    }, 45000);
    try {
      var router = Opal.Engine.AutoRouter.$new(g);
      router.$compute(
        ent,
        Opal.hash({
          route_timeout: 10,
          path_timeout: 30,
          callback: function (routes) {
            if (finished) return;
            finished = true;
            clearTimeout(stop);
            try {
              routes = arr(routes);
              var extra = null,
                sub = null;
              try {
                extra = g.$extra_revenue(ent, routes);
              } catch (e) {}
              try {
                sub = g.$routes_subsidy(routes);
              } catch (e) {}
              var args = { routes: routes };
              if (!nil(extra) && extra != null) args.extra_revenue = extra;
              if (!nil(sub) && sub != null) args.subsidy = sub;
              var act = Opal.Engine.Action.RunRoutes.$new(ent, Opal.hash(args)),
                h = act.$to_h().$to_n();
              delete h.id;
              delete h.created_at;
              delete h.user;
              var list = routes.map(function (r) {
                return {
                  train: os(r.$train().$name()),
                  rev: num(r.$revenue()),
                  stops: arr(r.$hexes()).map(function (x) {
                    return os(x.$id());
                  }),
                  segs: routeSegs(r)
                };
              });
              done({ h: h, list: list, total: num(g.$routes_revenue(routes)) });
            } catch (e) {
              done(null, e.message || String(e));
            }
          }
        })
      );
    } catch (e) {
      finished = true;
      clearTimeout(stop);
      done(null, e.message || String(e));
    }
  }
  // the moves that happen on the board this step (tiles, stations), as chips that point at the hexes
  function mapMovesHtml(J, d, acts) {
    var g = qgame(J),
      ms = E.ms || mapState(J),
      ent = ms.ent;
    if (!ent) return '';
    var ma = ms.ma;
    if (!ma.length) return '';
    var h = '';
    if (ma.indexOf('lay_tile') >= 0 || ma.indexOf('place_token') >= 0) {
      var targets = ms.targets || {};
      var n = Object.keys(targets).length;
      var ttl =
        (ma.indexOf('lay_tile') >= 0 ? 'lay a tile' : '') +
        (ma.indexOf('lay_tile') >= 0 && ma.indexOf('place_token') >= 0 ? ' or ' : '') +
        (ma.indexOf('place_token') >= 0 ? 'place a station' : '');
      if (ent !== curEntity(g)) ttl = os(call(ent, 'name')) + ': ' + ttl;
      else ttl = ttl.charAt(0).toUpperCase() + ttl.slice(1);
      h +=
        '<div class="mg"><div class="mgh">' +
        esc(ttl) +
        ': ' +
        (n === 1
          ? 'one hex is possible'
          : n
            ? 'pick one of the ' + n + ' outlined hexes, on the map ' + (E.lean ? 'below' : '(Board)') + ' or here'
            : 'no hex is available') +
        '</div>' +
        (n > 1
          ? '<div class="hxchips">' +
            Object.keys(targets)
              .sort()
              .map(function (id) {
                var ln = '';
                try {
                  ln = os(call(g.$hex_by_id(id), 'location_name'));
                } catch (e) {}
                return (
                  '<button class="hxchip" data-hex="' +
                  esc(id) +
                  '">' +
                  esc(id) +
                  (ln ? ' ' + esc(ln) : '') +
                  '</button>'
                );
              })
              .join('') +
            '</div>'
          : '') +
        (E.lean ? mapView(J, d, targets) : '') +
        '<div id="hexopts"></div></div>';
      E.targets = targets;
    }
    if (ma.indexOf('run_routes') >= 0)
      h +=
        '<div class="mg"><div class="mgh">Run trains</div><button class="pill" id="rr-find">Find the best routes</button> <span class="note">uses the site\'s own auto-router and draws the routes on the map; to draw routes by hand, use the 18xx.games page</span><div id="rr-out"></div>' +
        (E.lean && !(ma.indexOf('lay_tile') >= 0 || ma.indexOf('place_token') >= 0) ? mapView(J, d, {}) : '') +
        '</div>';
    return h;
  }
  // the options for one hex you clicked: each tile with its legal turns, or the station slots
  function showHexOptions(J, hexId) {
    var doc = w.document,
      box = doc.getElementById('hexopts');
    if (!box) return;
    E.selHex = hexId;
    Array.prototype.forEach.call(doc.querySelectorAll('.hx, .hxchip'), function (p) {
      p.classList.toggle('sel', p.getAttribute('data-hex') === hexId);
    });
    var g = qgame(J),
      ent = mapEntity(g),
      opts = [];
    try {
      opts = hexOptions(g, ent, hexId, E.targets[hexId] || '');
    } catch (e) {
      box.innerHTML = '<p class="note">Could not read the choices: ' + esc(e.message) + '</p>';
      return;
    }
    if (!opts.length) {
      box.innerHTML = '<p class="note">Nothing can be placed on ' + esc(hexId) + ' now.</p>';
      return;
    }
    var base = E.opts.length;
    opts.forEach(function (o) {
      E.opts.push(o);
    });
    var byTile = {},
      order = [];
    opts.forEach(function (o, k) {
      if (!o.svg) return;
      var t = o.h.tile;
      if (!byTile[t]) {
        byTile[t] = [];
        order.push(t);
      }
      byTile[t].push(base + k);
    });
    var ln = '';
    try {
      ln = os(call(g.$hex_by_id(hexId), 'location_name'));
    } catch (e) {}
    box.innerHTML =
      '<div class="mgh">' +
      esc(hexId + (ln ? ' ' + ln : '')) +
      (order.length ? ' · pick a tile to see it on the map' : '') +
      '</div><div class="tiles">' +
      order
        .map(function (t) {
          var o = E.opts[byTile[t][0]];
          return (
            '<button class="tilebtn tilepick" data-hex="' +
            esc(hexId) +
            '" data-rots="' +
            byTile[t].join(',') +
            '" title="' +
            esc(
              o.label.replace(/, turned \d+ of \d+/, '').replace(/ on [A-Z]+\d+/, '') +
                (byTile[t].length > 1 ? ' (' + byTile[t].length + ' rotations)' : '')
            ) +
            '">' +
            o.svg +
            '</button>'
          );
        })
        .join('') +
      opts
        .map(function (o, k) {
          return o.svg ? '' : '<button class="pill jmv" data-i="' + (base + k) + '">' + esc(o.label) + '</button>';
        })
        .join('') +
      '</div>' +
      (order.length && truthy(call(ent, 'corporation?'))
        ? arr(call(ent, 'trains')).length
          ? '<div class="tgr"><button class="pill" id="tg-run" data-hex="' +
            esc(hexId) +
            '">💰 What does each tile earn this round?</button> <span class="note" id="tg-st">tries every tile and every way to turn it with the site\'s route finder (turns with the same track only once), one at a time so the window stays usable: up to about ' +
            Math.max(
              1,
              Math.round(
                ((Object.keys(byTile).reduce(function (a, t) {
                  return a + byTile[t].length;
                }, 0) +
                  1) *
                  12) /
                  60
              )
            ) +
            ' min; pick a tile and use 💰 This way for a quicker answer</span></div>'
          : '<p class="note">' +
            esc(os(call(ent, 'name'))) +
            ' has no trains yet, so a tile earns nothing this round; think of the routes it will run later.</p>'
        : '') +
      '<div id="ghbox"></div>';
    E.gains = {};
    E.evalRun = (E.evalRun || 0) + 1;
    if (E.ghost && E.ghost.hex === hexId && byTile[E.ghost.tile]) {
      // after a redraw the choices have new numbers: find the same tile and rotation again
      var gh = E.ghost;
      gh.rots = byTile[gh.tile];
      gh.ri = Math.max(
        0,
        gh.rots.findIndex(function (i) {
          return +E.opts[i].h.rotation === +gh.rot;
        })
      );
      refreshMap();
      var gb = w.document.getElementById('ghbox');
      if (gb) gb.innerHTML = ghostControls();
    } else if (E.ghost) setGhost(J, null);
  }
  // the run-trains step: find the best routes with the site's auto-router, draw them and offer them as the move
  function runRoutesUi(J) {
    var doc = w.document,
      out = doc.getElementById('rr-out'),
      b = doc.getElementById('rr-find');
    if (!out) return;
    b.disabled = true;
    b.textContent = 'Searching…';
    out.innerHTML = '<p class="note">The auto-router is looking for the best routes (up to about 30 seconds)…</p>';
    setTimeout(function () {
      findRoutes(J, function (r, err) {
        b.disabled = false;
        b.textContent = 'Find the best routes again';
        if (!r) {
          out.innerHTML = '<p class="bad">' + esc(err) + '</p>';
          return;
        }
        E.routesShown = r.list;
        refreshMap();
        if (E.zoomToHexes)
          E.zoomToHexes(
            [].concat.apply(
              [],
              r.list.map(function (x) {
                return x.stops;
              })
            )
          );
        var i = E.opts.length;
        E.opts.push({ group: 'Run trains', label: 'Run these routes (' + r.total + ')', h: r.h });
        out.innerHTML =
          '<ul>' +
          r.list
            .map(function (x, ix) {
              return (
                '<li><b style="color:' +
                ROUTE_COL[ix % ROUTE_COL.length] +
                '">' +
                esc(x.train) +
                '</b>: ' +
                esc(x.stops.join('–')) +
                ' = ' +
                esc(String(x.rev)) +
                '</li>'
              );
            })
            .join('') +
          '</ul><button class="pill jmv" data-i="' +
          i +
          '">Run these routes (total ' +
          esc(String(r.total)) +
          ')</button>';
      });
    }, 30);
  }
  // ---------- Routes, and what a tile would earn ----------
  // the best routes of a company with the site's own auto-router, on a copy (optionally after a move, e.g. a tile)
  function bestRoutes(J, text, h, etype, eid, done, fast) {
    var g,
      finished = false,
      stop;
    try {
      g = J.loadGame(text);
      if (h) {
        var a = Opal.Engine.Action.Base.$action_from_h(Opal.JSON.$parse(JSON.stringify(h)), g);
        g = g.$process_action(a, Opal.hash({ add_auto_actions: false }));
        var ex = call(g, 'exception');
        if (ex) return done(null, os(call(ex, 'message')) || 'refused');
      }
      var ent = g.$get(etype, eid);
      if (nil(ent) || !arr(call(ent, 'trains')).length) return done({ total: 0, list: [], routes: [], g: g, ent: ent });
      stop = setTimeout(
        function () {
          if (!finished) {
            finished = true;
            done(null, 'the route search took too long');
          }
        },
        fast ? 20000 : 45000
      );
      Opal.Engine.AutoRouter.$new(g).$compute(
        ent,
        Opal.hash({
          route_timeout: fast ? 3 : 10,
          path_timeout: fast === 'base' ? 12 : fast ? 9 : 30,
          callback: function (routes) {
            if (finished) return;
            finished = true;
            clearTimeout(stop);
            try {
              routes = arr(routes);
              var list = routes.map(function (r) {
                return {
                  train: os(r.$train().$name()),
                  rev: num(r.$revenue()),
                  stops: arr(r.$hexes()).map(function (x) {
                    return os(x.$id());
                  }),
                  segs: routeSegs(r)
                };
              });
              done({ total: num(g.$routes_revenue(routes)), list: list, routes: routes, g: g, ent: ent });
            } catch (e) {
              done(null, e.message || String(e));
            }
          }
        })
      );
    } catch (e) {
      finished = true;
      if (stop) clearTimeout(stop);
      done(null, e.message || String(e));
    }
  }
  var ROUTE_COL = ['#ff6b6b', '#4dabf7', '#ffd43b', '#69db7c', '#da77f2', '#ffa94d'];
  // the pieces of track a route runs over, hex by hex, and the stops it counts, in tile coordinates
  function routeSegs(r) {
    var segs = [],
      stops = [];
    try {
      arr(r.$paths()).forEach(function (p) {
        var hx = call(p, 'hex'),
          tl = call(p, 'tile') || (hx && call(hx, 'tile'));
        if (!hx || !tl) return;
        var d = tileGeom(tl).pathD(p);
        if (d) segs.push({ hex: os(hx.$id()), d: d });
      });
      arr(call(r, 'visited_stops')).forEach(function (n) {
        var hx = call(n, 'hex'),
          tl = call(n, 'tile') || (hx && call(hx, 'tile'));
        if (!hx || !tl) return;
        var q = tileGeom(tl).at(n);
        stops.push({ hex: os(hx.$id()), x: q[0], y: q[1] });
      });
    } catch (e) {
      return null;
    }
    return segs.length ? { segs: segs, stops: stops } : null;
  }
  // the routes on the board, one colour per train, along the track (or straight lines if the track could not be read)
  function routesSvg(P, place) {
    var R = E.routesShown;
    if (!R || !R.length) return '';
    return (
      '<g class="routes" pointer-events="none">' +
      R.map(function (r, i) {
        var col = ROUTE_COL[i % ROUTE_COL.length],
          o = (i - (R.length - 1) / 2) * 2.2,
          lab = P.pos[r.stops[0]];
        var head = '<g transform="translate(' + o.toFixed(1) + ',' + o.toFixed(1) + ')">',
          tail =
            (lab
              ? '<text x="' +
                (lab[0] + 4).toFixed(1) +
                '" y="' +
                (lab[1] - 4).toFixed(1) +
                '" class="rlab" fill="' +
                col +
                '">' +
                esc(r.train + ': ' + r.rev) +
                '</text>'
              : '') + '</g>';
        // along the track: each piece drawn in its own hex, the way the tile lies
        if (r.segs && place) {
          return (
            head +
            r.segs.segs
              .map(function (s) {
                var c = P.pos[s.hex];
                return c
                  ? '<g transform="' +
                      place(c) +
                      '"><path d="' +
                      s.d +
                      '" stroke="#000" stroke-opacity=".55" stroke-width="22" fill="none" stroke-linecap="round"/><path d="' +
                      s.d +
                      '" stroke="' +
                      col +
                      '" stroke-width="14" fill="none" stroke-linecap="round"/></g>'
                  : '';
              })
              .join('') +
            r.segs.stops
              .map(function (s) {
                var c = P.pos[s.hex];
                return c
                  ? '<g transform="' +
                      place(c) +
                      '"><circle cx="' +
                      s.x.toFixed(1) +
                      '" cy="' +
                      s.y.toFixed(1) +
                      '" r="14" fill="' +
                      col +
                      '" stroke="#000" stroke-width="4"/></g>'
                  : '';
              })
              .join('') +
            tail
          );
        }
        // fallback: a straight line from stop to stop
        var pts = r.stops
          .map(function (id) {
            return P.pos[id];
          })
          .filter(Boolean);
        if (pts.length < 2) return '';
        var d = pts
          .map(function (p, k) {
            return (k ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
          })
          .join(' ');
        return (
          head +
          '<path d="' +
          d +
          '" stroke="' +
          col +
          '" stroke-width="3.6" fill="none" stroke-linejoin="round" stroke-linecap="round" opacity=".95"/>' +
          pts
            .map(function (p) {
              return (
                '<circle cx="' +
                p[0].toFixed(1) +
                '" cy="' +
                p[1].toFixed(1) +
                '" r="3" fill="' +
                col +
                '" stroke="#000" stroke-width=".6"/>'
              );
            })
            .join('') +
          tail
        );
      }).join('') +
      '</g>'
    );
  }
  // try every tile (and every way to turn it) on this hex and see how much the company's best routes would earn
  // the next step of a long job, after the window has had a moment to draw and take clicks
  function yieldThen(fn) {
    setTimeout(fn, 40);
  }
  // try each tile (each distinct layout once) on a copy and show how much more the best routes would earn this round
  function evalTiles(J, hexId, only) {
    var doc = w.document,
      st = doc.getElementById('tg-st'),
      btn = doc.getElementById('tg-run');
    if (!st || !E.ms || !E.ms.ent) return;
    var ent = E.ms.ent,
      etype = truthy(call(ent, 'corporation?')) ? 'corporation' : truthy(call(ent, 'minor?')) ? 'minor' : null;
    if (!etype) return;
    var eid = os(call(ent, 'id')),
      text = JSON.stringify(E.game.raw),
      money = function (v) {
        try {
          return os(qgame(J).$format_currency(v));
        } catch (e) {
          return String(v);
        }
      };
    var picks = Array.prototype.map.call(doc.querySelectorAll('.tilepick'), function (b) {
      return { b: b, rots: b.getAttribute('data-rots').split(',').map(Number) };
    });
    var jobs = [];
    picks.forEach(function (p) {
      p.rots.forEach(function (i) {
        if ((only == null || i === only) && (E.gains || {})[i] == null) jobs.push({ p: p, i: i });
      });
    });
    // turns of a tile that give exactly the same track earn the same: check each layout once
    var sig = function (i) {
      try {
        var h0 = E.opts[i].h,
          tl = qgame(J).$tile_by_id(h0.tile);
        tl['$rotate!'](+h0.rotation);
        return (
          h0.tile.replace(/-\d+$/, '') +
          ':' +
          arr(call(tl, 'paths'))
            .map(function (pp) {
              return (
                arr(call(pp, 'exits')).map(num).sort().join(',') +
                '/' +
                arr(call(pp, 'nodes'))
                  .map(function (nn) {
                    return os(call(nn, 'index'));
                  })
                  .sort()
                  .join(',')
              );
            })
            .sort()
            .join(';')
        );
      } catch (e) {
        return 'r' + i;
      }
    };
    var same = {},
      uniq = [];
    jobs.forEach(function (jb) {
      var s0 = sig(jb.i);
      if (same[s0]) same[s0].push(jb.i);
      else {
        same[s0] = [jb.i];
        jb.twins = same[s0];
        uniq.push(jb);
      }
    });
    jobs = uniq;
    if (btn) {
      btn.disabled = false;
      btn.textContent = '■ Stop';
      btn.setAttribute('data-stop', '1');
    }
    E.gains = E.gains || {};
    var base = E.gainBase != null && E.gainBaseFor === E.game.raw.actions.length ? E.gainBase : null,
      done = 0,
      run = ++E.evalRun;
    var resetBtn = function () {
      var b2 = doc.getElementById('tg-run');
      if (b2) {
        b2.disabled = false;
        b2.removeAttribute('data-stop');
        b2.textContent = '💰 What does each tile earn this round?';
      }
    };
    var tick = function () {
      st.textContent =
        base == null
          ? "working out today's routes…"
          : done +
            ' of ' +
            jobs.length +
            ' layouts checked… (you can keep using the window; results appear on the tiles as they come)';
    };
    var show = function () {
      var best = -Infinity;
      picks.forEach(function (p) {
        p.best = Math.max.apply(
          null,
          p.rots.map(function (i) {
            return E.gains[i] == null ? -Infinity : E.gains[i];
          })
        );
        if (p.best > best) best = p.best;
      });
      picks.forEach(function (p) {
        var old = p.b.querySelector('.gain');
        if (old) old.remove();
        if (p.best === -Infinity) return;
        var s = doc.createElement('span');
        s.className = 'gain' + (p.best === best && best > 0 ? ' top' : '');
        s.textContent = p.best > 0 ? '+' + money(p.best) : '±0';
        p.b.appendChild(s);
      });
      var gb = doc.getElementById('ghbox');
      if (gb && E.ghost) gb.innerHTML = ghostControls();
    };
    tick();
    var withBase = function (go) {
      if (base != null) return go();
      bestRoutes(
        J,
        text,
        null,
        etype,
        eid,
        function (r0, err) {
          if (run !== E.evalRun) return;
          if (!r0) {
            st.textContent = 'Could not work out the routes: ' + err;
            resetBtn();
            return;
          }
          base = r0.total;
          E.gainBase = base;
          E.gainBaseFor = E.game.raw.actions.length;
          tick();
          go();
        },
        'base'
      );
    };
    setTimeout(function () {
      withBase(function () {
        var k = 0;
        (function next() {
          if (run !== E.evalRun) return;
          if (k >= jobs.length) {
            st.textContent =
              'The best routes now earn ' +
              money(base) +
              '; the number on a tile is about how much more they would earn this round with it' +
              (only == null ? ' (the best is marked)' : ' turned as shown') +
              '. A quick search can miss a gain; later tiles and stations can change it.';
            resetBtn();
            show();
            return;
          }
          var jb = jobs[k++],
            h = JSON.parse(JSON.stringify(E.opts[jb.i].h));
          bestRoutes(
            J,
            text,
            h,
            etype,
            eid,
            function (r, err2) {
              if (run !== E.evalRun) return;
              (jb.twins || [jb.i]).forEach(function (ti) {
                E.gains[ti] = r ? Math.max(0, r.total - base) : null;
              });
              done++;
              tick();
              show();
              yieldThen(next);
            },
            true
          );
        })();
      });
    }, 30);
  }
  // self-test for map moves: was the real tile (and rotation) or station among those offered?
  function mapCheck(g, ent, a) {
    var acts = arr(g.$round().$actions_for(ent)).map(os);
    if (a.type === 'lay_tile') {
      var t = mapTargets(g, ent, acts);
      if (!t[a.hex] || t[a.hex].indexOf('t') < 0) return 'hex not offered';
      var o = hexOptions(g, ent, a.hex, 't');
      return o.some(function (x) {
        return x.h.tile === a.tile && +x.h.rotation === +a.rotation;
      })
        ? ''
        : 'tile/rotation not offered';
    }
    if (a.type === 'place_token') {
      var t2 = mapTargets(g, ent, acts),
        hexId = null;
      Object.keys(t2).forEach(function (id) {
        tileCities(g.$hex_by_id(id)).forEach(function (c) {
          if (os(c.$id()) === String(a.city)) hexId = id;
        });
      });
      if (!hexId) return 'city not offered';
      return hexOptions(g, ent, hexId, 's').some(function (x) {
        return x.h.city === String(a.city);
      })
        ? ''
        : 'station not offered';
    }
    return '';
  }

  // the move panel and the confirmation
  function movesHtml(d, t, me, myTurn, sup) {
    var gm = E.game,
      g = gm.g,
      step = g.$round().$active_step(),
      ent = null;
    try {
      ent = step.$current_entity();
    } catch (e) {}
    if (!ent) return '';
    var acts = [];
    try {
      acts = arr(g.$round().$actions_for(ent)).map(os);
    } catch (e) {
      try {
        acts = arr(step.$actions(ent)).map(os);
      } catch (e2) {}
    }
    var opts = [];
    try {
      opts = moveOptions(g, ent, acts);
    } catch (e) {
      return '<p class="note">Could not read the choices: ' + esc(e.message) + '</p>';
    }
    try {
      opts = opts.concat(extraOptions(g, ent));
    } catch (eX) {}
    E.opts = opts;
    var other = acts.filter(function (a) {
      return (
        SENDABLE.indexOf(a) < 0 &&
        MAPACTS.indexOf(a) < 0 &&
        ['end_game', 'message', 'undo', 'redo', 'log', 'bankrupt'].indexOf(a) < 0 &&
        !/^program_/.test(a)
      );
    });
    var groups = [];
    opts.forEach(function (o, i) {
      var gr = groups.filter(function (x) {
        return x.name === o.group;
      })[0];
      if (!gr) {
        gr = { name: o.group, items: [] };
        groups.push(gr);
      }
      gr.items.push(i);
    });
    var shownHelp = {},
      lastGroups = groups.filter(function (gr) {
        return gr.name === 'Last resort';
      });
    groups = groups.filter(function (gr) {
      return gr.name !== 'Last resort';
    });
    var groupHtml = function (gr) {
      var tp = opts[gr.items[0]] && opts[gr.items[0]].h && opts[gr.items[0]].h.type,
        ht = HELP[tp];
      if (tp === 'pass') {
        var rn = '';
        try {
          rn = os(E.game.g.$round().$name());
        } catch (e) {}
        ht = /auction|draft/i.test(rn)
          ? 'Pass: do not bid or buy now. In an auction this usually means you are out of it.'
          : /operating/i.test(rn)
            ? "Pass: skip this part of the company's turn (for example no tile, or no train)."
            : HELP.pass;
      }
      var hl = E.J && E.J.learnLevel() && ht && !shownHelp[tp] ? '<div class="help">' + esc(ht) + '</div>' : '';
      if (hl) shownHelp[tp] = 1;
      // many starting prices: one row per company, with its prices in a menu (1862 can offer over 300)
      var parRows = null;
      if (
        gr.items.length > 8 &&
        gr.items.every(function (i) {
          return opts[i].par;
        })
      ) {
        parRows = [];
        var byCo = {};
        gr.items.forEach(function (i) {
          var c = opts[i].par.c;
          if (!byCo[c]) parRows.push((byCo[c] = { c: c, items: [] }));
          byCo[c].items.push(i);
        });
      }
      if (parRows)
        return (
          '<div class="mg"><div class="mgh">' +
          esc(gr.name) +
          '</div>' +
          hl +
          parRows
            .map(function (row) {
              return (
                '<span class="mo ma"><select class="parsel" aria-label="Starting price for ' +
                esc(row.c) +
                '">' +
                row.items
                  .map(function (i) {
                    return '<option value="' + i + '">' + esc(opts[i].par.p) + '</option>';
                  })
                  .join('') +
                '</select><button class="pill jmv" data-i="' +
                row.items[0] +
                '">Start ' +
                esc(row.c) +
                '</button></span>'
              );
            })
            .join('') +
          '</div>'
        );
      // a long group (many bids, many shares) shows its first few moves; the rest open with one tap
      var cut = gr.items.length > 8 ? 6 : gr.items.length,
        openKey = 'g:' + gr.name;
      var itemHtml = function (i) {
        var o = opts[i];
        return (
          '<span class="mo' +
          (o.amount ? ' ma' : '') +
          '">' +
          (o.amount
            ? '<input type="number" class="amt" data-i="' +
              i +
              '" min="' +
              o.amount.min +
              '" max="' +
              o.amount.max +
              '" value="' +
              o.amount.min +
              '">'
            : '') +
          '<button class="pill jmv' +
          (o.unsure ? ' unsure' : '') +
          '" data-i="' +
          i +
          '"' +
          (o.unsure ? ' title="The rules check this only when the move is made"' : '') +
          '>' +
          esc(o.label) +
          '</button></span>'
        );
      };
      return (
        '<div class="mg"><div class="mgh">' +
        esc(gr.name) +
        '</div>' +
        hl +
        gr.items.slice(0, cut).map(itemHtml).join('') +
        (cut < gr.items.length
          ? '<details class="mgm" data-k="' +
            esc(openKey) +
            '"' +
            (E.openGroups && E.openGroups[openKey] ? ' open' : '') +
            '><summary>' +
            (gr.items.length - cut) +
            ' more</summary>' +
            gr.items.slice(cut).map(itemHtml).join('') +
            '</details>'
          : '') +
        '</div>'
      );
    };
    var h = groups.map(groupHtml).join('');
    try {
      h += mapMovesHtml(E.J, d, acts);
    } catch (eM) {
      h += '<p class="note">Could not read the map choices: ' + esc(eM.message) + '</p>';
    }
    h += lastGroups.map(groupHtml).join('').replace('<div class="mg">', '<div class="mg lr">');
    if (other.length)
      h +=
        '<p class="note">Also possible now, but not in JNN-Engine yet (use the 18xx.games page): ' +
        other
          .map(function (a) {
            return esc(a.replace(/_/g, ' '));
          })
          .join(', ') +
        '.</p>';
    var u = pageUser(),
      mode = !sup
        ? 'This title is not tested with JNN-Engine: you can try moves here, but they are never sent.'
        : !sendOn()
          ? 'Test mode: moves are checked on a copy of the game and shown, but not sent. Switch sending on above when you are ready.'
          : !u
            ? 'You are not logged in on this page, so moves are not sent.'
            : 'Sending is on: a move is sent to 18xx.games only after you confirm it.';
    return (
      (h || '<p class="note">Nothing JNN-Engine can do in this step yet; use the 18xx.games page.</p>') +
      '<p class="note">' +
      esc(mode) +
      '</p>'
    );
  }
  // check a chosen move on a copy of the game, show what it changes and any warnings, then send it (or only show it in test mode)
  function confirmBox(J, i) {
    var doc = w.document,
      o = E.opts[i];
    if (!o) return;
    if (o.mapUse) {
      E.mapEnt = o.mapUse.key ? o.mapUse : null;
      E.selHex = null;
      draw(J);
      return;
    }
    var h = JSON.parse(JSON.stringify(o.h));
    if (o.amount) {
      var inp = doc.querySelector('.amt[data-i="' + i + '"]'),
        v = Math.round(+inp.value);
      if (!(v >= o.amount.min && v <= o.amount.max)) {
        alertBox('Choose an amount between ' + o.amount.min + ' and ' + o.amount.max + '.');
        return;
      }
      h[o.amount.key] = v;
    }
    var old = doc.getElementById('cbox');
    if (old) old.remove();
    var box = doc.createElement('div');
    box.id = 'cbox';
    box.innerHTML = '<div class="cb"><b>Checking the move on a copy of the game…</b></div>';
    doc.body.appendChild(box);
    setTimeout(function () {
      var r = null,
        err = null;
      box.setAttribute('data-n', E.game.raw.actions.length);
      try {
        r = dryRun(J, JSON.stringify(E.game.raw), h);
      } catch (e) {
        err = e.message || String(e);
        noteError('refused ' + h.type, err);
      }
      var u = pageUser(),
        sup = SUPPORTED.indexOf(E.game.raw.title) >= 0,
        pinned = !!(E.game.raw.settings && E.game.raw.settings.pin);
      var mine = r && u && r.actors.indexOf(u.id) >= 0,
        canSend = !err && !E.fixed && sendOn() && sup && !pinned && mine && E.game.raw.status !== 'finished';
      var why = err
        ? ''
        : E.fixed
          ? 'this is a test preview of an earlier position'
          : !sup
            ? 'not a tested title'
            : pinned
              ? 'pinned games are not supported'
              : !sendOn()
                ? 'test mode is on'
                : !u
                  ? 'you are not logged in on this page'
                  : !mine
                    ? 'it is not your move (only the player whose turn it is may make it)'
                    : '';
      var risky =
        !err &&
        r &&
        r.warns.some(function (x) {
          return x.lv === 'warn';
        });
      box.innerHTML =
        '<div class="cb"><h3>' +
        esc(o.label) +
        '</h3>' +
        (err
          ? '<p class="bad">The rules engine does not allow this move: ' + esc(err) + '</p>'
          : (r.warns.length
              ? '<div class="warns">' +
                r.warns
                  .map(function (x) {
                    return (
                      '<p class="' +
                      (x.lv === 'warn' ? 'wn' : 'wi') +
                      '">' +
                      (x.lv === 'warn' ? '⚠ ' : 'ℹ ') +
                      esc(x.t) +
                      '</p>'
                    );
                  })
                  .join('') +
                '</div>'
              : '') +
            '<p>This is what will happen:</p><ul>' +
            r.log
              .map(function (l) {
                var why = null;
                if (J.learnLevel() && E.d) {
                  try {
                    why = J.whyLine(E.d, l);
                  } catch (e) {}
                }
                return '<li>' + esc(l) + (why ? '<br><small class="why">' + esc(why) + '</small>' : '') + '</li>';
              })
              .join('') +
            '</ul><details><summary>What would be sent</summary><pre>' +
            esc(JSON.stringify(r.json, null, 1)) +
            '</pre></details>') +
        '<p class="note">' +
        (canSend
          ? 'Press Send to make this move on 18xx.games. It is checked again against the latest game first.'
          : err
            ? ''
            : 'Not sent: ' + esc(why) + '.') +
        '</p>' +
        (canSend && risky
          ? '<label class="ack"><input type="checkbox" id="cb-ack"> I have read the warnings above</label>'
          : '') +
        '<div class="cbb">' +
        (canSend ? '<button class="pill go" id="cb-send"' + (risky ? ' disabled' : '') + '>Send</button>' : '') +
        '<button class="pill" id="cb-x">' +
        (canSend ? 'Cancel' : 'Close') +
        '</button></div></div>';
      doc.getElementById('cb-x').onclick = function () {
        box.remove();
      };
      var ack = doc.getElementById('cb-ack');
      if (ack)
        ack.onchange = function () {
          var sb2 = doc.getElementById('cb-send');
          if (sb2) sb2.disabled = !ack.checked || !!box.querySelector('.moved');
        };
      var sb = doc.getElementById('cb-send');
      if (sb)
        sb.onclick = function () {
          sb.disabled = true;
          sb.textContent = 'Sending…';
          // keep the box open until the answer is in, so the result (sent, or not) is always seen
          doc.getElementById('cb-x').disabled = true;
          // the position the preview was made for: if the game has moved since, nothing is sent
          var n0 = +box.getAttribute('data-n');
          J.fetchGameText(gid)
            .then(function (text) {
              var fresh = JSON.parse(text);
              if (fresh.actions.length !== n0)
                throw new Error('the game has moved on since you chose this move; look again and choose again');
              var r2 = dryRun(J, text, h);
              if (r2.actors.indexOf(u.id) < 0) throw new Error('it is no longer your move');
              return postAction(r2.json);
            })
            .then(
              function () {
                box.innerHTML = '<div class="cb"><b>Sent.</b> The window updates in a moment.</div>';
                setTimeout(function () {
                  try {
                    box.remove();
                  } catch (e) {}
                }, 1500);
                cycle(true);
              },
              function (e) {
                noteError('send', e);
                box.innerHTML =
                  '<div class="cb"><p class="bad">' +
                  (e && e.uncertain ? 'Maybe not sent: ' : 'Not sent: ') +
                  esc((e && e.message) || e) +
                  '</p><p class="note">' +
                  (e && e.uncertain
                    ? 'Look at the 18xx.games page: if the move is in the log, it went through; if not, nothing changed. Do not send it again before you have looked.'
                    : 'Nothing changed on 18xx.games. You can always make the move on the site.') +
                  '</p><div class="cbb"><button class="pill" id="cb-x2">Close</button></div></div>';
                doc.getElementById('cb-x2').onclick = function () {
                  box.remove();
                };
                cycle(true);
              }
            );
        };
    }, 30);
  }
  // a simple message box with an OK button
  function alertBox(msg) {
    var doc = w.document,
      b = doc.createElement('div');
    b.id = 'cbox';
    b.innerHTML =
      '<div class="cb"><p>' +
      esc(msg) +
      '</p><div class="cbb"><button class="pill" id="cb-x">Close</button></div></div>';
    var old = doc.getElementById('cbox');
    if (old) old.remove();
    doc.body.appendChild(b);
    doc.getElementById('cb-x').onclick = function () {
      b.remove();
    };
  }

  // ---------- Drawing the window, and the live loop ----------
  var CSS_EXTRA = [
    '#jnn-paused{position:fixed;left:0;right:0;top:0;z-index:99;padding:12px 14px;background:#b3261e;color:#fff;font:600 14px system-ui}.jnnp>*:not(#jnn-paused){opacity:.35;pointer-events:none}',
    '.jset{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin-top:6px;font-size:12.5px}.jset select{font:inherit;padding:2px 4px;margin-left:4px;background:var(--surface-1);color:var(--text-primary);border:1px solid var(--border);border-radius:6px}',
    'body{margin:0}header.je{position:sticky;top:0;z-index:5;background:var(--surface-0);border-bottom:1px solid var(--grid);padding:8px 14px}',
    '.je h1{font-size:18px;margin:0 8px 0 0;display:inline}.je .kv{margin-right:12px;font-size:13px}.je .ro{display:inline-block;font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--grid);color:var(--text-secondary);margin-left:6px}table{font-size:inherit}',
    '.jw{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(300px,1fr);gap:12px;padding:12px}@media (max-width:900px){.jw{grid-template-columns:1fr}.jw.lean>.jcol:last-child{order:-1}.jw:not(.lean){display:flex;flex-direction:column}.jw:not(.lean)>.jcol{display:contents}.jw:not(.lean) section{order:3}.jw:not(.lean) section.jsince{order:0}.jw:not(.lean) section.jnow{order:1}.jw:not(.lean) section.jlive{order:1}.jw:not(.lean) section.jb{order:2}.jw:not(.lean) section.jmk{order:4}}.jw.lean{grid-template-columns:1fr}.jw.lean>.jcol:first-child{display:none}',
    '.jcol{display:flex;flex-direction:column;gap:12px;min-width:0}.jb svg{width:100%;height:auto}',
    '.act{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.act button{opacity:.6;cursor:not-allowed}',
    '.yt{border:2px solid var(--accent);border-radius:12px}.note{font-size:12px;color:var(--text-secondary)}',
    '.mine td{font-weight:650}.ft{padding:4px 14px 14px;font-size:11.5px;color:var(--text-muted)}',
    '.mg{margin:6px 0}.mgh{font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:4px}.mo{display:inline-flex;gap:4px;margin:0 6px 6px 0;align-items:center;max-width:100%}.mo .jmv{min-width:0;text-align:left;overflow-wrap:anywhere;white-space:normal}.mo.ma{background:var(--surface-1);border:1px solid var(--grid);border-radius:18px;padding:2px 2px 2px 6px}.mo.ma .amt,.mo.ma .parsel{border:0;background:transparent;color:var(--text-primary);font:inherit}.mgm summary{cursor:pointer;color:var(--accent);font-size:13px;margin:2px 0 6px;padding:4px 0}.amt{width:80px;padding:3px 5px;border-radius:6px;border:1px solid var(--grid);background:var(--surface-1);color:var(--text-primary)}',
    '#cbox{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:flex-start;justify-content:center;z-index:50;padding-top:8vh}.cb{background:var(--surface-1);border:1px solid var(--grid);border-radius:12px;padding:14px 18px;max-width:560px;width:92%;max-height:80vh;overflow:auto;box-shadow:0 10px 30px rgba(0,0,0,.35)}',
    '.cb h3{margin:0 0 8px}.cb pre{font-size:11px;white-space:pre-wrap}.cbb{display:flex;gap:8px;justify-content:flex-end;margin-top:8px}.go{background:var(--accent)!important;color:#fff!important}.bad{color:#d9534f}',
    // the close button of the layer, and bigger targets for fingers on touch screens
    // the tile controls as a bar at the bottom of a narrow screen, so the tile and its buttons are seen together
    '@media (max-width:900px){#ghbox:not(:empty){position:fixed;left:0;right:0;bottom:0;z-index:30;background:var(--surface-1);border-top:1px solid var(--grid);padding:8px 12px calc(8px + env(safe-area-inset-bottom));box-shadow:0 -4px 14px rgba(0,0,0,.3);max-height:45vh;overflow:auto}#ghbox:not(:empty) .note{display:none}body:has(#ghbox:not(:empty)){padding-bottom:45vh}}',
    // a wide stock market (1846) scrolls sideways on its own instead of widening the page
    '.mkw{overflow-x:auto;max-width:100%}',
    '.jclose{float:right;margin-left:8px}@media (pointer:coarse) and (max-width:700px){header.je{position:static}body header.je{padding-right:92px}.jclose{position:fixed;top:6px;right:8px;z-index:20;float:none}}@media (pointer:coarse){button.pill{padding:8px 14px;font-size:14px;min-height:38px}.jw{padding:8px;gap:8px}header.je{padding:6px 10px}.hinfo{max-width:min(300px,80vw)}.tilebtn{padding:4px}.jset select{padding:6px}.mapw svg{max-height:65vh}}',
    '.sendsw{cursor:pointer;margin-left:6px}.sendsw.on{background:#2e9e5b;border-color:#2e9e5b;color:#fff}.viewonly{margin-left:6px;background:#b26a00;border-color:#b26a00;color:#fff}',
    '.warns{margin:6px 0}.warns p{margin:4px 0;padding:5px 8px;border-radius:6px}.wn{background:rgba(214,51,108,.14);border-left:3px solid #d6336c}.wi{background:rgba(57,135,229,.12);border-left:3px solid #3987e5}',
    '.why{color:var(--text-secondary)}.help{color:var(--text-secondary);font-size:12.5px;margin:0 0 5px}.ack{display:block;margin:6px 0}',
    '.mapw svg{width:100%;height:auto;max-height:78vh;touch-action:none;cursor:grab;display:block}.mapw svg:active{cursor:grabbing}.mapz{display:flex;gap:4px;align-items:center;flex-wrap:wrap;margin:0 0 4px}.mapz .note{margin-left:6px}',
    '.det .dn,.det .dv{display:none}.zd .det .dn,.zd .det .dv{display:inline}.det .dn{font-size:4.4px;fill:var(--text-primary);paint-order:stroke;stroke:var(--surface-0);stroke-width:1.2px}.dv rect{fill:#fff;stroke:#333;stroke-width:.4}.dv text{font-size:5.4px;fill:#111;font-weight:700}.det .dc{font-size:5px;fill:#7fb2dd;font-weight:700;paint-order:stroke;stroke:var(--surface-0);stroke-width:1px}',
    '.tilebtn{position:relative}.gain{position:absolute;top:2px;right:2px;font-size:11px;font-weight:700;background:var(--surface-0);border:1px solid var(--grid);border-radius:6px;padding:0 4px}.gain.top{border-color:#2e9e5b;color:#2e9e5b}.tgr{margin:6px 0}.rlab{font-size:6px;font-weight:700;paint-order:stroke;stroke:#000;stroke-width:1.5px}',
    '.mapw{position:relative}.hinfo{position:absolute;z-index:5;max-width:260px;background:var(--surface-1, #222);border:1px solid var(--grid);border-radius:8px;padding:6px 8px;font-size:12px;line-height:1.45;box-shadow:0 4px 14px rgba(0,0,0,.35);pointer-events:auto}.hinfo .ok{color:#2e9e5b}.hinfo .cbb{margin-top:5px}',
    '.hi{fill:transparent;cursor:help}.dim polygon{fill:#000;fill-opacity:.5}.pill.on{border-color:#2e9e5b;color:#2e9e5b}',
    '.det .tl{display:none}.zd .det .tl{display:inline}.det .tl{font-size:4.6px;font-weight:700;fill:#fff;paint-order:stroke;stroke:#000;stroke-width:1.3px}',
    '.dist circle{fill:#ffd43b;fill-opacity:.9;stroke:#000;stroke-width:.6}.dist text{font-size:6px;font-weight:700;fill:#111}.dist .from{fill:none;stroke:#ffd43b;stroke-width:3}',
    '.ghc{margin:6px 0;padding:6px 8px;border:1px solid #2e9e5b;border-radius:8px}.ghc .cbb{margin:4px 0;flex-wrap:wrap;justify-content:flex-start}button.pill{white-space:nowrap}',
    '.pick svg{width:100%;height:auto}.hx{fill:rgba(57,135,229,.28);stroke:#3987e5;stroke-width:3.5;cursor:pointer}.hx:hover{fill:rgba(57,135,229,.38)}.hx.sel{fill:rgba(46,158,91,.4);stroke:#2e9e5b;stroke-width:3}',
    '.hxchips{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 6px}.hxchip{background:transparent;border:1px solid var(--grid);color:var(--text-secondary);border-radius:999px;padding:2px 8px;font-size:11px;cursor:pointer}.hxchip:hover,.hxchip.sel{border-color:#3987e5;color:var(--text-primary)}',
    'button.pill{background:var(--surface-0);border:1px solid var(--grid);color:var(--text-primary);padding:4px 10px;font-size:12px;cursor:pointer;border-radius:999px}button.pill:hover:not([disabled]){border-color:var(--accent);color:var(--accent)}button.pill[disabled]{opacity:.5;cursor:default}.mg.lr .mgh{color:#d6336c}.pill.jmv.unsure{border-style:dashed}',
    '.tiles{display:flex;flex-wrap:wrap;gap:6px}.tilebtn{background:var(--surface-0);border:1px solid var(--grid);border-radius:8px;padding:2px;cursor:pointer}.tilebtn:hover{border-color:var(--accent)}'
  ].join('\n');

  // draw the whole JNN-Engine window from the current game
  function draw(J) {
    var gm = E.game,
      d = (E.d = J.extract(gm.g, gm.raw)),
      doc = w.document,
      dark = J.isDark(w),
      m = d.money;
    J.setDark(dark);
    var names = d.players.map(function (p) {
        return p.name;
      }),
      me = J.myName(names),
      pal = J.palette(dark);
    var pc = {};
    d.players.forEach(function (p) {
      pc[p.name] = pal[p.idx % pal.length];
    });
    var sup = SUPPORTED.indexOf(d.title) >= 0,
      t = d.live && d.live.turn,
      acting = t ? (t.entType === 'player' ? t.entity : t.owner) : null,
      myTurn = !!(me && acting === me);
    var sw = function (c) {
      return '<i class="sw" style="background:' + esc(c) + '"></i>';
    };
    var lean = (E.lean = !!statsWin());
    var h = [];
    h.push(
      '<header class="je"><h1>' +
        esc(d.title) +
        '</h1>' +
        (E.overlay
          ? '<button class="pill jclose" id="jclose" title="Back to the 18xx.games page">✕ Close</button>'
          : '') +
        '<span class="ro">JNN-Engine</span>' +
        // an untested title is view only: no switch, just a clear label
        (sup
          ? '<span class="ro sendsw' +
            (sendOn() ? ' on' : '') +
            '" id="sendsw" title="When on, a move you confirm is sent to 18xx.games. When off (test mode), moves are only checked on a copy.">Sending moves: ' +
            (sendOn() ? 'on' : 'off (test mode)') +
            '</span>'
          : '<span class="ro viewonly" title="JNN-Engine has not been tested with this title, so it never sends moves here. Watch the game here and make your moves on the 18xx.games page.">View only: moves are never sent in this title</span>') +
        (J.privacyOn() ? '<span class="ro">🕶 private</span>' : '') +
        '<br>' +
        (lean
          ? '<span class="kv">Round <b>' + esc(d.roundLabel) + '</b></span>'
          : '<span class="kv">Round <b>' +
            esc(d.roundLabel) +
            '</b></span><span class="kv">Phase <b>' +
            esc(d.phase) +
            '</b></span><span class="kv">Bank <b>' +
            esc(d.primer && d.primer.bankUnlimited ? 'unlimited' : m(d.bank)) +
            '</b></span>' +
            (d.nextTrain
              ? '<span class="kv">Next train <b>' +
                esc(d.nextTrain.name) +
                ' ' +
                esc(m(d.nextTrain.price)) +
                '</b></span>'
              : '')) +
        (d.finished
          ? '<span class="kv"><b>Game over</b></span>'
          : acting
            ? '<span class="kv">To act: ' +
              (pc[acting] ? sw(pc[acting]) : '') +
              '<b>' +
              esc(acting) +
              '</b>' +
              (t.entType !== 'player' ? ' for ' + esc(t.entity) : '') +
              (myTurn ? ' · <b style="color:var(--accent)">your turn</b>' : '') +
              '</span>'
            : '') +
        (!lean
          ? '<div class="jset"><label>I am <select id="jme"><option value="">nobody (watching)</option>' +
            names
              .map(function (n) {
                return '<option' + (n === me ? ' selected' : '') + '>' + esc(n) + '</option>';
              })
              .join('') +
            '</select></label><label>Learning mode <select id="jlearn">' +
            [
              ['', 'off'],
              ['beginner', 'beginner'],
              ['intermediate', 'intermediate']
            ]
              .map(function (o) {
                return (
                  '<option value="' +
                  o[0] +
                  '"' +
                  ((J.learnLevel() || '') === o[0] ? ' selected' : '') +
                  '>' +
                  o[1] +
                  '</option>'
                );
              })
              .join('') +
            '</select></label><span class="note">Shared with 18xx-JNNstats.</span></div>'
          : '') +
        (lean
          ? '<span class="ro" title="18xx-JNNstats is open, so this window shows only what you need to act; the board, market, players and explanations are in 18xx-JNNstats.">with 18xx-JNNstats</span><button class="pill" id="jarr" title="JNN-Engine on the left half of the screen, 18xx-JNNstats on the right">⇆ Arrange side by side</button>'
          : '') +
        '</header>'
    );
    if (J.learnLevel() && !lean) h.push(String(J.roundBanner(d, me)).replace(/\s*Press ⓘ[\s\S]*?⋯ menu\./, ''));
    h.push('<div class="jw' + (lean ? ' lean' : '') + '"><div class="jcol">');
    // the board
    E.ms = { targets: {}, ma: [], ent: null };
    if (!d.finished) {
      try {
        E.ms = mapState(J);
      } catch (e) {}
    }
    E.targets = E.ms.targets;
    if (E.ghost && !E.targets[E.ghost.hex]) E.ghost = null;
    if (E.ms.ma.indexOf('run_routes') < 0) E.routesShown = null;
    if (E.gainsFor !== E.game.raw.actions.length + ':' + E.selHex) {
      E.gains = {};
      E.gainsFor = E.game.raw.actions.length + ':' + E.selHex;
    }
    if (!lean) {
      h.push('<section class="card wide jb"><h2>Board</h2>' + mapView(J, d, E.targets) + '</section>');
      h.push(
        '<section class="card wide jmk"><h2>Stock market</h2><div class="mkw">' +
          J.marketHtml(d, dark, me, (d.gridHist || []).length - 1, m) +
          '</div></section>'
      );
    }
    h.push('</div><div class="jcol">');
    // The live cards of 18xx-JNNstats (JNN-API 1.3), when its window is not open beside this one (always so on a
    // phone): what happened since your last turn, things easy to miss, the stock round helper, threats and the
    // game-end clock. Older 18xx-JNNstats releases do not have them; then they are simply left out.
    var live = function (fn, cls, args) {
      if (lean || typeof J[fn] !== 'function') return '';
      try {
        return String(J[fn].apply(null, args) || '').replace('<section class="card', '<section class="card ' + cls);
      } catch (e) {
        noteError('live card ' + fn, e);
        return '';
      }
    };
    // moves now
    if (!d.finished && t) {
      h.push(
        '<section class="card jnow' +
          (myTurn ? ' yt' : '') +
          '"><h2>' +
          (myTurn ? 'Your turn' : 'Now') +
          '</h2><p class="sub">' +
          esc(t.entity) +
          (t.desc ? ': ' + esc(t.desc) : '') +
          '</p>' +
          movesHtml(d, t, me, myTurn, sup) +
          '</section>'
      );
    }
    // after the moves on a wide screen; on a narrow one it comes first (see the CSS order)
    h.push(live('sinceHtml', 'jsince', [d, me]));
    h.push(live('watchOutsHtml', 'jlive', [d, me, m]));
    if (d.live && !d.live.isOR) h.push(live('srHelperHtml', 'jlive', [d, me, m]));
    if (!lean) {
      // you
      var P = d.players.slice().sort(function (a, b) {
        return b.value - a.value;
      });
      if (me) {
        var mp = d.players.filter(function (p) {
            return p.name === me;
          })[0],
          row = ((d.holdings && d.holdings.rows) || []).filter(function (r) {
            return r.name === me;
          })[0];
        var mine = d.corps.filter(function (c) {
          return c.president === me && !c.closed;
        });
        h.push(
          '<section class="card"><h2>You: ' +
            esc(me) +
            '</h2><p class="sub">Cash <b>' +
            esc(m(mp.cash)) +
            '</b> · value <b>' +
            esc(m(mp.value)) +
            '</b> · certificates <b>' +
            mp.certs +
            (mp.certLimit ? ' / ' + mp.certLimit : '') +
            '</b> · place <b>' +
            (P.indexOf(mp) + 1) +
            ' of ' +
            P.length +
            '</b></p>' +
            (row
              ? '<div class="tw"><table class="tight"><thead><tr><th style="text-align:left">Company</th><th>Share</th><th>Value</th></tr></thead><tbody>' +
                Object.keys(row.cells)
                  .map(function (cn) {
                    var c = row.cells[cn];
                    return (
                      '<tr><td style="text-align:left">' +
                      esc(cn) +
                      (c.pres ? ' ★' : '') +
                      '</td><td>' +
                      c.pct +
                      '%</td><td>' +
                      esc(m(c.val)) +
                      '</td></tr>'
                    );
                  })
                  .join('') +
                '</tbody></table></div>'
              : '') +
            (mine.length
              ? '<h3 class="rh">Companies you run</h3><div class="tw"><table class="tight"><thead><tr><th style="text-align:left">Company</th><th>Price</th><th>Cash</th><th>Trains</th></tr></thead><tbody>' +
                mine
                  .map(function (c) {
                    return (
                      '<tr><td style="text-align:left">' +
                      sw(c.color) +
                      esc(c.name) +
                      '</td><td>' +
                      esc(c.price != null ? m(c.price) : '–') +
                      '</td><td>' +
                      esc(m(c.cash)) +
                      '</td><td>' +
                      esc(
                        c.trains
                          .map(function (x) {
                            return x.name;
                          })
                          .join(', ') || 'none'
                      ) +
                      '</td></tr>'
                    );
                  })
                  .join('') +
                '</tbody></table></div>'
              : '') +
            '</section>'
        );
      } else
        h.push(
          '<section class="card"><h2>You</h2><p class="sub">Pick your name under <b>I am</b> at the top of this window. 18xx-JNNstats uses the same setting.</p></section>'
        );
      // the turn explained (Learning mode), after the short cards so the moves stay near the top
      if (!d.finished && t && J.learnLevel())
        E.turnCard = String(J.yourTurnHtml(d, me, m)).replace(/<p[^>]*>Make the move [^<]*<\/p>/, '');
      else E.turnCard = '';
      // players
      h.push(
        '<section class="card"><h2>Players</h2><div class="tw"><table class="tight"><thead><tr><th style="text-align:left">Player</th><th>Value</th><th>Cash</th><th>Certs</th></tr></thead><tbody>' +
          P.map(function (p) {
            return (
              '<tr' +
              (p.name === me ? ' class="mine"' : '') +
              '><td style="text-align:left">' +
              sw(pc[p.name]) +
              esc(p.name) +
              (p.name === acting ? ' ▶' : '') +
              '</td><td>' +
              esc(m(p.value)) +
              '</td><td>' +
              esc(m(p.cash)) +
              '</td><td>' +
              p.certs +
              '</td></tr>'
            );
          }).join('') +
          '</tbody></table></div></section>'
      );
      // companies
      var open = d.corps.filter(function (c) {
        return !c.closed && c.floated !== false;
      });
      if (open.length)
        h.push(
          '<section class="card"><h2>Companies</h2><div class="tw"><table class="tight"><thead><tr><th style="text-align:left">Company</th><th>President</th><th>Price</th><th>Cash</th><th>Trains</th></tr></thead><tbody>' +
            open
              .map(function (c) {
                return (
                  '<tr><td style="text-align:left">' +
                  sw(c.color) +
                  esc(c.name) +
                  '</td><td>' +
                  esc(c.president || '–') +
                  '</td><td>' +
                  esc(c.price != null ? m(c.price) : '–') +
                  '</td><td>' +
                  esc(m(c.cash)) +
                  '</td><td>' +
                  esc(
                    c.trains
                      .map(function (x) {
                        return x.name;
                      })
                      .join(', ') || 'none'
                  ) +
                  '</td></tr>'
                );
              })
              .join('') +
            '</tbody></table></div></section>'
        );
      if (E.turnCard) h.push(E.turnCard);
    }
    h.push(live('threatHtml', 'jthreat', [d, me, m]));
    h.push(live('endClockHtml', 'jend', [d]));
    h.push('</div></div>');
    h.push(
      '<div class="ft">JNN-Engine ' +
        VERSION +
        ' · built on 18xx-JNNstats ' +
        esc(J.version) +
        ' (JNN-API ' +
        esc(J.apiVersion) +
        ')' +
        (E.pinned ? ' · using the newest 18xx-JNNstats release known to fit this JNN-Engine' : '') +
        ' · ' +
        (sup ? 'tested title' : 'title not tested with JNN-Engine yet: moves are never sent') +
        ' · updated ' +
        new Date().toLocaleTimeString() +
        ' · the 18xx.games page is always the place to play if anything here looks wrong. <button class="lnk" id="jrep">Copy a problem report</button></div>'
    );
    var y = w.scrollY || 0;
    if (!doc.getElementById('jcss')) {
      doc.head.innerHTML =
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JNN-Engine</title><style id="jcss"></style><style id="jcss2"></style>';
    }
    doc.title = (myTurn ? '● Your turn · ' : '') + d.title + ' · JNN-Engine';
    doc.getElementById('jcss').textContent = J.css();
    doc.getElementById('jcss2').textContent = CSS_EXTRA;
    doc.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    // an open box (a move being confirmed, or the answer after sending) survives the redraw, with its buttons
    var keepBox = doc.getElementById('cbox');
    doc.body.innerHTML = h.join('');
    if (keepBox) {
      doc.body.appendChild(keepBox);
      var sbk = keepBox.querySelector('#cb-send'),
        n0 = keepBox.getAttribute('data-n');
      if (sbk && n0 != null && +n0 !== gm.raw.actions.length && !keepBox.querySelector('.moved'))
        keepBox
          .querySelector('.cbb')
          .insertAdjacentHTML(
            'beforebegin',
            '<p class="note moved bad">The game has changed since this box opened, so this preview may be out of date. Close the box and choose the move again.</p>'
          );
      if (keepBox.querySelector('.moved') && sbk) sbk.disabled = true;
    }
    w.scrollTo(0, y);
    // a single place to build: open it right away; otherwise reopen the hex that was open before the redraw
    bindMap();
    var tks = Object.keys(E.targets || {});
    var auto = tks.length === 1 ? tks[0] : E.selHex && E.targets && E.targets[E.selHex] ? E.selHex : null;
    if (auto && doc.getElementById('hexopts')) {
      try {
        showHexOptions(J, auto);
      } catch (e) {}
    }
    var jme = doc.getElementById('jme');
    if (jme)
      jme.onchange = function () {
        setMe(J, this.value);
        draw(J);
      };
    var jle = doc.getElementById('jlearn');
    if (jle)
      jle.onchange = function () {
        try {
          localStorage.setItem('xxStats.learn', this.value);
        } catch (e) {}
        draw(J);
      };
    // remember which long move groups are open, so a redraw (anyone's move) keeps them open
    if (!doc.__jnnToggle) {
      doc.__jnnToggle = 1;
      // a starting-price menu: its Start button makes the move at the chosen price
      doc.addEventListener('change', function (ev) {
        var s = ev.target;
        if (s && s.classList && s.classList.contains('parsel') && s.nextElementSibling)
          s.nextElementSibling.setAttribute('data-i', s.value);
      });
      doc.addEventListener(
        'toggle',
        function (ev) {
          var k = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-k');
          if (!k) return;
          E.openGroups = E.openGroups || {};
          E.openGroups[k] = ev.target.open;
        },
        true
      );
    }
    doc.onkeydown = function (ev) {
      // Esc closes an open box (not while a move is being sent)
      var openBox = doc.getElementById('cbox');
      if (openBox && ev.key === 'Escape') {
        var sending = doc.getElementById('cb-send');
        if (!(sending && sending.disabled && /Sending/.test(sending.textContent))) openBox.remove();
        ev.preventDefault();
        return;
      }
      if (!E.ghost || openBox || /input|textarea/i.test((ev.target || {}).tagName || '')) return;
      if (ev.key === 'ArrowLeft') {
        turnGhost(-1);
        ev.preventDefault();
      } else if (ev.key === 'ArrowRight' || ev.key === 'r' || ev.key === 'R') {
        turnGhost(1);
        ev.preventDefault();
      } else if (ev.key === 'Enter') {
        confirmBox(J, E.ghost.rots[E.ghost.ri]);
        ev.preventDefault();
      } else if (ev.key === 'Escape') {
        setGhost(J, null);
        ev.preventDefault();
      }
    };
    doc.body.onclick = function (ev) {
      var b = ev.target.closest && ev.target.closest('button.jmv');
      if (b) {
        confirmBox(J, +b.getAttribute('data-i'));
        return;
      }
      var tp = ev.target.closest && ev.target.closest('.tilepick');
      if (tp) {
        setGhost(J, {
          hex: tp.getAttribute('data-hex'),
          rots: tp.getAttribute('data-rots').split(',').map(Number),
          ri: 0
        });
        return;
      }
      if (ev.target.id === 'gh-l' || ev.target.id === 'gh-r') {
        turnGhost(ev.target.id === 'gh-r' ? 1 : -1);
        return;
      }
      if (ev.target.id === 'gh-ok') {
        if (E.ghost) confirmBox(J, E.ghost.rots[E.ghost.ri]);
        return;
      }
      if (ev.target.id === 'gh-x') {
        setGhost(J, null);
        return;
      }
      if (ev.target.id === 'm-net') {
        E.netOn = !E.netOn;
        refreshMap();
        refreshControls();
        return;
      }
      if (ev.target.id === 'm-dist') {
        E.distFrom = null;
        refreshMap();
        refreshControls();
        return;
      }
      if (ev.target.id === 'tg-run') {
        if (ev.target.getAttribute('data-stop')) {
          E.evalRun++;
          ev.target.removeAttribute('data-stop');
          ev.target.textContent = '💰 What does each tile earn this round?';
          var st0 = w.document.getElementById('tg-st');
          if (st0)
            st0.textContent = 'Stopped. The tiles checked so far keep their number; press again to check the rest.';
          return;
        }
        evalTiles(J, ev.target.getAttribute('data-hex'));
        return;
      }
      if (ev.target.id === 'gh-earn' && E.ghost) {
        ev.target.disabled = true;
        ev.target.textContent = 'Working…';
        evalTiles(J, E.ghost.hex, E.ghost.rots[E.ghost.ri]);
        return;
      }
      var hx = ev.target.closest && ev.target.closest('.hx, .hxchip');
      if (hx) {
        if (hx.classList.contains('hx') && E.dragged && Date.now() - E.dragged < 250) return;
        showHexOptions(J, hx.getAttribute('data-hex'));
        if (hx.classList.contains('hxchip') && E.zoomTo) E.zoomTo(hx.getAttribute('data-hex'));
        return;
      }
      if (ev.target.id === 'rr-find') {
        runRoutesUi(J);
        return;
      }
      if (ev.target.id === 'jrep') {
        reportBox();
        return;
      }
      if (ev.target.id === 'jarr') {
        arrange(true);
        return;
      }
      if (ev.target.id === 'jclose') {
        closeOverlay();
        return;
      }
      if (ev.target.id === 'sendsw') {
        if (!sendOn()) {
          if (
            !w.confirm(
              'Switch sending on?\n\nWhen on, a move you confirm in JNN-Engine is sent to 18xx.games as you, exactly as if you had made it on the site. Every move is checked on a copy of the game first. You can switch it off again at any time.'
            )
          )
            return;
          setSend(true);
        } else setSend(false);
        draw(J);
      }
    };
  }

  // fetch the game when it changed, update the working copy and redraw; also the fallback when no live updates arrive
  function cycle(force) {
    if (!w || w.closed) {
      clearInterval(E.timer);
      unsubscribe();
      return Promise.resolve();
    }
    if (E.busy) return E.busy;
    E.busy = pickStats()
      .then(loadStats)
      .then(function (J) {
        var before = E.game ? E.game.raw.actions.length : -1;
        return load(J).then(function () {
          if (force || !E.game || E.game.raw.actions.length !== before || !E.drawn) {
            draw(J);
            E.drawn = true;
          }
        });
      })
      .catch(function (e) {
        noteError('show', e);
        status(
          'JNN-Engine could not show this game: ' +
            ((e && e.message) || e) +
            '. You can always play on the 18xx.games page.'
        );
      })
      .then(function () {
        E.busy = null;
      });
    return E.busy;
  }
  try {
    w.document.title = 'JNN-Engine';
  } catch (e) {}
  status('JNN-Engine is loading the game…');
  E.drawn = false;
  E.game = null;
  cycle(true);
  // New moves arrive through the site's own push channel (the page already listens to it), so no extra
  // requests are needed; a full fetch happens only when something does not line up, plus a slow backup check.
  function onBus(msg) {
    try {
      if (E.fixed) return;
      var a = msg && (msg.type ? msg : null);
      if (!a || !E.game || !E.J) {
        later();
        return;
      }
      var last = E.game.raw.actions.length ? E.game.raw.actions[E.game.raw.actions.length - 1].id : 0;
      if (a.id === last + 1 && a.type !== 'undo' && a.type !== 'redo' && E.J.applyActions(E.game.g, [a])) {
        E.game.raw.actions.push(a);
        draw(E.J);
      } else later();
    } catch (e) {
      later();
    }
  }
  var laterT = null;
  function later() {
    if (laterT) return;
    laterT = setTimeout(function () {
      laterT = null;
      cycle(true);
    }, 1500);
  }
  // stop following the game live (window closed or the script replaced)
  function unsubscribe() {
    try {
      if (E.subFn && window.MessageBus) window.MessageBus.unsubscribe('/game/' + gid, E.subFn);
    } catch (e) {}
    E.subFn = null;
  }
  // follow the game live through the site's own message channel, so a move by anyone redraws the window at once
  function subscribe() {
    var MB = window.MessageBus;
    if (!MB || !MB.subscribe) return;
    if (
      E.subFn &&
      (MB.callbacks || []).some(function (c) {
        return c.func === E.subFn;
      })
    )
      return;
    try {
      var ch = '/game/' + gid,
        last = -1;
      (MB.callbacks || []).forEach(function (c) {
        if (c.channel === ch && c.last_id != null) last = c.last_id;
      });
      if (E.subFn) {
        try {
          MB.unsubscribe(ch, E.subFn);
        } catch (e) {}
      }
      E.subFn = function (m2) {
        onBus(m2);
      };
      MB.subscribe(ch, E.subFn, last);
    } catch (e) {}
  }
  subscribe();
  E.timer = setInterval(function () {
    subscribe();
    cycle(false);
  }, REFRESH_MS);
  // a phone pauses the page while the screen is off: catch up as soon as it is shown again
  if (E.visFn) document.removeEventListener('visibilitychange', E.visFn);
  E.visFn = function () {
    if (document.visibilityState === 'visible' && E.timer) {
      subscribe();
      cycle(true);
    }
  };
  document.addEventListener('visibilitychange', E.visFn);
  // switch between the lean and the full view when 18xx-JNNstats is opened or closed (no network involved)
  if (E.leanTimer) clearInterval(E.leanTimer);
  E.leanTimer = setInterval(function () {
    if (!w || w.closed) {
      clearInterval(E.leanTimer);
      return;
    }
    if (E.drawn && E.J && !!statsWin() !== !!E.lean) draw(E.J);
  }, 3000);
  // the window's place: where you last put it, or the left half of the screen the first time (not for the layer)
  if (!E.overlay)
    (function () {
      var key = 'jnnEngine.bounds',
        b = null;
      try {
        b = JSON.parse(localStorage.getItem(key) || 'null');
      } catch (e) {}
      if (!E.placed) {
        E.placed = true;
        try {
          if (b && b.w > 300 && b.h > 300) {
            w.resizeTo(b.w, b.h);
            w.moveTo(b.x, b.y);
          } else arrange(false);
        } catch (e) {}
      }
      if (E.bTimer) clearInterval(E.bTimer);
      var last = '';
      E.bTimer = setInterval(function () {
        try {
          if (!w || w.closed) {
            clearInterval(E.bTimer);
            return;
          }
          var bb = { x: w.screenX, y: w.screenY, w: w.outerWidth, h: w.outerHeight },
            k = JSON.stringify(bb);
          if (k !== last && bb.w > 300 && bb.h > 300) {
            last = k;
            localStorage.setItem(key, k);
          }
        } catch (e) {}
      }, 2500);
    })();
})();
