// SkyGuard admin — inspection reports: progress, photos, findings, files and client sharing.
import { tagPhotos, AI_VERSION, spotPhotos, onTopView } from "./ai.js";
import { readMeta, pixelFeatures, plan as sortPlan, FRONT_OPTS, catKind, makeMatcher } from "./autosort.js";
import { fb, SG, state, S, $, $$, upsert, go, photosLink, repRoute, jobNo, nextJobNo, esc, today, fmtD, fmtLong, clone, uid, token, calc, statusOf, LBL, money, ico, toast, modal, confirmBox, menu, debounce, blankClient, clientDatalist, findClient, mailto, smsto, firstName, signature, reportLink, copy, nextNum, fmtSize, ago, publishReport, unpublishReport, buildPublicReport, isLocked, lockOn, payInfo, lockSig } from "./core.js";

const STAGES = SG.STAGES;
export const CATS = ["Overview", "Front elevation", "Rear elevation", "Left elevation", "Right elevation", "Roof slopes", "Ridges & hips", "Valleys", "Flashing & penetrations", "Chimney", "Vents & pipe boots", "Gutters & downspouts", "Skylights", "Damage close-ups", "Siding & exterior", "Other"];
const TEMPLATES = [
  { t: "Hail impacts on shingles", s: "moderate", d: "Circular bruising and displaced granules consistent with hail impact were observed. Impacts are randomly distributed across the slope, and several expose the underlying mat.", r: "Have a licensed roofing contractor or your insurance adjuster assess the affected slopes for repair or replacement. If you plan to file a claim, share this report with your carrier." },
  { t: "Wind-lifted or creased shingles", s: "moderate", d: "Shingles show creasing and lifted tabs consistent with wind uplift. Broken seal strips leave these shingles vulnerable to further wind loss and water entry.", r: "Re-seal or replace the affected shingles before the next storm season." },
  { t: "Missing shingles", s: "severe", d: "One or more shingles are missing, exposing the underlayment or decking to weather.", r: "Replace the missing shingles promptly to prevent water intrusion and decking damage." },
  { t: "Damaged or loose flashing", s: "moderate", d: "Flashing is lifted, bent, or separated from the adjacent surface. Gaps at flashing are a common source of leaks.", r: "Have the flashing re-secured and sealed by a roofing contractor." },
  { t: "Granule loss and surface wear", s: "minor", d: "Shingles show general granule loss and surface wear consistent with age and weathering rather than a single storm event.", r: "Monitor the roof and plan for replacement as it approaches the end of its service life." },
  { t: "Damaged vent or pipe boot", s: "moderate", d: "A roof vent or pipe boot shows cracking, impact damage, or a deteriorated seal around the penetration.", r: "Replace the boot or vent cover and re-seal the penetration." },
  { t: "Gutter damage or debris", s: "minor", d: "Gutters show dents, sagging, separation, or debris build-up that restricts drainage.", r: "Clean the gutters and repair or re-secure damaged sections so water drains away from the roof edge and foundation." },
  { t: "Tree contact or overhanging limbs", s: "minor", d: "Branches are in contact with or overhang the roof surface, which can abrade shingles and drop debris into valleys and gutters.", r: "Trim branches back from the roof line." },
  { t: "Ponding water", s: "moderate", d: "Standing water or staining from repeated ponding was observed on the low-slope surface.", r: "Have drainage and slope evaluated; ponding accelerates membrane wear and can lead to leaks." },
  { t: "No visible damage", s: "info", d: "No storm damage or significant defects were visible in the aerial imagery of this area.", r: "" },
];
const titleCase = s => String(s || "").replace(/\b\w/g, c => c.toUpperCase());

/* ---------- list ---------- */
let flt = "progress", q = "";
export function renderReports(el) {
  const list = state.reports.filter(r => flt === "all" || (flt === "progress" ? (r.stage || 0) < 5 : (r.stage || 0) >= 5))
    .filter(r => !q || [r.title, r.number, r.site, r.client?.name].join(" ").toLowerCase().includes(q))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const n = k => state.reports.filter(r => k === "all" || (k === "progress" ? (r.stage || 0) < 5 : (r.stage || 0) >= 5)).length;
  el.innerHTML = `<div class="topline"><h1>Reports</h1><button class="btn pri" id="newRep">${ico("plus")} New report</button></div>
   <div class="row" style="margin-bottom:14px"><div class="chips">${[["progress", "In progress"], ["done", "Delivered"], ["all", "All"]].map(([k, t]) => `<button class="chip ${flt === k ? "on" : ""}" data-f="${k}">${t}<span class="n">${n(k)}</span></button>`).join("")}</div><span class="spacer"></span><input class="search" id="rq" placeholder="Search reports…" value="${esc(q)}" aria-label="Search reports"></div>
   ${list.length ? `<div class="rcards">${list.map(r => `<a class="rcard" href="${repRoute(r)}" style="text-decoration:none;color:inherit"><div class="cov" style="${r.coverThumb ? `background-image:url('${esc(r.coverThumb)}')` : ""}">${r.coverThumb ? "" : ico("img") + " No photos yet"}</div>
    <div class="body"><b>${esc(r.title || "Untitled report")}</b><small>${esc([r.client?.name, (r.site || "").split("\n")[0]].filter(Boolean).join(" · ") || "No client yet")}</small>
    <div class="bar ${(r.stage || 0) >= 5 ? "ok" : ""}"><i style="width:${Math.round(((r.stage || 0) + 1) / 6 * 100)}%"></i></div>
    <div class="row"><small>${esc(STAGES[r.stage || 0].t)}</small><span class="spacer"></span>${r.photoCount ? `<small>${r.photoCount} photos</small>` : ""}<span class="pill ${r.shared ? "live" : ""}">${r.shared ? (r.published ? "Shared" : "Progress shared") : "Private"}</span></div></div></a>`).join("")}</div>`
    : `<div class="card"><div class="empty"><b>${state.reports.length ? "Nothing here" : "No reports yet"}</b>${state.reports.length ? "Try another filter." : "Start a report from a scheduled inspection, or tap “New report”."}</div></div>`}`;
  el.onclick = e => { const f = e.target.closest("[data-f]"); if (f) { flt = f.dataset.f; renderReports(el); } if (e.target.closest("#newRep")) pickJob(); };
  $("#rq").oninput = e => { q = e.target.value.toLowerCase(); const pos = e.target.selectionStart; renderReports(el); const i = $("#rq"); i.focus(); i.setSelectionRange(pos, pos); };
}
function pickJob() {
  const jobs = state.jobs.filter(j => !state.reports.some(r => r.jobId === j.id) && j.status !== "cancelled").sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 12);
  if (!jobs.length) return newReportFor(null);
  modal({ title: "New report", body: `<p style="margin:0 0 10px">Which job is this report for?</p><div class="linked">${jobs.map(j => `<button class="lk" data-j="${esc(j.id)}">${ico("cal")}<span class="grow"><b>${esc(j.title)}</b><br><small class="sub">${esc([fmtD(j.date), j.client?.name].filter(Boolean).join(" · "))}</small></span></button>`).join("")}</div>`,
    foot: `<button class="btn" id="blank">Start without a job</button>`,
    onMount: (ov, close) => { ov.onclick = e => { const b = e.target.closest("[data-j]"); if (b) { close(); newReportFor(state.jobs.find(j => j.id === b.dataset.j)); } if (e.target.closest("#blank")) { close(); newReportFor(null); } if (e.target === ov || e.target.closest("[data-close]")) close(); }; } });
}
export const scopeSections = key => key === "comprehensive" ? [SG.newSection("top"), SG.newSection("side"), { ...SG.newSection("annotated"), title: "Roof Area 1" }, SG.newSection("recs")]
  : key === "basic" ? [SG.newSection("top"), { ...SG.newSection("photos"), title: "Damaged Components & Areas", layout: "4" }] : [];
function pickScope(job) {
  return new Promise(res => { let done = false;
    const m = modal({ title: "What kind of report?", body: `<div class="linked">${SG.SCOPES.map(sc => `<button class="lk" data-sc="${sc.key}"><span class="grow"><b>${esc(sc.title)}</b><br><small class="sub">${esc(sc.short)}</small></span></button>`).join("")}</div><p class="mini">This sets up the report pages, wording and limitations for that service. You can change it later on the Overview tab.</p>`,
      onMount: (ov, close) => ov.addEventListener("click", e => { const b = e.target.closest("[data-sc]"); if (b) { done = true; close(); res(SG.scopeOf(b.dataset.sc)); } }) });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) res(null); } }); obs.observe(document.body, { childList: true }); });
}
const creating = new Set();
/* photos can be uploaded before any report work: this makes the report record behind the scenes, no questions asked */
export async function ensureReportFor(job) {
  const existing = state.reports.find(r => r.jobId === job.id); if (existing) return existing;
  const key = job.id; if (creating.has(key)) return null; creating.add(key);
  try { return await createReport(job, SG.scopeForService(job.service) || null); } finally { creating.delete(key); }
}
export async function newReportFor(job) {
  const existing = job && state.reports.find(r => r.jobId === job.id); if (existing) { go(repRoute(existing)); return; }
  const key = job?.id || "_none"; if (creating.has(key)) return; creating.add(key);
  try { const r = await createReport(job); if (r) go(repRoute(r)); } finally { creating.delete(key); }
}
async function createReport(job, quietScope) {
  const sc = quietScope !== undefined ? quietScope : SG.scopeForService(job?.service) || await pickScope(job); if (quietScope === undefined && !sc) return null;
  const t = today(), y = new Date().getFullYear(), no = job ? jobNo(job) : { year: y, n: nextJobNo(y) };
  const r = { id: uid(), token: token(), jobId: job?.id || "", scope: sc?.key || "", number: `RPT-${no.year}-${no.n}`, title: sc?.title || "Roof Inspection Report",
    client: job ? clone(job.client) : blankClient(), site: job?.site || "", inspectionDate: job?.date || t, expectedDate: job?.dueDate || SG.addDays(job?.date || t, 2),
    stage: job?.status === "completed" ? 1 : 0, stageNote: "", stageLog: { 0: t, ...(job?.status === "completed" ? { 1: t } : {}) }, shared: false, published: false,
    condition: "", summary: "", recommendations: "", details: [{ k: "Roof type", v: "" }, { k: "Approximate roof age", v: "" }, { k: "Stories", v: "" }, { k: "Weather at time of flight", v: "" }, { k: "Remote pilot", v: S().pilot || "" }, { k: "Aircraft", v: S().aircraft || "" }],
    sections: sc ? scopeSections(sc.key) : undefined, disclaimer: SG.scopeDisclaimer(sc), findings: [], files: [], links: [], docIds: job ? state.docs.filter(d => d.jobId === job.id).map(d => d.id) : [], coverPhotoId: "", photoCount: 0, coverThumb: "", createdAt: Date.now(), updatedAt: Date.now() };
  try { await fb.put("reports/" + r.id, r); upsert("reports", r); return r; } catch (e) { toast("Couldn’t create the report — check your connection"); return null; }
}

/* ---------- upload queue (kept while you move between tabs) ---------- */
const queues = {}; // rid -> [{id,name,size,p,state,err}]
function toJpeg(bm, max, qual) {
  const sc = Math.min(1, max / Math.max(bm.width, bm.height)), cv = document.createElement("canvas");
  cv.width = Math.round(bm.width * sc); cv.height = Math.round(bm.height * sc);
  const cx = cv.getContext("2d"); cx.imageSmoothingQuality = "high"; cx.drawImage(bm, 0, 0, cv.width, cv.height);
  return new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error("encode")), "image/jpeg", qual));
}
function enqueue(rid, files, startOrder, category, onDone) {
  const qq = queues[rid] = (queues[rid] || []).filter(x => !["done", "cancelled"].includes(x.state));
  const sorted = [...files].filter(f => f.size).sort((a, b) => ((f => f._sgCat || "")(a) + "/" + a.name).localeCompare((b._sgCat || "") + "/" + b.name, undefined, { numeric: true }));
  sorted.forEach((f, i) => qq.push({ id: uid() + i, file: f, name: f.name, size: f.size, p: 0, state: "waiting", order: startOrder + i, category: f._sgCat ?? category, ctls: [] }));
  qq.onDone = onDone || qq.onDone;
  runQueue(rid);
}
function runQueue(rid) {
  const qq = queues[rid]; if (!qq) return;
  const run = async () => {
    qq.workers = (qq.workers || 0) + 1;
    try {
      for (;;) {
        const it = qq.find(x => x.state === "waiting"); if (!it) break;
        it.state = "working"; it.p = 0; it.err = ""; drawQueue(rid);
        try { await uploadOne(rid, it); it.state = "done"; it.p = 1; it.file = null; }
        catch (e) { if (it.cancelled) { it.state = "cancelled"; cleanupParts(it); } else { console.error(e); it.state = "error"; it.err = e.message === "read" ? "Can’t open this file type — export it as JPEG or PNG" : "Upload failed"; } }
        drawQueue(rid);
      }
    } finally { qq.workers--; }
    if (!qq.workers && !qq.some(x => x.state === "waiting" || x.state === "working")) { const ok = qq.filter(x => x.state === "done").length; if (ok && qq.onDone) qq.onDone(ok); }
  };
  for (let i = qq.workers || 0; i < 3; i++) run();
  drawQueue(rid);
}
function cleanupParts(it) { (it.paths || []).forEach(p => fb.removeFile(p).catch(() => {})); }
function cancelItems(rid, items) {
  for (const it of items) { if (!["waiting", "working", "error"].includes(it.state)) continue; it.cancelled = true; if (it.state === "working") it.ctls.forEach(c => c.cancel && c.cancel()); else { it.state = "cancelled"; cleanupParts(it); } }
  drawQueue(rid);
}
async function uploadOne(rid, it) {
  const f = it.file, pid = it.id.replace(/[^a-z0-9]/gi, ""), ext = ((f.name.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || "jpg").toLowerCase();
  let bm; try { bm = await createImageBitmap(f); } catch (e) { throw new Error("read"); }
  if (it.cancelled) throw new Error("cancelled");
  const w = bm.width, h = bm.height; const web = await toJpeg(bm, 2400, .86), th = await toJpeg(bm, 520, .8); bm.close && bm.close();
  if (it.cancelled) throw new Error("cancelled");
  let sortGeo = null, sortPix = null; try { sortGeo = await readMeta(f, f.name); } catch (e) {} try { sortPix = await pixelFeatures(th); } catch (e) {}
  const sizes = [f.size, web.size, th.size], tot = sizes.reduce((a, b) => a + b, 0), done = [0, 0, 0];
  const pr = i => v => { done[i] = v * sizes[i]; it.p = done.reduce((a, b) => a + b, 0) / tot; drawQueue(rid, true); };
  const base = `reports/${rid}/`, paths = it.paths = [`${base}orig/${pid}.${ext}`, `${base}web/${pid}.jpg`, `${base}thumb/${pid}.jpg`];
  it.ctls = [{}, {}, {}];
  const [origUrl, webUrl, thumbUrl] = await Promise.all([fb.upload(paths[0], f, f.type || "image/jpeg", pr(0), it.ctls[0], { contentDisposition: fb.attachment(f.name) }), fb.upload(paths[1], web, "image/jpeg", pr(1), it.ctls[1]), fb.upload(paths[2], th, "image/jpeg", pr(2), it.ctls[2])]);
  if (it.cancelled) throw new Error("cancelled");
  await fb.put(`reports/${rid}/photos/${pid}`, { id: pid, name: f.name, size: f.size, type: f.type, w, h, origUrl, webUrl, thumbUrl, paths, disp: f.name, caption: "", category: it.category || "", featured: false, hidden: false, order: it.order, takenAt: f.lastModified || 0, createdAt: Date.now(), ...(sortGeo ? { sortGeo } : {}), ...(sortPix ? { sortPix } : {}) });
}
function drawQueue(rid, light) {
  const box = document.getElementById("queue"); if (!box || box.dataset.rid !== rid) return;
  const qq = queues[rid] || [], live = qq.filter(x => ["waiting", "working", "error"].includes(x.state));
  const doneN = qq.filter(x => x.state === "done").length, errN = qq.filter(x => x.state === "error").length, canN = qq.filter(x => x.state === "cancelled").length;
  const total = qq.length - canN;
  if (light && box.children.length) { qq.forEach(x => { const b = box.querySelector(`[data-q="${x.id}"] i`); if (b) b.style.width = Math.round(x.p * 100) + "%"; const t = box.querySelector(`[data-q="${x.id}"] small`); if (t && x.state === "working") t.textContent = Math.round(x.p * 100) + "%"; }); return; }
  const busy = qq.some(x => x.state === "waiting" || x.state === "working");
  box.innerHTML = live.length ? `<div class="row" style="margin-bottom:6px"><b>${busy ? `Uploading ${doneN} of ${total}` : `${doneN} uploaded`}${canN ? ` · ${canN} cancelled` : ""}</b><span class="spacer"></span>${errN ? `<button class="btn sm" data-qa="retry">Retry ${errN} failed</button>` : ""}${busy ? `<button class="btn sm danger" data-qa="cancelall">Cancel all</button>` : `<button class="btn sm ghost" data-qa="clear">Clear list</button>`}</div>
   ${live.slice(0, 60).map(x => `<div class="qrow" data-q="${x.id}"><span class="name">${esc(x.category ? x.category + " / " : "")}${esc(x.name)}${x.err ? ` — <span style="color:var(--bad)">${esc(x.err)}</span>` : ""}</span><div class="bar"><i style="width:${Math.round(x.p * 100)}%"></i></div><small>${x.state === "waiting" ? "waiting" : x.state === "error" ? "failed" : Math.round(x.p * 100) + "%"}</small><button class="icon-btn" data-qx="${x.id}" title="Cancel this photo" style="width:26px;height:26px">✕</button></div>`).join("")}${live.length > 60 ? `<p class="mini">…and ${live.length - 60} more</p>` : ""}` : "";
  box.onclick = e => {
    e.stopPropagation();
    const a = e.target.closest("[data-qa]")?.dataset.qa, x = e.target.closest("[data-qx]")?.dataset.qx;
    if (x) return cancelItems(rid, qq.filter(i => i.id === x));
    if (a === "cancelall") { cancelItems(rid, qq.slice()); toast("Upload cancelled — photos already finished were kept"); }
    if (a === "retry") { qq.filter(i => i.state === "error").forEach(i => { i.state = "waiting"; i.err = ""; i.p = 0; }); runQueue(rid); }
    if (a === "clear") { queues[rid] = qq.filter(i => ["waiting", "working"].includes(i.state)); drawQueue(rid); }
  };
}

/* ---------- report editor ---------- */
let ctx = null; // {id, R, photos, unsub, tab, sel:Set, cat}
export function renderReport(el, id, tab, opts = {}) {
  const base = state.reports.find(r => r.id === id);
  if (!base) { el.innerHTML = state.ready.reports ? `<div class="card"><div class="empty"><b>Report not found</b><a href="#/reports">Back to reports</a></div></div>` : `<div class="empty" data-wait>Loading…</div>`; return; }
  openCtx(id, base, tab, opts);
  if (tab) ctx.tab = tab;
  const R = ctx.R;
  el.innerHTML = REPORT_SHELL(R);
  afterShell(el, id);
}
function openCtx(id, base, tab, opts) {
  if (!ctx || ctx.id !== id) {
    ctx?.unsub?.();
    ctx = { id, R: clone(base), photos: [], tab: tab || "overview", sel: new Set(), filt: new Set(), closed: new Set(), loaded: false, base: opts.base || `#/reports/${id}`, home: opts.home || "#/reports", embedded: !!opts.embedded };
    ctx.unsub = fb.watch(`reports/${id}/photos`, list => { if (!ctx || ctx.id !== id) return; ctx.photos = list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); const first = !ctx.loaded; ctx.loaded = true; syncMeta(); syncDisp(ctx.photos); if (first && ctx.R.shared && ctx.R.lockSig !== lockSig(ctx.R)) publishSoon(); if (ctx.photosOnly) drawPhotoShare(); if (!document.querySelector(".lightbox,.ov") && (ctx.tab === "photos" || ((ctx.tab === "findings" || ctx.tab === "pages") && !document.activeElement?.closest("#tab")))) drawTab(); else drawHeadBits(); }, () => toast("Couldn’t load photos"));
    window._openRep = { id }; window._leave = () => { saveRep.flush(); publishSoon.flush(); ctx?.unsub?.(); ctx = null; window._openRep = null; };
  }
}
const REPORT_SHELL = R => `<div class="topline">${ctx.embedded ? "" : `<a class="btn ghost" href="#/reports">${ico("back")} Reports</a>`}<span class="spacer"></span><span class="sub" id="rState">Saved</span>
    <button class="btn" id="rPdf">${ico("dl")} PDF</button><button class="btn" id="rView" ${R.shared ? "" : "hidden"}>${ico("eye")} Client view</button><span id="rLock"></span><button class="btn pri" id="rShare">${ico("link")} Share</button><button class="icon-btn" id="rMore" aria-label="More">${ico("more")}</button></div>
   <div class="card card-b">
    <input class="in" id="rTitle" value="${esc(R.title)}" aria-label="Report title" style="font-size:22px;font-weight:700;border-color:transparent;background:none;padding-left:0">
    <div class="sub" id="rSub"></div>
    <div class="stepper" style="margin-top:14px" id="stepper"></div>
    <div class="grid3" style="margin-top:14px"><label class="f">Due date <small>(shown to the client)</small><input type="date" data-r="expectedDate" value="${esc(R.expectedDate || "")}"></label><label class="f" style="grid-column:span 2">Message to client on the progress page <small>(optional)</small><input data-r="stageNote" value="${esc(R.stageNote || "")}" placeholder="e.g. Flight went great — expect your report by Friday."></label></div>
   </div>
   <div class="tabs" id="rTabs"></div><div id="tab"></div>`;
function afterShell(el, id) {
  const R = ctx.R;
  drawHeadBits(); drawTab();
  el.oninput = e => { const t = e.target; if (t.id === "rTitle") { R.title = t.value; change(); } if (t.dataset.r && t.closest("#tab") === null) { R[t.dataset.r] = t.value; change(); if (t.dataset.r === "expectedDate" && R.jobId) { const j = state.jobs.find(x => x.id === R.jobId); if (j) { j.dueDate = t.value; fb.merge("jobs/" + j.id, { dueDate: t.value }).catch(() => {}); } } } };
  el.onclick = e => {
    const s = e.target.closest("[data-stage]"); if (s) return setStage(+s.dataset.stage);
    const tb = e.target.closest("[data-tab]"); if (tb) { ctx.tab = tb.dataset.tab; history.replaceState(null, "", `${ctx.base}/${ctx.tab}`); drawHeadBits(); drawTab(); return; }
    if (e.target.closest("#rLockBtn")) { toggleRepLock(); drawJobHeadSafe(); return; }
    if (e.target.closest("#rShare")) { ctx.tab = "share"; history.replaceState(null, "", `${ctx.base}/share`); drawHeadBits(); drawTab(); return; }
    if (e.target.closest("#rView")) return window.open(reportLink(R.token), "_blank", "noopener");
    if (e.target.closest("#rPdf")) return pdfModal();
    const mb = e.target.closest("#rMore"); if (mb) menu(mb, [{ label: "Duplicate details into a new report", fn: duplicateRep }, R.jobId && !ctx.embedded && state.jobs.some(j => j.id === R.jobId) ? { label: "Open the job", fn: () => { location.hash = "#/jobs/" + R.jobId; } } : null, "hr", { label: "Delete the report (keep the photos)…", danger: true, fn: clearRep }, { label: "Delete the report and all photos…", danger: true, fn: deleteRep }].filter(Boolean));
  };
}
/* ---------- photos on their own (job → Photos tab): upload, sort and share without the report builder ---------- */
let queuedFiles = null;
export function queuePhotos(files) { queuedFiles = files; }
export function renderPhotosOnly(el, id, opts = {}) {
  const base = state.reports.find(r => r.id === id); if (!base) { el.innerHTML = `<div class="empty" ${state.ready.reports ? "" : "data-wait"}>Loading…</div>`; return; }
  openCtx(id, base, "photos", opts); ctx.tab = "photos"; ctx.photosOnly = true;
  el.innerHTML = `<div class="card card-b" id="phShare" style="margin-bottom:14px"></div><div id="tab"></div>`;
  drawPhotoShare(); drawTab();
  if (queuedFiles) { const f = queuedFiles; queuedFiles = null; setTimeout(() => startUpload(f), 50); }
}
function drawPhotoShare() {
  const box = $("#phShare"); if (!box || !ctx) return; const R = ctx.R, n = ctx.photos.filter(p => !p.hidden).length, on = R.published || R.photosShared;
  box.innerHTML = `<div class="row"><div style="margin-right:auto"><h3>Client photo access</h3><div class="sub">${on ? `Your client can see and download all ${n} photo${n === 1 ? "" : "s"}${R.published ? " (the full report is shared too)" : ""}.` : "Share the photos now. You can finish the report later."}</div></div>
    ${on ? `<button class="btn sm" id="phCopy">${ico("link")} Copy photo link</button><a class="btn sm" href="${esc(photosLink(R.token))}" target="_blank" rel="noopener">${ico("eye")} Open</a>${!R.published ? `<button class="btn sm danger" id="phOff">Stop sharing</button>` : ""}` : `<button class="btn pri" id="phOn" ${n ? "" : "disabled"}>${ico("link")} Share photos with client</button>`}</div>`;
  box.onclick = async e => {
    if (e.target.closest("#phCopy")) return copy(photosLink(R.token), "Photo link copied");
    if (e.target.closest("#phOn")) { R.photosShared = true; R.shared = true; try { await publishReport(R, ctx.photos); R.publishedAt = Date.now(); change(false); drawPhotoShare(); toast("Photos shared — copy the link to send it"); } catch (er) { R.photosShared = false; toast("Couldn’t share — check your connection"); } }
    if (e.target.closest("#phOff")) { R.photosShared = false; try { await publishReport(R, ctx.photos); change(false); drawPhotoShare(); toast("Photo link turned off"); } catch (er) { toast("Couldn’t update — check your connection"); } }
  };
}
function syncMeta() { // keep list-card info current
  const R = ctx.R, vis = ctx.photos.filter(p => !p.hidden), cov = ctx.photos.find(p => p.id === R.coverPhotoId) || vis.find(p => p.featured) || vis[0] || ctx.photos[0];
  const pc = ctx.photos.length, ct = cov?.thumbUrl || "";
  if (R.photoCount !== pc || R.coverThumb !== ct) { R.photoCount = pc; R.coverThumb = ct; change(); }
}
function toggleRepLock() { if (!ctx) return; const unlock = isLocked(ctx.R); ctx.R.unlocked = unlock; if (!lockOn(ctx.R)) ctx.R.payLock = true; change(); publishSoon();
  toast(unlock ? "Unlocked — anyone with the link sees the full report and photos" : "Locked — the client only sees the pay screen until it’s paid"); drawHeadBits(); if (ctx.tab === "share") drawTab(); }
window._toggleRepLock = toggleRepLock;
const drawJobHeadSafe = () => { try { window._drawJobHead && window._drawJobHead(); } catch (e) {} };
function drawHeadBits() {
  if (!ctx) return; const R = ctx.R;
  const lb = $("#rLock"); if (lb) { const paid = payInfo(R).finalPaid, lk = isLocked(R); lb.innerHTML = paid ? "" : `<button class="btn lockbtn ${lk ? "is-locked" : "is-open"}" id="rLockBtn" title="${lk ? "Client sees only the pay screen. Click to unlock for testing or a second opinion." : "Anyone with the link can see everything. Click to lock until paid."}">${lk ? "Locked until paid · Unlock" : "Unlocked · Lock"}</button>`; }
  const sub = $("#rSub"); if (sub) sub.textContent = [R.number, R.client?.name, (R.site || "").split("\n")[0], R.inspectionDate && "Inspected " + fmtD(R.inspectionDate)].filter(Boolean).join(" · ");
  const st = $("#stepper"); if (st) st.innerHTML = STAGES.map((s, i) => `<button class="step ${i < (R.stage || 0) ? "done" : ""} ${i === (R.stage || 0) ? "cur" : ""}" data-stage="${i}" title="${esc(s.c)}">${esc(s.t)}${R.stageLog?.[i] && i <= R.stage ? `<small style="font-weight:500">${fmtD(R.stageLog[i])}</small>` : ""}</button>`).join("");
  const tabs = $("#rTabs"); const n = ctx.photos.length, hid = ctx.photos.filter(p => p.hidden).length;
  if (tabs) tabs.innerHTML = [["overview", "Overview"], ["photos", "Photos", n], ["pages", "Report pages", (R.buildings || []).length > 1 ? R.buildings.length + " bldgs" : (R.sections || []).length], ["findings", "Findings", (R.findings || []).length], ["files", "Files & links", (R.files || []).length + (R.links || []).length], ["share", "Share" + (R.shared ? " · on" : "")]]
    .map(([k, t, c]) => `<button data-tab="${k}" class="${ctx.tab === k ? "on" : ""}">${t}${c ? `<span class="n">${c}</span>` : ""}</button>`).join("");
  const v = $("#rView"); if (v) v.hidden = !R.shared;
}
const setState = t => { const s = $("#rState"); if (s) s.textContent = t; };
let unsaved = false;
const saveRep = debounce(async () => {
  if (!ctx) return; const R = ctx.R; R.updatedAt = Date.now();
  try { setState("Saving…"); await fb.put("reports/" + R.id, R); const i = state.reports.findIndex(x => x.id === R.id); if (i >= 0) state.reports[i] = clone(R); if (ctx?.R === R) { unsaved = false; setState("Saved"); } }
  catch (e) { console.error("Report save failed", e); setState("Not saved — " + (e?.code === "unavailable" || !navigator.onLine ? "check connection" : "couldn’t save this change")); if (!window._saveWarned) { window._saveWarned = 1; toast("A report change didn’t save — please don’t refresh yet and send Claude a screenshot"); } }
}, 700);
/* refreshing or closing right after a change: save straight away and warn if it hasn't finished */
window.addEventListener("beforeunload", e => { if (!ctx || !unsaved) return; saveRep.flush(); e.preventDefault(); e.returnValue = ""; });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && ctx && unsaved) saveRep.flush(); });
const publishSoon = debounce(async () => {
  if (!ctx || !ctx.R.shared) return;
  try { if (isLocked(ctx.R) && (ctx.R.published || ctx.R.photosShared)) await preparePreview(true); if (!ctx) return; await publishReport(ctx.R, ctx.photos); ctx.R.publishedAt = Date.now(); saveRep(); const ps = $("#pubState"); if (ps) ps.textContent = "Client page updated just now"; }
  catch (e) { if (e.code === "too-big") toast("Too many photos to show on one client page — hide some, or split the report"); else toast("Couldn’t update the client page — check your connection"); }
}, 2500);
function change(pub = true) { if (ctx?.R) syncSections(ctx.R); unsaved = true; setState("Unsaved changes…"); saveRep(); if (pub && ctx?.R.shared) publishSoon(); }

