// Shared settings helpers for the service worker, popup and options page.
export const DEFAULTS = {
  serverUrl: "http://127.0.0.1:5000",
  apiKey: "",
  autoScan: true,
  warnAt: "high", // "suspicious" | "high" | "critical"
};

export const LEVEL_RANK = { safe: 0, suspicious: 1, high: 2, critical: 3 };
export const LEVEL_LABEL = { safe: "Safe", suspicious: "Suspicious", high: "High Risk", critical: "Critical" };
export const LEVEL_COLOR = { safe: "#0ca30c", suspicious: "#fab219", high: "#ec835a", critical: "#d03b3b" };

export async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULTS));
  return { ...DEFAULTS, ...stored };
}

export async function saveSettings(values) {
  await chrome.storage.local.set(values);
}

export function normalizeServer(url) {
  return (url || "").trim().replace(/\/+$/, "");
}

export function isConfigured(settings) {
  return Boolean(settings.serverUrl && settings.apiKey);
}
