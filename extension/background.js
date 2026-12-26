// PhishCatcher service worker: receives page snapshots from the content script, asks the
// PhishCatcher server to score them, caches verdicts per URL and drives the toolbar badge.
import { getSettings, isConfigured, LEVEL_COLOR, LEVEL_RANK, normalizeServer } from "./lib/settings.js";

const CACHE_TTL_MS = 10 * 60 * 1000;
const BADGE = { safe: "OK", suspicious: "!", high: "!!", critical: "X" };

async function cached(url) {
  const key = `cache:${url}`;
  const entry = (await chrome.storage.session.get(key))[key];
  return entry && Date.now() - entry.at < CACHE_TTL_MS ? entry.scan : null;
}

async function remember(url, scan) {
  await chrome.storage.session.set({ [`cache:${url}`]: { at: Date.now(), scan } });
}

async function setTabState(tabId, state) {
  await chrome.storage.session.set({ [`tab:${tabId}`]: state });
  if (state.status === "done") {
    const level = state.scan.risk_level;
    await chrome.action.setBadgeText({ tabId, text: BADGE[level] || "" });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: LEVEL_COLOR[level] || "#5b4cf0" });
    await chrome.action.setTitle({ tabId, title: `PhishCatcher: ${state.scan.risk_label} (${Math.round(state.scan.risk_score)}/100)` });
  } else if (state.status === "scanning") {
    await chrome.action.setBadgeText({ tabId, text: "…" });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#5b4cf0" });
  } else {
    await chrome.action.setBadgeText({ tabId, text: "" });
  }
}

export async function scan({ url, html, tabId, force = false }) {
  const settings = await getSettings();
  if (!isConfigured(settings)) {
    await setTabState(tabId, { status: "unconfigured", url });
    return { status: "unconfigured" };
  }
  const server = normalizeServer(settings.serverUrl);
  if (url.startsWith(server)) {
    await setTabState(tabId, { status: "skipped", url, reason: "This is your PhishCatcher server." });
    return { status: "skipped" };
  }
  if (!force) {
    const hit = await cached(url);
    if (hit) {
      await setTabState(tabId, { status: "done", url, scan: hit, cached: true });
      return { status: "done", scan: hit, warn: shouldWarn(hit, settings) };
    }
  }
  await setTabState(tabId, { status: "scanning", url });
  try {
    const res = await fetch(`${server}/api/v1/scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": settings.apiKey },
      body: JSON.stringify({ url, html, final_url: url }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || `Server responded ${res.status}`);
    await remember(url, data.scan);
    await setTabState(tabId, { status: "done", url, scan: data.scan });
    return { status: "done", scan: data.scan, warn: shouldWarn(data.scan, settings) };
  } catch (err) {
    await setTabState(tabId, { status: "error", url, error: String(err.message || err) });
    return { status: "error", error: String(err.message || err) };
  }
}

function shouldWarn(scanResult, settings) {
  return LEVEL_RANK[scanResult.risk_level] >= LEVEL_RANK[settings.warnAt || "high"];
}

async function isBypassed(url) {
  const key = `bypass:${url}`;
  return Boolean((await chrome.storage.session.get(key))[key]);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === "page" && sender.tab) {
      const settings = await getSettings();
      if (!settings.autoScan) {
        await setTabState(sender.tab.id, { status: "paused", url: msg.url });
        return sendResponse({ status: "paused" });
      }
      const result = await scan({ url: msg.url, html: msg.html, tabId: sender.tab.id });
      if (result.warn && (await isBypassed(msg.url))) result.warn = false;
      return sendResponse(result);
    }
    if (msg.type === "bypass") {
      await chrome.storage.session.set({ [`bypass:${msg.url}`]: true });
      return sendResponse({ ok: true });
    }
    if (msg.type === "rescan") {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return sendResponse({ status: "error", error: "No active tab." });
      let html = null;
      try {
        html = (await chrome.tabs.sendMessage(tab.id, { type: "snapshot" }))?.html ?? null;
      } catch { /* content script not available (e.g. chrome:// pages) */ }
      if (!/^https?:/.test(tab.url || "")) return sendResponse({ status: "skipped" });
      return sendResponse(await scan({ url: tab.url, html, tabId: tab.id, force: true }));
    }
    if (msg.type === "ping") {
      const settings = { ...(await getSettings()), ...(msg.settings || {}) };
      try {
        const res = await fetch(`${normalizeServer(settings.serverUrl)}/api/v1/ping`, { headers: { "X-API-Key": settings.apiKey } });
        const data = await res.json().catch(() => ({}));
        return sendResponse(res.ok ? { ok: true, ...data } : { ok: false, error: data.error || `HTTP ${res.status}` });
      } catch (err) {
        return sendResponse({ ok: false, error: `Cannot reach server (${err.message}).` });
      }
    }
    return sendResponse({});
  })();
  return true; // keep the message channel open for the async response
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(`tab:${tabId}`));

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") chrome.runtime.openOptionsPage();
});
