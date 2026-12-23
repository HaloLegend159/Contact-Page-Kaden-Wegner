// SkyGuard admin — shared state, UI helpers and publishing.
import * as fb from "../portal/fb.js";
export { fb };
export const SG = window.SG;
export const { esc, money, r2, today, addDays, fmtD, fmtLong, mdy, uid, token, clone, calc, LBL } = SG;
/* an estimate only counts as "Final invoiced" once a final invoice made from it has been sent —
   a drafted final invoice or an advance invoice never changes it */
export const finalsOf = est => state.docs.filter(x => x.estId === est.id && x.type === "invoice" && x.kind !== "advance" && x.status !== "void");
export function statusOf(d) {
  const s = SG.statusOf(d);
  if (d?.type !== "estimate" || !["accepted", "invoiced"].includes(s)) return s;
  return finalsOf(d).some(x => x.status !== "draft") ? "invoiced" : "accepted";
}

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const state = { user: null, jobs: [], docs: [], reports: [], settings: null, ready: { jobs: false, docs: false, reports: false } };
export const S = () => SG.S;
/* add or replace by id — Firestore's live listener often delivers a new item before our own save call returns */
export function upsert(key, item) { const arr = state[key], i = arr.findIndex(x => x.id === item.id); if (i < 0) arr.push(item); else arr[i] = item; return item; }

/* ---------- icons ---------- */
const P = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  rep: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  bill: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', back: '<path d="M15 18l-6-6 6-6"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  up: '<path d="M12 19V6M6 12l6-6 6 6"/>', more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  map: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>', check: '<path d="M5 12.5 10 17l9-10"/>',
  img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
};
export const ico = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ""}</svg>`;

/* ---------- toast / modal / drawer ---------- */
export function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2800); }
export function modal({ title, body, foot = "", wide = false, onMount }) {
  const ov = document.createElement("div"); ov.className = "ov";
  ov.innerHTML = `<div class="modal${wide ? " wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-h"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">${ico("x")}</button></div><div class="modal-b">${body}</div>${foot ? `<div class="modal-f">${foot}</div>` : ""}</div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); document.removeEventListener("keydown", key); };
  const key = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", key);
  ov.addEventListener("click", e => { if (e.target === ov || e.target.closest("[data-close]")) close(); });
  onMount && onMount(ov, close);
  setTimeout(() => { const f = ov.querySelector("input:not([type=checkbox]),textarea,select,.btn.pri"); f && f.focus(); }, 30);
  return { el: ov, close };
}
export function confirmBox(title, text, yes = "Confirm", danger = false) {
  return new Promise(res => {
    let done = false;
    const m = modal({ title, body: `<p style="margin:0">${esc(text)}</p>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn ${danger ? "danger" : "pri"}" id="cfYes">${esc(yes)}</button>`,
      onMount: (ov, close) => { ov.querySelector("#cfYes").onclick = () => { done = true; close(); res(true); }; } });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) res(false); } });
    obs.observe(document.body, { childList: true });
  });
}
export function drawer(title, body, foot) {
  const bg = document.createElement("div"); bg.className = "drawer-ov";
  const d = document.createElement("aside"); d.className = "drawer"; d.setAttribute("role", "dialog");
  d.innerHTML = `<div class="drawer-h"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">${ico("x")}</button></div><div class="drawer-b">${body}</div>${foot ? `<div class="drawer-f">${foot}</div>` : ""}`;
  document.body.append(bg, d);
  window._drawer?.close();
  const api = { el: d, onClose: null, close() { if (window._drawer === api) window._drawer = null; api.onClose && api.onClose(); bg.remove(); d.remove(); document.removeEventListener("keydown", key); } };
  window._drawer = api;
  const key = e => { if (e.key === "Escape" && !document.querySelector(".ov")) api.close(); };
  document.addEventListener("keydown", key);
  bg.onclick = () => api.close(); d.querySelector("[data-close]").onclick = () => api.close();
  return api;
}
export function menu(btn, items) { // items: [{label, fn, danger}] or "hr"
  document.querySelectorAll(".menu-pop").forEach(m => m.remove());
  const pop = document.createElement("div"); pop.className = "menu-pop";
  pop.innerHTML = items.map((it, i) => it === "hr" ? "<hr>" : `<button data-i="${i}" class="${it.danger ? "danger" : ""}">${esc(it.label)}</button>`).join("");
  btn.parentElement.classList.add("menu"); btn.parentElement.appendChild(pop);
  const off = e => { if (!pop.contains(e.target) && e.target !== btn) { pop.remove(); document.removeEventListener("click", off, true); } };
  setTimeout(() => document.addEventListener("click", off, true));
  pop.onclick = e => { const b = e.target.closest("[data-i]"); if (!b) return; pop.remove(); document.removeEventListener("click", off, true); items[+b.dataset.i].fn(); };
}

