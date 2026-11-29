(function () {
  "use strict";

  var SEEN_KEY = "galleryWelcomeSeen";
  var NAME_KEY = "pageChatName";
  var NAME_SKIP = "pageChatNameSkipped";
  var TAB_KEY = "galleryTabOne";
  var TAB_RE = /^[a-z0-9-]{1,40}$/;
  var counts = {};
  var currentTab = "gallery";

  function $(id) {
    return document.getElementById(id);
  }

  function isGalleryHome() {
    var h = (location.hash || "").replace(/^#/, "").split("?")[0];
    return !h || h === "gallery";
  }

  function hashTab() {
    var h = (location.hash || "").replace(/^#/, "").split("?")[0];
    if (!h) return "gallery";
    if (h === "0-z" || h === "zeroz" || h === "0z") return "az";
    if (h === "kjv" || h === "scripture") return "bible";
    if (h === "hist" || h === "historia") return "history";
    if (h === "sprite" || h === "burst") return "sprites";
    if (h === "rooms") return "places";
    return h;
  }

  function sessionId() {
    try {
      var id = sessionStorage.getItem(TAB_KEY);
      if (id && id.length >= 8) return id;
      id =
        (crypto.randomUUID && crypto.randomUUID()) ||
        "tab-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem(TAB_KEY, id);
      return id;
    } catch (e) {
      return "tab-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    }
  }

  function cssEscape(s) {
    if (window.CSS && CSS.escape) return CSS.escape(s);
    return String(s).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
  }

  function tabButtons() {
    return document.querySelectorAll(
      ".site-tabs .tab[data-tab], .kids-tabs .tab[data-tab], .site-tabs-more-item[data-tab]"
    );
  }

  var EYE_SVG =
    '<svg class="tab-eye-svg" viewBox="0 0 24 16" aria-hidden="true" focusable="false">' +
    '<ellipse class="tab-eye-outline" cx="12" cy="8" rx="9.5" ry="6.2"></ellipse>' +
    '<circle class="tab-eye-iris" cx="12" cy="8" r="3.1"></circle>' +
    '<circle class="tab-eye-pupil" cx="12" cy="8" r="1.35"></circle>' +
    "</svg>";

  function ensureTally(btn) {
    var tally = btn.querySelector(":scope > .tab-tally");
    if (tally) {
      if (!tally.querySelector(".tab-eye-svg")) {
        tally.textContent = "";
        tally.innerHTML = EYE_SVG + '<span class="tab-opens">0</span>';
      }
      return tally;
    }
    var name = btn.querySelector(":scope > .tab-name");
    if (!name) {
      name = document.createElement("span");
      name.className = "tab-name";
      while (btn.firstChild) name.appendChild(btn.firstChild);
      btn.appendChild(name);
    }
    tally = document.createElement("span");
    tally.className = "tab-tally";
    tally.setAttribute("aria-hidden", "true");
    tally.innerHTML = EYE_SVG + '<span class="tab-opens">0</span>';
    var presence = btn.querySelector(":scope > .tab-presence");
    if (presence) {
      if (presence.nextSibling) btn.insertBefore(tally, presence.nextSibling);
      else btn.appendChild(tally);
    } else if (name) {
      btn.insertBefore(tally, name);
    } else {
      btn.insertBefore(tally, btn.firstChild);
    }
    return tally;
  }

  function rowOf(name) {
    var row = counts[name];
    if (row && typeof row === "object") {
      return {
        opens: parseInt(row.opens, 10) || 0,
        live: parseInt(row.live, 10) || 0,
      };
    }
    if (typeof row === "number") return { opens: row, live: 0 };
    return { opens: 0, live: 0 };
  }

  function paintTab(name, row) {
    row = row || rowOf(name);
    document.querySelectorAll('[data-tab="' + cssEscape(name) + '"]').forEach(function (btn) {
      if (!btn.closest(".site-tabs, .kids-tabs, .site-tabs-more")) return;
      var tally = ensureTally(btn);
      var opensEl = tally.querySelector(".tab-opens");
      if (opensEl) opensEl.textContent = String(row.opens || 0);
      else tally.textContent = String(row.opens || 0);
      tally.classList.toggle("has-opens", (row.opens || 0) > 0);
      // Title: opens only here; live/presence is owned by tab-presence.js
      var base = row.opens + " open" + (row.opens === 1 ? "" : "s");
      var prev = (btn.title || "").replace(/^\d+ opens?(?: : \d+ here now)?(?:\s*·\s*)?/, "");
      prev = prev.replace(/^\d+ open(?:s)?(?:\s*·\s*)?/, "");
      btn.title = base + (prev ? " · " + prev : "");
    });
  }

  function paintAll(next) {
    counts = next && typeof next === "object" ? next : {};
    tabButtons().forEach(function (btn) {
      var name = btn.getAttribute("data-tab");
      paintTab(name, rowOf(name));
    });
  }

  // Polling budget (Netlify credits): eye counts normally ride on tab-presence's
  // visible-only heartbeat (presence.mjs returns tab-open totals). The GET below
  // is only a fallback when no fresh counts arrived for COUNTS_STALE_MS, and the
  // checkin presence POST refreshes at most every PRESENCE_POST_MS. Hidden tabs
  // make no requests at all.
  var COUNTS_POLL_MS = 30000;
  var COUNTS_STALE_MS = 25000;
  var PRESENCE_POST_MS = 60000;
  var BUMP_HOLD_MS = 20000;
  var lastCountsAt = 0;
  var lastPostAt = 0;
  var lastPostTab = "";
  var bumpedAt = {};
  var countsTimer = null;
  var postTimer = null;

  // Keep a just-bumped tab's optimistic count if a (possibly edge-cached)
  // payload is still one behind.
  function holdBumps(next) {
    var now = Date.now();
    Object.keys(bumpedAt).forEach(function (tab) {
      if (now - bumpedAt[tab] > BUMP_HOLD_MS) {
        delete bumpedAt[tab];
        return;
      }
      var mine = rowOf(tab);
      var row = next[tab];
      var theirs =
        row && typeof row === "object" ? parseInt(row.opens, 10) || 0 : parseInt(row, 10) || 0;
      if (mine.opens > theirs) {
        next[tab] = {
          opens: mine.opens,
          live: row && typeof row === "object" ? parseInt(row.live, 10) || 0 : mine.live,
        };
      }
    });
    return next;
  }

  function applyPayload(d) {
    if (d && d.counts) {
      lastCountsAt = Date.now();
      paintAll(holdBumps(Object.assign({}, d.counts)));
    }
  }

  // tab-presence.js heartbeat → { opens: { tab: n } }
  function applyOpens(opens) {
    if (!opens || typeof opens !== "object") return;
    var next = {};
    Object.keys(counts).forEach(function (tab) {
      next[tab] = rowOf(tab);
    });
    Object.keys(opens).forEach(function (tab) {
      if (!TAB_RE.test(tab)) return;
      var row = next[tab] || { opens: 0, live: 0 };
      row.opens = parseInt(opens[tab], 10) || 0;
      next[tab] = row;
    });
    lastCountsAt = Date.now();
    paintAll(holdBumps(next));
  }

  var lastBumpTab = "";
  var lastBumpAt = 0;
  var BUMP_DEBOUNCE_MS = 1500;

  function postTab(name, bump) {
    name = String(name || "").toLowerCase();
    if (!TAB_RE.test(name)) return;
    if (bump) {
      var now = Date.now();
      // Collapse click + hashchange (and any rapid re-entry) into one open.
      if (name === lastBumpTab && now - lastBumpAt < BUMP_DEBOUNCE_MS) {
        bump = false;
      } else {
        lastBumpTab = name;
        lastBumpAt = now;
      }
    }
    currentTab = name;
    if (bump) {
      var row = rowOf(name);
      row.opens += 1;
      row.live = Math.max(1, row.live);
      counts[name] = row;
      bumpedAt[name] = Date.now();
      paintTab(name, row);
    } else if (name === lastPostTab && Date.now() - lastPostAt < PRESENCE_POST_MS - 5000) {
      // Same tab, refreshed recently: nothing new to tell the server.
      return;
    }
    lastPostTab = name;
    lastPostAt = Date.now();
    fetch("/api/gallery-checkin", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tab: name,
        id: sessionId(),
        bump: bump ? true : false,
      }),
    })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(applyPayload)
      .catch(function () {});
  }

  function fetchCounts() {
    if (document.hidden) return Promise.resolve();
    // Default cache mode so the 10s edge cache on the GET can answer.
    return fetch("/api/gallery-checkin")
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(applyPayload)
      .catch(function () {});
  }

  function stopTimers() {
    if (countsTimer) clearInterval(countsTimer);
    if (postTimer) clearInterval(postTimer);
    countsTimer = postTimer = null;
  }

  function startTimers() {
    stopTimers();
    if (document.hidden) return;
    countsTimer = setInterval(function () {
      if (document.hidden) return stopTimers();
      if (Date.now() - lastCountsAt >= COUNTS_STALE_MS) fetchCounts();
    }, COUNTS_POLL_MS);
    postTimer = setInterval(function () {
      if (document.hidden) return stopTimers();
      postTab(currentTab, false);
    }, PRESENCE_POST_MS);
  }

  function storedName() {
    if (window.L7inVisitor && typeof window.L7inVisitor.getName === "function") {
      var fromVisitor = String(window.L7inVisitor.getName() || "").replace(/\s+/g, " ").trim();
      if (fromVisitor) return fromVisitor;
    }
    try {
      return String(localStorage.getItem(NAME_KEY) || "").replace(/\s+/g, " ").trim();
    } catch (e) {
      return "";
    }
  }

  function isPlaceholder(name) {
    if (window.L7inVisitor && typeof window.L7inVisitor.isPlaceholder === "function") {
      return window.L7inVisitor.isPlaceholder(name);
    }
    return !name || /^guest(-\w+)?$/i.test(name);
  }

  function visitorIsBot() {
    return !!(window.L7inVisitor && window.L7inVisitor.isBot && window.L7inVisitor.isBot());
  }

  function nameAskOpen() {
    var ask = $("name-ask");
    return !!(ask && !ask.hidden);
  }

  function needsName() {
    if (visitorIsBot()) return false;
    if (!isPlaceholder(storedName())) return false;
    try {
      if (sessionStorage.getItem(NAME_SKIP) === "1") return false;
    } catch (e) {}
    return !!$("name-ask");
  }

  function cleanAskName(raw) {
    return String(raw || "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 32)
      .trim();
  }

  function saveAskedName(name) {
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch (e) {}
    var input = $("page-chat-name");
    if (input && input.value !== name) {
      input.value = name;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    window.dispatchEvent(new CustomEvent("page-chat-name", { detail: { name: name } }));
  }

  function closeNameAsk() {
    var ask = $("name-ask");
    if (ask) ask.hidden = true;
    showWelcome();
  }

  function skipName() {
    try {
      sessionStorage.setItem(NAME_SKIP, "1");
    } catch (e) {}
    closeNameAsk();
  }

  function submitName(ev) {
    if (ev) ev.preventDefault();
    var input = $("name-ask-input");
    var status = $("name-ask-status");
    var name = cleanAskName(input && input.value);
    if (!name || isPlaceholder(name)) {
      if (status) status.textContent = "Leave the name you go by.";
      if (input) input.focus();
      return;
    }
    if (status) status.textContent = "";
    saveAskedName(name);
    closeNameAsk();
  }

  function openNameAsk() {
    var ask = $("name-ask");
    if (!ask) {
      showWelcome();
      return;
    }
    ask.hidden = false;
    var input = $("name-ask-input");
    if (input) {
      input.value = "";
      setTimeout(function () {
        try { input.focus(); } catch (e) {}
      }, 0);
    }
  }

  function beginArrival() {
    if (needsName()) openNameAsk();
    else showWelcome();
  }

  function showWelcome() {
    if (visitorIsBot()) return;
    if (nameAskOpen()) return;
    if (!isGalleryHome()) return;
    try {
      if (sessionStorage.getItem(SEEN_KEY) === "1") return;
    } catch (e) {}
    var overlay = $("gallery-welcome");
    if (!overlay) return;
    overlay.hidden = false;
  }

  function dismissWelcome() {
    var overlay = $("gallery-welcome");
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch (e) {}
  }

  function captureShot() {
    var ann =
      window.GalleryAnnotations && window.GalleryAnnotations.snapshot
        ? window.GalleryAnnotations.snapshot()
        : "";
    return Promise.resolve(ann);
  }

  function sendFeature() {
    var name = (($("gf-name") && $("gf-name").value) || "").trim();
    var email = (($("gf-email") && $("gf-email").value) || "").trim();
    var note = (($("gf-note") && $("gf-note").value) || "").trim();
    var status = $("gf-status");
    if (!name) {
      if (status) status.textContent = "Please leave a name.";
      $("gf-name") && $("gf-name").focus();
      return;
    }
    if (status) status.textContent = "Sending to Pulse…";
    captureShot()
      .then(function (shot) {
        var text =
          "Feature request from " +
          name +
          (email ? " (" + email + ")" : "") +
          "\nPage: " +
          location.href +
          (note ? "\n\n" + note : "\n\n(See attached page annotation.)");
        return fetch("/api/pulse/posts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: name,
            text: text,
            image_base64: shot || undefined,
            kind: "feature",
          }),
        }).then(function (r) {
          return r.json().then(function (d) {
            if (!r.ok || d.ok === false) throw new Error(d.error || "Could not post");
            if (status) status.textContent = "Sent to Pulse. Thank you, " + name + ".";
            if ($("gf-note")) $("gf-note").value = "";
            if (window.GalleryAnnotations) window.GalleryAnnotations.disarm();
            setTimeout(function () {
              var sheet = $("gallery-feature");
              if (sheet) sheet.hidden = true;
              if (status) status.textContent = "";
            }, 1600);
          });
        });
      })
      .catch(function (err) {
        if (status) {
          status.textContent =
            err.message ||
            "Could not reach Pulse. Keep the studio server running, or try again on logan7in.art after this deploy.";
        }
      });
  }

  function bind() {
    var ticker = document.querySelector(".gallery-checkin-ticker");
    if (ticker) ticker.remove();
    var inline = $("gallery-checkins-inline");
    if (inline) {
      var stat = inline.closest(".gallery-sales-stat");
      if (stat) stat.hidden = true;
    }
    tabButtons().forEach(ensureTally);
    window.addEventListener("tab-opens-update", function (e) {
      applyOpens(e && e.detail && e.detail.opens);
    });
    // The bump POST answers with full counts, so no separate initial GET.
    postTab(hashTab(), true);
    beginArrival();
    document.addEventListener(
      "click",
      function (e) {
        var btn =
          e.target &&
          e.target.closest &&
          e.target.closest(
            ".site-tabs .tab[data-tab], .kids-tabs .tab[data-tab], .site-tabs-more-item[data-tab]"
          );
        if (!btn) return;
        var name = btn.getAttribute("data-tab");
        if (!name) return;
        postTab(name, true);
      },
      true
    );
    var overlay = $("gallery-welcome");
    if (overlay) {
      overlay.addEventListener("click", function (e) {
        if (
          e.target === overlay ||
          (e.target && e.target.closest && e.target.closest("[data-welcome-dismiss]"))
        ) {
          dismissWelcome();
        }
      });
    }
    var nameForm = $("name-ask-form");
    if (nameForm) nameForm.addEventListener("submit", submitName);
    var nameSkip = $("name-ask-skip");
    if (nameSkip) nameSkip.addEventListener("click", skipName);
    var nameAsk = $("name-ask");
    if (nameAsk) {
      nameAsk.addEventListener("click", function (e) {
        if (e.target === nameAsk) skipName();
      });
    }
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (nameAskOpen()) {
        skipName();
        return;
      }
      dismissWelcome();
    });
    window.addEventListener("hashchange", function () {
      var name = hashTab();
      // Click path already bumped via capture listener and set currentTab.
      // Only count hash-only navigations (back/forward, deep links).
      if (name !== currentTab) postTab(name, true);
      else postTab(name, false);
      if (isGalleryHome()) showWelcome();
    });
    window.addEventListener("tab-changed", function (e) {
      var tab = e && e.detail && e.detail.tab;
      if (!tab || tab === "gallery") showWelcome();
    });
    startTimers();
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        stopTimers();
        return;
      }
      // tab-presence.js sends a heartbeat (with opens) on return; only fall
      // back to the GET if that does not land.
      setTimeout(function () {
        if (!document.hidden && Date.now() - lastCountsAt >= COUNTS_STALE_MS) fetchCounts();
      }, 3000);
      postTab(currentTab, false);
      startTimers();
    });

    var mega = $("gallery-megaphone");
    var sheet = $("gallery-feature");
    if (mega) {
      mega.addEventListener("click", function () {
        if (sheet) sheet.hidden = false;
        if (window.GalleryAnnotations) window.GalleryAnnotations.arm();
        $("gf-name") && $("gf-name").focus();
      });
    }
    var cancel = $("gf-cancel");
    if (cancel) {
      cancel.addEventListener("click", function () {
        if (sheet) sheet.hidden = true;
        if (window.GalleryAnnotations) window.GalleryAnnotations.disarm();
      });
    }
    var send = $("gf-send");
    if (send) send.addEventListener("click", sendFeature);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