async function setStage(i) {
  const R = ctx.R; if (i === R.stage) return;
  R.stage = i; R.stageLog = R.stageLog || {}; for (let k = 0; k <= i; k++) if (!R.stageLog[k]) R.stageLog[k] = today();
  for (const k of Object.keys(R.stageLog)) if (+k > i) delete R.stageLog[k];
  if (i === 5 && !R.deliveredDate) R.deliveredDate = today();
  drawHeadBits(); change();
  if (i === 5 && !R.published) {
    if (await confirmBox("Report delivered — share it now?", "This turns on the client link with the full report: photos, findings and downloads. You can turn it off any time.", "Share full report")) { await setShare("full"); }
  } else if (R.shared) toast(`Client progress updated: ${STAGES[i].t}`);
}

/* ---------- tabs ---------- */
function drawTab() {
  if (!ctx) return; drawHeadBits(); const box = $("#tab"); if (!box) return;
  ({ overview: tabOverview, pages: tabPages, photos: tabPhotos, findings: tabFindings, files: tabFiles, share: tabShare }[ctx.tab] || tabOverview)(box);
}
function tabOverview(box) {
  const R = ctx.R, conds = Object.entries(SG.COND);
  box.innerHTML = `<div class="cols">
   <section class="card card-b" style="display:flex;flex-direction:column;gap:14px">
    <label class="f">Service <small>— sets the report type, wording and limitations</small><select id="scopeSel">${SG.SCOPES.map(sc => `<option value="${sc.key}" ${R.scope === sc.key ? "selected" : ""}>${esc(sc.title)}</option>`).join("")}${R.scope ? "" : `<option value="" selected>Not set</option>`}</select></label>
    ${SG.scopeOf(R.scope) ? `<details class="more" style="margin-top:0;border-top:0;padding-top:0"><summary>What this service includes</summary><p class="mini" style="margin:0 0 6px">${esc(SG.scopeOf(R.scope).summary)}</p><ul class="mini" style="margin:0;padding-left:18px">${SG.scopeOf(R.scope).deliverables.map(x => `<li>${esc(x)}</li>`).join("")}</ul></details>` : ""}
    <div><div class="sub" style="font-weight:600;margin-bottom:6px">Overall condition</div><div class="chips" id="cond">${conds.map(([k, c]) => `<button class="chip ${R.condition === k ? "on" : ""}" data-cond="${k}" style="${R.condition === k ? `background:${c.c};border-color:${c.c}` : ""}">${c.t}</button>`).join("")}</div></div>
    <label class="f">Summary <small>— the first thing your client reads</small><textarea data-o="summary" rows="7" placeholder="Plain-language overview: what was inspected, the overall condition, and the most important findings.">${esc(R.summary || "")}</textarea></label>
    <label class="f">Recommendations <small>(optional)</small><textarea data-o="recommendations" rows="4" placeholder="Next steps for the homeowner, contractor or adjuster.">${esc(R.recommendations || "")}</textarea></label>
   </section>
   <section style="display:flex;flex-direction:column;gap:14px">
    <div class="card card-b"><h3 style="margin-bottom:10px">Property & client</h3><div class="grid2">
     <label class="f full">Property address<textarea data-o="site" rows="2">${esc(R.site || "")}</textarea></label>
     <label class="f">Client<input data-o="client.name" list="clientList" autocomplete="off" value="${esc(R.client?.name || "")}"></label><label class="f">Company / attention<input data-o="client.company" value="${esc(R.client?.company || "")}"></label>
     <label class="f">Email<input type="email" data-o="client.email" value="${esc(R.client?.email || "")}"></label><label class="f">Phone<input type="tel" data-o="client.phone" value="${esc(R.client?.phone || "")}"></label>
     <label class="f">Inspection date<input type="date" data-o="inspectionDate" value="${esc(R.inspectionDate || "")}"></label><label class="f">Report number<input data-o="number" value="${esc(R.number || "")}"></label>
    </div>${clientDatalist()}</div>
    <div class="card card-b"><div class="row" style="margin-bottom:10px"><h3 style="margin-right:auto">Inspection details</h3><button class="btn sm" id="detAdd">${ico("plus")} Add line</button></div>
     <div id="dets" style="display:flex;flex-direction:column;gap:6px">${(R.details || []).map((d, i) => `<div class="row" data-di="${i}" style="flex-wrap:nowrap"><input class="in" data-dk="k" value="${esc(d.k)}" style="flex:0 0 40%" aria-label="Label"><input class="in" data-dk="v" value="${esc(d.v)}" aria-label="Value"><button class="icon-btn" data-ddel aria-label="Remove">${ico("x")}</button></div>`).join("")}</div>
     <p class="mini">Blank lines are left off the report.</p></div>
    <div class="card card-b"><details><summary style="cursor:pointer;font-weight:600">Scope & limitations text</summary><label class="f" style="margin-top:10px"><textarea data-o="disclaimer" rows="6">${esc(R.disclaimer ?? S().reportDisclaimer)}</textarea></label><button class="btn sm ghost" id="discReset">Reset to default</button></details></div>
   </section></div>`;
  box.oninput = e => {
    const t = e.target;
    if (t.dataset.o) { const ks = t.dataset.o.split("."); let o = R; ks.slice(0, -1).forEach(k => o = o[k] = o[k] || {}); o[ks.at(-1)] = t.value; change(); if (["number", "site", "client.name", "inspectionDate"].includes(t.dataset.o)) drawHeadBits(); }
    const dr = t.closest("[data-di]"); if (dr && t.dataset.dk) { R.details[+dr.dataset.di][t.dataset.dk] = t.value; change(); }
  };
  box.onchange = e => {
    if (e.target.id === "scopeSel") { const old = SG.scopeOf(R.scope), nw = SG.scopeOf(e.target.value); if (!nw) return;
      if (!R.title || R.title === old?.title || R.title === "Roof Inspection Report") R.title = nw.title;
      if (!R.disclaimer || R.disclaimer === SG.scopeDisclaimer(old) || R.disclaimer === S().reportDisclaimer) R.disclaimer = SG.scopeDisclaimer(nw);
      if (!(R.sections || []).some(x => SG.sectionPhotoIds(x).length)) R.sections = scopeSections(nw.key);
      R.scope = nw.key; change(); const ti = $("#rTitle"); if (ti) ti.value = R.title; return tabOverview(box); }
    if (e.target.dataset.o === "client.name") { const c = findClient(e.target.value); if (c) { R.client = { ...c, ...Object.fromEntries(Object.entries(R.client).filter(([, v]) => v)) }; delete R.client.t; change(); tabOverview(box); } } };
  box.onclick = e => {
    const c = e.target.closest("[data-cond]"); if (c) { R.condition = R.condition === c.dataset.cond ? "" : c.dataset.cond; change(); return tabOverview(box); }
    if (e.target.closest("#detAdd")) { R.details.push({ k: "", v: "" }); change(); tabOverview(box); $$("#dets [data-dk=k]").at(-1).focus(); }
    const dd = e.target.closest("[data-ddel]"); if (dd) { R.details.splice(+dd.closest("[data-di]").dataset.di, 1); change(); tabOverview(box); }
    if (e.target.closest("#discReset")) { R.disclaimer = S().reportDisclaimer; change(); tabOverview(box); }
  };
}

/* photos */
const savePhoto = (() => { const t = {}; return (p, now) => { clearTimeout(t[p.id]); const go = async () => { try { await fb.put(`reports/${ctx.id}/photos/${p.id}`, p); if (ctx.R.shared) publishSoon(); } catch (e) { toast("Couldn’t save the photo change"); } }; if (now) return go(); t[p.id] = setTimeout(go, 600); }; })();
/* categories nest to any depth, stored on each photo as a path: "Building 1 / North slope / Vents" */
const SEP = " / ";
const segs = c => String(c || "").split(SEP).map(s => s.trim()).filter(Boolean);
const cleanSeg = v => String(v || "").replace(/\//g, "-").replace(/\s+/g, " ").trim();
const under = (path, node) => !!path && (path === node || path.startsWith(node + SEP));
const lastSeg = c => segs(c).slice(-1)[0] || "";
const nice = c => segs(c).join(" › ");
function allNodes() { // every category path and its parents, from photos plus empty categories you made
  const s = new Set(); [...(ctx.R.catList || []), ...ctx.photos.map(p => p.category)].forEach(c => { const a = segs(c); for (let i = 1; i <= a.length; i++) s.add(a.slice(0, i).join(SEP)); });
  return [...s].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
}
const childrenOf = (node, nodes) => nodes.filter(n => node ? n.startsWith(node + SEP) && segs(n).length === segs(node).length + 1 : segs(n).length === 1);
const inFilt = (p, f) => !f.size || [...f].some(k => k === "_none" ? !p.category : k === "_hidden" ? p.hidden : under(p.category, k));
function catsInUse() { return allNodes(); }
/* the reasoning behind one photo's category, as rows */
const WHY_ROWS = [["why", "Why it went here"], ["ai", "What the AI saw"], ["spot", "Where the AI found it"], ["check", "⚠ Not sure about"], ["kind", "Type of photo"], ["side", "Which side"], ["flight", "Flight data"], ["place", "Where the drone was"], ["reach", "How much roof it shows"], ["picture", "What's in the picture"], ["time", "Taken at"]];
const whyHTML = f => f ? `<dl class="whydl">${WHY_ROWS.filter(([k]) => f[k]).map(([k, l]) => `<dt>${l}</dt><dd>${esc(f[k])}</dd>`).join("")}</dl>` : `<p class="sub">No reasoning saved for this photo.</p>`;
function fixesModal() {
  const list = ctx.photos.filter(isFix);
  modal({ title: "Corrections in this job", wide: true,
    body: list.length ? `<p class="sub" style="margin-top:0">Photos you moved after auto-sort placed them. Auto-sort learns from these on your next jobs: photos you corrected count extra when it compares new photos, and slope moves teach it which way of telling the side works best for you.</p><div class="whylist">${list.map(p => `<div class="whyrow"><img src="${esc(p.thumbUrl)}" alt="" loading="lazy"><div><b>${esc(p.name || "")}</b><div class="fixline"><s>${esc(nice(p.sortAuto))}</s> → <b>${esc(nice(p.category))}</b></div>${p.sortWhy ? `<details><summary class="sub">What auto-sort went by</summary>${whyHTML(p.sortWhy)}</details>` : ""}<button class="btn sm" data-unfix="${esc(p.id)}" style="margin-top:6px">Put it back where auto-sort had it</button></div></div>`).join("")}</div>`
      : `<div class="empty">No corrections yet. When you move a photo that auto-sort placed, it shows up here and auto-sort learns from it.</div>`,
    foot: `<button class="btn" data-close>Close</button>`,
    onMount: (ov, close) => { ov.addEventListener("click", async e => { const b = e.target.closest("[data-unfix]"); if (!b) return; const p = ctx.photos.find(x => x.id === b.dataset.unfix); if (!p) return;
      try { await fb.merge(`reports/${ctx.id}/photos/${p.id}`, { category: p.sortAuto }); p.category = p.sortAuto; b.closest(".whyrow").remove(); toast("Put back"); drawTab(); } catch (err) { toast("Couldn’t save — check your connection"); } }); } });
}
function whyAllModal(res) {
  const ids = res.cats.flatMap(c => c.ids);
  modal({ title: "Why each photo was sorted where it was", wide: true,
    body: `<input class="in" id="whyQ" placeholder="Filter by name, category or reason…" style="margin-bottom:10px"><div class="whylist" id="whyL">${ids.map(id => { const p = ctx.photos.find(x => x.id === id), f = res.facts?.get(id); if (!p) return "";
      return `<div class="whyrow ${res.checks?.has(id) ? "chk" : ""}" data-txt="${esc([p.name, f?.cat, f?.why, f?.check, f?.side].join(" ").toLowerCase())}"><img src="${esc(p.thumbUrl)}" alt="" loading="lazy"><div><b>${esc(nice(f?.cat || ""))}</b> <span class="sub">${esc(p.name || "")}</span>${whyHTML(f)}</div></div>`; }).join("")}</div>`,
    foot: `<button class="btn" data-close>Close</button>`,
    onMount: ov => { $("#whyQ", ov).oninput = e => { const q = e.target.value.toLowerCase(); $$(".whyrow", ov).forEach(r => r.style.display = r.dataset.txt.includes(q) ? "" : "none"); }; } });
}
/* ---------- auto-sort: flight data + simple picture measurements, no AI ---------- */
async function analyzePhotos(list, onProg) {
  let i = 0, failed = 0; const todo = list.filter(p => !p.sortGeo || (p.sortGeo.v || 1) < 2 || !p.sortPix || (p.sortPix.v || 1) < 3);
  const work = async () => { while (i < todo.length) { const p = todo[i++];
    if (!p.sortGeo || (p.sortGeo.v || 1) < 2) { try { p.sortGeo = await readMeta(p.origUrl || p.webUrl, p.name); } catch (e) { p.sortGeo = { t: 0, v: 1, err: 1 }; failed++; } }
    if (!p.sortPix || (p.sortPix.v || 1) < 3) { try { p.sortPix = await pixelFeatures(p.thumbUrl || p.webUrl); } catch (e) { failed++; } }
    onProg(list.length - todo.length + i, list.length); } };
  await Promise.all([work(), work(), work(), work()]);
  return failed;
}
function autoSortModal() {
  const all = ctx.photos.filter(p => !p.hidden), unc = all.filter(p => !p.category);
  const B = (ctx.R.buildings || [])[0], job = state.jobs.find(j => j.id === ctx.R.jobId), resGuess = job?.propType ? job.propType === "residential" : (B?.scope || "") === "residential" || /house|home|res/i.test(ctx.R.title || "") || !B;
  modal({ title: "Auto-sort photos into categories", wide: true,
    body: `<div class="grid3"><label class="f">Which photos<select id="asWho">${unc.length ? `<option value="unc">Only photos with no category (${unc.length})</option>` : ""}<option value="all">All photos (${all.length}) — re-sort everything</option></select></label>
      <label class="f">Layout<select id="asLay"><option value="residential" ${resGuess ? "selected" : ""}>Residential — Front / Right / Rear / Left slopes</option><option value="commercial" ${resGuess ? "" : "selected"}>Commercial — roof sections by direction</option></select></label>
      <label class="f" id="asFrontF">Front of the house faces<select id="asFront"><option value="auto">Auto</option>${FRONT_OPTS.map(d => `<option>${d}</option>`).join("")}</select></label></div>
      ${ctx.photos.filter(isFix).length ? `<label class="chk" style="margin-top:10px"><input type="checkbox" id="asKeep" checked> Keep the ${ctx.photos.filter(isFix).length} photo${ctx.photos.filter(isFix).length === 1 ? "" : "s"} I corrected where I put ${ctx.photos.filter(isFix).length === 1 ? "it" : "them"} <small class="sub">(untick to let a new front re-sort them too)</small></label>` : ""}
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="asAI" ${S().aiSiteKey && S().aiOn !== false ? "checked" : ""} ${S().aiSiteKey ? "" : "disabled"}> Use AI to identify what's in each photo ${S().aiSiteKey ? `<small class="sub">(each photo is looked at once and remembered — about 1¢ per 100 photos)</small>` : `<small class="sub">— set it up in <a href="#/settings">Settings → AI photo sorting</a></small>`}</label>
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="asLib" ${state.reports.length > 1 ? "checked" : "disabled"}> Double-check against my sorted photos from other jobs</label>
      <div id="asBody" style="margin-top:12px"><div class="sub">Reading flight data…</div></div>`,
    foot: `<span class="sub" id="asNote" style="margin-right:auto"></span><button class="btn" id="asFix">Corrections${ctx.photos.filter(isFix).length ? ` (${ctx.photos.filter(isFix).length})` : ""}</button><button class="btn" id="asWhy" disabled>Why? Show the reasoning</button><button class="btn" data-close>Cancel</button><button class="btn pri" id="asGo" disabled>Apply</button>`,
    onMount: async (ov, close) => {
      let res = null, busy = false, matcher = null, sideL = null, aiNote = ""; const overrides = new Map(), hints = new Map(), open = new Set();
      // photos you already corrected keep your choice when re-sorting
      const fixed = ctx.photos.filter(isFix); fixed.forEach(p => overrides.set(p.id, p.category));
      const keepFix = () => !$("#asKeep", ov) || $("#asKeep", ov).checked; const who = () => $("#asWho", ov).value === "all" ? all : unc;
      const draw = () => {
        const list = who(); if (!list.length) { $("#asBody", ov).innerHTML = `<div class="empty">No photos to sort.</div>`; return; }
        $("#asFrontF", ov).style.display = $("#asLay", ov).value === "residential" ? "" : "none";
        res = sortPlan(list, { layout: $("#asLay", ov).value, front: $("#asFront", ov).value, buildingName: B?.name, useAI: $("#asAI", ov).checked, matcher: $("#asLib", ov).checked ? matcher : null, overrides, hints, frontPhoto: ctx.R.sortFront || null, sideMethod: $("#asLib", ov).checked ? sideL?.method : null });
        fixed.forEach(p => { if (overrides.get(p.id) === p.category && res.facts?.get(p.id)) { const f = res.facts.get(p.id); f.why = `You corrected this before (auto-sort said ${nice(p.sortAuto)}) — keeping your choice`; } });
        const th = id => { const p = ctx.photos.find(x => x.id === id); return p ? `<button type="button" class="asp ${overrides.has(id) || hints.has(id) ? "you" : ""}" data-asp="${esc(id)}" title="${esc((p.name || "") + " — " + (res.why.get(id) || "") + " · click to move it")}"><img src="${esc(p.thumbUrl)}" alt="" loading="lazy"></button>` : ""; };
        const chk = [...(res.checks || new Map()).keys()].filter(id => !overrides.has(id) && !hints.has(id));
        const chkRow = chk.length ? `<div class="asrow aschk"><div class="ash"><b>⚠ Check these</b><span class="n">${chk.length}</span><small style="color:#7a5a00">Auto-sort wasn’t sure about these (hover to see why) — click one to move it, or leave it if it’s right. They're also shown in their category below.</small></div><div class="asth">${chk.map(id => th(id).replace('title="', `title="${esc((res.checks.get(id) || "") + " — now in " + nice(res.cats.find(c => c.ids.includes(id))?.cat || ""))} · `)).join("")}</div></div>` : "";
        // "which photo shows the front?" — the side views, with the one used for the front marked
        const sides = (res.cats.find(c => /Side Views$/.test(c.cat))?.ids || []);
        const frontRow = $("#asLay", ov).value === "residential" && sides.length && $("#asFront", ov).value === "auto" ? `<div class="asrow asfront"><div class="ash"><b>Which photo shows the front of the house?</b><small>Slopes are named from the front. Click the side view that shows the front if the marked one isn't it.</small></div><div class="asth">${sides.map(id => { const p = ctx.photos.find(x => x.id === id); return p ? `<button type="button" class="asp ${id === res.frontId ? "front" : ""}" data-asfront="${esc(id)}" title="${esc(p.name || "")}"><img src="${esc(p.thumbUrl)}" alt="" loading="lazy">${id === res.frontId ? "<em>Front</em>" : ""}</button>` : ""; }).join("")}</div></div>` : "";
        $("#asBody", ov).innerHTML = `<div class="asl">${frontRow}${chkRow}${res.cats.map(c => `<div class="asrow"><div class="ash"><b>${esc(nice(c.cat))}</b><span class="n">${c.ids.length}</span></div><div class="asth">${(open.has(c.cat) ? c.ids : c.ids.slice(0, 14)).map(th).join("")}${c.ids.length > 14 && !open.has(c.cat) ? `<button type="button" class="more" data-asmore="${esc(c.cat)}">+${c.ids.length - 14} more</button>` : ""}</div></div>`).join("")}</div>
          <p class="mini">${res.geoCount ? `Flight data found on ${res.geoCount} of ${list.length} photos.${res.front && $("#asLay", ov).value === "residential" ? ` Front of the house worked out as <b>${esc(res.front)}</b> — change it above if that's wrong.` : ""}${res.buildings > 1 ? ` Found ${res.buildings} buildings — rename them after.` : ""}` : `<b>No flight data found</b> — sorted by the pictures only, so close-ups can't be split by slope. Upload the photos straight off the drone to get slopes and side views sorted too.`} ${$("#asLib", ov).checked ? (matcher ? ` Double-checked against ${matcher.size} sorted photos (${matcher.jobs} other ${$("#asLay", ov).value} job${matcher.jobs === 1 ? "" : "s"}${matcher.own ? ` + ${matcher.own} you sorted in this job` : ""})${res.changed ? ` — <b>${res.changed} moved</b> because they looked more like a different category` : " — nothing needed moving"}.` : ` Not enough sorted photos in your other ${$("#asLay", ov).value} jobs to double-check yet — it gets better as you sort more jobs.`) : ""} ${aiNote}${sideL?.fixes ? ` Learning from <b>${sideL.fixes} correction${sideL.fixes === 1 ? "" : "s"}</b> you've made${Object.keys(sideL.method || {}).length ? ` — for ${Object.entries(sideL.method).map(([g, m]) => `${g === "element" ? "vents and pipes" : "shingle photos"} it now goes by ${({ face: "the way the camera faced", pos: "where the drone was", aim: "where the camera was aimed" })[m]}`).join(", ")}` : ""}.` : ""}${fixed.length ? ` ${fixed.length} photo${fixed.length === 1 ? "" : "s"} you corrected keep your choice.` : ""} Hover a photo to see why it went there, or click it to move it — moving one between Test Square and Close-ups re-splits that slope around it. Side Views are put in Front, Front-Right, Right… order. Nothing moves until you click Sort, and you can undo it after.</p>`;
        $("#asGo", ov).disabled = false; $("#asWhy", ov).disabled = false; $("#asGo", ov).textContent = `Sort ${list.length} photo${list.length === 1 ? "" : "s"}`;
      };
      const run = async () => { if (busy) return; busy = true; $("#asGo", ov).disabled = true; const list = who();
        const failed = await analyzePhotos($("#asLib", ov).checked ? all : list, (n, t) => { const b = $("#asBody", ov); if (b) b.innerHTML = `<div class="sub">Reading photos… ${n} of ${t}</div><div class="bar" style="margin-top:8px"><i style="width:${Math.round(n / Math.max(1, t) * 100)}%"></i></div>`; });
        aiNote = "";
        if ($("#asAI", ov).checked) { const fresh = list.filter(p => !p.aiTag || p.aiTag.v !== AI_VERSION).length;
          try { const r = await tagPhotos(list, S(), { onTag: (p, tag) => fb.merge(`reports/${ctx.id}/photos/${p.id}`, { aiTag: tag }).catch(() => {}),
              onProg: (n, t) => { const b = $("#asBody", ov); if (b && t) b.innerHTML = `<div class="sub">The AI is looking at the photos… ${n} of ${t}</div><div class="bar" style="margin-top:8px"><i style="width:${Math.round(n / Math.max(1, t) * 100)}%"></i></div>`; } });
            // odd-angle roof photos (vents, pipes, flashing, skylights, chimneys, and angled close-ups): find them on the top view
            const top = list.filter(p => p.aiTag?.type === "top_view" && isFinite(p.sortGeo?.alt)).sort((a, b) => b.sortGeo.alt - a.sortGeo.alt)[0]
              || list.filter(p => (p.sortGeo?.pitch ?? 0) <= -80 && isFinite(p.sortGeo?.alt)).sort((a, b) => b.sortGeo.alt - a.sortGeo.alt)[0];
            let spotN = 0, spotFail = 0;
            if (top) { const items = list.filter(p => p !== top && p.sortGeo && (["vent_or_pipe", "flashing", "skylight", "chimney"].includes(p.aiTag?.type) || (["shingle_closeup", "test_square", "roof_slope"].includes(p.aiTag?.type) && (p.sortGeo.pitch ?? -90) > -70)))
                .map(p => ({ p, pos: onTopView(top, p.sortGeo) })).filter(it => it.pos && it.pos.x > -.1 && it.pos.x < 1.1 && it.pos.y > -.1 && it.pos.y < 1.1);
              const sr = await spotPhotos(top, items, S(), { onSpot: (p, spot) => fb.merge(`reports/${ctx.id}/photos/${p.id}`, { aiSpot: spot }).catch(() => {}),
                onProg: (n, t) => { const b = $("#asBody", ov); if (b && t) b.innerHTML = `<div class="sub">The AI is finding vents and odd-angle shots on the top view… ${n} of ${t}</div><div class="bar" style="margin-top:8px"><i style="width:${Math.round(n / Math.max(1, t) * 100)}%"></i></div>`; } });
              spotN = items.length - sr.failed; spotFail = sr.failed; }
            aiNote = (spotN ? ` The AI placed ${spotN} vent and odd-angle photo${spotN === 1 ? "" : "s"} on the top view to tell their side.` : "") + (spotFail ? ` ${spotFail} couldn't be placed.` : "");
            aiNote += ` The AI looked at ${list.length - r.failed} of ${list.length} photos${fresh ? ` (${fresh} new, ${fresh * .0001 < .01 ? "under 1¢" : "about $" + (fresh * .0001).toFixed(2)})` : " (all remembered from before — no cost)"}${r.failed ? ` — ${r.failed} couldn't be read, so they're sorted without it` : ""}.`; }
          catch (e) { aiNote = ` <b>The AI couldn't run:</b> ${esc(String(e?.message || e).slice(0, 160))} — sorted without it. Check Settings → AI photo sorting.`; } }
        if ($("#asLib", ov).checked) { try { const lib = await sortLibrary($("#asLay", ov).value, (n, t, what) => { const b = $("#asBody", ov); if (b) b.innerHTML = `<div class="sub">${what}… ${n} of ${t}</div><div class="bar" style="margin-top:8px"><i style="width:${Math.round(n / Math.max(1, t) * 100)}%"></i></div>`; });
          // photos you've already sorted in this job count too
          const own = ctx.photos.filter(p => p.category && !list.includes(p) && (p.sortPix?.v || 0) >= 3 && catKind(p.category)).map(p => ({ kind: catKind(p.category), f: p.sortPix, pitch: p.sortGeo?.pitch }));
          matcher = makeMatcher([...lib.items, ...own]); if (matcher) { matcher.jobs = lib.jobs; matcher.own = own.length; }
          sideL = learnSides([...lib.others, ...ctx.photos.filter(p => !list.includes(p) || isFix(p))]); sideL.fixes = lib.fixes + fixed.length; } catch (e) { matcher = null; } }
        busy = false; if (!document.body.contains(ov)) return; draw(); if (failed) $("#asNote", ov).textContent = `${failed} photo${failed === 1 ? "" : "s"} couldn't be read fully`; };
      // click a photo in the preview to put it somewhere else; moving one between Test Square and Close-ups re-splits that slope around it
      $("#asBody", ov).addEventListener("click", e => {
        const fr = e.target.closest("[data-asfront]"); if (fr) { ctx.R.sortFront = fr.dataset.asfront; $("#asFront", ov).value = "auto"; change(false); draw(); const locked = fixed.filter(p => overrides.get(p.id) === p.category).length;
          toast(`Front set — slopes renamed to match${locked ? ` (${locked} photo${locked === 1 ? "" : "s"} you corrected kept where you put ${locked === 1 ? "it" : "them"})` : ""}`); return; }
        const mo = e.target.closest("[data-asmore]"); if (mo) { open.add(mo.dataset.asmore); return draw(); }
        const b = e.target.closest("[data-asp]"); if (!b || !res) return; const id = b.dataset.asp, cur = res.cats.find(c => c.ids.includes(id))?.cat || "";
        const slope = segs(cur).length > 1 && /Test Square|Close-ups/.test(lastSeg(cur)) ? segs(cur)[0] : /^(Test Squares|Roof Close-ups)/.test(cur) ? "" : null;
        const items = [];
        if (slope != null) { const sq = slope ? slope + SEP + "Test Square" : "Test Squares (pick a side)", cl = slope ? slope + SEP + "Close-ups" : "Roof Close-ups";
          if (cur !== sq) items.push({ label: "Test Square (wider ones follow)", fn: () => { overrides.delete(id); hints.set(id, "square"); draw(); } });
          if (cur !== cl) items.push({ label: "Close-ups (tighter ones follow)", fn: () => { overrides.delete(id); hints.set(id, "closeup"); draw(); } }); items.push("hr"); }
        res.cats.map(c => c.cat).filter(c => c !== cur).slice(0, 14).forEach(c => items.push({ label: nice(c), fn: () => { hints.delete(id); overrides.set(id, c); draw(); } }));
        items.push({ label: "Somewhere else…", fn: async () => { const v = await catPicker("Put this photo in", cur); if (v == null) return; hints.delete(id); overrides.set(id, v); draw(); } });
        items.push({ label: "Why is it here?", fn: () => modal({ title: ctx.photos.find(x => x.id === id)?.name || "Photo", body: whyHTML(res.facts?.get(id)), foot: `<button class="btn" data-close>Close</button>` }) });
        if (overrides.has(id) || hints.has(id)) items.push({ label: "Undo my change", fn: () => { overrides.delete(id); hints.delete(id); draw(); } });
        menu(b, items); const pop = b.parentElement.querySelector(".menu-pop"); if (pop) { const r = b.getBoundingClientRect(); document.body.appendChild(pop);
          Object.assign(pop.style, { position: "fixed", zIndex: 90, right: "auto", top: Math.min(r.bottom + 4, innerHeight - pop.offsetHeight - 8) + "px", left: Math.min(r.left, innerWidth - pop.offsetWidth - 8) + "px", maxHeight: "60vh", overflow: "auto" }); } });
      $("#asWhy", ov).onclick = () => res && whyAllModal(res);
      $("#asFix", ov).onclick = () => fixesModal();
      $("#asWho", ov).onchange = run; $("#asAI", ov).onchange = () => { S().aiOn = $("#asAI", ov).checked; $("#asAI", ov).checked ? run() : draw(); }; $("#asLib", ov).onchange = () => $("#asLib", ov).checked && !matcher ? run() : draw(); if ($("#asKeep", ov)) $("#asKeep", ov).onchange = () => { fixed.forEach(p => { if (keepFix()) overrides.set(p.id, p.category); else if (overrides.get(p.id) === p.category) overrides.delete(p.id); }); draw(); };
      $("#asLay", ov).onchange = () => { matcher = null; $("#asLib", ov).checked ? run() : draw(); }; $("#asFront", ov).onchange = draw;
      $("#asGo", ov).onclick = async () => {
        if (!res) return; const list = who(), ids = new Set(list.map(p => p.id)), b = $("#asGo", ov); b.disabled = true; b.textContent = "Sorting…";
        const catOf = new Map(); res.cats.forEach(c => c.ids.forEach(id => catOf.set(id, c.cat)));
        ctx.sortUndo = ctx.photos.map(p => ({ id: p.id, category: p.category || "", order: p.order ?? 0 }));
        // sorted photos go in report order; the rest keep their place after them
        const rest = ctx.photos.filter(p => !ids.has(p.id)), seq = [...res.order.map(id => ctx.photos.find(p => p.id === id)).filter(Boolean), ...rest];
        try { await fb.putMany(seq.map((p, i) => { const n = { ...p, order: i }; if (catOf.has(p.id)) { n.category = catOf.get(p.id); const f = res.facts?.get(p.id); if (f) { n.sortWhy = Object.fromEntries(WHY_ROWS.map(([k]) => [k, f[k] || ""]).filter(([, v]) => v)); if (!isFix(p) || !overrides.has(p.id)) n.sortAuto = f.auto; n.sortSides = f.sides; n.sortGroup = f.group; } } return { path: `reports/${ctx.id}/photos/${p.id}`, data: n }; }));
          seq.forEach((p, i) => { p.order = i; if (catOf.has(p.id)) p.category = catOf.get(p.id); }); ctx.photos.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); drawTab();
          close(); toast(`Sorted ${list.length} photo${list.length === 1 ? "" : "s"} into ${res.cats.length} categor${res.cats.length === 1 ? "y" : "ies"}`); if (ctx.R.shared) publishSoon(); }
        catch (e) { ctx.sortUndo = null; b.disabled = false; b.textContent = "Try again"; toast("Couldn’t save — check your connection"); }
      };
      run();
    } });
}
/* your sorted photos from other jobs, used to double-check the sorting (read once, measurements saved back so next time is quick) */
const repType = r => state.jobs.find(x => x.id === r.jobId)?.propType || ((r.buildings || []).some(b => b.scope === "residential") ? "residential" : "");
/* a job with no type set: tell from how its photos were sorted */
const typeFromCats = ps => { let r = 0, c = 0; ps.forEach(p => { const x = p.category || ""; if (/slope|test square|roof metals/i.test(x)) r++; if (/elements|close up sequence|anomal|gutters|(north|south|east|west)[a-z ]* roof/i.test(x)) c++; }); return r > c ? "residential" : c > r ? "commercial" : ""; };
/* a correction: auto-sort put the photo somewhere and you moved it */
const isFix = p => !!(p && p.sortAuto && p.category && p.category !== p.sortAuto);
const slopeOf = c => (String(c || "").match(/(Front|Right|Rear|Left) Slope/) || [])[0] || null;
/* which way of telling the side has matched your final sorting most often — for shingle photos and for vents/pipes */
function learnSides(photos) {
  const out = {}, info = {};
  for (const grp of ["shingle", "element"]) { const t = { face: [0, 0], pos: [0, 0], aim: [0, 0] };
    photos.forEach(p => { const fin = slopeOf(p.category); if (!fin || !p.sortSides || (p.sortGroup || "shingle") !== grp) return; for (const k in t) if (p.sortSides[k]) { t[k][1]++; if (p.sortSides[k] === fin) t[k][0]++; } });
    const def = grp === "element" ? "aim" : "face", acc = k => t[k][1] >= 8 ? t[k][0] / t[k][1] : null, best = Object.keys(t).filter(k => acc(k) != null).sort((a, b) => acc(b) - acc(a))[0];
    info[grp] = Object.fromEntries(Object.keys(t).map(k => [k, t[k]])); if (best && best !== def && (acc(def) == null || acc(best) >= acc(def) + .1)) out[grp] = best; }
  return { method: out, info };
}
async function sortLibrary(type, onProg) {
  const ck = window._sortLib?.[type]; if (ck && Date.now() - ck.at < 30 * 60e3) return ck;
  // residential jobs only learn from residential jobs, commercial only from commercial
  const reps = state.reports.filter(r => r.id !== ctx.id && (repType(r) || "?") !== (type === "residential" ? "commercial" : "residential")).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 30), pool = {};
  let done = 0; onProg(0, reps.length, "Looking through your other jobs");
  await Promise.all(reps.map(async r => { try { const ps = await fb.getAll(`reports/${r.id}/photos`); if ((repType(r) || typeFromCats(ps)) !== type) { r._skip = 1; return; } r._skip = 0; (r._all = ps); ps.forEach(p => { const k = catKind(p.category); if (k && !p.hidden) (pool[k] ||= []).push({ p, rid: r.id }); }); } catch (e) {} onProg(++done, reps.length, "Looking through your other jobs"); }));
  const pick = []; for (const k in pool) { const a = pool[k].sort((x, y) => (isFix(y.p) - isFix(x.p)) || ((y.p.sortPix?.v || 0) >= 3) - ((x.p.sortPix?.v || 0) >= 3) || Math.random() - .5); pick.push(...a.slice(0, 40).map(x => ({ ...x, kind: k }))); }
  let i = 0, n = 0; const need = pick.filter(x => (x.p.sortPix?.v || 0) < 3);
  const work = async () => { while (i < need.length) { const x = need[i++]; try { x.p.sortPix = await pixelFeatures(x.p.thumbUrl || x.p.webUrl); fb.merge(`reports/${x.rid}/photos/${x.p.id}`, { sortPix: x.p.sortPix }).catch(() => {}); } catch (e) {} onProg(++n, need.length, "Learning from your sorted photos"); } };
  await Promise.all([work(), work(), work(), work()]);
  // photos you corrected count three times, so the matcher leans on them
  const items = pick.filter(x => (x.p.sortPix?.v || 0) >= 3).flatMap(x => { const it = { kind: x.kind, f: x.p.sortPix, pitch: x.p.sortGeo?.pitch }; return isFix(x.p) && catKind(x.p.sortAuto) !== x.kind ? [it, it, it] : [it]; });
  const others = reps.filter(r => !r._skip).flatMap(r => r._all || []);
  const lib = { at: Date.now(), items, jobs: reps.filter(r => !r._skip).length, others, fixes: others.filter(isFix).length };
  (window._sortLib ||= {})[type] = lib; return lib;
}
async function undoAutoSort() {
  const u = ctx.sortUndo; if (!u) return; const m = new Map(u.map(x => [x.id, x]));
  try { await fb.putMany(ctx.photos.filter(p => m.has(p.id)).map(p => ({ path: `reports/${ctx.id}/photos/${p.id}`, data: { ...p, category: m.get(p.id).category, order: m.get(p.id).order } }))); ctx.sortUndo = null; toast("Auto-sort undone"); if (ctx.R.shared) publishSoon(); drawTab(); }
  catch (e) { toast("Couldn’t undo — check your connection"); }
}
/* level-by-level category editor: Category › Subcategory › … (add as many levels as you like) */
/* standard categories, split into residential and commercial, so you can pick instead of typing */
const RES_SLOPES = ["Front Slope", "Right Slope", "Rear Slope", "Left Slope"], COM_DIRS = ["North", "North East", "East", "South East", "South", "South West", "West", "North West"];
const RES_SUBS = ["Test Square", "Close-ups"], COM_SUBS = ["Elements", "Gutters", "Anomalies", "Close up Sequences"];
const jobType = () => { const j = state.jobs.find(x => x.id === ctx.R.jobId); return j?.propType || ((ctx.R.buildings || [])[0]?.scope === "residential" ? "residential" : (ctx.R.buildings || [])[0]?.scope ? "commercial" : "residential"); };
function stdGroups(type, bld) {
  const mine = (window._myStd?.[type] || []), b0 = cleanSeg(bld) || "Main Building", myG = mine.length ? [{ g: "Your standard", items: mine.map(x => [x.split(SEP).join(" › "), type === "commercial" ? b0 + SEP + x : x]) }] : [];
  if (type === "residential") return [...myG,{ g: "Whole house", items: ["Top View", "Overviews", "Side Views", "Roof Metals", "Other Details"].map(x => [x, x]) },
    ...RES_SLOPES.map(sl => ({ g: sl, items: [["Slope photo", sl], ...RES_SUBS.map(x => [x, sl + SEP + x])] }))];
  const b = cleanSeg(bld) || "Main Building";
  return [...myG, { g: b, items: [["Overview", b + SEP + "Overview"], ["Overviews", b + SEP + "Overviews"], ["Side Views", b + SEP + "Side Views"]] },
    ...COM_DIRS.map(d => ({ g: d + " Roof", items: [["Roof", `${b}${SEP}${d} Roof`], ...COM_SUBS.map(x => [x, `${b}${SEP}${d} Roof${SEP}${x}`])] }))];
}
const stdNames = () => [...new Set([...stdGroups("residential").flatMap(g => g.items.map(i => segs(i[1]))), ...stdGroups("commercial").flatMap(g => g.items.map(i => segs(i[1]).slice(1)))].flat())];
/* the picker: Residential / Commercial tabs, a building name for commercial, and a row of buttons per area */
function stdPickerHTML(type, bld, sel, multi) {
  const have = new Set(allNodes()), tops = childrenOf("", allNodes()).filter(t => !/overview|side view|top view|slope|metal|detail/i.test(t));
  return `<div class="stdp" data-type="${type}"><div class="row" style="gap:6px;margin-bottom:8px"><div class="seg"><button type="button" class="${type === "residential" ? "on" : ""}" data-stdt="residential">Residential</button><button type="button" class="${type === "commercial" ? "on" : ""}" data-stdt="commercial">Commercial</button></div>
    ${type === "commercial" ? `<label class="row" style="gap:6px;font-size:13px">Building <input class="in" id="stdB" list="stdBl" value="${esc(bld || tops[0] || "Main Building")}" style="width:180px;min-height:32px"><datalist id="stdBl">${tops.map(t => `<option value="${esc(t)}">`).join("")}</datalist></label>` : ""}</div>
    <div class="stdg">${stdGroups(type, bld || tops[0]).map(g => `<div class="stdrow"><b>${esc(g.g)}</b><div class="stdc">${g.items.map(([l, path]) => `<button type="button" class="chip ${sel.has(path) ? "on" : ""}" data-std="${esc(path)}" title="${esc(nice(path))}">${esc(l)}${have.has(path) ? " ✓" : ""}</button>`).join("")}</div></div>`).join("")}</div>
    <p class="mini" style="margin:6px 0 0">${multi ? "Tick as many as you like." : "Pick one."} ✓ means it's already in this job.</p></div>`;
}
function wireStd(host, state0, onPick) {
  const st = state0; const draw = () => { host.innerHTML = stdPickerHTML(st.type, st.bld, st.sel, st.multi); };
  host.onclick = e => { const t = e.target.closest("[data-stdt]"); if (t) { st.type = t.dataset.stdt; return draw(); }
    const c = e.target.closest("[data-std]"); if (c) { const v = c.dataset.std; if (st.multi) { st.sel.has(v) ? st.sel.delete(v) : st.sel.add(v); c.classList.toggle("on"); } else { st.sel = new Set([v]); host.querySelectorAll("[data-std]").forEach(b => b.classList.toggle("on", b === c)); } onPick && onPick(v, st); } };
  host.onchange = e => { if (e.target.id === "stdB") { st.bld = e.target.value; draw(); } };
  draw(); return st;
}
function addCatsModal(parent) {
  const st = { type: jobType(), bld: "", sel: new Set(), multi: true };
  modal({ title: parent ? `Add subcategories inside “${nice(parent)}”` : "Add categories", wide: true,
    body: parent ? `<div class="sub" style="font-weight:600;margin-bottom:6px">Suggestions</div><div class="stdc" id="subSug">${(/slope/i.test(lastSeg(parent)) ? RES_SUBS : /roof/i.test(lastSeg(parent)) ? COM_SUBS : [...RES_SUBS, ...COM_SUBS]).map(x => `<button type="button" class="chip" data-sub="${esc(x)}">${esc(x)}${allNodes().includes(parent + SEP + x) ? " ✓" : ""}</button>`).join("")}</div>
      <label class="f" style="margin-top:12px">…or type a new one<input class="in" id="subNew" placeholder="e.g. Hail hits"></label><label class="chk" style="font-size:13px"><input type="checkbox" id="acKeep"> Make it a standard category for all ${jobType()} jobs</label>`
      : `<div id="stdHost"></div><label class="f" style="margin-top:12px">…or type a new one <small>(use / for a subcategory, e.g. Garage / Close-ups)</small><input class="in" id="catNewIn"></label><label class="chk" style="font-size:13px"><input type="checkbox" id="acKeep"> Make it a standard category for all <span id="acType">${jobType()}</span> jobs</label>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn pri" id="acGo">Add</button>`,
    onMount: (ov, close) => {
      if (!parent) { loadMyStd().then(() => wireStd($("#stdHost", ov), st, null)); $("#stdHost", ov).addEventListener("click", () => setTimeout(() => { const t = $("#acType", ov); if (t) t.textContent = st.type; })); } else ov.addEventListener("click", e => { const c = e.target.closest("[data-sub]"); if (c) c.classList.toggle("on"); });
      $("#acGo", ov).onclick = async () => {
        let list = parent ? [...ov.querySelectorAll("[data-sub].on")].map(b => parent + SEP + b.dataset.sub) : [...st.sel];
        const typed = (parent ? $("#subNew", ov) : $("#catNewIn", ov)).value; const tv = typed.split("/").map(cleanSeg).filter(Boolean).join(SEP); if (tv) list.push(parent ? parent + SEP + tv : tv);
        if (tv && $("#acKeep", ov).checked) { const t = parent ? jobType() : st.type, full = segs(parent ? parent + SEP + tv : tv); await saveMyStd(t, (t === "commercial" && parent ? full.slice(1) : full).join(SEP)); }
        list = list.filter(x => !allNodes().includes(x)); if (!list.length) { if (tv) { close(); return toast("Saved as a standard category"); } return toast("Pick or type a category first"); }
        list.forEach(x => addCat(x)); if (parent) ctx.closed?.delete(parent); close(); toast(`Added ${list.length} categor${list.length === 1 ? "y" : "ies"}`); drawTab(); };
    } });
}
/* your own standard categories (shared by every job), kept in biz/categories */
const myStd = () => window._myStd || { residential: [], commercial: [] };
async function loadMyStd() { if (window._myStd) return window._myStd; try { const d = await fb.getOne("biz/categories"); window._myStd = { residential: d?.residential || [], commercial: d?.commercial || [] }; } catch (e) { window._myStd = { residential: [], commercial: [] }; } return window._myStd; }
async function saveMyStd(type, path) { const m = await loadMyStd(); if (!path || m[type].includes(path)) return; m[type] = [...m[type], path].sort(); try { await fb.merge("biz/categories", { [type]: m[type] }); } catch (e) { toast("Couldn’t save the standard category"); } }
/* every standard path for this kind of job (commercial ones sit inside a building) */
const stdPaths = (type, bld) => { const b = cleanSeg(bld) || "Main Building";
  return [...stdGroups(type, b).flatMap(g => g.items.map(i => i[1])), ...myStd()[type].map(x => type === "commercial" ? b + SEP + x : x)]; };