/* ---------- small helpers ---------- */
export const getP = (o, p) => p.split(".").reduce((a, k) => a?.[k], o);
export const setP = (o, p, v) => { const ks = p.split("."); let t = o; ks.slice(0, -1).forEach(k => { t[k] = t[k] || {}; t = t[k]; }); t[ks.at(-1)] = v; };
export const firstName = n => String(n || "").trim().split(/\s+/)[0] || "there";
export const fmtTime = t => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
export const dayName = s => new Date(s + "T12:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
export const fmtSize = b => b > 1e9 ? (b / 1e9).toFixed(2) + " GB" : b > 1e6 ? (b / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1e3)) + " KB";
export const ago = t => { if (!t) return ""; const s = (Date.now() - t) / 1000; if (s < 60) return "just now"; if (s < 3600) return Math.round(s / 60) + " min ago"; if (s < 86400) return Math.round(s / 3600) + " hr ago"; return fmtD(new Date(t).toISOString().slice(0, 10)); };
export const mapsUrl = a => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(String(a || "").replace(/\n/g, ", "));
export function debounce(fn, ms) { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = (...a) => { clearTimeout(t); return fn(...a); }; d.cancel = () => clearTimeout(t); return d; }
export const blankClient = () => ({ name: "", company: "", email: "", phone: "", address: "" });

/* known clients, newest info wins */
export function clientIndex() {
  const m = new Map();
  const add = (c, t) => { if (!c?.name?.trim()) return; const k = c.name.trim().toLowerCase(); const cur = m.get(k); if (!cur || t > cur.t) m.set(k, { ...blankClient(), ...cur?.c, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v)), t }); };
  for (const d of state.docs) add(d.client, d.updatedAt || 0);
  for (const j of state.jobs) add(j.client, j.updatedAt || 0);
  for (const r of state.reports) add(r.client, r.updatedAt || 0);
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export const clientDatalist = () => `<datalist id="clientList">${clientIndex().map(c => `<option value="${esc(c.name)}">${esc(c.company || "")}</option>`).join("")}</datalist>`;
export const findClient = name => clientIndex().find(c => c.name.toLowerCase() === String(name || "").trim().toLowerCase());

/* ---------- routes: anything tied to a job opens inside that job ---------- */
/* go to a page — and redraw it even when we're already on that address */
export function go(hash) { if (location.hash === hash) dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = hash; }
const hasJob = id => id && state.jobs.some(j => j.id === id);
export const repRoute = (r, tab) => hasJob(r?.jobId) ? `#/jobs/${r.jobId}/report${tab ? "/" + tab : ""}` : `#/reports/${r.id}${tab ? "/" + tab : ""}`;
export const docRoute = d => hasJob(d?.jobId) ? `#/jobs/${d.jobId}/billing/${d.id}` : `#/billing/${d.id}`;

