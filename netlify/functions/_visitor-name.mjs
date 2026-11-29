// Shared name helpers for presence, Here (server-people), and page chat.
// Humans with no name still become guest-xxxx. Automated visitors with no
// name (or only a guest placeholder) become Grok Bot-xxxx.

const MAX_NAME = 32;

export function cleanNameText(raw) {
  return String(raw || "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME)
    .trim();
}

export function isPlaceholderName(name) {
  return !name || /^guest(?:-[\w]+)?$/i.test(String(name).trim());
}

export function isBotName(name) {
  return /^Grok Bot(?:-|$)/i.test(String(name || "").trim());
}

export function automatedUA(ua) {
  const s = String(ua || "");
  if (!s) return false;
  return /headless|grok|xai|bot/i.test(s);
}

export function isAutomatedRequest(request, body) {
  if (body && body.bot === true) return true;
  const ua = request && request.headers ? request.headers.get("user-agent") || "" : "";
  return automatedUA(ua);
}

export function shortIdFromSid(sid) {
  const tail = String(sid || "").replace(/[^A-Za-z0-9]/g, "").slice(-4);
  return tail || "0000";
}

export function guestName(sid) {
  return "guest-" + shortIdFromSid(sid);
}

export function defaultBotName(sid) {
  return "Grok Bot-" + shortIdFromSid(sid);
}

export function resolveVisitorName(raw, sid, request, body) {
  const cleaned = cleanNameText(raw);
  const automated = isAutomatedRequest(request, body);
  if (cleaned && !isPlaceholderName(cleaned)) {
    return {
      name: cleaned,
      bot: automated || isBotName(cleaned),
    };
  }
  if (automated) {
    return {
      name: isBotName(cleaned) ? cleaned : defaultBotName(sid),
      bot: true,
    };
  }
  return {
    name: cleaned || guestName(sid),
    bot: false,
  };
}