/* category chooser: a dropdown for each level — No category, the ones in this job, the standard ones, or a new one */
function levelEd(host, init, onChange) {
  let lv = segs(init); const type = jobType(), isNew = {}, keep = {};
  const names = ["Category", "Subcategory", "Sub-subcategory", "Level 4"];
  const parentOf = i => lv.slice(0, i).map(cleanSeg).join(SEP);
  const optsFor = i => { const par = parentOf(i), have = childrenOf(par, allNodes()).map(lastSeg);
    const std = [...new Set(stdPaths(type, lv[0]).filter(p => i ? p.startsWith(par + SEP) && segs(p).length === i + 1 : segs(p).length === 1).map(lastSeg))].filter(x => !have.includes(x));
    if (!i && type === "commercial") { const b = cleanSeg(lv[0]) || ""; if (b && !have.includes(b) && !std.includes(b)) std.unshift(b); }
    return { have, std }; };
  const value = () => { const out = []; for (const v of lv) { const c = cleanSeg(v); if (!c) break; out.push(c); } return out.join(SEP); };
  const draw = focus => {
    const rows = []; for (let i = 0; i <= Math.min(lv.length, 3); i++) { if (i && !cleanSeg(lv[i - 1])) break;
      const v = lv[i] || "", { have, std } = optsFor(i), known = !v || have.includes(v) || std.includes(v);
      rows.push(`<div class="lvrow" style="--d:${i}">${i ? '<span class="lvarrow">↳</span>' : ""}<${isNew[i] ? "div" : "label"} class="f">${names[i]}${isNew[i]
        ? `<div class="row" style="gap:6px"><input class="in" data-lvin="${i}" value="${esc(v)}" placeholder="${i ? "e.g. Hail hits" : type === "commercial" ? "e.g. Building 2" : "e.g. Garage"}" style="flex:1"><button type="button" class="btn sm" data-lvback="${i}">Back to the list</button></div>
           <span class="lvkeep"><input type="checkbox" id="${host.id || "lv"}k${i}" data-lvkeep="${i}" ${keep[i] ? "checked" : ""}><label for="${host.id || "lv"}k${i}">Make it a standard category for all ${type} jobs</label></span>`
        : `<select class="in" data-lv="${i}"><option value="">${i ? "— None —" : "— No category —"}</option>
            ${have.length ? `<optgroup label="In this job">${have.map(o => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</optgroup>` : ""}
            ${std.length ? `<optgroup label="Standard (${type})">${std.map(o => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</optgroup>` : ""}
            ${!known ? `<option selected>${esc(v)}</option>` : ""}<option value="__new">+ New category…</option></select>`}</${isNew[i] ? "div" : "label"}></div>`); }
    host.innerHTML = `<div class="lvwrap">${rows.join("")}</div>`;
    if (focus != null) host.querySelector(`[data-lvin="${focus}"]`)?.focus();
  };
  const changed = () => onChange && onChange(value());
  host.onchange = e => { const t = e.target;
    if (t.dataset.lv != null) { const i = +t.dataset.lv; if (t.value === "__new") { isNew[i] = true; lv[i] = ""; lv = lv.slice(0, i + 1); draw(i); return; } lv[i] = t.value; lv = lv.slice(0, i + 1); draw(); changed(); }
    if (t.dataset.lvkeep != null) keep[+t.dataset.lvkeep] = t.checked; };
  host.oninput = e => { const t = e.target; if (t.dataset.lvin == null) return; const i = +t.dataset.lvin; lv[i] = t.value; lv = lv.slice(0, i + 1);
    // show the next level once a name is typed
    const has = !!host.querySelector(`[data-lv="${i + 1}"],[data-lvin="${i + 1}"]`); if (cleanSeg(t.value) && !has && i < 3) { draw(i); host.querySelector(`[data-lvin="${i}"]`).setSelectionRange(99, 99); } changed(); };
  host.onclick = e => { const b = e.target.closest("[data-lvback]"); if (b) { const i = +b.dataset.lvback; isNew[i] = false; keep[i] = false; lv[i] = ""; lv = lv.slice(0, i + 1); draw(); changed(); } };
  loadMyStd().then(() => draw());
  draw();
  return { value, set: v => { lv = segs(v); for (const k in isNew) isNew[k] = false; draw(); changed(); },
    // save any new ones you ticked as standard (commercial ones are saved without the building name)
    commitStd: async () => { const segsV = segs(value()); for (const k in keep) { const i = +k; if (!keep[k] || !isNew[i] || i >= segsV.length) continue; const path = segsV.slice(0, i + 1);
      const rel = type === "commercial" ? path.slice(1) : path; if (rel.length) await saveMyStd(type, rel.join(SEP)); } } };
}
function catPicker(title, init = "") {
  return new Promise(res => { let done = false, ed; const nodes = allNodes();
    const m = modal({ title, wide: true, body: `<div id="cpEd"></div><p class="mini">Pick “— No category —” to take the photos out of every category.</p>
      <details class="cpq" ${nodes.length ? "" : "open"}><summary>Quick pick from the standard categories</summary><div id="cpStd" style="margin-top:8px"></div></details>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn pri" id="cpOk">Move photos</button>`,
      onMount: (ov, close) => { ed = levelEd($("#cpEd", ov), init);
        loadMyStd().then(() => wireStd($("#cpStd", ov), { type: jobType(), bld: "", sel: new Set(init ? [init] : []), multi: false }, v => { ed.set(v); }));
        const ok = async () => { done = true; const v = ed.value(); await ed.commitStd(); close(); res(v); };
        $("#cpOk", ov).onclick = ok;
        ov.addEventListener("click", e => { const p = e.target.closest("[data-pick]"); if (p) { ed.set(p.dataset.pick); $$(".cpItem", ov).forEach(b => b.classList.toggle("on", b === p)); } });
        ov.addEventListener("input", () => { const v = ed.value(); $$(".cpItem", ov).forEach(b => b.classList.toggle("on", b.dataset.pick === v)); });
        ov.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.tagName === "INPUT") ok(); }); } });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) res(null); } }); obs.observe(document.body, { childList: true }); });
}
/* change every photo (and saved empty category) under `node` with fn(path) → new path */
async function remapCats(node, fn) {
  const list = ctx.photos.filter(p => under(p.category, node));
  await fb.putMany(list.map(p => ({ path: `reports/${ctx.id}/photos/${p.id}`, data: { ...p, category: fn(p.category) } })));
  list.forEach(p => p.category = fn(p.category));
  const cl = ctx.R.catList || []; if (cl.some(c => under(c, node))) { ctx.R.catList = [...new Set(cl.map(c => under(c, node) ? fn(c) : c).filter(Boolean))]; change(); }
  const f = ctx.filt; [...f].forEach(k => { if (!k.startsWith("_") && under(k, node)) { f.delete(k); const n = fn(k); if (n) f.add(n); } });
  if (ctx.R.shared) publishSoon(); return list.length;
}
function placePop(btn) { const pop = btn.parentElement.querySelector(".menu-pop"); if (!pop) return; const r = btn.getBoundingClientRect();
  Object.assign(pop.style, { position: "fixed", right: "auto", top: Math.max(8, Math.min(r.bottom + 4, innerHeight - pop.offsetHeight - 8)) + "px", left: Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + "px" }); }
/* rename files from their category + place in the order, e.g. "Building 1 - Roof - North slope 03.jpg" */
const STYLES = [
  { id: "cat", label: "Category, then number", ex: "Building 1 - Roof - North slope 03.jpg", note: "Numbered 01, 02… inside each category, in your photo order." },
  { id: "ordcat", label: "Order number, then category", ex: "007 Building 1 - Roof - North slope.jpg", note: "Files sort in your exact photo order in any folder or ZIP." },
  { id: "last", label: "Last level only, then number", ex: "North slope 03.jpg", note: "Shorter names — the folders in the ZIP already show the rest." },
  { id: "ord", label: "Order number only", ex: "007.jpg", note: "" }];
