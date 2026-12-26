import { LEVEL_COLOR } from "./lib/settings.js";

const content = document.getElementById("content");
const rescanBtn = document.getElementById("rescan");
const reportBtn = document.getElementById("report");
const escape = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

document.getElementById("options").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });

function render(state) {
  reportBtn.hidden = true;
  if (!state) {
    content.innerHTML = `<p class="muted">This page hasn't been scanned. PhishCatcher scans http(s) pages automatically.</p>`;
    return;
  }
  switch (state.status) {
    case "unconfigured":
      content.innerHTML = `<p><strong>Connect your account</strong></p><p class="muted">Add your server address and API key in Settings to start scanning.</p>`;
      rescanBtn.textContent = "Open settings";
      rescanBtn.onclick = () => chrome.runtime.openOptionsPage();
      return;
    case "scanning":
      content.innerHTML = `<p class="url mono muted">${escape(state.url)}</p><p>Scanning…</p>`;
      return;
    case "paused":
      content.innerHTML = `<p class="muted">Automatic scanning is paused. Click “Re-scan page” to check this page.</p>`;
      return;
    case "skipped":
      content.innerHTML = `<p class="muted">${escape(state.reason || "This page can't be scanned.")}</p>`;
      return;
    case "error":
      content.innerHTML = `<p><strong>Scan failed</strong></p><p class="muted">${escape(state.error)}</p>`;
      return;
    case "done": {
      const s = state.scan;
      const color = LEVEL_COLOR[s.risk_level];
      const reasons = (s.explanations || []).map((e) => `<li>${escape(e.reason)}</li>`).join("")
        + (s.adjustments || []).map((a) => `<li>${escape(a.reason)}</li>`).join("");
      content.innerHTML = `
        <p class="url mono muted">${escape(s.url)}</p>
        <div class="row">
          <span class="chip" style="border-color:${color}66;background:${color}22"><span class="dot" style="background:${color}"></span>${escape(s.risk_label)}</span>
          <span class="score">${Math.round(s.risk_score)}<span class="muted" style="font-size:13px;font-weight:500">/100</span></span>
        </div>
        <p class="muted" style="margin-top:6px;font-size:12px">Model confidence ${(s.confidence * 100).toFixed(1)}% · ${s.page_fetched ? "page analysed" : "URL only"}${state.cached ? " · cached" : ""}</p>
        ${reasons ? `<p class="section muted">Why</p><ul>${reasons}</ul>` : `<p class="muted" style="margin-top:12px">No strong phishing indicators found.</p>`}`;
      if (s.report_url) {
        reportBtn.hidden = false;
        reportBtn.onclick = () => chrome.tabs.create({ url: s.report_url });
      }
      return;
    }
    default:
      content.innerHTML = `<p class="muted">Nothing to show.</p>`;
  }
}

async function load() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https?:/.test(tab.url || "")) {
    content.innerHTML = `<p class="muted">PhishCatcher only scans web pages (http and https).</p>`;
    rescanBtn.disabled = true;
    return;
  }
  const key = `tab:${tab.id}`;
  render((await chrome.storage.session.get(key))[key]);
}

rescanBtn.addEventListener("click", async () => {
  rescanBtn.disabled = true;
  content.innerHTML = `<p>Scanning…</p>`;
  await chrome.runtime.sendMessage({ type: "rescan" });
  rescanBtn.disabled = false;
  load();
});

load();
