import assert from "node:assert/strict";
import test from "node:test";
import {
  automatedUA,
  isPlaceholderName,
  isBotName,
  resolveVisitorName,
} from "../../netlify/functions/_visitor-name.mjs";

test("automated UA matches headless, Grok, xAI, and bot as a word", () => {
  assert.equal(automatedUA("Mozilla/5.0 HeadlessChrome/131.0.0.0 Safari/537.36"), true);
  assert.equal(automatedUA("Grok Bot/1.0"), true);
  assert.equal(automatedUA("xAI-research-crawler"), true);
  assert.equal(automatedUA("MyBot/2.0"), true);
  assert.equal(
    automatedUA(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    false
  );
  assert.equal(automatedUA(""), false);
});

test("guest placeholders and Grok Bot names are recognized", () => {
  assert.equal(isPlaceholderName(""), true);
  assert.equal(isPlaceholderName("guest"), true);
  assert.equal(isPlaceholderName("guest-5020"), true);
  assert.equal(isPlaceholderName("guest-wxyz"), true);
  assert.equal(isPlaceholderName("Clancy"), false);
  assert.equal(isPlaceholderName("Grok Bot-ab12"), false);
  assert.equal(isBotName("Grok Bot-ab12"), true);
  assert.equal(isBotName("Grok Bot"), true);
  assert.equal(isBotName("Clancy"), false);
});

function req(ua) {
  return { headers: { get: (n) => (n.toLowerCase() === "user-agent" ? ua : "") } };
}

test("humans with no name stay guest-xxxx", () => {
  const r = resolveVisitorName("   ", "session-wxyz", req("Mozilla/5.0 Chrome/131.0.0.0"), {});
  assert.equal(r.name, "guest-wxyz");
  assert.equal(r.bot, false);
});

test("named bots keep the URL or posted name", () => {
  const r = resolveVisitorName("Clancy", "session-abcd", req("HeadlessChrome/131"), { bot: true });
  assert.equal(r.name, "Clancy");
  assert.equal(r.bot, true);
});

test("unnamed automated visitors get Grok Bot plus a short id", () => {
  const r = resolveVisitorName("", "session-wxyz", req("Mozilla/5.0 HeadlessChrome/131.0.0.0"), {});
  assert.equal(r.name, "Grok Bot-wxyz");
  assert.equal(r.bot, true);
  const guest = resolveVisitorName("guest-5020", "session-wxyz", req("Grok/1.0"), {});
  assert.equal(guest.name, "Grok Bot-wxyz");
  assert.equal(guest.bot, true);
});