function plannedNames(list, style, prefix) {
  const all = ctx.photos, pad = String(all.length).length < 3 ? 3 : String(all.length).length, byCat = {}, catTotals = {};
  list.forEach(p => { const k = p.category || ""; catTotals[k] = (catTotals[k] || 0) + 1; });
  const used = new Set(), pre = cleanSeg(prefix || "").replace(/[\\:*?"<>|]/g, "");
  return list.map(p => {
    const k = p.category || "", n = byCat[k] = (byCat[k] || 0) + 1, np = String(n).padStart(Math.max(2, String(catTotals[k]).length), "0");
    const ext = (((p.name || "").match(/\.[a-z0-9]{2,5}$/i) || [".jpg"])[0]).toLowerCase(), ord = String(all.indexOf(p) + 1).padStart(pad, "0");
    const path = segs(p.category).join(" - ") || "Photo", last = lastSeg(p.category) || "Photo";
    let base = style === "cat" ? `${path} ${np}` : style === "ordcat" ? `${ord} ${segs(p.category).join(" - ") || "Photo"}` : style === "last" ? `${last} ${np}` : ord;
    base = [pre, base].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "").trim();
    let nm = base + ext, i = 2; while (used.has(nm.toLowerCase())) nm = `${base} (${i++})${ext}`; used.add(nm.toLowerCase());
    return { p, nm };
  });
}
function renameByLocation(shown, filt, sel) {
  const scopes = [{ id: "all", label: `All ${ctx.photos.length} photos` }];
  if (filt && shown.length && shown.length < ctx.photos.length) scopes.push({ id: "shown", label: `Only the ${shown.length} photos showing now` });
  if (sel.size) scopes.push({ id: "sel", label: `Only the ${sel.size} selected photo${sel.size === 1 ? "" : "s"}` });
  let style = ctx.nameStyle || "cat", scope = sel.size ? "sel" : "all", prefix = ctx.namePrefix || "";
  const listFor = () => scope === "sel" ? ctx.photos.filter(p => sel.has(p.id)) : scope === "shown" ? shown : ctx.photos;
  modal({ title: "Rename files by location", wide: true,
    body: `<p class="sub" style="margin:0 0 12px">Names follow each photo’s category and its place in your photo order. Your client sees these names when they download.</p>
      <div class="f"><b style="font-size:13px">Name style</b><div class="nstyles">${STYLES.map(x => `<label class="nstyle"><input type="radio" name="nst" value="${x.id}" ${x.id === style ? "checked" : ""}><span><b>${x.label}</b><code>${esc(x.ex)}</code>${x.note ? `<small>${x.note}</small>` : ""}</span></label>`).join("")}</div></div>
      <div class="grid2" style="margin-top:12px"><label class="f">Start every name with <small>(optional)</small><input id="nPre" value="${esc(prefix)}" placeholder="e.g. 2026-501 or Smith Roof"></label>
      ${scopes.length > 1 ? `<label class="f">Which photos<select class="in" id="nScope">${scopes.map(x => `<option value="${x.id}" ${x.id === scope ? "selected" : ""}>${x.label}</option>`).join("")}</select></label>` : "<span></span>"}</div>
      <div class="f" style="margin-top:12px"><b style="font-size:13px">Preview</b><div id="nPrev" class="nprev"></div></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn pri" id="nGo">Rename files</button>`,
    onMount: (ov, close) => {
      const prev = () => { const plan = plannedNames(listFor(), style, prefix), ch = plan.filter(x => x.nm !== x.p.name);
        $("#nPrev", ov).innerHTML = `<div class="mini" style="margin-bottom:6px">${ch.length ? `${ch.length} of ${plan.length} file${plan.length === 1 ? "" : "s"} will change` : "All names already match"}</div><table><tbody>${plan.slice(0, 60).map(x => `<tr class="${x.nm === x.p.name ? "same" : ""}"><td>${esc(x.p.name || "")}</td><td>→</td><td><b>${esc(x.nm)}</b></td></tr>`).join("")}</tbody></table>${plan.length > 60 ? `<div class="mini">…and ${plan.length - 60} more</div>` : ""}`;
        $("#nGo", ov).disabled = !ch.length; $("#nGo", ov).textContent = ch.length ? `Rename ${ch.length} file${ch.length === 1 ? "" : "s"}` : "Nothing to rename"; };
      ov.addEventListener("change", e => { if (e.target.name === "nst") style = e.target.value; if (e.target.id === "nScope") scope = e.target.value; prev(); });
      $("#nPre", ov).oninput = e => { prefix = e.target.value; prev(); };
      $("#nGo", ov).onclick = async () => { const plan = plannedNames(listFor(), style, prefix).filter(x => x.nm !== x.p.name); if (!plan.length) return;
        $("#nGo", ov).disabled = true; $("#nGo", ov).textContent = "Renaming…"; const old = {}; plan.forEach(x => old[x.p.id] = x.p.name || "");
        try { await fb.putMany(plan.map(x => ({ path: `reports/${ctx.id}/photos/${x.p.id}`, data: { ...x.p, name: x.nm } }))); plan.forEach(x => x.p.name = x.nm);
          ctx.nameUndo = old; ctx.nameStyle = style; ctx.namePrefix = prefix; close(); toast(`Renamed ${plan.length} file${plan.length === 1 ? "" : "s"}`); if (ctx.R.shared) publishSoon(); drawTab(); }
        catch (er) { $("#nGo", ov).disabled = false; prev(); toast("Couldn’t rename — check your connection"); } };
      prev(); } });
}
async function setHidden(list, h) {
  if (!list.length) return; const was = list.map(p => p.hidden); list.forEach(p => p.hidden = h);
  try { await fb.putMany(list.map(p => ({ path: `reports/${ctx.id}/photos/${p.id}`, data: { ...p, hidden: h } })));
    toast(`${list.length === 1 ? "Photo" : list.length + " photos"} ${h ? "hidden from" : "shown to"} your client${ctx.R.shared ? "" : " (once you share)"}`); if (ctx.R.shared) publishSoon(); }
  catch (er) { list.forEach((p, i) => p.hidden = was[i]); toast("Couldn’t save — check your connection"); }
}
function addCat(path) { if (!path) return; ctx.R.catList = [...new Set([...(ctx.R.catList || []), path])]; change(false); }
function tabPhotos(box) {
  const R = ctx.R, ps = ctx.photos, f = ctx.filt, nodes = allNodes(), noFilt = !f.size;
  [...f].forEach(k => { if (!k.startsWith("_") && !nodes.includes(k)) f.delete(k); });
  const shown = ps.filter(p => inFilt(p, f));
  const counts = {}; ps.forEach(p => { const a = segs(p.category); for (let i = 1; i <= a.length; i++) { const k = a.slice(0, i).join(SEP); counts[k] = (counts[k] || 0) + 1; } });
  const one = f.size === 1 && ![...f][0].startsWith("_") ? [...f][0] : "";
  const tnode = n => { const kids = childrenOf(n, nodes), on = f.has(n), implied = !on && [...f].some(k => k !== n && !k.startsWith("_") && under(n, k)), closed = ctx.closed.has(n);
    return `<div class="tnode" style="--d:${segs(n).length - 1}"><button class="tw" data-tog="${esc(n)}" ${kids.length ? "" : 'disabled aria-hidden="true"'} aria-label="${closed ? "Expand" : "Collapse"}">${kids.length ? (closed ? "▸" : "▾") : ""}</button><label class="tchk"><input type="checkbox" data-f="${esc(n)}" ${on || implied ? "checked" : ""} ${implied ? "disabled" : ""}><span class="tn">${esc(lastSeg(n))}</span><span class="n">${counts[n] || 0}</span></label><button class="tmore" data-nm="${esc(n)}" aria-label="Options for ${esc(lastSeg(n))}">⋯</button></div>${kids.length && !closed ? kids.map(tnode).join("") : ""}`; };
  const unc = ps.filter(p => !p.category).length, hid = ps.filter(p => p.hidden).length;
  for (const id of [...ctx.sel]) if (!ps.some(p => p.id === id)) ctx.sel.delete(id);
  const sel = ctx.sel;
  box.innerHTML = `<div class="drop" id="drop"><b>Drop photos here</b>or <label class="btn sm pri" style="margin:6px 4px 0">${ico("up")} Choose photos<input type="file" id="pIn" accept="image/*" multiple hidden></label><label class="btn sm" style="margin:6px 4px 0">${ico("up")} Choose a folder<input type="file" id="pDir" webkitdirectory directory multiple hidden></label>
    <div class="row" style="justify-content:center;margin-top:10px;font-size:13px"><label class="chk" style="font-size:13px;margin-right:12px"><input type="checkbox" id="byFolder" ${ctx.byFolder !== false ? "checked" : ""}> Sort into categories by folder name</label>Otherwise put them in <select class="in" id="upCat" style="width:auto;min-height:32px;font-size:13px"><option value="">No category</option>${catsInUse().map(c => `<option value="${esc(c)}" ${ctx.upCat === c ? "selected" : ""}>${esc(nice(c))}</option>`).join("")}</select></div>
    <p class="mini">Full-resolution originals are kept for download; the report uses a sharp web copy. JPEG, PNG and WebP work best.</p><div class="queue" id="queue" data-rid="${ctx.id}"></div></div>
   ${ps.length || nodes.length ? `<div class="phwrap"><aside class="ctree"><div class="ctree-h"><b>Categories</b><button class="btn sm" id="catNew">+ New</button></div>
     <label class="tchk tall"><input type="checkbox" data-f="_all" ${noFilt ? "checked" : ""}><span class="tn">All photos</span><span class="n">${ps.length}</span></label>
     <div class="tlist">${childrenOf("", nodes).map(tnode).join("") || '<p class="mini" style="padding:4px 8px">No categories yet. Upload folders or click + New.</p>'}</div>
     ${unc || hid ? `<div class="tsep"></div>${unc ? `<label class="tchk"><input type="checkbox" data-f="_none" ${f.has("_none") ? "checked" : ""}><span class="tn">No category</span><span class="n">${unc}</span></label>` : ""}${hid ? `<label class="tchk"><input type="checkbox" data-f="_hidden" ${f.has("_hidden") ? "checked" : ""}><span class="tn">Hidden</span><span class="n">${hid}</span></label>` : ""}` : ""}
     <p class="mini" style="margin:10px 8px 0">Tick as many as you like to filter. ⋯ to rename or add subcategories.</p></aside><div class="phmain">
    ${hid ? `<div class="hidnote">${ico("eye")}<span><b>${hid} photo${hid === 1 ? " is" : "s are"} hidden</b> from your client.</span><button class="btn sm" data-hidview>${f.has("_hidden") && f.size === 1 ? "Show all photos" : "See hidden photos"}</button><button class="btn sm pri" data-unhideall>Unhide all ${hid}</button></div>` : ""}
    <div class="row" style="margin:0 0 10px;gap:6px">${noFilt ? `<span class="sub">Showing all ${ps.length} photos</span>` : `<span class="sub">Showing ${shown.length} of ${ps.length}:</span><div class="chips">${[...f].map(k => `<button class="chip on" data-unf="${esc(k)}" aria-label="Remove filter">${k === "_none" ? "No category" : k === "_hidden" ? "Hidden" : esc(nice(k))} ✕</button>`).join("")}</div><button class="btn sm ghost" data-unf="_all">Clear filters</button>`}
    <span class="spacer"></span><button class="btn sm" id="selAll">${sel.size && shown.length && shown.every(p => sel.has(p.id)) ? "Clear selection" : "Select all"}</button>${(ctx.undo || []).length ? `<button class="btn sm" id="undoOrd" title="Put the photos back in the order before your last change">↶ Undo order</button>` : ""}${ctx.nameUndo ? `<button class="btn sm" id="undoNames">↶ Undo rename</button>` : ""}${ctx.sortUndo ? `<button class="btn sm" id="undoAuto">↶ Undo auto-sort</button>` : ""}<button class="btn sm" id="autoSort" title="Sort photos into categories from the drone's flight data and the pictures themselves">Auto-sort…</button><button class="btn sm" id="nameAll" title="Rename files to match their category and place in the order">Rename files…</button><button class="btn sm" id="sortBtn">Sort…</button></div>
    ${sel.size ? `<div class="bulk"><b>${sel.size} selected</b><button class="btn sm" id="bMove">Move to category…</button>
     ${(() => { const sp = ps.filter(p => sel.has(p.id)), nh = sp.filter(p => p.hidden).length; return `${nh < sp.length ? `<button class="btn sm" id="bHide">Hide from client</button>` : ""}${nh ? `<button class="btn sm ${nh === sp.length ? "pri" : ""}" id="bShow">${ico("eye")} Unhide${nh < sp.length ? ` ${nh} hidden` : ""}</button>` : ""}`; })()}${(R.findings || []).length ? `<select class="in" id="bFind"><option value="">Add to finding…</option>${R.findings.map((f, i) => `<option value="${esc(f.id)}">${i + 1}. ${esc(f.title || "Finding")}</option>`).join("")}</select>` : ""}
     <button class="btn sm" id="bOrd">Move in order…</button><button class="btn sm" id="bRen">Rename…</button><span class="spacer"></span><button class="btn sm danger" id="bDel">Delete</button><button class="btn sm" id="bClr">Done</button></div>` : ""}
    <div class="pgrid" id="pgrid">${shown.map(p => `<div class="ph ${sel.has(p.id) ? "picked" : ""} ${p.hidden ? "is-hid" : ""}" data-p="${esc(p.id)}" draggable="true"><input type="checkbox" class="sel" ${sel.has(p.id) ? "checked" : ""} aria-label="Select photo"><img loading="lazy" src="${esc(p.thumbUrl)}" alt="${esc(p.caption || p.name)}">
     <div class="tags">${p.id === R.coverPhotoId ? "<span>Cover</span>" : ""}${(R.findings || []).some(f => (f.photoIds || []).includes(p.id)) ? "<span>Finding</span>" : ""}</div>
     <button class="eyeb ${p.hidden ? "on" : ""}" data-eye title="${p.hidden ? "Hidden from the client — click to show it" : "Hide from the client"}" aria-label="${p.hidden ? "Unhide this photo" : "Hide this photo from the client"}">${p.hidden ? `${ico("eye")}<span>Hidden · Unhide</span>` : ico("eye")}</button>
     <div class="mv"><button class="mvb" data-mv="-1" aria-label="Move earlier" title="Move earlier">‹</button><button class="mvb" data-mv="1" aria-label="Move later" title="Move later">›</button></div>
     <div class="cap"><b>${ps.indexOf(p) + 1}</b> ${esc(p.caption || lastSeg(p.category) || p.name)}</div></div>`).join("")}</div>${!shown.length ? `<div class="empty">${ps.length ? "No photos match these filters." : "No photos yet — upload some above."}</div>` : ""}</div></div>` : ctx.loaded ? `<div class="empty"><b>No photos yet</b>Upload the inspection photos to start building the report.</div>` : `<div class="empty">Loading photos…</div>`}`;
  drawQueue(ctx.id);
  const drop = $("#drop");
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); drop.classList.add("over"); } }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove("over")));
  drop.addEventListener("drop", async e => { if (!e.dataTransfer.files.length && !e.dataTransfer.items?.length) return; e.preventDefault(); startUpload(await filesFromDrop(e.dataTransfer)); });
  $("#pIn").onchange = e => { startUpload([...e.target.files]); e.target.value = ""; };
  $("#pDir").onchange = e => { startUpload([...e.target.files]); e.target.value = ""; };
  $("#byFolder").onchange = e => ctx.byFolder = e.target.checked;
  $("#upCat").onchange = e => ctx.upCat = e.target.value;
  box.onclick = async e => {
    const uf = e.target.closest("[data-unf]"); if (uf) { uf.dataset.unf === "_all" ? f.clear() : f.delete(uf.dataset.unf); return tabPhotos(box); }
    const tg = e.target.closest("[data-tog]"); if (tg) { const n = tg.dataset.tog; ctx.closed.has(n) ? ctx.closed.delete(n) : ctx.closed.add(n); return tabPhotos(box); }
    if (e.target.closest("#catNew")) return addCatsModal();
    const nm = e.target.closest("[data-nm]"); if (nm) { const n = nm.dataset.nm, name = lastSeg(n), parent = segs(n).slice(0, -1).join(SEP);
      return menu(nm, [
        { label: "Add a subcategory", fn: () => addCatsModal(n) },
        { label: "Rename", fn: async () => { const v = cleanSeg(prompt(`Rename “${name}” to:`, name)); if (!v || v === name) return; const to = parent ? parent + SEP + v : v;
          if (nodes.includes(to) && !confirm(`“${nice(to)}” already exists. Merge them?`)) return;
          try { const k = await remapCats(n, c => to + c.slice(n.length)); if (ctx.closed.delete(n)) ctx.closed.add(to); toast(`Renamed to “${v}”${k ? ` (${k} photo${k === 1 ? "" : "s"})` : ""}`); tabPhotos(box); } catch (er) { toast("Couldn’t rename — check your connection"); } } },
        { label: "Show only this", fn: () => { f.clear(); f.add(n); tabPhotos(box); } },
        { label: "Select its photos", fn: () => { ctx.photos.forEach(p => under(p.category, n) && sel.add(p.id)); tabPhotos(box); } },
        "hr",
        { label: `Remove “${name}”`, danger: true, fn: async () => { const k = counts[n] || 0; if (!await confirmBox(`Remove the category “${name}”?`, k ? `No photos are deleted. Its ${k} photo${k === 1 ? "" : "s"}${childrenOf(n, nodes).length ? " and subcategories" : ""} move up to ${parent ? `“${lastSeg(parent)}”` : "the top level"}.` : "It’s empty, so nothing else changes.", "Remove")) return;
          try { await remapCats(n, c => [parent, c.slice(n.length + SEP.length)].filter(Boolean).join(SEP)); toast(`Removed “${name}”`); tabPhotos(box); } catch (er) { toast("Couldn’t remove — check your connection"); } } }
      ]), placePop(nm); }
    const eye = e.target.closest("[data-eye]"); if (eye) { const p = ctx.photos.find(x => x.id === eye.closest("[data-p]").dataset.p); if (p) { await setHidden([p], !p.hidden); tabPhotos(box); } return; }
    const mv = e.target.closest("[data-mv]"); if (mv) { const id = mv.closest("[data-p]").dataset.p, i = shown.findIndex(p => p.id === id), d = +mv.dataset.mv, nb = shown[i + d];
      if (!nb) return toast(d < 0 ? "Already first" : "Already last"); const ids = sel.has(id) && sel.size > 1 ? ctx.photos.filter(p => sel.has(p.id)).map(p => p.id) : [id];
      if (ids.includes(nb.id)) return; return moveIds(ids, nb.id, d > 0); }
    if (e.target.closest("#nameAll")) return renameByLocation(shown, f.size ? [...f] : null, sel);
    if (e.target.closest("#autoSort")) return autoSortModal();
    if (e.target.closest("#undoAuto")) return undoAutoSort();
    if (e.target.closest("#undoNames")) { const prev = ctx.nameUndo; ctx.nameUndo = null; const list = ctx.photos.filter(p => p.id in prev);
      try { await fb.putMany(list.map(p => ({ path: `reports/${ctx.id}/photos/${p.id}`, data: { ...p, name: prev[p.id] } }))); list.forEach(p => p.name = prev[p.id]); toast(`Put back ${list.length} file name${list.length === 1 ? "" : "s"}`); if (ctx.R.shared) publishSoon(); } catch (er) { ctx.nameUndo = prev; toast("Couldn’t undo — check your connection"); }
      return tabPhotos(box); }
    if (e.target.closest("#undoOrd")) { const prev = ctx.undo.pop(); const byId = Object.fromEntries(ctx.photos.map(p => [p.id, p])); const arr = prev.map(id => byId[id]).filter(Boolean); ctx.photos.forEach(p => { if (!prev.includes(p.id)) arr.push(p); }); return reorder(arr, true); }
    const bo = e.target.closest("#bOrd"); if (bo) { const ids = ctx.photos.filter(p => sel.has(p.id)).map(p => p.id), n = ids.length;
      menu(bo, [{ label: `Move to the start`, fn: () => moveIds(ids, null, false) }, { label: `Move to the end`, fn: () => moveIds(ids, null, true) },
        { label: "Move to before photo #…", fn: () => { const k = parseInt(prompt(`Put the ${n > 1 ? n + " selected photos" : "selected photo"} before which photo number? (1–${ctx.photos.length})`), 10); if (!k) return; const t = ctx.photos[Math.min(Math.max(k, 1), ctx.photos.length) - 1]; if (!t || ids.includes(t.id)) return toast("Pick a photo that isn’t selected"); moveIds(ids, t.id, false); } },
        { label: "Move to after photo #…", fn: () => { const k = parseInt(prompt(`Put the ${n > 1 ? n + " selected photos" : "selected photo"} after which photo number? (1–${ctx.photos.length})`), 10); if (!k) return; const t = ctx.photos[Math.min(Math.max(k, 1), ctx.photos.length) - 1]; if (!t || ids.includes(t.id)) return toast("Pick a photo that isn’t selected"); moveIds(ids, t.id, true); } }]); return; }
    const ph = e.target.closest("[data-p]");
    if (ph) {
      const id = ph.dataset.p;
      if (e.target.classList.contains("sel") || sel.size) {
        if (e.shiftKey && ctx.lastSel) { const ids = shown.map(p => p.id), a = ids.indexOf(ctx.lastSel), b = ids.indexOf(id); ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => sel.add(x)); }
        else sel.has(id) ? sel.delete(id) : sel.add(id);
        ctx.lastSel = id; return tabPhotos(box);
      }
      return lightbox(id, shown.map(p => p.id));
    }
    if (e.target.closest("#selAll")) { if (shown.every(p => sel.has(p.id)) && sel.size) sel.clear(); else shown.forEach(p => sel.add(p.id)); return tabPhotos(box); }
    if (e.target.closest("#bClr")) { sel.clear(); return tabPhotos(box); }
    if (e.target.closest("#bMove")) { const n = sel.size, first = ctx.photos.find(p => sel.has(p.id)); const c = await catPicker(`Move ${n} photo${n > 1 ? "s" : ""}`, first?.category || one); if (c === null) return;
      try { await fb.putMany([...sel].map(id => ctx.photos.find(p => p.id === id)).filter(Boolean).map(p => ({ path: `reports/${ctx.id}/photos/${p.id}`, data: { ...p, category: c } }))); toast(c ? `Moved ${n} to ${nice(c)}` : "Removed from categories"); sel.clear(); if (ctx.R.shared) publishSoon(); } catch (er) { toast("Couldn’t move — check your connection"); } return; }
    if (e.target.closest("#bHide") || e.target.closest("#bShow")) { const h = !!e.target.closest("#bHide"); await setHidden(ctx.photos.filter(p => sel.has(p.id) && !!p.hidden !== h), h); sel.clear(); return tabPhotos(box); }
    if (e.target.closest("[data-hidview]")) { if (f.has("_hidden") && f.size === 1) f.clear(); else { f.clear(); f.add("_hidden"); } return tabPhotos(box); }
    if (e.target.closest("[data-unhideall]")) { const list = ctx.photos.filter(p => p.hidden); await setHidden(list, false); f.delete("_hidden"); return tabPhotos(box); }
    if (e.target.closest("#bRen")) {
      const sel2 = ctx.photos.filter(p => sel.has(p.id)); const base = prompt(`Name for these ${sel2.length} photos (they’ll be numbered, e.g. “North slope 01”):`, lastSeg(one))?.trim(); if (!base) return;
      const pad = String(sel2.length).length < 2 ? 2 : String(sel2.length).length, clean = base.replace(/[\\/:*?"<>|]/g, "");
      try { await fb.putMany(sel2.map((p, i) => { const ext = ((p.name || "").match(/\.[a-z0-9]{2,5}$/i) || [".jpg"])[0]; return { path: `reports/${ctx.id}/photos/${p.id}`, data: { ...p, name: `${clean} ${String(i + 1).padStart(pad, "0")}${ext}` } }; })); toast(`Renamed ${sel2.length} photo${sel2.length > 1 ? "s" : ""}`); sel.clear(); if (ctx.R.shared) publishSoon(); }
      catch (er) { toast("Couldn’t rename — check your connection"); }
      return;
    }
    if (e.target.closest("#bDel")) { const n = sel.size; if (!await confirmBox(`Delete ${n} photo${n > 1 ? "s" : ""}?`, "The photos and their original files are removed permanently.", "Delete", true)) return; await deletePhotos([...sel]); sel.clear(); toast(`Deleted ${n} photo${n > 1 ? "s" : ""}`); return; }
    const sb = e.target.closest("#sortBtn"); if (sb) menu(sb, [{ label: "Sort by file name", fn: () => reorder([...ctx.photos].sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { numeric: true }))) }, { label: "Sort by time taken", fn: () => reorder([...ctx.photos].sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0))) }, { label: "Group by category", fn: () => { const cs = catsInUse(); reorder([...ctx.photos].sort((a, b) => (a.category ? cs.indexOf(a.category) : 999) - (b.category ? cs.indexOf(b.category) : 999) || (a.order ?? 0) - (b.order ?? 0))); } }, { label: "Group by category, then file name", fn: () => { const cs = catsInUse(); reorder([...ctx.photos].sort((a, b) => (a.category ? cs.indexOf(a.category) : 999) - (b.category ? cs.indexOf(b.category) : 999) || (a.name || "").localeCompare(b.name || "", undefined, { numeric: true }))); } }, { label: "Reverse the order", fn: () => reorder([...ctx.photos].reverse()) }]);
  };
  box.onchange = async e => {
    const fc = e.target.closest("[data-f]"); if (fc) { const k = fc.dataset.f; if (k === "_all") f.clear(); else if (fc.checked) { [...f].forEach(x => { if (!x.startsWith("_") && !k.startsWith("_") && under(x, k)) f.delete(x); }); f.add(k); } else f.delete(k); return tabPhotos(box); }
    if (e.target.id === "bFind" && e.target.value) { const f = ctx.R.findings.find(x => x.id === e.target.value); f.photoIds = [...new Set([...(f.photoIds || []), ...ctx.photos.filter(p => sel.has(p.id)).map(p => p.id)])]; change(); toast(`Added ${sel.size} photo${sel.size > 1 ? "s" : ""} to “${f.title || "finding"}”`); sel.clear(); tabPhotos(box); }
  };
  // drag to reorder — works in any view; drop on the left or right half of a photo; selected photos move together
  const grid = $("#pgrid"); if (!grid) return; let drag = null, tgt = null;
  const clear = () => $$(".ph", grid).forEach(x => x.classList.remove("dropbefore", "dropafter"));
  grid.addEventListener("dragstart", e => { const p = e.target.closest("[data-p]"); if (!p) return; const id = p.dataset.p;
    drag = sel.has(id) && sel.size > 1 ? ctx.photos.filter(x => sel.has(x.id)).map(x => x.id) : [id];
    drag.forEach(d => grid.querySelector(`[data-p="${d}"]`)?.classList.add("dragging")); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id);
    if (drag.length > 1) { const g = document.createElement("div"); g.className = "dragcount"; g.textContent = `${drag.length} photos`; document.body.appendChild(g); e.dataTransfer.setDragImage(g, 20, 20); setTimeout(() => g.remove()); } });
  grid.addEventListener("dragend", () => { drag = tgt = null; $$(".ph", grid).forEach(x => x.classList.remove("dragging")); clear(); });
  grid.addEventListener("dragover", e => { if (!drag) return; e.preventDefault(); const p = e.target.closest("[data-p]"); if (!p || drag.includes(p.dataset.p)) { tgt = null; return clear(); }
    const r = p.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2; if (tgt && tgt.id === p.dataset.p && tgt.after === after) return;
    tgt = { id: p.dataset.p, after }; clear(); p.classList.add(after ? "dropafter" : "dropbefore"); });
  grid.addEventListener("drop", e => { if (!drag) return; e.preventDefault(); const t = tgt, ids = drag; clear(); if (t) moveIds(ids, t.id, t.after); });
}
/* move photos (kept in their current order) to just before/after another photo, or to the start/end when target is null */
function moveIds(ids, targetId, after) {
  const set = new Set(ids), moving = ctx.photos.filter(p => set.has(p.id)), rest = ctx.photos.filter(p => !set.has(p.id));
  let at; if (targetId == null) at = after ? rest.length : 0; else { const k = rest.findIndex(p => p.id === targetId); if (k < 0) return; at = k + (after ? 1 : 0); }
  rest.splice(at, 0, ...moving); reorder(rest);
}
async function reorder(arr, isUndo) {
  if (arr.length === ctx.photos.length && arr.every((p, i) => p === ctx.photos[i])) return;
  if (!isUndo) ctx.undo = [...(ctx.undo || []), ctx.photos.map(p => p.id)].slice(-30);
  const ch = arr.map((p, i) => ({ p, i })).filter(({ p, i }) => p.order !== i);
  arr.forEach((p, i) => p.order = i); ctx.photos = arr; drawTab();
  try { await fb.putMany(ch.map(({ p }) => ({ path: `reports/${ctx.id}/photos/${p.id}`, data: p }))); if (ctx.R.shared) publishSoon(); } catch (e) { toast("Couldn’t save the new order"); }
}
/* dropped folders: walk every subfolder and remember each file's path */
export function filesFromDrop(dt) {
  const entries = [...(dt.items || [])].filter(i => i.kind === "file").map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.some(en => en.isDirectory)) return Promise.resolve([...dt.files]);
  const out = [];
  const walk = async (en, path) => {
    if (en.isFile) { const f = await new Promise((res, rej) => en.file(res, rej)); f._sgPath = path + f.name; out.push(f); return; }
    const rd = en.createReader(); let batch;
    do { batch = await new Promise((res, rej) => rd.readEntries(res, rej)); for (const c of batch) await walk(c, path + en.name + "/"); } while (batch.length);
  };
  return (async () => { for (const en of entries) await walk(en, ""); return out; })();
}
const folderOf = f => { const p = (f._sgPath || f.webkitRelativePath || "").split("/"); return p.length > 1 ? p[p.length - 2] : ""; };
const dirsOf = f => (f._sgPath || f.webkitRelativePath || "").split("/").slice(0, -1);
const prettyFolder = n => String(n).replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\w/, c => c.toUpperCase());
function startUpload(files) {
  files = [...files].filter(f => !/^\./.test(f.name) && !/^thumbs\.db$/i.test(f.name));
  const imgs = files.filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|tiff?)$/i.test(f.name)); const other = files.length - imgs.length;
  if (other) toast(`${other} non-photo file${other > 1 ? "s" : ""} skipped — add videos and PDFs on the Files & links tab`);
  // keep photos grouped the way they were on disk: each folder becomes its own category.
  // When everything sits inside one shared top folder that has subfolders, the top folder is dropped from the name
  // (Job 501/Building 1/North slope → "Building 1 / North slope").
  if (ctx.byFolder !== false) {
    const ds = imgs.map(dirsOf), withDir = ds.filter(d => d.length);
    if (withDir.length) {
      const top = withDir[0][0], shared = withDir.length === imgs.length && withDir.every(d => d[0] === top) && withDir.some(d => d.length > 1);
      imgs.forEach((f, i) => { const d = shared ? ds[i].slice(1) : ds[i]; const name = (d.length ? d : shared ? [top] : []).map(prettyFolder).join(" / "); if (name) f._sgCat = name; });
      const n = new Set(imgs.map(f => f._sgCat).filter(Boolean)).size;
      toast(`Keeping your folders: ${imgs.length} photos in ${n} categor${n === 1 ? "y" : "ies"}`);
    }
  }
  if (!imgs.length) return;
  const start = ctx.photos.reduce((m, p) => Math.max(m, (p.order ?? 0) + 1), 0) + (queues[ctx.id] || []).filter(x => x.state !== "done").length;
  const rid = ctx.id; enqueue(rid, imgs, start, ctx.upCat || "", () => { if (ctx?.id === rid) { toast("All photos uploaded"); if ((ctx.R.stage || 0) < 2) setStage(2); } });
}
async function deletePhotos(ids) {
  const R = ctx.R, rid = ctx.id;
  for (const id of ids) { const p = ctx.photos.find(x => x.id === id); if (!p) continue;
    await Promise.all((p.paths || []).map(path => fb.removeFile(path).catch(() => {}))); await fb.remove(`reports/${rid}/photos/${id}`); }
  R.findings?.forEach(f => f.photoIds = (f.photoIds || []).filter(x => !ids.includes(x)));
  if (ids.includes(R.coverPhotoId)) R.coverPhotoId = "";
  for (const s of R.sections || []) { (s.items || []).forEach(i => { if (ids.includes(i.photoId)) i.photoId = ""; }); if (ids.includes(s.mainId)) s.mainId = ""; (s.markers || []).forEach(m => { if (ids.includes(m.photoId)) m.photoId = ""; }); (s.pairs || []).forEach(p => { if (ids.includes(p.a)) p.a = ""; if (ids.includes(p.b)) p.b = ""; }); }
  change();
}
function lightbox(id, order) {
  let i = order.indexOf(id);
  const lb = document.createElement("div"); lb.className = "lightbox"; document.body.appendChild(lb);
  const close = () => { lb.remove(); document.removeEventListener("keydown", key); drawTab(); };
  const key = e => { if (e.key === "Escape") return close(); if (e.target.matches("input,textarea,select")) return; if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); };
  const go = d => { i = (i + d + order.length) % order.length; draw(); };
  document.addEventListener("keydown", key);
  const draw = () => {
    const p = ctx.photos.find(x => x.id === order[i]); if (!p) return close(); const R = ctx.R;
    lb.innerHTML = `<div class="stage"><img src="${esc(p.webUrl)}" alt="${esc(p.caption || p.name)}">${order.length > 1 ? `<button class="nav prev" data-go="-1" aria-label="Previous">‹</button><button class="nav next" data-go="1" aria-label="Next">›</button>` : ""}</div>
     <div class="side-ed"><div class="row"><h2 style="margin-right:auto">Photo <input id="lbPos" class="posin" type="number" min="1" max="${ctx.photos.length}" value="${ctx.photos.indexOf(p) + 1}" aria-label="Position in the order" title="Type a number to move this photo there"> <small class="sub">of ${ctx.photos.length}</small></h2><button class="icon-btn" data-x aria-label="Close">${ico("x")}</button></div>
      <label class="f">File name <small>(used when your client downloads it)</small><input id="lbName" value="${esc(p.name || "")}"></label>
      <label class="f">Caption<textarea id="lbCap" rows="3" placeholder="What does this photo show?">${esc(p.caption || "")}</textarea></label>
      <div id="lbCatEd"></div>
      ${isFix(p) ? `<div class="fixnote">You corrected this: auto-sort had it in <b>${esc(nice(p.sortAuto))}</b>. Auto-sort learns from this.</div>` : ""}
      ${p.sortWhy ? `<details class="whybox"><summary>${isFix(p) ? "What auto-sort went by" : "Why auto-sort put it here"}</summary>${whyHTML(p.sortWhy)}</details>` : ""}
      <label class="chk"><input type="checkbox" id="lbCov" ${p.id === R.coverPhotoId ? "checked" : ""}> Use as the cover photo</label>
      <label class="chk"><input type="checkbox" id="lbHid" ${p.hidden ? "checked" : ""}> Hide from the client <small class="sub">(untick to show it again)</small></label>
      ${(R.findings || []).length ? `<div><div class="sub" style="font-weight:600;margin-bottom:6px">Shown in findings</div>${R.findings.map((f, k) => `<label class="chk" style="margin-bottom:4px"><input type="checkbox" data-fid="${esc(f.id)}" ${(f.photoIds || []).includes(p.id) ? "checked" : ""}> ${k + 1}. ${esc(f.title || "Finding")}</label>`).join("")}</div>` : ""}
      <p class="mini">${esc(p.name)} · ${p.w}×${p.h} · ${fmtSize(p.size || 0)}</p>
      <div class="row"><a class="btn sm" href="${esc(p.origUrl)}" target="_blank" rel="noopener">${ico("dl")} Original</a><span class="spacer"></span><button class="btn sm danger" id="lbDel">Delete photo</button></div>
      <p class="mini">Tip: ← and → move between photos.</p></div>`;
    $("#lbPos", lb).onchange = e => { const cur = ctx.photos.findIndex(x => x.id === p.id), k = Math.min(Math.max(parseInt(e.target.value, 10) || cur + 1, 1), ctx.photos.length) - 1; if (k === cur) return draw();
      const others = ctx.photos.filter(x => x.id !== p.id), t = others[Math.min(k, others.length - 1)]; if (!t) return draw(); moveIds([p.id], t.id, k > others.length - 1); toast(`Moved to #${k + 1}`); draw(); };
    $("#lbPos", lb).onkeydown = e => { if (e.key === "Enter") e.target.blur(); e.stopPropagation(); };
    $("#lbCap", lb).oninput = e => { p.caption = e.target.value; savePhoto(p); };
    $("#lbName", lb).oninput = e => { const ext = ((p.name || "").match(/\.[a-z0-9]{2,5}$/i) || [""])[0]; let v = e.target.value.replace(/[\\/:*?"<>|]/g, "").trim(); p.name = v && ext && !/\.[a-z0-9]{2,5}$/i.test(v) ? v + ext : v || p.name; savePhoto(p); };
    const lbEd = levelEd($("#lbCatEd", lb), p.category, v => { p.category = v; savePhoto(p); lbEd?.commitStd(); });
    $("#lbHid", lb).onchange = e => { p.hidden = e.target.checked; savePhoto(p, true); };
    $("#lbCov", lb).onchange = e => { R.coverPhotoId = e.target.checked ? p.id : ""; change(); };
    $$("[data-fid]", lb).forEach(c => c.onchange = () => { const f = R.findings.find(x => x.id === c.dataset.fid); f.photoIds = c.checked ? [...new Set([...(f.photoIds || []), p.id])] : (f.photoIds || []).filter(x => x !== p.id); change(); });
    $("#lbDel", lb).onclick = async () => { if (!await confirmBox("Delete this photo?", "The photo and its original file are removed permanently.", "Delete", true)) return; await deletePhotos([p.id]); order.splice(i, 1); ctx.photos = ctx.photos.filter(x => x.id !== p.id); if (!order.length) return close(); i = Math.min(i, order.length - 1); draw(); };
  };
  lb.addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (g) go(+g.dataset.go); if (e.target.closest("[data-x]") || e.target.classList.contains("stage")) close(); });
  draw();
}