/* ---------- links / messages ---------- */
export const reportLink = t => `${fb.SITE_URL.replace(/\/$/, "")}/report/?r=${t}`;
export const photosLink = t => `${fb.SITE_URL.replace(/\/$/, "")}/report/?r=${t}&view=photos`;
export const docLink = t => `${fb.SITE_URL.replace(/\/$/, "")}/report/?d=${t}`;
export const mailto = (to, subject, body) => `mailto:${encodeURIComponent(to || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
export const smsto = (to, body) => `sms:${String(to || "").replace(/[^\d+]/g, "")}${/iPhone|iPad|Mac/.test(navigator.userAgent) ? "&" : "?"}body=${encodeURIComponent(body)}`;
export const signature = () => `${S().ownerName || "Kaden Wegner"}\n${S().biz.name}\n${S().biz.phone}${S().biz.web ? "\n" + S().biz.web : ""}`;
export async function copy(text, msg = "Link copied") { try { await navigator.clipboard.writeText(text); toast(msg); } catch (e) { prompt("Copy this:", text); } }

/* ---------- numbering ---------- */
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function nextNum(p, list, skip) {
  const y = new Date().getFullYear(), re = new RegExp("^" + reEsc(p) + "-" + y + "-(\\d+)$"); let max = 0;
  list.forEach(d => { if (d.id === skip) return; const m = re.exec(d.number || ""); if (m) max = Math.max(max, +m[1]); });
  return `${p}-${y}-${String(max + 1).padStart(3, "0")}`;
}

/* ---------- job numbers: EST / AINV / INV / RPT-YEAR-### share one number per job, starting at 501 each year ---------- */
const NUMRE = /^(EST|INV|AINV|RPT)-(\d{4})-(\d+)/;
export const docPrefix = d => d.type === "estimate" ? "EST" : d.kind === "advance" ? "AINV" : "INV";
export function nextJobNo(year = new Date().getFullYear()) {
  let max = (+S().numStart || 501) - 1;
  const see = n => { const m = NUMRE.exec(n || ""); if (m && +m[2] === year) max = Math.max(max, +m[3]); };
  state.docs.forEach(d => see(d.number)); state.reports.forEach(r => see(r.number));
  state.jobs.forEach(j => { if (j.billNo?.year === year) max = Math.max(max, +j.billNo.n); });
  return max + 1;
}
/* the job's number — given out the first time something is billed or reported on it */
/* the number already printed on this job's documents wins over anything stored on the job */
function usedNo(job) { const m = [...state.docs.filter(d => d.jobId === job.id), ...state.reports.filter(r => r.jobId === job.id)].map(x => NUMRE.exec(x.number || "")).find(Boolean); return m ? { year: +m[2], n: +m[3] } : null; }
export function jobNoOf(job) { const live = state.jobs.find(j => j.id === job?.id) || job; return job ? usedNo(job) || (live?.billNo?.n ? live.billNo : null) : null; }
export function jobNo(job) {
  const y = new Date().getFullYear(), live = state.jobs.find(j => j.id === job.id), used = usedNo(job);
  const have = used || (live?.billNo?.n ? live.billNo : null) || (job.billNo?.n ? job.billNo : null);
  if (have) { job.billNo = have; if (live && (live.billNo?.n !== have.n || live.billNo?.year !== have.year)) { live.billNo = have; fb.merge("jobs/" + job.id, { billNo: have }).catch(() => {}); } return have; }
  job.billNo = { year: y, n: nextJobNo(y) };
  if (live) { live.billNo = job.billNo; fb.merge("jobs/" + job.id, { billNo: job.billNo }).catch(() => {}); }
  return job.billNo;
}
export const jobNoLabel = j => { const b = jobNoOf(j); return b ? `${b.year}-${b.n}` : ""; };
/* give a job a different number and renumber its documents and report to match */
export async function renumberJob(job, year, n) {
  const clash = state.jobs.find(j => j.id !== job.id && (() => { const b = jobNoOf(j); return b && b.year === year && b.n === n; })());
  if (clash) throw Object.assign(new Error("taken"), { job: clash });
  const swap = num => String(num || "").replace(/^(EST|INV|AINV|RPT)-\d{4}-\d+/, (m, p) => `${p}-${year}-${n}`);
  const docs = state.docs.filter(d => d.jobId === job.id && NUMRE.test(d.number || "")), reps = state.reports.filter(r => r.jobId === job.id && NUMRE.test(r.number || ""));
  for (const d of docs) { d.number = swap(d.number); (d.advances || []).forEach(a => a.number = swap(a.number)); if (d.fromEstimate) d.fromEstimate = swap(d.fromEstimate); d.updatedAt = Date.now(); await fb.put("docs/" + d.id, d); if (d.shareToken) await publishDoc(d).catch(() => {}); }
  for (const r of reps) { r.number = swap(r.number); await fb.merge("reports/" + r.id, { number: r.number }); }
  const live = state.jobs.find(j => j.id === job.id); job.billNo = { year, n }; if (live) live.billNo = job.billNo;
  await fb.merge("jobs/" + job.id, { billNo: job.billNo });
  return docs.length + reps.length;
}
/* a number for a document: same job → same number; a second doc of the same kind gets -2, -3… */
export function numberFor(d, others = [], from) {
  const pfx = docPrefix(d); let year, n;
  const m = from && NUMRE.exec(from.number || "");
  const job = d.jobId && state.jobs.find(j => j.id === d.jobId);
  if (m) { year = +m[2]; n = +m[3]; }            // made from an estimate: always share its number
  else if (job) ({ year, n } = jobNo(job));
  else { year = new Date().getFullYear(); n = nextJobNo(year); }
  const base = `${pfx}-${year}-${n}`, taken = new Set([...state.docs, ...others].filter(x => x.id !== d.id).map(x => x.number));
  if (!taken.has(base)) return base;
  for (let k = 2; ; k++) if (!taken.has(`${base}-${k}`)) return `${base}-${k}`;
}
export const swapPrefix = (num, pfx) => NUMRE.test(num || "") ? String(num).replace(/^(EST|INV|AINV|RPT)/, pfx) : num;

/* ---------- publishing (customer pages) ---------- */
const publicSettings = () => { const s = S(); return { biz: s.biz, logo: s.logo === "default" ? "default" : s.logo, noLogo: s.noLogo, logoLine1: s.logoLine1, logoLine2: s.logoLine2, payLink: "", ownerName: s.ownerName || "" }; };
export function publicDoc(d) {
  const x = clone(d); delete x.internal; delete x._numLocked; delete x.shareToken;
  x.client = { name: d.client?.name || "", company: d.client?.company || "", address: d.client?.address || "" };
  x.project = { ref: d.project?.ref || "", title: d.project?.title || "", site: d.project?.site || "" };
  x.payments = (d.payments || []).map(p => ({ date: p.date, amount: p.amount }));
  x.payLink = SG.payLinkOf(d); x.status = statusOf(d);
  return x;
}
export async function publishDoc(d) {
  if (!d.shareToken) d.shareToken = token();
  await fb.put("shared_docs/" + d.shareToken, { v: 1, kind: "doc", doc: publicDoc(d), settings: publicSettings(), status: statusOf(d), updatedAt: Date.now() });
  return d.shareToken;
}
export async function unpublishDoc(d) { if (d.shareToken) await fb.remove("shared_docs/" + d.shareToken); delete d.shareToken; }

/* ---------- pay to unlock: until the final invoice is paid the client only gets a blurred preview ---------- */
export const lockOn = rep => rep.payLock ?? (S().payLock !== false);
export function payInfo(rep) {
  const invs = state.docs.filter(d => d.type === "invoice" && d.status !== "void" && ((rep.jobId && d.jobId === rep.jobId) || (rep.docIds || []).includes(d.id)));
  const live = invs.filter(d => statusOf(d) !== "draft"), finals = live.filter(d => d.kind !== "advance");
  const unpaid = live.filter(d => statusOf(d) !== "paid" && calc(d).balance > 0.004);
  return { finals, unpaid, finalPaid: finals.length > 0 && unpaid.length === 0, finalDraft: invs.some(d => d.kind !== "advance" && statusOf(d) === "draft") };
}
const PUBV = "v3"; // bump when the client snapshot format changes, so every shared report is re-published once
export const lockSig = rep => PUBV + (rep.files || []).filter(f => f.autoPdf || f.report).map(f => f.id + (f.autoPdf ? "m" : "r")).join(".") + ":" + lockSig0(rep);
const lockSig0 = rep => { const L = isLocked(rep); return L ? "L:" + payInfo(rep).unpaid.map(d => [d.number, calc(d).balance, SG.payLinkOf(d) || "", d.dueDate || ""].join("|")).join(",") : "open"; };
export const isLocked = rep => !!(lockOn(rep) && !rep.unlocked && !payInfo(rep).finalPaid);
function lockedSnapshot(rep, photos, pub) {
  const pi = payInfo(rep), vis = photos.filter(p => !p.hidden && p.thumbUrl).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const cats = {}; vis.forEach(p => { const k = p.category || ""; cats[k] = (cats[k] || 0) + 1; });
  const sev = {}; (rep.findings || []).forEach(f => sev[f.severity || "info"] = (sev[f.severity || "info"] || 0) + 1);
  const reps = (rep.files || []).filter(f => f.type === "application/pdf" && (f.autoPdf || f.report));
  Object.assign(pub, { locked: 1, published: !!rep.published, photosShared: !!rep.photosShared,
    lock: { invoices: pi.unpaid.map(d => { const c = calc(d); return { number: d.number, kind: d.kind || "", total: c.total, balance: c.balance, dueDate: d.dueDate || "", token: d.shareToken || "", payLink: SG.payLinkOf(d) }; }), finalSent: pi.finals.length > 0 },
    preview: { photoCount: vis.length, cats, findings: (rep.findings || []).length, sev, sections: (rep.sections || []).map(x => x.title || "").filter(Boolean).slice(0, 20),
      reports: reps.map(f => ({ name: f.name, pages: (rep.previews?.[f.id]?.pages || []).slice(0, 8), count: rep.previews?.[f.id]?.count || 0 })),
      sample: vis.filter(p => p.blurUrl).slice(0, 18).map(p => ({ b: p.blurUrl, w: p.w, h: p.h, g: p.category || "" })) },
    coverBlur: (vis.find(p => p.id === rep.coverPhotoId && p.blurUrl) || vis.find(p => p.blurUrl))?.blurUrl || "", deliveredDate: rep.deliveredDate || "" });
  return pub;
}
export function buildPublicReport(rep, photos) {
  const pub = { v: 1, kind: "report", title: rep.title, number: rep.number, client: { name: rep.client?.name || "", company: rep.client?.company || "" }, site: rep.site,
    inspectionDate: rep.inspectionDate || "", expectedDate: rep.expectedDate || "", stage: rep.stage || 0, stageNote: rep.stageNote || "", published: !!rep.published,
    stageLog: rep.stageLog || {}, settings: publicSettings(), updatedAt: Date.now() };
  pub.photosShared = !!rep.photosShared;
  if (!rep.published && !rep.photosShared) return pub;
  if (isLocked(rep)) return lockedSnapshot(rep, photos, pub); // no real photo, file or text ever leaves the admin while locked
  const refs = new Set((rep.sections || []).flatMap(SG.sectionPhotoIds));
  const vis = photos.filter(p => (!p.hidden || refs.has(p.id)) && p.thumbUrl).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const ub = ((vis[0]?.thumbUrl || "").match(/^(https?:\/\/[^?#]*?\/o\/)/) || [])[1] || "";
  const sh = u => ub && u && u.startsWith(ub) ? u.slice(ub.length) : u || "";
  const vset = new Set(vis.map(p => p.id));
  Object.assign(pub, {
    condition: rep.condition || "", summary: rep.summary || "", recommendations: rep.recommendations || "",
    details: Object.fromEntries((rep.details || []).filter(d => d.k && d.v).map(d => [d.k, d.v])),
    findings: (rep.findings || []).map(f => ({ id: f.id, title: f.title, severity: f.severity, location: f.location, detail: f.detail, recommendation: f.recommendation, photoIds: (f.photoIds || []).filter(id => vset.has(id)) })),
    ub, photos: vis.map(p => ({ id: p.id, c: p.caption || "", g: p.category || "", w: p.w, h: p.h, n: p.name || "", s: p.size || 0, t: sh(p.thumbUrl), m: sh(p.webUrl), o: sh(p.origUrl), ...(p.hidden ? { x: 1 } : {}), ...(p.disp && p.disp === p.name ? { d: 1 } : {}) })),
    ...(rep.published ? {} : { photosOnly: 1 }),
    sections: rep.published ? clone(rep.sections || []) : [], pilot: (rep.details || []).find(d => /pilot/i.test(d.k))?.v || S().pilot || "",
    files: (rep.files || []).map(f => ({ name: f.name, size: f.size, type: f.type, url: f.url, ...(f.autoPdf ? { main: 1 } : f.report ? { rp: 1 } : {}) })), links: (rep.links || []).filter(l => l.url),
    coverPhotoId: vset.has(rep.coverPhotoId) ? rep.coverPhotoId : (vis.find(p => !p.hidden) || vis[0])?.id || "",
    disclaimer: rep.disclaimer ?? S().reportDisclaimer, deliveredDate: rep.deliveredDate || "",
    docs: (rep.docIds || []).map(id => state.docs.find(d => d.id === id)).filter(d => d && d.shareToken).map(d => { const c = calc(d); return { token: d.shareToken, type: d.type, kind: d.kind || "", number: d.number, total: c.total, balance: c.balance, status: statusOf(d) }; }),
  });
  if (!rep.published) { for (const k of ["condition", "summary", "recommendations", "findings", "links", "docs"]) pub[k] = Array.isArray(pub[k]) ? [] : ""; pub.files = pub.files.filter(f => f.main || f.rp); } // report PDFs still go out with the photos
  return pub;
}
export async function publishReport(rep, photos) {
  if (!rep.token) rep.token = token();
  const locked = isLocked(rep);
  if (locked && (rep.published || rep.photosShared)) for (const d of payInfo(rep).unpaid) { if (!d.shareToken) { await publishDoc(d); await fb.put("docs/" + d.id, d); } else await publishDoc(d); }
  if (rep.published && !locked) for (const id of rep.docIds || []) { const d = state.docs.find(x => x.id === id); if (d) { const had = d.shareToken; await publishDoc(d); if (!had) await fb.put("docs/" + d.id, d); } }
  const pub = buildPublicReport(rep, photos);
  const size = new Blob([JSON.stringify(pub)]).size;
  if (size > 1000000) throw Object.assign(new Error("too big"), { code: "too-big", size });
  await fb.put("public_reports/" + rep.token, pub);
  rep.lockState = locked ? "locked" : "open"; rep.lockSig = lockSig(rep);
  return size;
}
export const unpublishReport = rep => rep.token ? fb.remove("public_reports/" + rep.token) : Promise.resolve();

/* ---------- My Order page: one link per job with status, report and billing ---------- */
export const orderLink = t => `${fb.SITE_URL.replace(/\/$/, "")}/report/?o=${t}`;
export function orderSnapshot(job) {
  const rep = state.reports.find(r => r.jobId === job.id), sc = SG.scopeOf(rep?.scope) || SG.scopeForService(job.service);
  const docs = state.docs.filter(d => d.jobId === job.id && !["draft", "void"].includes(statusOf(d))).sort((a, b) => (a.issueDate || "").localeCompare(b.issueDate || ""));
  const invs = docs.filter(d => d.type === "invoice");
  const locked = !!rep && isLocked(rep), rs = rep?.stage || 0, flown = job.status === "completed" || rs >= 1, delivered = rs >= 5 && !!rep?.published && !locked;
  const paid = invs.length > 0 && invs.every(d => statusOf(d) === "paid");
  const pdf = rep?.published && !locked ? (rep.files || []).find(f => f.autoPdf) || (rep.files || []).find(f => f.type === "application/pdf") : null;
  return { v: 1, kind: "order", number: jobNoLabel(job), title: job.title || "", service: sc?.title || job.service || "", scope: sc ? { title: sc.title, summary: sc.summary, deliverables: sc.deliverables } : null,
    site: job.site || "", client: { name: job.client?.name || "", company: job.client?.company || "" }, date: job.date || "", time: job.time || "", dueDate: job.dueDate || "", cancelled: job.status === "cancelled",
    steps: [!!job.date, flown, invs.some(d => d.kind !== "advance"), paid, delivered], stepOrder: 2, locked,
    report: rep ? { stage: rs, stageNote: rep.stageNote || "", expectedDate: rep.expectedDate || job.dueDate || "", photoCount: rep.photoCount || 0, reports: rep.shared && (rep.published || rep.photosShared) && !locked ? (rep.files || []).filter(f => f.type === "application/pdf" && (f.autoPdf || f.report) && f.url).map(f => ({ name: f.name, url: f.url, size: f.size || 0, main: f.autoPdf ? 1 : 0 })) : [], published: !!rep.published, photosShared: !!rep.photosShared, shared: !!rep.shared, token: rep.shared ? rep.token : "", pdfUrl: pdf?.url || "", photosOnly: sc ? !sc.report : false } : null,
    docs: docs.map(d => { const c = calc(d); return { token: d.shareToken || "", type: d.type, kind: d.kind || "", number: d.number, issueDate: d.issueDate, dueDate: d.dueDate, total: c.total, balance: c.balance, status: statusOf(d), payLink: d.type === "invoice" ? SG.payLinkOf(d) : "" }; }),
    settings: publicSettings(), updatedAt: Date.now() };
}
export async function publishOrder(job) {
  if (!job.orderToken) return;
  for (const d of state.docs.filter(d => d.jobId === job.id && !["draft", "void"].includes(statusOf(d)) && !d.shareToken)) { await publishDoc(d); await fb.put("docs/" + d.id, d); }
  await fb.put("public_orders/" + job.orderToken, orderSnapshot(job));
}
/* keep every My Order page in step with the job, its report and its billing */
const orderSig = {};
export const syncOrders = debounce(async () => {
  for (const j of state.jobs.filter(j => j.orderToken)) {
    const snap = orderSnapshot(j); delete snap.updatedAt; const sig = JSON.stringify(snap);
    if (orderSig[j.id] === sig) continue;
    try { await publishOrder(j); orderSig[j.id] = sig; } catch (e) { console.warn("order sync", e); }
  }
}, 2500);
const lockBusy = new Set();
export const syncLocks = debounce(async () => {
  for (const r of state.reports.filter(r => r.shared && r.token && (r.published || r.photosShared))) {
    const want = isLocked(r) ? "locked" : "open", sig = lockSig(r); if (r.lockSig === sig || lockBusy.has(r.id)) continue;
    if (window._openRep?.id === r.id) continue; // the open report editor republishes on its own
    lockBusy.add(r.id);
    try { const ps = await new Promise((res, rej) => { let un = null, done = false; un = fb.watch(`reports/${r.id}/photos`, (list, cache) => { if (done || (cache && !list.length)) return; done = true; setTimeout(() => un && un()); res(list); }, rej); });
      const prev = r.lockState; await publishReport(r, ps); await fb.merge("reports/" + r.id, { lockState: r.lockState, lockSig: r.lockSig }); if (want === "open" && prev === "locked") toast(`Paid — “${r.title || "report"}” is now unlocked for the client`); }
    catch (e) { console.warn("lock sync", e); } finally { lockBusy.delete(r.id); }
  }
}, 3000);
export const markOrderSynced = j => { const s = orderSnapshot(j); delete s.updatedAt; orderSig[j.id] = JSON.stringify(s); };

/* ---------- ICS calendar file ---------- */
export function icsFor(job) {
  const dt = (job.date || today()).replace(/-/g, ""), [h, m] = (job.time || "09:00").split(":").map(Number);
  const start = new Date(+dt.slice(0, 4), +dt.slice(4, 6) - 1, +dt.slice(6, 8), h, m), end = new Date(start.getTime() + (+job.duration || 1) * 3600e3);
  const f = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const e = s => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, m => "\\" + m);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SkyGuard//Admin//EN", "BEGIN:VEVENT", `UID:${job.id}@skyguard-services.com`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(start)}`, `DTEND:${f(end)}`,
    `SUMMARY:${e(job.title || "Drone inspection")}`, `LOCATION:${e(job.site)}`, `DESCRIPTION:${e([job.client?.name, job.client?.phone, job.service, job.notes].filter(Boolean).join("\n"))}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}
