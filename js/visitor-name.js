/**
 * Shared visitor name for page chat, the Here list, and tab presence.
 * Humans still get a guest-XXXX name when they have not picked one.
 * Bots can set ?bot=NAME or ?name=NAME; unnamed automated visitors
 * get a stable "Grok Bot-xxxx" name and a robot badge.
 */
(function (root) {
  "use strict";

  var NAME_KEY = "pageChatName";
  var BOT_FLAG_KEY = "pageChatIsBot";
  var BOT_ID_KEY = "pageChatBotId";
  var MAX_NAME = 32;

  var state = { name: "", bot: false, ready: false };

  function cleanName(raw) {
    return String(raw || "")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_NAME)
      .trim();
  }

  function isPlaceholder(name) {
    return !name || /^guest(?:-[\w]+)?$/i.test(String(name).trim());
  }

  function isBotName(name) {
    return /^Grok Bot(?:-|$)/i.test(String(name || "").trim());
  }

  function automatedUA(ua) {
    var s = String(ua || "");
    if (!s) return false;
    return /headless|grok|xai|bot/i.test(s);
  }

  function looksAutomated() {
    try {
      if (navigator.webdriver) return true;
    } catch (e) {}
    var ua = "";
    try {
      ua = String(navigator.userAgent || "");
    } catch (e2) {}
    return automatedUA(ua);
  }

  function readQuery(qs) {
    if (!qs) return { name: "", bot: false };
    var raw = String(qs);
    if (raw.charAt(0) === "?") raw = raw.slice(1);
    var params;
    try {
      params = new URLSearchParams(raw);
    } catch (e) {
      return { name: "", bot: false };
    }
    var bot = cleanName(params.get("bot") || "");
    var name = cleanName(params.get("name") || "");
    if (bot) return { name: bot, bot: true };
    if (name) return { name: name, bot: false };
    return { name: "", bot: false };
  }

  function urlName() {
    var fromSearch = readQuery(location.search);
    if (fromSearch.name) return fromSearch;
    var hash = String(location.hash || "");
    var q = hash.indexOf("?");
    if (q >= 0) return readQuery(hash.slice(q + 1));
    return { name: "", bot: false };
  }

  function shortId() {
    var id = "";
    try {
      id = String(localStorage.getItem(BOT_ID_KEY) || "").replace(/[^a-zA-Z0-9]/g, "");
    } catch (e) {}
    if (id.length >= 4) return id.slice(0, 4);
    try {
      var sid = sessionStorage.getItem("tabPresenceSid") || "";
      sid = String(sid).replace(/[^a-zA-Z0-9]/g, "");
      if (sid.length >= 4) id = sid.slice(-4);
    } catch (e2) {}
    if (!id) id = Math.random().toString(36).replace(/[^a-z0-9]/g, "").slice(2, 6);
    if (id.length < 4) id = (id + "0000").slice(0, 4);
    try {
      localStorage.setItem(BOT_ID_KEY, id);
    } catch (e3) {}
    return id;
  }

  function defaultGuest() {
    return "guest-" + String(Math.floor(1000 + Math.random() * 9000));
  }

  function defaultBot() {
    return "Grok Bot-" + shortId();
  }

  function readStored() {
    try {
      return cleanName(localStorage.getItem(NAME_KEY) || "");
    } catch (e) {
      return "";
    }
  }

  function writeStored(name) {
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch (e) {}
  }

  function writeBotFlag(bot) {
    try {
      if (bot) localStorage.setItem(BOT_FLAG_KEY, "1");
      else localStorage.removeItem(BOT_FLAG_KEY);
    } catch (e) {}
  }

  function readBotFlag() {
    try {
      return localStorage.getItem(BOT_FLAG_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function fillInput(name) {
    var input = document.getElementById("page-chat-name");
    if (input && input.value !== name && document.activeElement !== input) {
      input.value = name;
    }
  }

  function announce(name) {
    try {
      root.dispatchEvent(new CustomEvent("page-chat-name", { detail: { name: name, bot: state.bot } }));
    } catch (e) {}
  }

  function resolve() {
    var fromUrl = urlName();
    var automated = looksAutomated();
    var stored = readStored();
    var name = "";
    var bot = false;

    if (fromUrl.name) {
      name = fromUrl.name;
      bot = fromUrl.bot || automated || isBotName(name);
    } else if (stored && !isPlaceholder(stored)) {
      name = stored;
      bot = automated || readBotFlag() || isBotName(name);
    } else if (automated) {
      name = isBotName(stored) ? stored : defaultBot();
      bot = true;
    } else if (stored) {
      name = stored;
      bot = false;
    } else {
      name = defaultGuest();
      bot = false;
    }

    state.name = name;
    state.bot = !!bot;
    state.ready = true;
    writeStored(name);
    writeBotFlag(state.bot);
    return state.name;
  }

  function getName() {
    if (!state.ready) resolve();
    return state.name || resolve();
  }

  function isBot() {
    if (!state.ready) resolve();
    return !!state.bot;
  }

  function saveName(raw) {
    var name = cleanName(raw);
    if (!name) name = getName();
    var automated = looksAutomated();
    state.name = name;
    state.bot = automated || isBotName(name) || readBotFlag();
    if (isPlaceholder(name) && !automated) state.bot = false;
    state.ready = true;
    writeStored(name);
    writeBotFlag(state.bot);
    fillInput(name);
    announce(name);
    return name;
  }

  function botBadge() {
    var el = document.createElement("span");
    el.className = "visitor-bot-badge";
    el.title = "Bot";
    el.setAttribute("aria-label", "bot");
    el.setAttribute("role", "img");
    el.textContent = "\uD83E\uDD16";
    return el;
  }

  function decorateName(node, name, bot) {
    if (!node) return;
    var marked = !!(bot || isBotName(name));
    node.classList.toggle("is-bot", marked);
    if (marked) node.setAttribute("data-bot", "1");
    else node.removeAttribute("data-bot");
    var existing = node.querySelector(":scope > .visitor-bot-badge");
    if (marked && !existing) node.appendChild(botBadge());
    else if (!marked && existing) existing.remove();
  }

  resolve();

  function onReady() {
    fillInput(getName());
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onReady);
  } else {
    onReady();
  }

  root.L7inVisitor = {
    NAME_KEY: NAME_KEY,
    cleanName: cleanName,
    isPlaceholder: isPlaceholder,
    isBotName: isBotName,
    automatedUA: automatedUA,
    looksAutomated: looksAutomated,
    resolve: resolve,
    getName: getName,
    isBot: isBot,
    saveName: saveName,
    botBadge: botBadge,
    decorateName: decorateName,
  };
})(window);