/* findings */
function photoPicker(f, done) {
  const sel = new Set(f.photoIds || []);
  modal({ title: "Choose photos for this finding", wide: true, body: ctx.photos.length ? `<div class="pgrid" id="pp">${ctx.photos.map((p, i) => `<div class="ph ${sel.has(p.id) ? "picked" : ""}" data-p="${esc(p.id)}"><input type="checkbox" class="sel" ${sel.has(p.id) ? "checked" : ""} tabindex="-1"><img loading="lazy" src="${esc(p.thumbUrl)}" alt=""><div class="cap"><b>${i + 1}</b> ${esc(p.caption || p.category || p.name)}</div></div>`).join("")}</div>` : `<div class="empty">Upload photos first.</div>`,
    foot: `<span class="sub" id="ppN" style="margin-right:auto">${sel.size} selected</span><button class="btn" data-close>Cancel</button><button class="btn pri" id="ppOk">Use these photos</button>`,
    onMount: (ov, close) => {
      ov.querySelector("#pp")?.addEventListener("click", e => { const p = e.target.closest("[data-p]"); if (!p) return; const id = p.dataset.p; sel.has(id) ? sel.delete(id) : sel.add(id); p.classList.toggle("picked", sel.has(id)); p.querySelector("input").checked = sel.has(id); ov.querySelector("#ppN").textContent = sel.size + " selected"; });
      ov.querySelector("#ppOk").onclick = () => { f.photoIds = ctx.photos.filter(p => sel.has(p.id)).map(p => p.id); close(); done(); };
    } });
}
function tabFindings(box) {
  const R = ctx.R; R.findings = R.findings || [];
  const byId = Object.fromEntries(ctx.photos.map((p, i) => [p.id, { ...p, n: i + 1 }]));
  box.innerHTML = `<div class="card card-b" style="margin-bottom:14px"><div class="row" style="margin-bottom:8px"><h3 style="margin-right:auto">Add a finding</h3><button class="btn sm pri" data-tpl="-1">${ico("plus")} Blank finding</button></div>
    <div class="templates">${TEMPLATES.map((t, i) => `<button class="chip" data-tpl="${i}">${esc(t.t)}</button>`).join("")}</div><p class="mini">Templates fill in professional wording you can edit.</p></div>
   <div style="display:flex;flex-direction:column;gap:12px">${R.findings.map((f, i) => { const sv = SG.SEV[f.severity] || SG.SEV.info; return `<div class="finding" data-fi="${i}" style="--sev:${sv.c}">
    <div class="fh"><span class="num">${i + 1}</span><input data-fk="title" value="${esc(f.title)}" placeholder="Finding title" aria-label="Finding title">
     <div class="seg sevseg">${Object.entries(SG.SEV).map(([k, s]) => `<button data-sev="${k}" class="${f.severity === k ? "on" : ""}">${s.t}</button>`).join("")}</div>
     <button class="icon-btn" data-fa="up" aria-label="Move up">▲</button><button class="icon-btn" data-fa="down" aria-label="Move down">▼</button><button class="icon-btn" data-fa="del" aria-label="Delete finding">${ico("x")}</button></div>
    <div class="fb"><label class="f">Location<input data-fk="location" value="${esc(f.location || "")}" placeholder="e.g. North slope, above the garage"></label>
     <label class="f">What was observed<textarea data-fk="detail" rows="3">${esc(f.detail || "")}</textarea></label>
     <label class="f">Recommendation<textarea data-fk="recommendation" rows="2">${esc(f.recommendation || "")}</textarea></label>
     <div><div class="sub" style="font-weight:600;margin-bottom:6px">Photos</div><div class="fphotos">${(f.photoIds || []).map(id => byId[id]).filter(Boolean).map(p => `<div class="fp"><img src="${esc(p.thumbUrl)}" alt="" title="Photo ${p.n}"><button data-fprm="${esc(p.id)}" aria-label="Remove photo">✕</button></div>`).join("")}<button class="btn sm" data-fa="pick" style="height:72px">${ico("img")} ${(f.photoIds || []).length ? "Change" : "Add"} photos</button></div></div></div></div>`; }).join("") || `<div class="card"><div class="empty"><b>No findings yet</b>Add what you saw — each finding can show its own photos.</div></div>`}</div>`;
  box.oninput = e => { const c = e.target.closest("[data-fi]"); if (c && e.target.dataset.fk) { R.findings[+c.dataset.fi][e.target.dataset.fk] = e.target.value; change(); } };
  box.onclick = e => {
    const tp = e.target.closest("[data-tpl]"); if (tp) { const t = TEMPLATES[+tp.dataset.tpl]; R.findings.push({ id: uid(), title: t?.t || "", severity: t?.s || "moderate", location: "", detail: t?.d || "", recommendation: t?.r || "", photoIds: [] }); change(); tabFindings(box); drawHeadBits(); const last = $$("[data-fi]", box).at(-1); last.scrollIntoView({ behavior: "smooth", block: "center" }); last.querySelector(t ? "[data-fk=location]" : "[data-fk=title]").focus(); return; }
    const c = e.target.closest("[data-fi]"); if (!c) return; const i = +c.dataset.fi, f = R.findings[i];
    const sv = e.target.closest("[data-sev]"); if (sv) { f.severity = sv.dataset.sev; change(); return tabFindings(box); }
    const pr = e.target.closest("[data-fprm]"); if (pr) { f.photoIds = f.photoIds.filter(x => x !== pr.dataset.fprm); change(); return tabFindings(box); }
    const a = e.target.closest("[data-fa]")?.dataset.fa;
    if (a === "up" && i > 0) [R.findings[i - 1], R.findings[i]] = [R.findings[i], R.findings[i - 1]];
    if (a === "down" && i < R.findings.length - 1) [R.findings[i + 1], R.findings[i]] = [R.findings[i], R.findings[i + 1]];
    if (a === "del") { confirmBox("Delete this finding?", f.title || "Untitled finding", "Delete", true).then(ok => { if (ok) { R.findings.splice(i, 1); change(); tabFindings(box); drawHeadBits(); } }); return; }
    if (a === "pick") return photoPicker(f, () => { change(); tabFindings(box); });
    if (a) { change(); tabFindings(box); }
  };
}

/* files & links */
function tabFiles(box) {
  const R = ctx.R; R.files = R.files || []; R.links = R.links || [];
  box.innerHTML = `<div class="cols"><section class="card"><div class="card-h"><h2>Files</h2><label class="btn sm">${ico("up")} Upload report PDFs<input type="file" id="fMain" accept="application/pdf,.pdf" multiple hidden></label><label class="btn sm pri">${ico("up")} Upload files<input type="file" id="fIn" multiple hidden></label></div><div class="card-b">
    <p class="mini" style="margin:0 0 10px">PDFs, videos, orthomosaics, ZIPs — anything your client should be able to download.</p><div class="queue" id="fq"></div>
    <div class="linked">${R.files.map((f, i) => `<div class="frow" style="position:relative;display:flex;align-items:center;gap:10px;padding:9px 12px;border:1px solid var(--line);border-radius:9px;background:#fff"><span style="width:20px;height:20px;flex:none;display:inline-flex;color:var(--accent)">${ico(f.type === "application/pdf" ? "rep" : "dl").replace("<svg ", '<svg width="20" height="20" ')}</span><span class="grow" style="flex:1;min-width:0"><a class="fname" href="${esc(f.url)}" target="_blank" rel="noopener" style="display:inline;padding:0;border:0;background:none;width:auto;font-weight:700;color:var(--ink);word-break:break-word">${esc(f.name)}</a><br><small class="sub">${fmtSize(f.size || 0)}${(f.autoPdf || f.report) ? (ctx.R.previews?.[f.id] ? " · blurred preview ready" : "") : ""}</small></span>
      ${f.type === "application/pdf" ? `<select class="in fkind ${f.autoPdf ? "is-main" : ""}" data-fkind="${i}" aria-label="What ${esc(f.name)} is"><option value="main" ${f.autoPdf ? "selected" : ""}>Main report</option><option value="report" ${!f.autoPdf && f.report ? "selected" : ""}>Report</option><option value="extra" ${!f.autoPdf && !f.report ? "selected" : ""}>Extra file</option></select>` : ""}
      ${f.type === "application/pdf" ? `<button class="btn sm" data-fmenu="${i}" aria-label="Options for ${esc(f.name)}">⋯</button>` : ""}<button class="icon-btn" data-fdel="${i}" aria-label="Remove file">${ico("x")}</button></div>`).join("") || `<p class="mini" style="margin:0">No files yet. Tip: use <b>PDF → Attach to client page</b> to put the finished report PDF here.</p>`}</div></div></section>
   <section class="card"><div class="card-h"><h2>Links</h2><button class="btn sm" id="lAdd">${ico("plus")} Add link</button></div><div class="card-b">
    <p class="mini" style="margin:0 0 10px">Video tours, 3D models, a shared folder — shown as buttons on the client page.</p>
    <div style="display:flex;flex-direction:column;gap:8px">${R.links.map((l, i) => `<div class="row" data-li="${i}" style="flex-wrap:nowrap"><input class="in" data-lk="label" value="${esc(l.label)}" placeholder="Button text" style="flex:0 0 38%"><input class="in" data-lk="url" value="${esc(l.url)}" placeholder="https://…"><button class="icon-btn" data-ldel aria-label="Remove link">${ico("x")}</button></div>`).join("") || `<p class="mini" style="margin:0">No links yet.</p>`}</div></div></section></div>`;
  box.oninput = e => { const r = e.target.closest("[data-li]"); if (r && e.target.dataset.lk) { R.links[+r.dataset.li][e.target.dataset.lk] = e.target.value.trim(); change(); } };
  box.onclick = async e => {
    if (e.target.closest("#lAdd")) { R.links.push({ label: "", url: "" }); change(); tabFiles(box); $$("[data-lk=label]", box).at(-1).focus(); drawHeadBits(); }
    const ld = e.target.closest("[data-ldel]"); if (ld) { R.links.splice(+ld.closest("[data-li]").dataset.li, 1); change(); tabFiles(box); drawHeadBits(); }
    const fm = e.target.closest("[data-fmenu]"); if (fm) { const f = R.files[+fm.dataset.fmenu]; return menu(fm, [
      { label: "Rename", fn: () => { const ext = /\.pdf$/i.test(f.name) ? ".pdf" : "", v = prompt("Name your client sees:", f.name.replace(/\.pdf$/i, ""))?.trim(); if (!v) return; f.name = v.replace(/[\\/:*?"<>|]/g, "") + ext; change(); tabFiles(box); } },
      ...(i => i > 0 ? [{ label: "Move up", fn: () => { R.files.splice(i - 1, 0, R.files.splice(i, 1)[0]); change(); tabFiles(box); } }] : [])(+fm.dataset.fmenu)]); }
    const fd = e.target.closest("[data-fdel]"); if (fd) { const f = R.files[+fd.dataset.fdel]; if (!await confirmBox("Remove this file?", f.name, "Remove", true)) return; R.files.splice(+fd.dataset.fdel, 1); change(); tabFiles(box); drawHeadBits(); fb.removeFile(f.path).catch(() => {}); }
  };
  box.onchange = e => { const k = e.target.closest("[data-fkind]"); if (!k) return; const f = R.files[+k.dataset.fkind], v = k.value;
    f.autoPdf = v === "main"; f.report = v === "report";
    if (!R.files.some(x => x.autoPdf) && v !== "main") { const first = R.files.find(x => x !== f && x.report && x.type === "application/pdf"); if (first) { first.autoPdf = true; first.report = false; toast(`“${first.name}” is the main report now — every job needs one`); } }
    R.files.sort((a, b) => (b.autoPdf ? 2 : b.report ? 1 : 0) - (a.autoPdf ? 2 : a.report ? 1 : 0));
    change(); tabFiles(box); toast(v === "main" ? "Set as a main report" : v === "report" ? "Set as a report" : "Set as an extra file"); };
  $("#fMain").onchange = async e => { const fs = [...e.target.files]; e.target.value = ""; if (fs.length) await uploadReportPdfs(fs); };
  $("#fIn").onchange = async e => { const files = [...e.target.files]; e.target.value = ""; for (const f of files) await addFile(f, f.name); };
}
/* finished report PDFs made elsewhere — one job can have several (e.g. one per building). The first becomes the main report. */
/* a progress panel that stays on screen (any tab) while report PDFs upload */
function upPanel() {
  let el = document.getElementById("upPanel");
  if (!el) { el = document.createElement("div"); el.id = "upPanel"; el.className = "uppanel"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); document.body.appendChild(el); }
  return el;
}
const upRuns = [];
function drawUp() {
  const el = upPanel(), live = upRuns.filter(u => !u.gone); if (!live.length) { el.remove(); return; }
  el.innerHTML = live.map(u => `<div class="uprow ${u.state}"><div class="upt"><b>${esc(u.name)}</b><span>${u.state === "up" ? `${fmtSize(u.p * u.size)} of ${fmtSize(u.size)} · ${Math.floor(u.p * 100)}%${u.speed ? ` · ${u.speed}` : ""}` : u.state === "prev" ? "Uploaded · making the client preview…" : u.state === "done" ? "Done ✓" : u.state === "wait" ? "Waiting…" : u.state === "cancel" ? "Cancelled" : "Failed — check your connection"}</span></div>
    <div class="upbar"><i style="width:${u.state === "done" || u.state === "prev" ? 100 : Math.round(u.p * 100)}%"></i></div>${["up", "wait"].includes(u.state) ? `<button class="btn sm" data-upx="${u.id}">Cancel</button>` : `<button class="icon-btn" data-upclose="${u.id}" aria-label="Dismiss">${ico("x")}</button>`}</div>`).join("");
  el.onclick = e => { const x = e.target.closest("[data-upx]"); if (x) { const u = upRuns.find(u => u.id === x.dataset.upx); if (u) { u.cancelled = true; u.ctl?.cancel?.(); u.state = "cancel"; drawUp(); } }
    const c = e.target.closest("[data-upclose]"); if (c) { const u = upRuns.find(u => u.id === c.dataset.upclose); if (u) u.gone = true; drawUp(); } };
}
/* finished report PDFs made elsewhere — one job can have several (e.g. one per building). The first becomes the main report. */
async function uploadReportPdfs(files) {
  files = files.filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)); if (!files.length) return toast("Choose PDF files");
  const R = ctx.R, rid = R.id; R.files = R.files || []; let n = 0;
  const runs = files.map(file => ({ id: uid(), name: file.name, size: file.size, p: 0, state: "wait", file })); upRuns.push(...runs); drawUp();
  for (const u of runs) {
    if (u.cancelled) continue; const file = u.file, id = u.id, path = `reports/${rid}/files/${id}-${file.name.replace(/[^\w.\- ]+/g, "_").slice(-80)}`;
    u.state = "up"; u.ctl = {}; const t0 = Date.now(); drawUp();
    try { const url = await fb.upload(path, file, "application/pdf", p => { u.p = p; const secs = (Date.now() - t0) / 1000; if (secs > 1.5 && p > 0) { const bps = p * u.size / secs, left = (1 - p) * u.size / bps; u.speed = `${fmtSize(bps)}/s · ${left > 90 ? Math.ceil(left / 60) + " min" : Math.max(1, Math.round(left)) + " s"} left`; } drawUp(); }, u.ctl, { contentDisposition: fb.attachment(file.name) });
      if (u.cancelled) { fb.removeFile(path).catch(() => {}); continue; }
      const live = ctx?.R.id === rid ? ctx.R : null;
      const target = live || R, main = !target.files.some(f => f.autoPdf), rec = { id, name: file.name, size: file.size, type: "application/pdf", path, url, uploaded: true, ...(main ? { autoPdf: true } : { report: true }) };
      target.files = target.files || []; main ? target.files.unshift(rec) : target.files.splice(target.files.filter(f => f.autoPdf || f.report).length, 0, rec);
      if (live) { change(); if (ctx.tab === "files") drawTab(); else drawHeadBits(); } else await fb.merge("reports/" + rid, { files: target.files });
      if (lockOn(target) && live) { u.state = "prev"; drawUp(); await previewFor(rec, file); change(false); if (ctx?.tab === "files") drawTab(); }
      u.state = "done"; n++; drawUp(); setTimeout(() => { u.gone = true; drawUp(); }, 4000); }
    catch (e) { if (u.cancelled || e?.code === "storage/canceled") { u.state = "cancel"; } else { console.warn(e); u.state = "fail"; } drawUp(); }
  }
  if (n) toast(n > 1 ? `${n} report PDFs added` : "Report PDF added");
}
/* keep each original's download name in step with its file name, so a plain link saves it properly (works even without storage CORS) */
const dispQ = new Map(); let dispT = null, dispRun = false;
function syncDisp(list) { list.forEach(p => { if (p?.paths?.[0] && p.disp !== p.name) dispQ.set(p.id, p); }); clearTimeout(dispT); dispT = setTimeout(runDisp, 1500); }
async function runDisp() {
  if (dispRun || !dispQ.size || !ctx) return; dispRun = true; const rid = ctx.id, total = dispQ.size; let n = 0, fails = 0;
  const work = async () => { while (dispQ.size && ctx?.id === rid) { const [id, p] = dispQ.entries().next().value; dispQ.delete(id); const name = p.name;
    try { await fb.setMeta(p.paths[0], { contentDisposition: fb.attachment(name) }); const cur = ctx.photos.find(x => x.id === id); if (cur && cur.name === name) { cur.disp = name; await fb.merge(`reports/${rid}/photos/${id}`, { disp: name }); } } catch (e) { fails++; }
    n++; if (total > 20 && n % 25 === 0) toast(`Getting photo downloads ready… ${n} of ${total}`); } };
  try { await Promise.all([work(), work(), work(), work()]); } finally { dispRun = false; }
  if (total > 20 && ctx?.id === rid) toast(fails ? `Downloads ready for ${n - fails} photos (${fails} failed — reopen to retry)` : `All ${n} photo downloads are ready`);
  if (ctx?.R.shared) publishSoon(); if (dispQ.size) runDisp();
}
async function addFile(blob, name) {
  const R = ctx.R, id = uid(), safe = name.replace(/[^\w.\- ]+/g, "_").slice(-90), path = `reports/${R.id}/files/${id}-${safe}`;
  const fq = $("#fq"); const row = document.createElement("div"); row.className = "qrow"; row.innerHTML = `<span class="name">${esc(name)}</span><div class="bar"><i></i></div><small>0%</small>`; fq?.appendChild(row);
  try { const url = await fb.upload(path, blob, blob.type, p => { const i = row.querySelector("i"); i.style.width = Math.round(p * 100) + "%"; row.querySelector("small").textContent = Math.round(p * 100) + "%"; });
    R.files.push({ id, name, size: blob.size, type: blob.type, path, url }); change(); toast(`Added ${name}`); if (ctx.tab === "files") drawTab(); else drawHeadBits(); }
  catch (e) { row.querySelector("small").textContent = "failed"; toast("Upload failed — check your connection"); }
}


/* ---------- pay to unlock: blurred previews ---------- */
let pdfjsP = null;
function pdfjs() {
  return pdfjsP ||= new Promise((res, rej) => { if (window.pdfjsLib) return res(window.pdfjsLib);
    const s = document.createElement("script"); s.src = "../portal/pdf.min.js"; s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "../portal/pdf.worker.min.js"; res(window.pdfjsLib); }; s.onerror = () => { pdfjsP = null; rej(new Error("pdfjs")); }; document.head.appendChild(s); });
}
const canvasJpeg = (c, q = .55) => new Promise(r => c.toBlob(r, "image/jpeg", q));
/* page images are rendered tiny (≈110px wide) and blurred, so no text can be read back out of them */
async function makePreview(rid, fileId, blob) {
  const lib = await pdfjs(), doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise, pages = [], n = Math.min(doc.numPages, 8);
  for (let i = 1; i <= n; i++) {
    const pg = await doc.getPage(i), v0 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: 330 / v0.width });
    const big = document.createElement("canvas"); big.width = Math.round(v.width); big.height = Math.round(v.height);
    await pg.render({ canvasContext: big.getContext("2d"), viewport: v }).promise;
    const W = 110, H = Math.round(W * big.height / big.width), c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
    x.filter = "blur(1.2px)"; x.drawImage(big, 0, 0, W, H);
    const path = `reports/${rid}/preview/${fileId}-${i}.jpg`, url = await fb.upload(path, await canvasJpeg(c), "image/jpeg"); pages.push({ url, w: W, h: H, path });
  }
  return { pages, count: doc.numPages };
}
async function previewFor(f, blob) {
  const R = ctx.R; try { if (!blob) { const r = await fetch(f.url, { mode: "cors", cache: "no-store" }); if (!r.ok) throw 0; blob = await r.blob(); }
    const pv = await makePreview(R.id, f.id, blob); R.previews = { ...(R.previews || {}), [f.id]: pv }; return true; }
  catch (e) { console.warn("preview", e); return false; }
}
/* a few photos get a tiny blurred copy for the locked page (never the real image) */
async function blurSample(p) {
  const r = await fetch(p.thumbUrl, { mode: "cors", cache: "no-store" }); if (!r.ok) throw 0; const bm = await createImageBitmap(await r.blob());
  const W = 36, H = Math.max(1, Math.round(W * bm.height / bm.width)), c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
  x.filter = "blur(1px)"; x.drawImage(bm, 0, 0, W, H);
  const path = `reports/${ctx.id}/blur/${p.id}.jpg`, url = await fb.upload(path, await canvasJpeg(c, .6), "image/jpeg");
  return { url, path };
}
let prepping = null;
async function preparePreview(quiet) {
  if (prepping) return prepping;
  return prepping = (async () => {
    const R = ctx.R, rid = ctx.id, vis = ctx.photos.filter(p => !p.hidden && p.thumbUrl); let fail = 0, made = 0;
    const pick = [], seen = new Set(); vis.forEach(p => { const k = p.category || ""; if (!seen.has(k) && pick.length < 18) { seen.add(k); pick.push(p); } }); vis.forEach(p => { if (pick.length < 18 && !pick.includes(p)) pick.push(p); });
    for (const p of pick.filter(p => !p.blurUrl)) { try { const b = await blurSample(p); if (ctx?.id !== rid) return; p.blurUrl = b.url; p.paths = [...new Set([...(p.paths || []), b.path])]; await fb.put(`reports/${rid}/photos/${p.id}`, p); made++; } catch (e) { fail++; } }
    for (const f of (R.files || []).filter(f => f.type === "application/pdf" && (f.autoPdf || f.report) && !R.previews?.[f.id])) { if (await previewFor(f)) made++; else fail++; }
    if (made) change(false);
    if (fail && !quiet) toast("Some previews couldn’t be made — check the storage CORS step in the setup guide");
    return { made, fail };
  })().finally(() => { prepping = null; });
}
function lockCard() {
  const R = ctx.R, on = lockOn(R), locked = isLocked(R), pi = payInfo(R), owed = pi.unpaid.reduce((s, d) => s + calc(d).balance, 0);
  const status = !on ? `<span class="pill">Off</span>` : locked ? `<span class="pill lockpill">Locked</span>` : `<span class="pill live">Unlocked</span>`;
  const why = !on ? "Your client gets the full report as soon as you share it." : R.unlocked ? "Unlocked by you — anyone with the link sees the full report and photos. Lock it again before sending the link to your client if they haven’t paid." : locked
    ? (pi.unpaid.length ? `Your client sees a blurred preview and a button to pay ${pi.unpaid.map(d => d.number).join(", ")} (${money(owed)} owed). It unlocks by itself when you record the payment.` : pi.finalDraft ? "Send the final invoice — your client sees a blurred preview until it’s paid." : "Create and send the final invoice — your client sees a blurred preview until it’s paid.")
    : "The final invoice is paid, so your client has the full report.";
  return `<section class="card card-b lockcard"><div class="row" style="margin-bottom:6px"><h2 style="margin:0">Pay to unlock</h2>${status}</div>
    <p class="mini" style="margin:0 0 10px">${why}</p>
    <label class="chk"><input type="checkbox" id="lkOn" ${on ? "checked" : ""}> Keep the report and photos locked until the final invoice is paid</label>
    ${on ? `<div class="row" style="margin-top:10px">${R.unlocked ? `<button class="btn sm" id="lkRe">Lock it again</button>` : `<button class="btn sm" id="lkNow">Unlock (testing, second opinion, or paid another way)</button>`}${R.shared && (R.published || R.photosShared) ? `<button class="btn sm" id="lkPrep">Refresh blurred preview</button>` : ""}</div>
      <p class="mini" style="margin:8px 0 0">While locked, the client page only gets tiny blurred copies of a few photos and your report pages — never the real files, photos or text — so there’s nothing to download or copy until they pay.</p>` : ""}</section>`;
}

/* share */
async function setShare(mode) {
  const R = ctx.R, was = R.shared;
  if (mode === "off") { R.shared = false; R.published = false; change(false); await unpublishReport(R).catch(() => {}); toast("Client link turned off"); return drawTab(); }
  if (mode === "full" && !ctx.photos.some(p => !p.hidden) && !(R.summary || "").trim() && !(R.files || []).some(f => f.autoPdf)) { toast("Add photos, a summary or a report PDF before sharing the full report"); return; }
  if (mode === "full" && R.stage < 5) { R.stage = 5; R.stageLog = { ...R.stageLog, 5: today() }; R.deliveredDate = R.deliveredDate || today(); }
  R.shared = true; R.published = mode === "full";
  try { if (isLocked(R)) { toast("Making the blurred preview…"); await preparePreview(); } await publishReport(R, ctx.photos); R.publishedAt = Date.now(); change(false); toast(isLocked(R) && mode === "full" ? "Shared — locked until the final invoice is paid" : was ? "Client page updated" : "Client link is on — copy it below"); }
  catch (e) { R.shared = was; toast(e.code === "too-big" ? "Too many photos for one client page — hide some first" : "Couldn’t turn on the link — check your connection"); }
  drawTab();
}
function tabShare(box) {
  const R = ctx.R, link = reportLink(R.token), mode = !R.shared ? "off" : R.published ? "full" : "progress";
  const related = state.docs.filter(d => (R.jobId && d.jobId === R.jobId) || (R.client?.name && d.client?.name?.toLowerCase() === R.client.name.toLowerCase()) || (R.docIds || []).includes(d.id)).sort((a, b) => (b.issueDate || "").localeCompare(a.issueDate || ""));
  const body = mode === "full"
    ? `Hi ${firstName(R.client?.name)},\n\nYour ${R.title || "inspection report"}${R.site ? " for " + R.site.split("\n")[0] : ""} is ready. You can view the findings, browse every photo, and download the PDF report and original images here:\n\n${link}\n\nLet me know if you have any questions.\n\n${signature()}`
    : `Hi ${firstName(R.client?.name)},\n\nThanks for choosing SkyGuard. You can follow the progress of your ${R.title || "inspection report"} here — the full report will appear at the same link when it’s ready:\n\n${link}\n\n${signature()}`;
  box.innerHTML = `<div class="cols"><section class="card card-b" style="display:flex;flex-direction:column;gap:14px">
    <h2>What your client sees</h2>
    <div class="state3">
     <button data-mode="off" class="${mode === "off" ? "on" : ""}"><b>Off</b><span>The link shows nothing.</span></button>
     <button data-mode="progress" class="${mode === "progress" ? "on" : ""}"><b>Progress only</b><span>A tracker with the current step and your message.</span></button>
     <button data-mode="full" class="${mode === "full" ? "on" : ""}">${SG.scopeOf(R.scope)?.report === false ? "<b>Deliver photos</b><span>Every photo to view and download, full resolution.</span>" : "<b>Full report</b><span>Findings, every photo, PDF and downloads.</span>"}</button></div>
    ${R.shared ? `<div class="sharebox"><input readonly value="${esc(link)}" aria-label="Client link" onclick="this.select()"><button class="btn sm pri" id="cp">Copy link</button><a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener">Open</a></div>
     <div class="row">${R.client?.email ? `<a class="btn" href="${mailto(R.client.email, mode === "full" ? `Your SkyGuard report is ready — ${(R.site || R.title || "").split("\n")[0]}` : `Track your SkyGuard report — ${(R.site || R.title || "").split("\n")[0]}`, body)}">${ico("mail")} Email ${esc(firstName(R.client.name))}</a>` : `<span class="mini">Add the client’s email on the Overview tab to email the link.</span>`}
      ${R.client?.phone ? `<a class="btn" href="${smsto(R.client.phone, body.replace(/\n\n[\s\S]*$/, "") + "\n\n" + link)}">${ico("msg")} Text</a>` : ""}<button class="btn" id="cpMsg">Copy message</button></div>
     ${R.published ? `<div><div class="sub" style="font-weight:600;margin:4px 0 6px">Photo gallery link <small>— every photo, by category, with download all. Put it in a report you made elsewhere.</small></div><div class="sharebox"><input readonly value="${esc(photosLink(R.token))}" aria-label="Photo gallery link" onclick="this.select()"><button class="btn sm" id="cpPh">Copy</button><a class="btn sm" href="${esc(photosLink(R.token))}" target="_blank" rel="noopener">Open</a></div></div>` : ""}
     <div class="row"><span class="sub" id="pubState">${R.publishedAt ? "Client page updated " + ago(R.publishedAt) : ""}</span><span class="spacer"></span><button class="btn sm" id="repub">Update client page now</button></div>
     <p class="mini" style="margin:0">Changes you make keep the client page up to date automatically. Anyone with the link can view it, so share it only with your client.</p>` : `<p class="mini" style="margin:0">Pick “Progress only” to give your client a link they can watch, or “Full report” when it’s finished.</p>`}
   </section>
   <div style="display:flex;flex-direction:column;gap:18px">${lockCard()}<section class="card card-b"><h2 style="margin-bottom:6px">Billing on the report page</h2><p class="mini" style="margin:0 0 12px">Ticked estimates and invoices appear on the full report with view, PDF and pay buttons.</p>
    <div class="linked">${related.map(d => { const s = statusOf(d); return `<label class="lk" style="cursor:pointer;display:flex;align-items:center;gap:10px;padding:9px 12px;border:1px solid var(--line);border-radius:9px;background:#fff"><input type="checkbox" data-doc="${esc(d.id)}" ${(R.docIds || []).includes(d.id) ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--accent)"><span class="grow"><b>${esc(d.number)}</b> <small class="sub">${esc(SG.docTitle(d))} · ${fmtD(d.issueDate)}</small></span><span class="pill ${s}">${LBL[s]}</span><b>${money(calc(d).total)}</b></label>`; }).join("") || `<p class="mini" style="margin:0">No estimates or invoices for this client yet.</p>`}</div>
   </section></div></div>`;
  box.onchange = e => { if (e.target.id === "lkOn") { R.payLock = e.target.checked; if (!R.payLock) R.unlocked = false; change(); toast(R.payLock ? "Locked until the final invoice is paid" : "Lock turned off"); drawTab(); } };
  box.onclick = async e => {
    const m = e.target.closest("[data-mode]"); if (m) return setShare(m.dataset.mode);
    if (e.target.closest("#cp")) copy(link);
    if (e.target.closest("#cpMsg")) copy(body, "Message copied");
    if (e.target.closest("#lkNow")) { R.unlocked = true; change(); toast("Unlocked — anyone with the link sees the full report and photos"); drawHeadBits(); return drawTab(); }
    if (e.target.closest("#lkRe")) { R.unlocked = false; change(); toast("Locked — the client only sees the pay screen until it’s paid"); drawHeadBits(); return drawTab(); }
    if (e.target.closest("#lkPrep")) { const b = e.target.closest("#lkPrep"); b.disabled = true; b.textContent = "Working…"; for (const p of ctx.photos) delete p._x; const r = await preparePreview(); toast(r.fail ? "Some previews couldn’t be made" : "Preview refreshed"); publishSoon(); return drawTab(); }
    if (e.target.closest("#cpPh")) copy(photosLink(R.token), "Photo gallery link copied");
    if (e.target.closest("#repub")) { publishSoon.cancel(); try { await publishReport(R, ctx.photos); R.publishedAt = Date.now(); change(false); $("#pubState").textContent = "Client page updated just now"; toast("Client page updated"); } catch (err) { toast("Couldn’t update — check your connection"); } }
  };
  box.onchange = e => { const c = e.target.closest("[data-doc]"); if (!c) return; R.docIds = (R.docIds || []).filter(x => x !== c.dataset.doc); if (c.checked) R.docIds.push(c.dataset.doc); change(); };
}

/* ---------- PDF ---------- */
export function pdfShape(R, photos, B) {
  syncSections(R);
  const pub = buildPublicReport({ ...R, published: true, unlocked: true, payLock: false }, photos); // the PDF always gets the real photos
  const P = pub.photos.map(p => ({ id: p.id, x: p.x, caption: p.c, category: p.g, thumbUrl: /^(https?:|blob:|data:)/.test(p.t) ? p.t : pub.ub + p.t, webUrl: /^(https?:|blob:|data:)/.test(p.m) ? p.m : pub.ub + p.m, origUrl: /^(https?:|blob:|data:)/.test(p.o) ? p.o : (p.o ? pub.ub + p.o : "") }));
  const out = { ...pub, photos: P };
  if (B) Object.assign(out, { sections: B.sections || [], building: B.name || "", scopeKind: B.scope || "basic", condText: B.condition || "", coverage: B.coverage || "", recText: B.rec || "", locLine: B.location || "", coverPhotoId: B.coverPhotoId || R.coverPhotoId || pub.coverPhotoId,
    closing: (B.sections || []).find(x => x.type === "closing")?.closing || {} });
  return out;
}
const pdfName = (R, B) => `${String(R.site || R.title || "Inspection").split("\n").map(x => x.trim()).filter(Boolean).join(", ").replace(/\.\s*,/g, ",")}${B?.name ? " " + B.name : ""} Skyguard Services Report`.replace(/[\\/:*?"<>|]/g, "").slice(0, 140) + ".pdf";
function pdfModal() {
  const R = ctx.R, all = blds(R), B = curB(), nf = (R.findings || []).length, ready = all.filter(b => (b.sections || []).length);
  const m = modal({ title: "Report PDF", body: `<p style="margin:0 0 12px">Builds your SkyGuard report: overview page with contents and summary, every page you set up${nf ? ", and findings if you want them" : ""}. ${all.length > 1 ? "Each building is its own PDF." : ""}</p>
    ${all.length > 1 ? `<div class="linked" style="margin-bottom:10px">${all.map(b => `<label class="chk"><input type="checkbox" data-pb="${esc(b.id)}" ${b === B || ready.length <= 3 ? "checked" : ""} ${(b.sections || []).length ? "" : "disabled"}> ${esc(b.name || "Unnamed building")} <span class="sub">· ${(b.sections || []).length} pages</span></label>`).join("")}</div>` : ""}
    ${nf ? `<label class="chk"><input type="checkbox" id="pFind"> Include the findings pages (${nf})</label>` : ""}
    <label class="chk" style="margin-top:8px"><input type="checkbox" id="pApp"> Add a photo log of every photo (${ctx.photos.filter(p => !p.hidden).length})</label>
    <p class="mini">${R.shared ? "The QR code and gallery button link to the client photo page." : "Turn on the client link first so the QR code and gallery button are added."}</p>
    <div id="pProg" hidden style="margin-top:12px"><div class="bar"><i style="width:0"></i></div><p class="mini" id="pTxt">Starting…</p></div>`,
    foot: `<label class="btn ghost" style="margin-right:auto">${ico("up")} Upload reports I already made<input type="file" id="pOwn" accept="application/pdf,.pdf" multiple hidden></label><button class="btn" data-close>Close</button><button class="btn" id="pGo">${ico("dl")} Download</button><button class="btn pri" id="pAttach">Make & add to client page</button>` });
  const run = async attach => {
    const ov = m.el, pick = all.length > 1 ? all.filter(b => $(`[data-pb="${b.id}"]`, ov)?.checked) : all; if (!pick.length) return toast("Tick a building");
    $$(".modal-f .btn", ov).forEach(b => b.disabled = true); $("#pProg", ov).hidden = false; let made = 0;
    try {
      for (const [bi, b] of pick.entries()) {
        const pre = pick.length > 1 ? `${b.name || "Building"} (${bi + 1} of ${pick.length}) · ` : "";
        const blob = await SG.buildReportPDF(pdfShape(R, ctx.photos, b), { appendix: $("#pApp", ov).checked, findings: $("#pFind", ov) ? $("#pFind", ov).checked : false, galleryUrl: R.shared ? photosLink(R.token) : "" }, (f, t) => { $("#pProg i", ov).style.width = Math.round(f * 100) + "%"; $("#pTxt", ov).textContent = pre + t; });
        const name = pdfName(R, all.length > 1 || b.name ? b : null);
        if (attach) {
          $("#pTxt", ov).textContent = pre + "Uploading to the client page…"; R.files = R.files || [];
          const old = R.files.filter(f => !f.uploaded && (f.bld ? f.bld === b.id : f.autoPdf && all.indexOf(b) === 0)), was = old[0];
          const id = uid(), path = `reports/${R.id}/files/${id}-report.pdf`; const url = await fb.upload(path, blob, "application/pdf", p => { $("#pProg i", ov).style.width = Math.round(p * 100) + "%"; $("#pTxt", ov).textContent = `${pre}Uploading ${Math.round(p * 100)}%`; }, null, { contentDisposition: fb.attachment(name) });
          R.files = R.files.filter(f => !old.includes(f)); const main = was ? !!was.autoPdf : !R.files.some(f => f.autoPdf);
          const rec = { id, name, size: blob.size, type: "application/pdf", path, url, bld: b.id, ...(main ? { autoPdf: true } : { report: true }) };
          const at = R.files.filter(f => f.autoPdf || f.report).length; main ? R.files.unshift(rec) : R.files.splice(at, 0, rec);
          if (lockOn(R)) { $("#pTxt", ov).textContent = pre + "Making the client preview…"; await previewFor(rec, blob); }
          change(); old.forEach(f => { fb.removeFile(f.path).catch(() => {}); (R.previews?.[f.id]?.pages || []).forEach(x => x.path && fb.removeFile(x.path).catch(() => {})); if (R.previews) delete R.previews[f.id]; });
        } else SG.saveBlob(name, blob);
        made++;
      }
      $("#pTxt", ov).textContent = attach ? `Done — ${made} PDF${made > 1 ? "s" : ""} on the client page (Files & links)` : `Done — ${made} PDF${made > 1 ? "s" : ""} downloaded`; if (attach) toast("Report PDF added to the client page");
    } catch (e) { console.error(e); $("#pTxt", ov).innerHTML = /photos-blocked|img|fetch|Failed/i.test(e.message) ? `<b style="color:#b42318">Your photo storage blocked the photos, so the PDF would come out blank.</b> Go to <a href="#/settings">Settings → Client photo downloads</a>, click <b>Test downloads</b> and follow the 2-minute fix — then make the PDF again.` : "Couldn’t build the PDF."; }
    $$(".modal-f .btn", ov).forEach(b => b.disabled = false); drawHeadBits();
  };
  $("#pGo", m.el).onclick = () => run(false); $("#pAttach", m.el).onclick = () => run(true);
  $("#pOwn", m.el).onchange = async e => { const fs = [...e.target.files]; e.target.value = ""; if (!fs.length) return; m.close(); await uploadReportPdfs(fs); };
}

/* ---------- more ---------- */
async function duplicateRep() {
  const R = ctx.R, n = { ...clone(R), id: uid(), jobId: "", token: token(), number: `RPT-${new Date().getFullYear()}-${nextJobNo()}`, title: R.title + " (copy)", stage: 0, stageLog: { 0: today() }, shared: false, published: false, findings: (R.findings || []).map(f => ({ ...f, id: uid(), photoIds: [] })), sections: (R.sections || []).map(x => { const c = clone(x); c.id = uid(); if (c.items) c.items.forEach(i => i.photoId = ""); if (c.markers) c.markers.forEach(m => m.photoId = ""); c.mainId = ""; if (c.pairs) c.pairs.forEach(p => { p.a = ""; p.b = ""; }); return c; }), files: [], coverPhotoId: "", photoCount: 0, coverThumb: "", publishedAt: 0, deliveredDate: "", createdAt: Date.now(), updatedAt: Date.now() };
  await fb.put("reports/" + n.id, n); upsert("reports", n); go(repRoute(n)); toast("Copied — photos aren’t copied");
}
/* wipes the report itself — pages, buildings, findings, summary — but every photo (and its folders) stays */
async function clearRep() {
  const R = ctx.R, pdfs = (R.files || []).filter(f => f.type === "application/pdf" && (f.autoPdf || f.report));
  const ok = await new Promise(res => { let done = false; const m = modal({ title: "Delete the report?", body: `<p style="margin:0 0 10px">Deletes the report pages, buildings, findings and summary text. <b>All ${ctx.photos.length} photos and their folders stay</b>, so you can build the report again.</p>${pdfs.length ? `<label class="chk"><input type="checkbox" id="crPdf"> Also delete the report PDF${pdfs.length > 1 ? "s" : ""} (${pdfs.length})</label>` : ""}`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn danger" id="crGo">Delete the report</button>`, onMount: (ov, close) => { $("#crGo", ov).onclick = () => { done = true; const pdf = !!$("#crPdf", ov)?.checked; close(); res({ pdf }); }; } });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) res(null); } }); obs.observe(document.body, { childList: true }); });
  if (!ok) return;
  if (ok.pdf) { for (const f of pdfs) { await fb.removeFile(f.path).catch(() => {}); (R.previews?.[f.id]?.pages || []).forEach(x => x.path && fb.removeFile(x.path).catch(() => {})); if (R.previews) delete R.previews[f.id]; } R.files = (R.files || []).filter(f => !pdfs.includes(f)); }
  delete R.buildings; R.sections = null; R.findings = []; R.summary = ""; R.recommendations = ""; ctx.secSel = null; ctx.bSel = null;
  change(); toast(`Report deleted — your ${ctx.photos.length} photos are still here`); drawTab();
}
async function deleteRep() {
  const R = ctx.R; if (!await confirmBox("Delete the report AND all its photos?", `Deletes “${R.title}”, all ${ctx.photos.length} photos, the files and the client link. This can’t be undone. To keep the photos, use “Delete the report (keep the photos)” instead.`, `Delete ${ctx.photos.length} photos too`, true)) return;
  toast("Deleting…"); saveRep.cancel(); publishSoon.cancel();
  try {
    await unpublishReport(R).catch(() => {});
    for (const p of ctx.photos) { await Promise.all((p.paths || []).map(x => fb.removeFile(x).catch(() => {}))); await fb.remove(`reports/${R.id}/photos/${p.id}`); }
    for (const f of R.files || []) await fb.removeFile(f.path).catch(() => {});
    await fb.remove("reports/" + R.id); const home = ctx.home; ctx.unsub?.(); ctx = null; window._leave = null; location.hash = home; toast("Report deleted");
  } catch (e) { toast("Couldn’t finish deleting — check your connection"); }
}

/* ---------- report pages (the PDF layout: photo pages, annotated roof areas, before/after, recommendations) ---------- */
function pickPhotos({ title = "Choose photos", multi = true, selected = [] } = {}) {
  return new Promise(res => {
    const sel = new Set(selected); let done = false;
    const m = modal({ title, wide: true, body: ctx.photos.length ? `<div class="chips" id="ppc" style="margin-bottom:10px"></div><div class="pgrid" id="pp"></div>` : `<div class="empty"><b>No photos yet</b>Upload them on the Photos tab first.</div>`,
      foot: `${multi ? `<span class="sub" id="ppN" style="margin-right:auto">${sel.size} selected</span>` : ""}<button class="btn" data-close>Cancel</button>${multi ? `<button class="btn pri" id="ppOk">Use these photos</button>` : ""}`,
      onMount: (ov, close) => {
        let cat = "all";
        const cats = allNodes().filter(n => ctx.photos.some(p => under(p.category, n)));
        const draw = () => {
          const pc = $("#ppc", ov); if (!pc) return;
          pc.innerHTML = cats.length ? ["all", ...cats].map(c => `<button class="chip ${c === cat ? "on" : ""}" data-c="${esc(c)}">${c === "all" ? "All" : esc(nice(c))}</button>`).join("") : "";
          $("#pp", ov).innerHTML = ctx.photos.filter(p => cat === "all" || under(p.category, cat)).map(p => `<div class="ph ${sel.has(p.id) ? "picked" : ""}" data-p="${esc(p.id)}">${multi ? `<input type="checkbox" class="sel" ${sel.has(p.id) ? "checked" : ""} tabindex="-1">` : ""}<img loading="lazy" src="${esc(p.thumbUrl)}" alt=""><div class="cap"><b>${ctx.photos.indexOf(p) + 1}</b> ${esc(p.caption || p.category || p.name)}</div></div>`).join("");
        };
        draw();
        ov.addEventListener("click", e => {
          const c = e.target.closest("[data-c]"); if (c) { cat = c.dataset.c; return draw(); }
          const p = e.target.closest("[data-p]"); if (!p) return; const id = p.dataset.p;
          if (!multi) { done = true; close(); return res([id]); }
          sel.has(id) ? sel.delete(id) : sel.add(id); p.classList.toggle("picked", sel.has(id)); p.querySelector("input").checked = sel.has(id); $("#ppN", ov).textContent = sel.size + " selected";
        });
        $("#ppOk", ov)?.addEventListener("click", () => { done = true; close(); res(ctx.photos.filter(p => sel.has(p.id)).map(p => p.id)); });
      } });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) res(null); } });
    obs.observe(document.body, { childList: true });
  });
}
const thumbOf = id => ctx.photos.find(p => p.id === id)?.thumbUrl || "";
const slot = (id, attrs, label = "Pick photo") => id && thumbOf(id) ? `<button class="slot has" ${attrs} title="Change photo"><img src="${esc(thumbOf(id))}" alt=""></button>` : `<button class="slot" ${attrs}>${ico("img")}<span>${label}</span></button>`;
/* ---------- buildings: one job can have several buildings, each with its own report PDF ---------- */
const levelJob = R => { const j = state.jobs?.find(x => x.id === R.jobId); if (j?.propType === "residential") return "residential"; return j?.level === "comprehensive" || j?.level === "basic" ? j.level : ""; };
const levelOf = R => levelJob(R) || levelOld(R);
const levelOld = R => /resid|home|house/i.test([R.service, R.title, state.jobs?.find(j => j.id === R.jobId)?.service].join(" ")) ? "residential" : /comprehensive|complete/i.test(SG.scopeOf(R.scope)?.title || "") ? "comprehensive" : "basic";
function blds(R) {
  if (!Array.isArray(R.buildings) || !R.buildings.length) R.buildings = [{ id: uid(), name: "", scope: levelOf(R), condition: R.summary || "", sections: Array.isArray(R.sections) ? R.sections : null, coverPhotoId: "" }];
  return R.buildings;
}
const curB = () => { const b = blds(ctx.R); return b.find(x => x.id === ctx.bSel) || b[0]; };
function syncSections(R) { // the online report + old code read R.sections: keep it as all buildings' pages
  if (!Array.isArray(R.buildings)) return; const many = R.buildings.length > 1;
  R.sections = many ? R.buildings.flatMap(b => (b.sections || []).filter(s => s.type !== "closing").map(s => ({ ...s, title: b.name ? `${b.name} — ${s.title}` : s.title }))) : R.buildings[0].sections;
}
const KIND_OPTS = [["closeup", "Close-ups (zoom boxes)"], ["elements", "Elements (circles)"], ["gutters", "Gutters (circles)"], ["anomalies", "Anomalies (circles)"], ["metals", "Roof metals (10 per page)"], ["", "Other (circles)"]];
const kindOfName = n => /close|row|surface|detail|sequence/i.test(n) ? "closeup" : /gutter|downspout/i.test(n) ? "gutters" : /anomal|damage|issue|defect|concern/i.test(n) ? "anomalies" : "elements";
const sameOverview = (n) => /overview/i.test(n);
const ADD_KINDS = [["slope", "Slope (residential)", "Slope photo + top view with the slope highlighted in yellow"], ["hits", "Test area (residential)", "Test-square photo: circle each spot, close-up tiles are made for you"], ["metals", "Roof metals", "Overview with numbered circles + up to 10 labeled photos"], ["side_res", "Side views (house)", "Front, right, rear, left faces and corners"],["closeup", "Close-ups", "Overview with nested zoom boxes + 4 close-ups (Roof surface - Detail 1–4)"], ["elements", "Elements", "Overview with numbered circles: pipe jacks, vents, valleys…"], ["gutters", "Gutters", "Overview with numbered circles on gutters and downspouts"], ["anomalies", "Anomalies", "Overview with numbered circles on damage — 1 photo shows large"],
  ["top", "Top view", "One large overhead photo with a north arrow"], ["side", "Side views", "8 labeled face and corner photos"], ["photos", "Photo page", "1, 2, 4, 6 or 8 labeled photos per page"], ["closing", "Disclaimer & photo link", "Inspection disclosure, thank-you and QR code"],
  ["cleaning", "Simulated cleaning preview", "Original vs. cleaned visualization"], ["thermal", "Illustrative thermal preview", "Original vs. false-color image"], ["compare", "Before / after", "Any two photos side by side"], ["recs", "Recommendations & options", "Maintenance options with price ranges"], ["text", "Text page", "Notes or explanation"]];
const groupsOf = B => [...new Set((B.sections || []).map(s => s.group).filter(Boolean))];

function tabPages(box) {
  const R = ctx.R, all = blds(R), B = curB();
  if (!Array.isArray(B.sections)) {
    box.innerHTML = `${bldBar(all, B)}<div class="card"><div class="empty"><b>Build ${B.name ? "the " + esc(B.name) + " report" : "the report"}</b>The fastest way: let it build every page from how you sorted the photos (each roof section and its Close-ups, Elements, Gutters and Anomalies folders). You then just click the photo to place the circles and boxes.
      <div class="row" style="justify-content:center;margin-top:14px"><button class="btn pri" id="qBuild">${ico("img")} Build from photo categories</button><button class="btn" id="secStd">Start with Top view, Side views & Disclaimer</button><button class="btn ghost" id="secBlank">Blank</button></div></div></div>`;
    box.onclick = e => { if (bldClick(e, box)) return; if (e.target.closest("#qBuild")) return quickBuild(box); if (e.target.closest("#secStd")) { B.sections = SG.defaultSections(); ctx.secSel = B.sections[0].id; change(); tabPages(box); } if (e.target.closest("#secBlank")) { B.sections = []; change(); tabPages(box); } };
    box.oninput = e => bldInput(e); box.onchange = e => bldInput(e, true);
    return;
  }
  const secs = B.sections; if (ctx.secSel !== "_cover" && !secs.find(s => s.id === ctx.secSel)) ctx.secSel = secs[0]?.id;
  let page = 2, lastG = null;
  box.innerHTML = `${bldBar(all, B)}<div class="pages-ed"><aside class="card"><div class="card-h"><h3>Pages</h3><div class="row" style="gap:6px"><button class="btn sm" id="qBuild" title="Rebuild the pages from your photo categories">${ico("img")} Build</button><button class="btn sm pri" id="secAdd">${ico("plus")} Add</button></div></div>
    <div class="seclist"><button class="secitem ${ctx.secSel === "_cover" ? "on" : ""}" data-sec="_cover"><span class="pg">1</span><span class="grow"><b>Overview</b><small>Cover photo, contents & summary</small></span></button>
    ${secs.map((s, i) => { const n = SG.sectionPages(s), a = page; page += n; const gh = s.group && s.group !== lastG ? `<div class="secgrp">${esc(s.group)}</div>` : ""; lastG = s.group || null;
      const todo = s.type === "annotated" ? (s.markers || []).filter(m => m.photoId && m.x == null).length + (s.mainId ? 0 : 1) : s.type === "top" ? (s.photoId ? 0 : 1) : s.type === "slope" ? (s.photoId && s.topId ? 0 : 1) + ((s.polys || []).some(p => p.length > 2) ? 0 : 1) : s.type === "hits" ? (s.photoId ? 0 : 1) + ((s.hits || []).length ? 0 : 1) : 0;
      return `${gh}<button class="secitem ${s.id === ctx.secSel ? "on" : ""} ${s.group ? "ingrp" : ""}" data-sec="${esc(s.id)}"><span class="pg">${n > 1 ? `${a}-${a + n - 1}` : a}</span><span class="grow"><b>${esc(s.group && s.title.startsWith(s.group + " - ") ? s.title.slice(s.group.length + 3) : s.title || "Untitled")}</b><small>${todo ? `<span class="todo">${s.type === "slope" ? "highlight to draw" : s.type === "hits" ? "circles to add" : todo + " to place"}</span>` : esc(SG.SECTION_TYPES[s.type]?.t || "")}</small></span><span class="mv"><span data-mv="-1" title="Move up">▲</span><span data-mv="1" title="Move down">▼</span></span></button>`; }).join("")}
    ${(R.findings || []).length ? `<div class="secitem fixed"><span class="pg">${page}</span><span class="grow"><b>Findings</b><small>From the Findings tab (optional in the PDF)</small></span></div>` : ""}</div>
    <div class="card-b" style="border-top:1px solid var(--line)"><button class="btn sm pri" id="pdfQuick" style="width:100%">${ico("dl")} Make the PDF</button></div></aside>
    <section class="card card-b" id="secEd"></section></div>`;
  ctx.secSel === "_cover" ? drawCoverEditor() : drawSecEditor();
  box.oninput = e => bldInput(e); box.onchange = e => bldInput(e, true);
  box.onclick = async e => {
    if (bldClick(e, box)) return;
    const mv = e.target.closest("[data-mv]"); if (mv && mv.closest(".secitem")) { e.stopPropagation(); const i = secs.findIndex(s => s.id === mv.closest("[data-sec]").dataset.sec), j = i + +mv.dataset.mv; if (j >= 0 && j < secs.length) { [secs[i], secs[j]] = [secs[j], secs[i]]; change(); tabPages(box); } return; }
    const it = e.target.closest("[data-sec]"); if (it && !e.target.closest("#secEd")) { ctx.secSel = it.dataset.sec; return tabPages(box); }
    if (e.target.closest("#pdfQuick")) return pdfModal();
    if (e.target.closest("#qBuild")) return quickBuild(box);
    if (e.target.closest("#secAdd")) {
      const cur = secs.find(s => s.id === ctx.secSel);
      modal({ title: "Add a page", wide: true, body: `${groupsOf(B).length || cur?.group ? `<label class="f" style="margin-bottom:12px">Roof section <small>(groups the page in the contents, e.g. “North East Roof”)</small><input id="addG" list="addGl" value="${esc(cur?.group || "")}"><datalist id="addGl">${groupsOf(B).map(g => `<option value="${esc(g)}">`).join("")}</datalist></label>` : `<label class="f" style="margin-bottom:12px">Roof section <small>(optional — e.g. “North East Roof”)</small><input id="addG"></label>`}<div class="addgrid">${ADD_KINDS.map(([k, t, d]) => `<button class="lk" data-k="${k}"><b>${t}</b><small class="sub">${d}</small></button>`).join("")}</div>`,
        onMount: (ov, close) => ov.addEventListener("click", ev => { const b = ev.target.closest("[data-k]"); if (!b) return; const g = $("#addG", ov)?.value.trim() || ""; close(); const k = b.dataset.k, s = SG.newSection(k, SG.KIND_T[k] ? g : "");
          if (SG.KIND_T[k] && g) { const prev = secs.find(x => x.group === g && x.mainId); if (prev) { s.mainId = prev.mainId; s.north = { ...prev.north }; } }
          const curI = secs.findIndex(x => x.id === ctx.secSel), closeI = secs.findIndex(x => x.type === "closing"); let at = k === "closing" ? secs.length : curI >= 0 && secs[curI].type !== "closing" ? curI + 1 : closeI >= 0 ? closeI : secs.length;
          if (SG.KIND_T[k] && g) { const lastInG = secs.map(x => x.group).lastIndexOf(g); if (lastInG >= 0) at = lastInG + 1; }
          secs.splice(at, 0, s); ctx.secSel = s.id; change(); tabPages(box); }) });
    }
  };
}
/* building switcher + settings bar */
function bldBar(all, B) {
  return `<section class="card card-b bldbar"><div class="row" style="gap:8px;margin-bottom:${all.length > 1 || B.name ? 12 : 0}px"><span class="sub" style="font-weight:700">Building</span>${all.map(b => `<button class="chip ${b === B ? "on" : ""}" data-bld="${esc(b.id)}">${esc(b.name || "Unnamed")}</button>`).join("")}<button class="chip" id="bldAdd">+ Add building</button><span class="spacer"></span>${all.length > 1 ? `<button class="btn sm ghost" id="bldDel">Remove this building</button>` : ""}</div>
    <div class="grid3"><label class="f">Building name <small>(shown on the cover)</small><input data-b="name" value="${esc(B.name || "")}" placeholder="e.g. Main Building"></label>
    <label class="f">Inspection level<select data-b="scope"><option value="basic" ${B.scope !== "comprehensive" ? "selected" : ""}>Basic inspection</option><option value="comprehensive" ${B.scope === "comprehensive" ? "selected" : ""}>Comprehensive inspection</option><option value="residential" ${B.scope === "residential" ? "selected" : ""}>Residential inspection</option></select></label>
    <label class="f">City shown on the last page<input data-b="location" value="${esc(B.location || "")}" placeholder="${esc(SG.locFrom(String(ctx.R.site || "").split("\n").filter(Boolean)) || "Waterloo, Iowa")}"></label></div></section>`;
}
function bldInput(e, commit) {
  const t = e.target; if (!t.dataset.b) return false; const B = curB(); B[t.dataset.b] = t.value; change();
  if (t.dataset.b === "name") { const c = $(`[data-bld="${B.id}"]`); if (c) c.textContent = t.value || "Unnamed"; }
  if (commit && t.dataset.b === "scope" && ctx.secSel === "_cover") drawCoverEditor();
  return true;
}
function bldClick(e, box) {
  const b = e.target.closest("[data-bld]"); if (b) { ctx.bSel = b.dataset.bld; ctx.secSel = null; tabPages(box); return true; }
  if (e.target.closest("#bldAdd")) { const n = prompt("Building name (e.g. Building 3):"); if (!n?.trim()) return true; const nb = { id: uid(), name: n.trim(), scope: curB().scope || "basic", condition: "", sections: null }; ctx.R.buildings.push(nb); ctx.bSel = nb.id; ctx.secSel = null; change(); tabPages(box); return true; }
  if (e.target.closest("#bldDel")) { (async () => { const B = curB(); if (!await confirmBox(`Remove ${B.name || "this building"}?`, "Its report pages are deleted. Photos stay.", "Remove", true)) return; ctx.R.buildings = ctx.R.buildings.filter(x => x !== B); ctx.bSel = ctx.R.buildings[0].id; change(); tabPages(box); })(); return true; }
  return false;
}
/* cover page: cover photo, roof condition wording, coverage wording */
function drawCoverEditor() {
  const ed = $("#secEd"); if (!ed) return; const R = ctx.R, B = curB(), T = SG.RTEXT[B.scope] || SG.RTEXT.basic, cov = SG.fillText(T.cov, { list: SG.coverageList(B.sections), pg: "the last page" });
  const cover = ctx.photos.find(p => p.id === (B.coverPhotoId || R.coverPhotoId)), obs = new Set(B.obs || []);
  ed.innerHTML = `<h3 style="margin:0 0 12px">Overview page</h3>
    <div class="row" style="align-items:flex-start;gap:14px;margin-bottom:14px">${slot(cover?.id, `id="cvPick"`, "Cover photo")}<p class="mini" style="flex:1;margin:0">The big photo on page 1. ${B.coverPhotoId ? "" : R.coverPhotoId ? "Using the report’s cover photo — pick one to use a different photo for this building." : ""}</p></div>
    <label class="f">Roof condition<textarea data-c="condition" rows="3" placeholder="The roof appears aged and visibly weathered, with…">${esc(B.condition || "")}</textarea></label>
    <div class="obs"><span class="sub" style="font-weight:700;margin-right:4px">Tick what you see, then</span><button class="btn sm" id="obsWrite">Write it for me</button>${SG.OBS.map(o => `<label class="obsc ${obs.has(o) ? "on" : ""}"><input type="checkbox" data-obs="${esc(o)}" ${obs.has(o) ? "checked" : ""}>${esc(o)}</label>`).join("")}</div>
    ${T.recH ? `<label class="f" style="margin-top:14px">${esc(T.recH)} <small>(leave empty for the standard wording)</small><textarea data-c="rec" rows="3" placeholder="${esc(T.rec)}">${esc(B.rec || "")}</textarea></label>` : ""}
    <label class="f" style="margin-top:14px">${esc(T.covH)} <small>(written for you from the pages you have — edit to override)</small><textarea data-c="coverage" rows="3" placeholder="${esc(cov)}">${esc(B.coverage || "")}</textarea></label>
    <p class="mini">Leave it empty to use: “${esc(cov)}”</p>`;
  ed.oninput = e => { const t = e.target; if (t.dataset.c) { B[t.dataset.c] = t.value; change(); } };
  ed.onchange = e => { const o = e.target.dataset.obs; if (o == null) return; const s = new Set(B.obs || []); e.target.checked ? s.add(o) : s.delete(o); B.obs = SG.OBS.filter(x => s.has(x)); e.target.closest(".obsc").classList.toggle("on", e.target.checked); change(false); };
  ed.onclick = async e => {
    if (e.target.closest("#cvPick")) { const id = (await pickPhotos({ title: "Cover photo", multi: false, selected: cover ? [cover.id] : [] }))?.[0]; if (id) { B.coverPhotoId = id; change(); drawCoverEditor(); } }
    if (e.target.closest("#obsWrite")) { const t = SG.conditionSentence(B.obs); if (!t) return toast("Tick a few observations first"); if (B.condition && !await confirmBox("Replace the roof condition text?", t, "Replace")) return; B.condition = t; change(); drawCoverEditor(); }
  };
}
/* one click: pages from the photo categories (Building › Roof section › Close-ups / Elements / Gutters / Anomalies) */
function quickBuild(box) {
  const R = ctx.R, B = curB(), nodes = allNodes(), tops = childrenOf("", nodes), photosIn = n => ctx.photos.filter(p => !p.hidden && under(p.category, n)), direct = n => ctx.photos.filter(p => !p.hidden && p.category === n);
  const guess = tops.find(t => B.name && t.toLowerCase() === B.name.toLowerCase()) || tops.find(t => !sameOverview(t)) || tops[0] || "";
  const m = modal({ title: "Build pages from photo categories", wide: true, body: `<div class="grid3"><label class="f">Photos for this building<select id="qbTop"><option value="">All photos (whole house)</option>${tops.map(t => `<option value="${esc(t)}" ${t === guess ? "selected" : ""}>${esc(t)} (${photosIn(t).length})</option>`).join("")}</select></label>
    <label class="f">Building name<input id="qbName" value="${esc(B.name || guess)}"></label><label class="f">Inspection level<select id="qbLvl">${(() => { const lv = levelJob(R) || B.scope || levelOf(R); return `<option value="basic">Basic</option><option value="comprehensive" ${lv === "comprehensive" ? "selected" : ""}>Comprehensive</option><option value="residential" ${lv === "residential" ? "selected" : ""}>Residential</option>`; })()}</select></label></div>
    <div id="qbPlan" style="margin-top:12px"></div>`,
    foot: `<span class="sub" id="qbCount" style="margin-right:auto"></span><button class="btn" data-close>Cancel</button><button class="btn pri" id="qbGo">Build pages</button>`,
    onMount: (ov, close) => {
      let plan = [];
      const draw = () => {
        if ($("#qbLvl", ov).value === "residential") return drawRes();
        const top = $("#qbTop", ov).value, secsN = childrenOf(top, nodes).filter(n => !sameOverview(lastSeg(n)));
        const globalOv = tops.find(t => sameOverview(t)), ovIn = n => { const o = childrenOf(n, nodes).find(c => sameOverview(lastSeg(c))); return o ? photosIn(o)[0] : null; };
        const topPhoto = (ovIn(top) || (globalOv && photosIn(globalOv)[0]) || photosIn(top)[0]);
        plan = [{ k: "top", on: true, label: "Top view", photo: topPhoto }, { k: "side", on: true, label: "Side views (pick the 8 photos after)" }];
        secsN.forEach(sn => { const g = /roof|side|wall|face/i.test(lastSeg(sn)) ? lastSeg(sn) : `${lastSeg(sn)} Roof`, overview = ovIn(sn) || topPhoto;
          const kids = childrenOf(sn, nodes).filter(c => !sameOverview(lastSeg(c)));
          const items = kids.length ? kids.map(c => ({ name: lastSeg(c), n: c, photos: photosIn(c) })) : [{ name: lastSeg(sn), n: sn, photos: direct(sn) }];
          const KO = { closeup: 0, elements: 1, gutters: 2, anomalies: 3 };
          items.filter(x => x.photos.length).sort((a, b) => KO[kindOfName(a.name)] - KO[kindOfName(b.name)] || a.name.localeCompare(b.name, undefined, { numeric: true })).forEach(x => { const kind = kindOfName(x.name), row = /^row\s*\d+/i.test(x.name);
            plan.push({ k: kind, group: g, on: !row, cat: x.n, label: `${g} · ${x.name}`, kind, photos: x.photos, overview, take: kind === "closeup" ? 4 : x.photos.length }); }); });
        if (!secsN.length) { const kids = photosIn(top); if (kids.length) plan.push({ k: "elements", group: "", on: true, cat: top, label: `${top} · all photos`, kind: "elements", photos: kids, overview: topPhoto, take: Math.min(4, kids.length) }); }
        plan.push({ k: "closing", on: true, label: "Disclaimer and Photo Link (QR code)" });
        $("#qbPlan", ov).innerHTML = `<div class="qbl">${plan.map((p, i) => `<label class="qbrow"><input type="checkbox" data-qi="${i}" ${p.on ? "checked" : ""}><span class="grow"><b>${esc(p.label)}</b><small>${p.photos ? `${SG.KIND_T[p.kind]} page${p.take > 4 ? "s" : ""} · ${p.photos.length} photo${p.photos.length === 1 ? "" : "s"}${p.kind === "closeup" ? ` — uses the first <input class="in qbtake" type="number" min="1" max="${p.photos.length}" value="${p.take}" data-qt="${i}"> (4 per page)` : ""}` : p.photo ? "uses the first overview photo" : ""}</small></span>${p.photos ? `<select class="in qbk" data-qk="${i}">${KIND_OPTS.slice(0, 4).map(([v, t]) => `<option value="${v}" ${v === p.kind ? "selected" : ""}>${t}</option>`).join("")}</select>` : ""}</label>`).join("")}</div>
          <p class="mini">“Row …” folders start unticked. Each roof section uses its “Overview” folder photo as the overview (or the building’s top view) — you can change any page after.</p>`;
        $("#qbCount", ov).textContent = `${plan.filter(p => p.on).length} pages`;
      };
      const drawRes = () => {
        if ($("#qbTop", ov).value && /slope|metal|side view|top view|overview|close/i.test($("#qbTop", ov).value)) $("#qbTop", ov).value = "";
        const top = $("#qbTop", ov).value, cands = top ? childrenOf(top, nodes) : tops, pics = n => photosIn(n);
        const ovC = cands.find(c => /top/i.test(lastSeg(c))) || cands.find(c => sameOverview(lastSeg(c))), topPhoto = ovC ? pics(ovC)[0] : pics(top || cands[0] || "")[0];
        const sideC = cands.find(c => /side|elevation|face|corner/i.test(lastSeg(c)) && !/slope/i.test(lastSeg(c)));
        plan = [{ k: "top", on: true, label: "Top view", photo: topPhoto }, { k: "side_res", on: true, label: `Side views${sideC ? ` · from “${lastSeg(sideC)}”` : " (pick the 8 photos after)"}`, photos: sideC ? pics(sideC).slice(0, 8) : null, side: true }];
        cands.filter(c => /slope/i.test(lastSeg(c))).sort((a, b) => SG.SLOPES.findIndex(x => lastSeg(a).toLowerCase().startsWith(x.split(" ")[0].toLowerCase())) - SG.SLOPES.findIndex(x => lastSeg(b).toLowerCase().startsWith(x.split(" ")[0].toLowerCase()))).forEach(c => {
          const g = lastSeg(c), ps = direct(c).length ? direct(c) : pics(c), test = childrenOf(c, nodes).find(x => /test|square|sq\b|hit/i.test(lastSeg(x))), tp = test ? pics(test)[0] : ps[1] || ps[0];
          const closeF = childrenOf(c, nodes).find(x => /close/i.test(lastSeg(x))), tiles = (closeF ? pics(closeF) : test ? pics(test).slice(1) : []).slice(0, 10);
          plan.push({ k: "slope", on: true, group: g, label: `${g} · slope photo + highlighted top view`, photo: ps[0], top: topPhoto });
          plan.push({ k: "hits", on: true, group: g, label: `${g} · test area${test ? ` (from “${lastSeg(test)}”)` : ""}${tiles.length ? ` + ${tiles.length} close-ups` : ""}`, photo: tp, tiles }); });
        // roof metals: the "Roof Metals" folder plus each slope's "Elements" folder (vents, pipes)
        const metF = [...cands.filter(c => /metal|vent|penetration|flashing/i.test(lastSeg(c))), ...cands.filter(c => /slope/i.test(lastSeg(c))).flatMap(c => childrenOf(c, nodes).filter(x => /element|metal|vent|pipe|penetration/i.test(lastSeg(x))))];
        const metP = [...new Map(metF.flatMap(pics).map(p => [p.id, p])).values()];
        if (metP.length) plan.push({ k: "metals", on: true, group: "", label: `Roof metals · ${metP.length} photos${metF.length > 1 ? ` from ${metF.map(lastSeg).filter((v, i, a) => a.indexOf(v) === i).join(" + ")}` : ""}`, photos: metP, overview: topPhoto, take: metP.length, kind: "metals" });
        plan.push({ k: "closing", on: true, label: "Disclaimer and Photo Link (QR code)" });
        $("#qbPlan", ov).innerHTML = `<div class="qbl">${plan.map((p, i) => `<label class="qbrow"><input type="checkbox" data-qi="${i}" ${p.on ? "checked" : ""}><span class="grow"><b>${esc(p.label)}</b><small>${p.k === "slope" ? "You draw the yellow highlight on the top view after" : p.k === "hits" ? (p.tiles?.length ? `You circle the spots on the top photo; the ${p.tiles.length} close-up photos go underneath` : "You circle the spots; add close-up photos after (or tiles are cut from the circles)") : p.k === "metals" ? "You click each item on the overview" : ""}</small></span></label>`).join("")}</div>
          <p class="mini">Name the photo folders “Front Slope”, “Right Slope”, “Rear Slope”, “Left Slope” and “Roof Metals” (inside each slope, optionally a “Test Square” folder and a “Close-ups” folder for the bottom photos, plus “Overviews” / “Side Views”) and it finds everything for you.</p>`;
        $("#qbCount", ov).textContent = `${plan.filter(p => p.on).length} pages`;
      };
      draw(); $("#qbTop", ov).onchange = () => { $("#qbName", ov).value = $("#qbTop", ov).value || $("#qbName", ov).value; draw(); }; $("#qbLvl", ov).onchange = draw;
      ov.addEventListener("change", e => { const i = e.target.dataset.qi, k = e.target.dataset.qk, t = e.target.dataset.qt; if (i != null) plan[+i].on = e.target.checked; if (k != null) plan[+k].kind = e.target.value; if (t != null) plan[+t].take = Math.max(1, +e.target.value || 4); $("#qbCount", ov).textContent = `${plan.filter(p => p.on).length} pages`; });
      $("#qbGo", ov).onclick = async () => {
        if ((B.sections || []).length && !await confirmBox("Replace this building’s pages?", "The pages you already made for this building are replaced. Photos aren’t touched.", "Replace")) return;
        const out = [];
        plan.filter(p => p.on).forEach(p => {
          if (p.k === "top") { const s = SG.newSection("top"); s.photoId = p.photo?.id || ""; out.push(s); }
          else if (p.k === "side_res") { const s = SG.newSection("side_res"); (p.photos || []).forEach((ph, i) => { if (s.items[i]) s.items[i].photoId = ph.id; }); out.push(s); }
          else if (p.k === "slope") { const s = SG.newSection("slope", p.group); s.photoId = p.photo?.id || ""; s.topId = p.top?.id || ""; out.push(s); }
          else if (p.k === "hits") { const s = SG.newSection("hits", p.group); s.photoId = p.photo?.id || ""; s.tiles = (p.tiles || []).map(ph => ({ photoId: ph.id, cx: .5, cy: .5 })); s.tileN = s.tiles.length > 8 ? 10 : 8; out.push(s); }
          else if (p.k === "side") out.push(SG.newSection("side"));
          else if (p.k === "closing") out.push(SG.newSection("closing"));
          else { const list = p.photos.slice(0, p.kind === "closeup" ? p.take : p.photos.length);
            const per = p.kind === "metals" ? 10 : 4;
            for (let k = 0; k < list.length; k += per) { const s = SG.newSection(p.kind, p.group); s.mainId = p.overview?.id || ""; if (k) s.title += ""; s.markers = list.slice(k, k + per).map((ph, j) => ({ id: uid(), photoId: ph.id, label: p.kind === "closeup" ? `Roof surface - Detail ${j + 1}` : (ph.caption || ""), x: null, y: null })); out.push(s); } }
        });
        B.sections = out; B.name = $("#qbName", ov).value.trim(); B.scope = $("#qbLvl", ov).value; ctx.secSel = out.find(s => s.type === "annotated")?.id || out[0]?.id; change(); close(); tabPages(box);
        if (B.scope === "residential" && R.coverPhotoId == null) {} toast(`${out.length} pages built — now ${B.scope === "residential" ? "highlight each slope, circle the test areas and place the roof-metal circles" : "click each overview photo to place the circles and boxes"}`);
      };
    } });
}

function drawSecEditor() {
  const ed = $("#secEd"); if (!ed) return; const R = ctx.R, B = curB(), s = (B.sections || []).find(x => x.id === ctx.secSel);
  if (!s) { ed.innerHTML = SG.scopeOf(R.scope)?.report === false ? `<div class="empty"><b>Photo delivery — no report pages needed</b>${esc(SG.scopeOf(R.scope).title)} delivers organized photos. Sort them into categories on the Photos tab; clients see every photo and can download them all. Add pages here only if you want a PDF too.</div>` : `<div class="empty"><b>No pages yet</b>Click <b>Build</b> to make them from your photo categories, or <b>Add</b> one at a time.</div>`; return; }
  const head = `<div class="row" style="margin-bottom:14px;align-items:flex-end"><label class="f" style="flex:1">Page title<input data-s="title" value="${esc(s.title || "")}"></label>${["annotated", "slope", "hits"].includes(s.type) ? `<label class="f" style="width:200px">Roof section<input data-s="group" list="grpL" value="${esc(s.group || "")}" placeholder="e.g. North East Roof"><datalist id="grpL">${groupsOf(B).map(g => `<option value="${esc(g)}">`).join("")}</datalist></label>` : ""}<button class="btn sm danger" id="secDel">Delete page</button></div>`;
  const redraw = () => tabPages($("#tab"));
  const save = () => { change(); };
  if (s.type === "top") {
    const p = ctx.photos.find(x => x.id === s.photoId);
    ed.innerHTML = head + `<div class="row" style="margin-bottom:10px"><button class="btn ${p ? "" : "pri"}" id="tPick">${ico("img")} ${p ? "Change photo" : "Choose the top-view photo"}</button>${northCtl(s)}</div>${p ? `<div class="anno" style="cursor:default"><img src="${esc(p.webUrl)}" alt="" draggable="false">${s.north?.show !== false ? `<span class="north" style="transform:rotate(${+s.north?.angle || 0}deg)"><b>N</b></span>` : ""}</div>` : ""}`;
  }
  if (s.type === "slope") {
    const ph = ctx.photos.find(x => x.id === s.photoId), top = ctx.photos.find(x => x.id === s.topId), polys = s.polys || (s.polys = []), cur = ctx.polyOpen && polys[polys.length - 1];
    ed.innerHTML = head + `<div class="grid2" style="margin-bottom:12px"><div><div class="sub" style="font-weight:700;margin-bottom:6px">Slope photo <small>(top of the page)</small></div>${slot(s.photoId, `id="slPick"`, "Slope photo")}</div>
      <div><div class="sub" style="font-weight:700;margin-bottom:6px">Top view <small>(the slope gets highlighted on it)</small></div>${slot(s.topId, `id="slTop"`, "Top-view photo")}${!top && ctx.lastTop ? `<button class="btn sm" id="slTopLast" style="margin-top:6px">Use the same top view as the last slope</button>` : ""}</div></div>
      ${top ? `<div class="placebar ${cur ? "on" : ""}">${cur ? `<b>Click each corner of the ${esc(s.group || "slope")} on the top view</b> — ${cur.length} corner${cur.length === 1 ? "" : "s"} so far. Click the first corner again (or <b>Done</b>) to finish.` : polys.length ? `${polys.length} highlighted area${polys.length > 1 ? "s" : ""} · add another for slopes split by a dormer or gable` : "Click <b>Highlight the slope</b>, then click its corners on the photo"}</div>
        <div class="anno" id="slAnno" style="cursor:${cur ? "crosshair" : "default"}"><img src="${esc(top.webUrl)}" alt="" draggable="false"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" class="polysvg">${polys.map((pg, i) => `<polygon points="${pg.map(q => `${q.x * 1000},${q.y * 1000}`).join(" ")}" class="${cur && i === polys.length - 1 ? "open" : ""}"/>`).join("")}${cur ? cur.map(q => `<circle cx="${q.x * 1000}" cy="${q.y * 1000}" r="7"/>`).join("") : ""}</svg></div>
        <div class="row" style="margin-top:10px">${cur ? `<button class="btn pri" id="pgDone">Done</button><button class="btn" id="pgUndo">Undo point</button><button class="btn ghost" id="pgCancel">Cancel shape</button>` : `<button class="btn pri" id="pgNew">${polys.length ? "Highlight another area" : "Highlight the slope"}</button>${polys.length ? `<button class="btn" id="pgPop">Remove last area</button>` : ""}`}<span class="spacer"></span><label class="chk"><input type="checkbox" id="nShow2" ${s.north?.show ? "checked" : ""}> North arrow</label></div>` : ""}`;
  }
  if (s.type === "hits") {
    const ph = ctx.photos.find(x => x.id === s.photoId), hs = s.hits || (s.hits = []), N = +s.tileN || 8, tiles = s.tiles || (s.tiles = []);
    ed.innerHTML = head + `<div class="row" style="margin-bottom:10px;align-items:flex-end;gap:12px"><div>${slot(s.photoId, `id="hPick"`, "Test-area photo")}</div><label class="f" style="flex:1">Caption above the photo<input data-s="caption" value="${esc(s.caption || "")}" placeholder="This image makes up less than 1 SQ"></label></div>
      ${ph ? `<div class="placebar">Click each spot to circle it (${hs.length} circled). Drag a circle to move it · double-click to remove it.</div>
        <div class="anno" id="hAnno"><img src="${esc(ph.webUrl)}" alt="" draggable="false">${hs.map((h, i) => `<span class="hc" data-h="${i}" style="left:${h.x * 100}%;top:${h.y * 100}%;width:${(s.r || .018) * 200}%;"></span>`).join("")}</div>
        <div class="row" style="margin-top:10px;gap:16px"><label class="f" style="flex-direction:row;display:flex;align-items:center;gap:8px">Circle size <input type="range" id="hR" min="0.008" max="0.05" step="0.001" value="${s.r || .018}"></label>${hs.length ? `<button class="btn sm ghost" id="hClr">Clear all circles</button>` : ""}</div>` : `<div class="empty" style="padding:30px"><b>Pick the test-area photo</b>The close shot of about one square of shingles.</div>`}
      <div class="row" style="margin:18px 0 6px;align-items:center"><h3 style="margin:0">Close-ups</h3><span class="sub">Click a square to choose its photo, then zoom in and center what you want to show.</span><span class="spacer"></span>
        <label class="f" style="flex-direction:row;display:flex;align-items:center;gap:6px">Squares<select id="tN">${[4, 5, 6, 8, 10].map(n => `<option ${n === N ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>
      <div class="tgrid" style="grid-template-columns:repeat(${N <= 8 ? Math.min(4, N) : 5},1fr)">${Array.from({ length: N }, (_, i) => { const t = tiles[i]; return `<button class="tcell ${t?.photoId ? "has" : ""}" data-tc="${i}" aria-label="Close-up ${i + 1}">${t?.photoId ? tileImg(t) + (s.tileCircle !== false ? `<i class="tcirc"></i>` : "") : `<span>+<small>Close-up ${i + 1}</small></span>`}</button>`; }).join("")}</div>
      <div class="row" style="margin-top:8px"><label class="chk"><input type="checkbox" id="tCirc" ${s.tileCircle !== false ? "checked" : ""}> Yellow circle in the middle of each close-up</label><span class="spacer"></span>${ph && hs.length ? `<button class="btn sm" id="tAuto" title="Fills the empty squares with zoomed-in spots from your circles">Fill empty squares from my circles</button>` : ""}</div>`;
  }
  if (s.type === "closing") {
    const T = SG.RTEXT[B.scope] || SG.RTEXT.basic, C = s.closing || (s.closing = {});
    const fld = (k, lab, rows) => `<label class="f">${lab}<textarea data-cl="${k}" rows="${rows}" placeholder="${esc(T[k])}">${esc(C[k] || "")}</textarea></label>`;
    ed.innerHTML = head + `<p class="mini" style="margin:0 0 12px">Written for a ${B.scope === "comprehensive" ? "comprehensive" : "basic"} inspection with the building name, date and roof sections filled in. Leave a box empty to use the standard wording (shown faded), or type your own.</p>
      ${fld("disc", "Inspection disclosure", 4)}${fld("basis", "Basis of reported observations", 4)}${fld("method", "Method and limitations", 5)}${fld("thanks", "Thank-you note", 3)}
      <p class="mini">The QR code and “Open original photo gallery” button link to the client photo page${R.shared ? "" : " — turn on the client link first so they’re added"}.</p>`;
  }
  if (s.type === "photos") {
    ed.innerHTML = head + `<label class="f" style="max-width:320px;margin-bottom:14px">Layout<select data-s="layout">${[["1", "1 large photo per page"], ["2", "2 large photos per page"], ["4", "4 photos (2 × 2)"], ["6", "6 photos (2 × 3)"], ["8", "8 photos (2 × 4)"]].map(([v, t]) => `<option value="${v}" ${String(s.layout) === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
     <div class="slots">${(s.items || []).map((it, i) => `<div class="slotrow" data-i="${i}">${slot(it.photoId, `data-pick="${i}"`)}<input class="in" data-lab="${i}" value="${esc(it.label || "")}" placeholder="Label (optional)"><span class="mv"><button class="icon-btn" data-imv="-1" aria-label="Move up">▲</button><button class="icon-btn" data-imv="1" aria-label="Move down">▼</button><button class="icon-btn" data-idel aria-label="Remove">${ico("x")}</button></span></div>`).join("")}</div>
     <div class="row" style="margin-top:12px"><button class="btn pri" id="addMany">${ico("plus")} Add photos</button><button class="btn" id="addSlot">Add empty labeled slot</button></div><p class="mini">Empty slots are skipped in the PDF. More photos than fit flow onto a “(cont.)” page.</p>`;
  }
  if (s.type === "annotated") {
    const main = ctx.photos.find(p => p.id === s.mainId), ms = s.markers || (s.markers = []), zoom = s.mode === "zoom";
    const pend = ms.findIndex(m => m.x == null), labs = SG.LABELS[s.kind] || SG.MARKER_LABELS;
    const sameG = s.group ? (B.sections || []).filter(x => x !== s && x.type === "annotated" && x.group === s.group) : [];
    ed.innerHTML = head + `<div class="row" style="margin-bottom:10px;gap:8px"><label class="f" style="width:220px">Page type<select id="aKind">${KIND_OPTS.map(([v, t]) => `<option value="${v}" ${(s.kind || "") === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <button class="btn ${main ? "" : "pri"}" id="pickMain" style="align-self:flex-end">${ico("img")} ${main ? "Change overview photo" : "Choose the overview photo"}</button>
      ${main && sameG.some(x => x.mainId !== s.mainId) ? `<button class="btn sm" id="mainAll" style="align-self:flex-end">Use it for all ${esc(s.group)} pages</button>` : ""}<span class="spacer"></span>${northCtl(s)}</div>
     ${main ? `<div class="placebar ${pend >= 0 ? "on" : ""}">${pend >= 0 ? `<b>Click the photo to place ${zoom ? "box" : "circle"} ${pend + 1}</b>${ms[pend].label ? ` — ${esc(ms[pend].label)}` : ""}` : zoom ? "Drag a box to move it · drag its corner to resize · ⌖ to place it again" : "Drag circles to move them · click the photo to add another · ⌖ to place one again"}</div>
       <div class="anno ${pend >= 0 ? "placing" : ""}" id="anno"><img src="${esc(main.webUrl)}" alt="" draggable="false">${ms.map((m, i) => m.x == null ? "" : zoom ? `<span class="zb" data-m="${i}" style="left:${m.x * 100}%;top:${m.y * 100}%;width:${(m.w || .05) * 100}%;height:${(m.h || .05) * 100}%"><i>${i + 1}</i><em class="zh" data-zh="${i}"></em></span>` : `<span class="mk" data-m="${i}" style="left:${m.x * 100}%;top:${m.y * 100}%"><i>${i + 1}</i></span>`).join("")}${s.north?.show !== false ? `<span class="north" style="transform:rotate(${+s.north?.angle || 0}deg)"><b>N</b></span>` : ""}</div>` : `<div class="empty" style="padding:30px"><b>Pick the overview photo</b>The wide shot of this roof section that the ${zoom ? "boxes" : "circles"} go on.</div>`}
     <div class="slots" style="margin-top:14px">${ms.map((m, i) => `<div class="slotrow ${i === pend ? "pending" : ""}" data-i="${i}"><span class="mknum ${zoom ? "sq" : ""}">${i + 1}</span>${m.photoId && thumbOf(m.photoId) ? `<button class="slot has cslot" data-mpick="${i}" title="Zoom and center this close-up" style="aspect-ratio:${SG.markerBoxAspect(s, i)}">${tileImg({ photoId: m.photoId, ...(m.crop || { side: 9 }) }, SG.markerBoxAspect(s, i))}<em>${m.crop ? "Zoomed" : "Zoom"}</em></button>` : slot(m.photoId, `data-mpick="${i}"`, "Close-up")}<input class="in" data-mlab="${i}" list="mkLabels" value="${esc(m.label || "")}" placeholder="${esc(labs[0] || "Label")}"><button class="icon-btn" data-mre="${i}" title="Place it again" aria-label="Place marker ${i + 1} again">⌖</button><button class="icon-btn" data-mup="${i}" aria-label="Move up">▲</button><button class="icon-btn" data-mdel="${i}" aria-label="Remove">${ico("x")}</button></div>`).join("")}</div>
     <datalist id="mkLabels">${labs.map(l => `<option value="${esc(l)}">`).join("")}</datalist>
     <div class="row" style="margin-top:12px"><button class="btn" id="mAdd">${ico("plus")} Add close-up photos</button>${zoom && ms.length > 1 ? `<button class="btn" id="zNest" title="Make each box sit inside the one before it">Nest boxes</button>` : ""}</div>
     <p class="mini">${ms.length > 4 ? `Photos 5 and up continue on a “(cont.)” page with the same overview.` : ms.length === 1 ? "One close-up shows large under the overview." : "Up to 4 close-ups per page under the overview."}</p>`;
  }
  if (s.type === "compare") {
    ed.innerHTML = head + `<div class="grid2"><label class="f">Notice title<input data-s="bannerTitle" value="${esc(s.bannerTitle || "")}"></label><label class="f">&nbsp;<span></span></label><label class="f full">Notice text<textarea data-s="bannerText" rows="2">${esc(s.bannerText || "")}</textarea></label>
     <label class="f">Left column label<input data-s="leftLabel" value="${esc(s.leftLabel || "")}"></label><label class="f">Right column label<input data-s="rightLabel" value="${esc(s.rightLabel || "")}"></label></div>
     <div class="slots" style="margin-top:14px">${(s.pairs || []).map((p, i) => `<div class="slotrow pair" data-i="${i}">${slot(p.a, `data-pa="${i}"`, "Original")}<span style="font-size:20px;color:var(--mute)">→</span>${slot(p.b, `data-pb="${i}"`, "Visualization")}<span class="spacer"></span><button class="icon-btn" data-pdel="${i}" aria-label="Remove">${ico("x")}</button></div>`).join("")}</div>
     <div class="row" style="margin-top:12px"><button class="btn" id="addPair">${ico("plus")} Add a pair</button></div><p class="mini">Upload the simulated or thermal images on the Photos tab (you can hide them from the gallery) and pick them here. Two pairs fit on a page.</p>`;
  }
  if (s.type === "recs") {
    const rows = (k, a, b, pa, pb) => (s[k] || []).map((o, i) => `<div class="row rrow" data-k="${k}" data-i="${i}" style="flex-wrap:nowrap;align-items:flex-start;margin-bottom:6px"><div style="flex:1;display:flex;flex-direction:column;gap:5px"><input class="in" data-f="${a}" value="${esc(o[a] || "")}" placeholder="${pa}">${k === "options" ? `<textarea class="in" data-f="desc" rows="2" placeholder="Description">${esc(o.desc || "")}</textarea>` : ""}</div><input class="in" data-f="${b}" value="${esc(o[b] || "")}" placeholder="${pb}" style="width:150px"><button class="icon-btn" data-rdel aria-label="Remove">${ico("x")}</button></div>`).join("");
    ed.innerHTML = head + `<div class="grid2"><label class="f full">Heading<input data-s="heading" value="${esc(s.heading || "")}"></label><label class="f full">Intro<textarea data-s="intro" rows="2">${esc(s.intro || "")}</textarea></label></div>
     <h3 style="margin:16px 0 8px">Options</h3>${rows("options", "title", "price", "Option name", "$500 – $1,500")}<button class="btn sm" data-radd="options">${ico("plus")} Add option</button>
     <h3 style="margin:16px 0 8px">À la carte list</h3><label class="f" style="margin-bottom:8px">List title<input data-s="extrasTitle" value="${esc(s.extrasTitle || "")}"></label>${rows("extras", "name", "price", "Item", "$200 – $500")}<button class="btn sm" data-radd="extras">${ico("plus")} Add item</button>
     <div class="grid2" style="margin-top:14px"><label class="f full">Note under the list<input data-s="extrasNote" value="${esc(s.extrasNote || "")}"></label><label class="f full">Price disclaimer<input data-s="footnote" value="${esc(s.footnote || "")}"></label>
      <label class="f full">Thank-you box note<textarea data-s="closingNote" rows="2">${esc(s.closingNote || "")}</textarea></label>
      <label class="chk full"><input type="checkbox" id="galLink" ${s.galleryLink !== false ? "checked" : ""}> Add a “Photo gallery” button that opens the online report (needs the client link on)</label>
      <label class="f">Right box title<input data-s="servicesTitle" value="${esc(s.servicesTitle || "")}"></label><label class="f">Button text<input data-s="servicesLabel" value="${esc(s.servicesLabel || "")}"></label>
      <label class="f full">Right box text<textarea data-s="servicesText" rows="2">${esc(s.servicesText || "")}</textarea></label><label class="f full">Button link <small>(leave blank to hide the button)</small><input data-s="servicesUrl" value="${esc(s.servicesUrl || "")}" placeholder="https://serviceaffiliatesne.com"></label></div>`;
  }
  if (s.type === "text") ed.innerHTML = head + `<label class="f">Text<textarea data-s="body" rows="14">${esc(s.body || "")}</textarea></label>`;

  const pick1 = async (cur, title) => (await pickPhotos({ title, multi: false, selected: cur ? [cur] : [] }))?.[0];
  if (s.type === "slope" || s.type === "hits") { const sm = $(`.secitem[data-sec="${s.id}"] small`), left = s.type === "slope" ? !(s.photoId && s.topId && (s.polys || []).some(p => p.length > 2)) : !(s.photoId && (s.hits || []).length); if (sm) sm.innerHTML = left ? `<span class="todo">${s.type === "slope" ? "highlight to draw" : "circles to add"}</span>` : esc(SG.SECTION_TYPES[s.type].t); }
  if (s.type === "slope") { ed.oninput = e => { const t = e.target; if (t.dataset.s) { s[t.dataset.s] = t.value; save(); if (t.dataset.s === "title") { const b = $(`.secitem[data-sec="${s.id}"] b`); if (b) b.textContent = t.value || "Untitled"; } } }; ed.onchange = e => { if (e.target.dataset.s === "group") tabPages($("#tab")); }; ed.onclick = async e => { if (e.target.closest("#secDel")) { if (await confirmBox("Delete this page?", s.title || "", "Delete", true)) { B.sections = B.sections.filter(x => x !== s); change(); tabPages($("#tab")); } } }; }
  if (s.type === "slope") {
    const an = $("#slAnno");
    const slopeClick = async e => {
      if (e.target.closest("#secDel")) { if (await confirmBox("Delete this page?", s.title || "", "Delete", true)) { B.sections = B.sections.filter(x => x !== s); change(); tabPages($("#tab")); } return; }
      if (e.target.closest("#slPick")) { const id = await pick1(s.photoId, "Slope photo"); if (id) { s.photoId = id; save(); redraw(); } }
      if (e.target.closest("#slTop")) { const id = await pick1(s.topId, "Top-view photo"); if (id) { s.topId = id; ctx.lastTop = id; save(); redraw(); } }
      if (e.target.closest("#slTopLast")) { s.topId = ctx.lastTop; save(); redraw(); }
      if (e.target.closest("#pgNew")) { s.polys.push([]); ctx.polyOpen = true; save(); drawSecEditor(); }
      if (e.target.closest("#pgDone")) { const c = s.polys[s.polys.length - 1]; if (c.length < 3) return toast("Click at least 3 corners"); ctx.polyOpen = false; save(); drawSecEditor(); }
      if (e.target.closest("#pgUndo")) { s.polys[s.polys.length - 1].pop(); save(); drawSecEditor(); }
      if (e.target.closest("#pgCancel")) { s.polys.pop(); ctx.polyOpen = false; save(); drawSecEditor(); }
      if (e.target.closest("#pgPop")) { s.polys.pop(); save(); drawSecEditor(); }
    };
    ed.onclick = slopeClick;
    ed.onchange = e => { if (e.target.id === "nShow2") { s.north = { ...(s.north || {}), show: e.target.checked }; save(); } if (e.target.dataset.s === "group") tabPages($("#tab")); };
    if (an) an.onclick = (e => { if (!ctx.polyOpen) return; const r = an.querySelector("img").getBoundingClientRect(), c = s.polys[s.polys.length - 1], q = { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4) };
      if (c.length >= 3 && Math.hypot((q.x - c[0].x) * r.width, (q.y - c[0].y) * r.height) < 14) { ctx.polyOpen = false; save(); toast("Slope highlighted"); return drawSecEditor(); } // clicked the first corner = done
      c.push(q); save(); drawSecEditor(); });
    return;
  }
  if (s.type === "hits") {
    ed.onclick = async e => {
      if (e.target.closest("#secDel")) { if (await confirmBox("Delete this page?", s.title || "", "Delete", true)) { B.sections = B.sections.filter(x => x !== s); change(); tabPages($("#tab")); } return; }
      if (e.target.closest("#hPick")) { const id = await pick1(s.photoId, "Test-area photo"); if (id) { s.photoId = id; save(); redraw(); } return; }
      if (e.target.closest("#hClr")) { if (await confirmBox("Clear every circle?", "", "Clear")) { s.hits = []; save(); drawSecEditor(); } return; }
      if (e.target.closest("#tAuto")) { const N = +s.tileN || 8; s.tiles = s.tiles || []; let k = 0; for (let i = 0; i < N && k < s.hits.length; i++) { if (s.tiles[i]?.photoId) continue; const h = s.hits[k++]; s.tiles[i] = { photoId: s.photoId, cx: h.x, cy: h.y, side: (s.r || .018) * 2 * 2.6 }; } save(); drawSecEditor(); return; }
      const tc = e.target.closest("[data-tc]"); if (tc) { const i = +tc.dataset.tc, t = s.tiles[i];
        let pid = t?.photoId; if (!pid) { pid = await pick1(null, `Photo for close-up ${i + 1}`); if (!pid) return; }
        const res = await cropTile({ ...(t || {}), photoId: pid }, `Close-up ${i + 1}`, s.tileCircle !== false); if (!res) return;
        if (res === "remove") s.tiles[i] = null; else s.tiles[i] = res; save(); drawSecEditor(); return; }
    };
    ed.onchange = e => { const t = e.target; if (t.id === "tCirc") { s.tileCircle = t.checked; save(); drawSecEditor(); } if (t.id === "tN") { s.tileN = +t.value; save(); drawSecEditor(); } if (t.dataset.s === "group") tabPages($("#tab")); };
    ed.oninput = e => { const t = e.target; if (t.dataset.s) { s[t.dataset.s] = t.value; save(); if (t.dataset.s === "title") { const b = $(`.secitem[data-sec="${s.id}"] b`); if (b) b.textContent = t.value || "Untitled"; } return; }
      if (t.id === "hR") { s.r = +t.value; $$(".hc", ed).forEach(c => c.style.width = s.r * 200 + "%"); save(); } };
    const an = $("#hAnno"); if (!an) return;
    const img = an.querySelector("img"), pos = e => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
    let drag = null, clickT = null;
    an.onpointerdown = e => { const c = e.target.closest(".hc"); if (!c) return; e.preventDefault(); drag = { el: c, i: +c.dataset.h, moved: false }; c.setPointerCapture(e.pointerId); };
    an.onpointermove = e => { if (!drag) return; drag.moved = true; const p = pos(e), h = s.hits[drag.i]; h.x = +p.x.toFixed(4); h.y = +p.y.toFixed(4); drag.el.style.left = h.x * 100 + "%"; drag.el.style.top = h.y * 100 + "%"; };
    an.onpointerup = () => { if (drag?.moved) save(); drag = null; };
    an.ondblclick = e => { const c = e.target.closest(".hc"); if (!c) return; clearTimeout(clickT); s.hits.splice(+c.dataset.h, 1); save(); drawSecEditor(); };
    img.onclick = e => { const p = pos(e); clearTimeout(clickT); clickT = setTimeout(() => { s.hits.push({ x: +p.x.toFixed(4), y: +p.y.toFixed(4) }); save(); drawSecEditor(); }, 220); };
    return;
  }
  ed.oninput = e => {
    const t = e.target;
    if (t.dataset.s) { const old = s[t.dataset.s]; s[t.dataset.s] = t.value; if (t.dataset.s === "group" && s.type === "annotated" && SG.KIND_T[s.kind] && (!s.title || s.title === `${old ? old + " - " : "Roof "}${SG.KIND_T[s.kind]}` || s.title === `${old} - ${SG.KIND_T[s.kind]}`)) { s.title = t.value ? `${t.value} - ${SG.KIND_T[s.kind]}` : `Roof ${SG.KIND_T[s.kind]}`; const ti = ed.querySelector('[data-s="title"]'); if (ti) ti.value = s.title; }
      save(); if (t.dataset.s === "title") { const b = $(`.secitem[data-sec="${s.id}"] b`); if (b) b.textContent = t.value || "Untitled"; } return; }
    if (t.dataset.cl) { s.closing[t.dataset.cl] = t.value; return save(); }
    if (t.dataset.lab != null) { s.items[+t.dataset.lab].label = t.value; return save(); }
    if (t.dataset.mlab != null) { s.markers[+t.dataset.mlab].label = t.value; return save(); }
    const rr = t.closest(".rrow"); if (rr && t.dataset.f) { s[rr.dataset.k][+rr.dataset.i][t.dataset.f] = t.value; return save(); }
    if (t.id === "nAng") { s.north = { ...(s.north || {}), angle: +t.value }; $("#nVal").textContent = t.value + "°"; const n = $(".anno .north"); if (n) n.style.transform = `rotate(${t.value}deg)`; save(); }
  };
  ed.onchange = e => {
    const t = e.target;
    if (t.dataset.s === "layout" || t.dataset.s === "group") { tabPages($("#tab")); }
    if (t.id === "nShow") { s.north = { ...(s.north || {}), show: t.checked }; save(); drawSecEditor(); }
    if (t.id === "galLink") { s.galleryLink = t.checked; save(); }
    if (t.id === "aKind") { const old = s.kind, wasZoom = s.mode === "zoom"; s.kind = t.value; s.mode = t.value === "closeup" ? "zoom" : "circles"; if (SG.KIND_T[old] && s.title.endsWith(SG.KIND_T[old])) s.title = s.title.slice(0, -SG.KIND_T[old].length) + (SG.KIND_T[s.kind] || "Photos");
      if (wasZoom !== (s.mode === "zoom")) s.markers.forEach(m => { m.x = m.y = null; delete m.w; delete m.h; }); save(); redraw(); }
  };
  ed.onclick = async e => {
    const t = e.target;
    if (t.closest("#secDel")) { if (await confirmBox("Delete this page?", s.title || "", "Delete", true)) { B.sections = B.sections.filter(x => x !== s); change(); tabPages($("#tab")); } return; }
    if (t.closest("#tPick")) { const id = await pick1(s.photoId, "Top-view photo"); if (id) { s.photoId = id; save(); redraw(); } return; }
    const pk = t.closest("[data-pick]"); if (pk) { const id = await pick1(s.items[+pk.dataset.pick].photoId, s.items[+pk.dataset.pick].label || "Choose a photo"); if (id) { s.items[+pk.dataset.pick].photoId = id; save(); redraw(); } return; }
    if (t.closest("#addMany")) { const ids = await pickPhotos({ title: "Add photos to " + (s.title || "this page") }); if (ids?.length) { const empty = s.items.filter(i => !i.photoId); ids.forEach(id => { const e2 = empty.shift(); e2 ? e2.photoId = id : s.items.push({ photoId: id, label: ctx.photos.find(p => p.id === id)?.caption || "" }); }); save(); redraw(); } return; }
    if (t.closest("#addSlot")) { s.items.push({ photoId: "", label: "" }); save(); redraw(); return; }
    const im = t.closest("[data-imv]"); if (im) { const i = +im.closest("[data-i]").dataset.i, j = i + +im.dataset.imv; if (j >= 0 && j < s.items.length) { [s.items[i], s.items[j]] = [s.items[j], s.items[i]]; save(); redraw(); } return; }
    if (t.closest("[data-idel]")) { s.items.splice(+t.closest("[data-i]").dataset.i, 1); save(); redraw(); return; }
    if (t.closest("#pickMain")) { const id = await pick1(s.mainId, "Choose the overview photo"); if (id) { const changed = s.mainId && s.mainId !== id; s.mainId = id; if (changed && s.markers.some(m => m.x != null) && await confirmBox("Place the markers again?", "This is a different photo, so the circles and boxes are probably in the wrong spots.", "Clear positions")) s.markers.forEach(m => { m.x = m.y = null; }); save(); redraw(); } return; }
    if (t.closest("#mainAll")) { (B.sections || []).filter(x => x.type === "annotated" && x.group === s.group).forEach(x => { if (x.mainId !== s.mainId) { x.mainId = s.mainId; x.north = { ...s.north }; x.markers.forEach(m => { m.x = m.y = null; }); } }); save(); toast(`All ${s.group} pages use this overview — place their markers on each page`); redraw(); return; }
    if (t.closest("#mAdd")) { const ids = await pickPhotos({ title: "Close-up photos for " + (s.title || "this page") }); if (ids?.length) { const labs = SG.LABELS[s.kind] || []; ids.forEach(id => { const n = s.markers.length; s.markers.push({ id: uid(), photoId: id, label: s.kind === "closeup" ? `Roof surface - Detail ${(n % 4) + 1}` : (ctx.photos.find(p => p.id === id)?.caption || ""), x: null, y: null }); }); save(); redraw(); } return; }
    if (t.closest("#zNest")) { nestBoxes(s); save(); redraw(); return; }
    const mp = t.closest("[data-mpick]"); if (mp) { const i = +mp.dataset.mpick, m = s.markers[i], ttl = `Close-up ${i + 1}${m.label ? " — " + m.label : ""}`;
      let pid = m.photoId; if (!pid) { pid = await pick1(null, ttl); if (!pid) return; m.photoId = pid; save(); }
      const res = await cropTile({ photoId: pid, ...(m.crop || {}), removable: true }, ttl, false, SG.markerBoxAspect(s, i)); if (!res) return redraw();
      if (res === "remove") { m.photoId = ""; delete m.crop; } else { m.photoId = res.photoId; m.crop = { cx: res.cx, cy: res.cy, side: res.side }; } save(); redraw(); return; }
    const mr = t.closest("[data-mre]"); if (mr) { const m = s.markers[+mr.dataset.mre]; m.x = m.y = null; save(); redraw(); return; }
    const mu = t.closest("[data-mup]"); if (mu) { const i = +mu.dataset.mup; if (i > 0) { [s.markers[i - 1], s.markers[i]] = [s.markers[i], s.markers[i - 1]]; save(); redraw(); } return; }
    const md = t.closest("[data-mdel]"); if (md) { s.markers.splice(+md.dataset.mdel, 1); save(); redraw(); return; }
    const pa = t.closest("[data-pa]"), pb = t.closest("[data-pb]"); if (pa || pb) { const p = s.pairs[+(pa || pb).dataset[pa ? "pa" : "pb"]]; const k = pa ? "a" : "b"; const id = await pick1(p[k], pa ? "Original photo" : "Visualization image"); if (id) { p[k] = id; save(); redraw(); } return; }
    const pd = t.closest("[data-pdel]"); if (pd) { s.pairs.splice(+pd.dataset.pdel, 1); save(); redraw(); return; }
    if (t.closest("#addPair")) { s.pairs.push({ a: "", b: "" }); save(); redraw(); return; }
    const ra = t.closest("[data-radd]"); if (ra) { s[ra.dataset.radd] = s[ra.dataset.radd] || []; s[ra.dataset.radd].push({}); save(); drawSecEditor(); return; }
    const rd = t.closest("[data-rdel]"); if (rd) { const r = rd.closest(".rrow"); s[r.dataset.k].splice(+r.dataset.i, 1); save(); drawSecEditor(); return; }
  };
  // placing + dragging circles and zoom boxes
  const an = $("#anno"); if (!an) return; const img = an.querySelector("img");
  const posOf = e => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), ar: r.width / r.height }; };
  const zoom = s.mode === "zoom", SIZES = [.4, .2, .085, .025];
  let drag = null;
  an.addEventListener("pointerdown", e => {
    const h = e.target.closest(".zh"), mk = e.target.closest(".mk,.zb"); if (!mk) return; e.preventDefault(); e.stopPropagation();
    const i = +mk.dataset.m, m = s.markers[i], p = posOf(e); drag = { el: mk, i, m, mode: h ? "size" : "move", sx: p.x, sy: p.y, ox: m.x, oy: m.y, ow: m.w, oh: m.h, moved: false }; mk.setPointerCapture(e.pointerId); });
  an.addEventListener("pointermove", e => { if (!drag) return; const p = posOf(e), d = drag, m = d.m; d.moved = true;
    if (!zoom) { m.x = +p.x.toFixed(4); m.y = +p.y.toFixed(4); d.el.style.left = m.x * 100 + "%"; d.el.style.top = m.y * 100 + "%"; return; }
    if (d.mode === "move") { m.x = Math.min(1 - m.w, Math.max(0, d.ox + p.x - d.sx)); m.y = Math.min(1 - m.h, Math.max(0, d.oy + p.y - d.sy)); }
    else { const w = Math.max(.008, Math.min(1 - m.x, d.ow + p.x - d.sx)); m.w = w; m.h = Math.min(1 - m.y, w * p.ar); }
    Object.assign(d.el.style, { left: m.x * 100 + "%", top: m.y * 100 + "%", width: m.w * 100 + "%", height: m.h * 100 + "%" }); });
  an.addEventListener("pointerup", () => { if (!drag) return; if (drag.moved) { const m = drag.m; ["x", "y", "w", "h"].forEach(k => m[k] != null && (m[k] = +(+m[k]).toFixed(4))); save(); } else ed.querySelector(`[data-mlab="${drag.i}"]`)?.focus(); drag = null; });
  img.addEventListener("click", e => {
    const p = posOf(e), ms = s.markers, i = ms.findIndex(m => m.x == null);
    if (i < 0) { if (zoom) return toast("Every box is placed — drag to move, ⌖ to place one again"); ms.push({ id: uid(), x: +p.x.toFixed(4), y: +p.y.toFixed(4), label: "", photoId: "" }); save(); redraw(); return setTimeout(() => ed.querySelector(`[data-mlab="${ms.length - 1}"]`)?.focus(), 30); }
    const m = ms[i];
    if (zoom) { const w = SIZES[Math.min(i, 3)] * (i > 3 ? .5 : 1), h = Math.min(1, w * p.ar); m.w = +w.toFixed(4); m.h = +h.toFixed(4); m.x = +Math.min(1 - w, Math.max(0, p.x - w / 2)).toFixed(4); m.y = +Math.min(1 - h, Math.max(0, p.y - h / 2)).toFixed(4); }
    else { m.x = +p.x.toFixed(4); m.y = +p.y.toFixed(4); }
    save(); redraw();
  });
}
/* close-up squares: a photo + where to zoom. side = width of the square as a share of the photo width (capped to fit) */
const aspectOf = p => (p?.w && p?.h ? p.h / p.w : .5625);
const sideFit = (t, p, A = 1) => Math.min(t.side ?? 9, 1, aspectOf(p) * A); // the box can't be taller than the photo
/* the photo inside a square, as a real <img> (works the same in the grid, the zoom window and the PDF) */
const boxPos = (t, p, A = 1) => { const ar = aspectOf(p), sd = sideFit(t, p, A), W = 100 / sd, H = W * ar * A; return { W, H, L: Math.min(0, Math.max(100 - W, 50 - (t.cx ?? .5) * W)), T: Math.min(0, Math.max(100 - H, 50 - (t.cy ?? .5) * H)) }; };
function tileImg(t, A = 1) { const p = ctx.photos.find(x => x.id === t.photoId); if (!p) return ""; const b = boxPos(t, p, A), W = b.W;
  return `<img class="timg" src="${esc(p.webUrl || p.thumbUrl)}" data-thumb="${esc(p.thumbUrl || "")}" alt="" draggable="false" style="width:${W}%;left:${b.L}%;top:${b.T}%" onerror="if(this.dataset.thumb&&this.src!==this.dataset.thumb){this.src=this.dataset.thumb}else{this.replaceWith(Object.assign(document.createElement('b'),{className:'terr',textContent:'This photo couldn’t load'}))}">`; }
function tileBg(t, raw) { const p = ctx.photos.find(x => x.id === t.photoId); if (!p) return ""; const u = String(p.webUrl || p.thumbUrl || "").replace(/'/g, "%27"); const ar = aspectOf(p), sd = sideFit(t, p), sy = sd / ar;
  const px = sd >= 1 ? 50 : ((t.cx ?? .5) - sd / 2) / (1 - sd) * 100, py = sy >= 1 ? 50 : ((t.cy ?? .5) - sy / 2) / (1 - sy) * 100;
  return `background-image:url('${raw ? u : esc(u)}');background-size:${100 / sd}% auto;background-position:${Math.max(0, Math.min(100, px))}% ${Math.max(0, Math.min(100, py))}%`; }
function cropTile(t0, title, circle, A = 1) {
  return new Promise(res => { let done = false; const t = { cx: .5, cy: .5, ...t0 };
    const m = modal({ title, wide: true, body: `<div class="crop"><div class="cropview" id="cv" style="aspect-ratio:${A};width:min(100%,${Math.round(62 * A)}vh)"></div><div class="cropside"><div class="sub" style="font-weight:700">Zoom</div><input type="range" id="cz" min="0" max="1" step="0.001"><p class="mini">Drag the photo to center what you want to show. Scroll or use the slider to zoom.</p><button class="btn sm" id="cpPhoto">${ico("img")} Use a different photo</button><button class="btn sm ghost" id="cpFit">Show the whole photo</button>${t0.photoId && (t0.cx != null || t0.removable) ? `<button class="btn sm danger" id="cpDel" style="margin-top:auto">${t0.removable ? "Remove this photo" : "Empty this square"}</button>` : ""}</div></div>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn pri" id="cpOk">Use this close-up</button>`,
      onMount: (ov, close) => {
        const cv = $("#cv", ov), z = $("#cz", ov);
        const p = () => ctx.photos.find(x => x.id === t.photoId), minS = () => .02, maxS = () => Math.min(1, aspectOf(p()) * A);
        if (t.side == null) t.side = maxS();
        const toZ = sd => 1 - Math.log(sd / minS()) / Math.log(maxS() / minS()), fromZ = v => minS() * Math.pow(maxS() / minS(), 1 - v);
        const clamp = () => { const ar = aspectOf(p()); t.side = Math.max(minS(), Math.min(maxS(), t.side)); const sy = t.side / ar / A; t.cx = Math.max(t.side / 2, Math.min(1 - t.side / 2, t.cx)); t.cy = Math.max(sy / 2, Math.min(1 - sy / 2, t.cy)); };
        let lastId = null;
        const draw = () => { clamp(); const p0 = p(); if (!p0) return;
          if (lastId !== t.photoId) { cv.innerHTML = tileImg(t, A) + (circle ? `<i class="tcirc"></i>` : ""); lastId = t.photoId; }
          else { const im = cv.querySelector(".timg"); if (im) { const b = boxPos(t, p0, A); im.style.width = b.W + "%"; im.style.left = b.L + "%"; im.style.top = b.T + "%"; } }
          z.value = toZ(t.side); };
        draw();
        z.oninput = () => { t.side = fromZ(+z.value); draw(); };
        cv.onwheel = e => { e.preventDefault(); t.side *= e.deltaY > 0 ? 1.12 : 1 / 1.12; draw(); };
        let d = null;
        cv.onpointerdown = e => { d = { x: e.clientX, y: e.clientY, cx: t.cx, cy: t.cy }; cv.setPointerCapture(e.pointerId); cv.classList.add("grab"); };
        cv.onpointermove = e => { if (!d) return; const w = cv.clientWidth, ar = aspectOf(p()); t.cx = d.cx - (e.clientX - d.x) / w * t.side; t.cy = d.cy - (e.clientY - d.y) / w * t.side / ar; draw(); };
        cv.onpointerup = () => { d = null; cv.classList.remove("grab"); };
        $("#cpFit", ov).onclick = () => { t.side = maxS(); t.cx = .5; t.cy = .5; draw(); };
        $("#cpPhoto", ov).onclick = async () => { const id = (await pickPhotos({ title: "Choose a photo", multi: false, selected: [t.photoId] }))?.[0]; if (id) { t.photoId = id; t.side = maxS(); t.cx = t.cy = .5; draw(); } };
        $("#cpDel", ov) && ($("#cpDel", ov).onclick = () => { done = true; close(); res("remove"); });
        $("#cpOk", ov).onclick = () => { done = true; clamp(); close(); res({ photoId: t.photoId, cx: +t.cx.toFixed(4), cy: +t.cy.toFixed(4), side: +t.side.toFixed(4) }); };
      } });
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) res(null); } }); obs.observe(document.body, { childList: true }); });
}
const northCtl = s => `<label class="chk"><input type="checkbox" id="nShow" ${s.north?.show !== false ? "checked" : ""}> North arrow</label><label class="f" style="flex-direction:row;display:flex;align-items:center;gap:8px" ${s.north?.show === false ? "hidden" : ""}>Direction <input type="range" id="nAng" min="-180" max="180" step="5" value="${+s.north?.angle || 0}"><span id="nVal" class="sub">${+s.north?.angle || 0}°</span></label>`;
/* put each zoom box inside the one before it, around the smallest box */
function nestBoxes(s) {
  const ms = s.markers.filter(m => m.photoId); if (ms.length < 2) return; const last = [...ms].reverse().find(m => m.x != null); if (!last) return toast("Place the smallest box first");
  const cx = last.x + (last.w || .02) / 2, cy = last.y + (last.h || .02) / 2, ar = (last.h && last.w) ? last.h / last.w : 1.6;
  ms.forEach((m, i) => { const w = [.4, .2, .085, .025][Math.min(i, 3)], h = Math.min(1, w * ar); m.w = +w.toFixed(4); m.h = +h.toFixed(4); m.x = +Math.min(1 - w, Math.max(0, cx - w * (i === 0 ? .25 : .5))).toFixed(4); m.y = +Math.min(1 - h, Math.max(0, cy - h * (i === 0 ? .3 : .5))).toFixed(4); });
}
