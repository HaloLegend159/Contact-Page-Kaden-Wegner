// SkyGuard admin — jobs. Each job is the hub for its schedule, report and billing.
import { fb, SG, state, S, $, $$, upsert, go, isLocked, lockOn, payInfo, renumberJob, jobNoLabel, orderLink, publishOrder, markOrderSynced, copy, token, esc, today, fmtD, fmtLong, clone, uid, calc, statusOf, LBL, money, r2, ico, toast, modal, confirmBox, menu, fmtTime, dayName, mapsUrl, debounce, blankClient, clientDatalist, findClient, mailto, smsto, firstName, signature, icsFor, repRoute, docRoute } from "./core.js";
import { startDoc, renderDoc, nextHint } from "./billing.js";
import { newReportFor, renderReport, renderPhotosOnly, ensureReportFor, queuePhotos, filesFromDrop } from "./reports.js";

const CHECKS = [["airspace", "Airspace checked / LAANC authorization"], ["weather", "Weather and wind checked"], ["confirmed", "Client confirmed date and time"], ["gear", "Batteries charged, cards cleared"], ["hazards", "Site hazards and obstacles reviewed"]];
const STATUS = [["scheduled", "Scheduled"], ["completed", "Flown"], ["cancelled", "Cancelled"]];
const PIPE = ["Scheduled", "Flown", "Final invoiced", "Paid", "Report delivered"];
let mode = localStorage.getItem("sg_jobs") || "upcoming", monthOff = 0, q = "";

export const autoTitle = j => j.title?.trim() || `${j.service || "Inspection"}${(j.site || j.client?.name) ? " — " + ((j.site || "").split("\n")[0] || j.client.name) : ""}`;
/* residential / commercial, and comprehensive / basic / custom — set on the job, used by the report and photo sorting */
export const jobLevel = j => j.level || (/comprehensive/i.test(j.service || "") ? "comprehensive" : /basic/i.test(j.service || "") ? "basic" : "");
const cap1 = x => x ? x[0].toUpperCase() + x.slice(1) : "";
export const jobKind = j => [cap1(j.propType), cap1(jobLevel(j))].filter(Boolean).join(" · ");
const jobBadge = j => jobKind(j) ? `<span class="jkind ${j.propType || ""}">${esc(jobKind(j))}</span>` : "";
const jobLine = j => [j.date ? fmtD(j.date) + (j.time ? " " + fmtTime(j.time) : "") : "No date yet", j.client?.name, (j.site || "").split("\n")[0], j.dueDate ? "due " + fmtD(j.dueDate) : ""].filter(Boolean).join(" · ");
const repOf = j => state.reports.find(r => r.jobId === j.id);
const photosOnlyJob = j => (SG.scopeOf(repOf(j)?.scope) || SG.scopeForService(j.service))?.report === false;
const docsOf = j => state.docs.filter(d => d.jobId === j.id).sort((a, b) => (a.issueDate || "").localeCompare(b.issueDate || "") || (a.createdAt || 0) - (b.createdAt || 0));

/* where a job stands, and what to do next */
export function jobState(j) {
  const rep = repOf(j), docs = docsOf(j), invs = docs.filter(d => d.type === "invoice" && d.status !== "void"), ests = docs.filter(d => d.type === "estimate");
  const sent = invs.filter(d => d.kind !== "advance" && statusOf(d) !== "draft"), unpaid = invs.filter(d => ["sent", "partial", "overdue"].includes(statusOf(d)));
  const allPaid = sent.length > 0 && invs.filter(d => statusOf(d) !== "draft").every(d => statusOf(d) === "paid");
  const delivered = !!rep && (rep.stage || 0) >= 5 && !!(rep.published || rep.photosShared) && rep.shared && !isLocked(rep);
  const done = [!!j.date, j.status === "completed" || (rep?.stage || 0) >= 1, sent.length > 0, allPaid, delivered];
  const step = done.indexOf(false), bal = r2(unpaid.reduce((s, d) => s + calc(d).balance, 0));
  const repBtn = rep ? ["Continue the report", "report"] : ["Start the report", "startrep"], repReady = (rep?.stage || 0) >= 4;
  const repLine = rep ? `Report: ${SG.STAGES[rep.stage || 0].t.toLowerCase()}.` : "Report not started.";
  let next;
  if (j.status === "cancelled") next = { msg: "This job was cancelled.", btns: [["Reopen job", "reopen"]] };
  else if (step === 0) next = { msg: ests.length ? "Pick the flight date once the client is ready." : "Set the flight date — or send an estimate first.", btns: [["Set the date", "date", 1], ...(ests.length ? [] : [["Create estimate", "est"]])] };
  else if (step === 1) next = j.date > today()
    ? { msg: `Flight ${j.date === SG.addDays(today(), 1) ? "tomorrow" : "on " + dayName(j.date)}${j.time ? " at " + fmtTime(j.time) : ""}. Run the checklist and confirm with the client.`, btns: [["Send confirmation", "confirm", 1], ["Mark as flown", "flown"]] }
    : { msg: "Flight day — once the photos are captured, mark it flown and start the report.", btns: [["Mark as flown", "flown", 1]] };
  else if (step === 2) { const acc = ests.find(d => statusOf(d) === "accepted"), draft = invs.find(d => d.kind !== "advance" && statusOf(d) === "draft");
    const inv = draft ? ["Open invoice " + draft.number, "doc:" + draft.id] : acc ? ["Create final invoice from " + acc.number, "doc:" + acc.id] : ["Create final invoice", "inv"];
    next = repReady ? { msg: `${repLine} Send the final invoice — the report unlocks for the client once it’s paid.`, btns: [[...inv, 1], repBtn] }
      : { msg: `${repLine} Finish it, then send the final invoice — the client sees a blurred preview until it’s paid.`, btns: [[...repBtn, 1], inv] }; }
  else if (step === 3) { const u = unpaid[0]; next = { msg: `${money(bal)} still owed${u?.dueDate && u.dueDate > u.issueDate ? `, due ${fmtD(u.dueDate)}` : ""}. The report stays locked until it’s paid.`, btns: [...(u ? [["Record payment on " + u.number, "doc:" + u.id, 1]] : []), ...(repReady ? [] : [repBtn])] }; }
  else if (step === 4) next = !rep ? { msg: "Paid — start the report.", btns: [["Start the report", "startrep", 1]] }
    : (rep.stage || 0) < 5 || !rep.shared || !(rep.published || rep.photosShared) ? { msg: `Paid. ${repLine} Deliver it when it’s ready.`, btns: [["Deliver the report", "report", 1]] }
    : { msg: "Paid — the report is unlocked for the client.", btns: [["Open the report", "report", 1]] };
  else next = { msg: "Everything’s done — flown, invoiced, paid and delivered.", btns: [] };
  const label = j.status === "cancelled" ? "Cancelled" : step < 0 ? "Complete" : ["Needs a date", "Scheduled", "Ready to invoice", "Awaiting payment", "Ready to deliver"][step];
  const cls = j.status === "cancelled" ? "cancelled" : step < 0 ? "paid" : step === 3 ? "partial" : step === 0 ? "" : "scheduled";
  return { rep, docs, step: step < 0 ? 5 : step, done, next, label, cls, bal };
}

/* ---------- jobs list ---------- */
export function renderJobs(el) {
  const t = today(), all = state.jobs.slice().sort((a, b) => ((a.date || "9999") + (a.time || "")).localeCompare((b.date || "9999") + (b.time || "")));
  const match = j => !q || [j.title, j.client?.name, j.client?.company, j.site, j.service].join(" ").toLowerCase().includes(q);
  const row = j => { const s = jobState(j); return `<a class="li jobrow" href="#/jobs/${esc(j.id)}" style="text-decoration:none;color:inherit">
    ${j.date ? `<div class="datebox"><i>${new Date(j.date + "T12:00").toLocaleDateString("en-US", { month: "short" })}</i><b>${+j.date.slice(8)}</b></div>` : `<div class="datebox nodate"><i>Date</i><b>?</b></div>`}
    <div class="t">${esc(autoTitle(j))}${jobBadge(j)}<small>${esc(jobLine(j))}</small><div class="minipipe">${PIPE.map((p, i) => `<span class="${s.done[i] ? "d" : ""} ${i === s.step && j.status !== "cancelled" ? "c" : ""}" title="${p}"></span>`).join("")}</div></div>
    <div class="r"><span class="pill ${s.cls}">${esc(s.label)}</span>${s.bal ? `<small>${money(s.bal)} owed</small>` : ""}</div></a>`; };
  let body;
  if (mode === "month") {
    const base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + monthOff);
    const y = base.getFullYear(), m = base.getMonth(), first = new Date(y, m, 1), start = new Date(first); start.setDate(1 - first.getDay());
    const cells = []; for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); const iso = SG.iso(d); cells.push({ iso, d: d.getDate(), out: d.getMonth() !== m, jobs: all.filter(j => j.date === iso) }); if (i === 34 && d.getMonth() !== m) break; }
    body = `<div class="card"><div class="card-h"><button class="icon-btn" data-mo="-1" aria-label="Previous month">${ico("back")}</button><h2 style="margin:0 8px">${base.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</h2><button class="icon-btn" data-mo="1" aria-label="Next month" style="transform:scaleX(-1)">${ico("back")}</button><span class="spacer"></span><span class="sub">Tap a day to add a job</span><button class="btn sm" data-mo="0">Today</button></div>
     <div class="cal">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(d => `<div class="dow">${d}</div>`).join("")}
     ${cells.map(c => `<div class="cell ${c.out ? "out" : ""} ${c.iso === t ? "today" : ""}" data-day="${c.iso}"><span class="d">${c.d}</span>${c.jobs.map(j => `<a class="ev ${j.status}" href="#/jobs/${esc(j.id)}" title="${esc(autoTitle(j))}">${esc((j.time ? fmtTime(j.time).replace(":00", "").replace(" ", "").toLowerCase() + " " : "") + (j.client?.name || autoTitle(j)))}</a>`).join("")}</div>`).join("")}</div></div>`;
  } else {
    const groups = mode === "upcoming"
      ? [["Needs a date", all.filter(j => !j.date && j.status !== "cancelled")], ["Today", all.filter(j => j.date === t && j.status !== "cancelled")], ["Coming up", all.filter(j => j.date > t && j.status !== "cancelled")],
         ["Still open from earlier", all.filter(j => j.date && j.date < t && j.status !== "cancelled" && jobState(j).step < 5).reverse()]]
      : [["All jobs, newest first", all.slice().reverse()]];
    const shown = groups.map(([h, l]) => [h, l.filter(match)]).filter(([, l]) => l.length);
    body = shown.length ? `<section class="card">${shown.map(([h, l]) => `<div class="day-h">${h} <span style="opacity:.6">· ${l.length}</span></div>${l.map(row).join("")}`).join("")}</section>`
      : `<div class="card"><div class="empty"><b>${state.jobs.length ? (q ? "No jobs match" : "Nothing open right now") : "No jobs yet"}</b>${state.jobs.length ? (q ? "Try another search." : "Finished jobs are under “All”.") : "Tap “New job” to add your first one — schedule, report and billing all live inside it."}</div></div>`;
  }
  el.innerHTML = `<div class="topline"><h1>Jobs</h1><div class="seg">${[["upcoming", "Open"], ["month", "Calendar"], ["all", "All"]].map(([k, t2]) => `<button data-mode="${k}" class="${mode === k ? "on" : ""}">${t2}</button>`).join("")}</div>
   ${mode !== "month" ? `<input class="search" id="jq" placeholder="Search jobs…" value="${esc(q)}" aria-label="Search jobs">` : ""}<button class="btn pri" id="newJob">${ico("plus")} New job</button></div>${body}`;
  el.onclick = e => {
    const md = e.target.closest("[data-mode]"); if (md) { mode = md.dataset.mode; localStorage.setItem("sg_jobs", mode); return renderJobs(el); }
    const mo = e.target.closest("[data-mo]"); if (mo) { monthOff = +mo.dataset.mo === 0 ? 0 : monthOff + +mo.dataset.mo; return renderJobs(el); }
    if (e.target.closest(".ev")) return;
    const day = e.target.closest("[data-day]"); if (day) return newJob(day.dataset.day);
    if (e.target.closest("#newJob")) return newJob();
  };
  const jq = $("#jq"); if (jq) jq.oninput = e => { q = e.target.value.toLowerCase(); const p = e.target.selectionStart; renderJobs(el); const i = $("#jq"); i.focus(); i.setSelectionRange(p, p); };
}

/* ---------- new job (quick) ---------- */
export function newJob(date, prefill = {}) {
  const svc = S().services.find(s => /inspection/i.test(s.name)) || S().services[0];
  const j = { id: uid(), title: "", client: { ...blankClient(), ...(prefill.client || {}) }, site: prefill.site || "", service: svc?.name || "", date: date || "", time: date ? "10:00" : "", duration: 1, status: "scheduled", checklist: {}, notes: "", createdAt: Date.now() };
  modal({ title: "New job", body: `<div class="grid2">
     <label class="f full">Client<input id="nj_c" list="clientList" autocomplete="off" placeholder="Name or company — past clients fill in" value="${esc(j.client.name)}"></label>
     <label class="f">Phone<input id="nj_p" type="tel" value="${esc(j.client.phone)}"></label><label class="f">Email<input id="nj_e" type="email" value="${esc(j.client.email)}"></label>
     <label class="f full">Property address<textarea id="nj_s" rows="2" placeholder="8405 Indian Hills Dr.&#10;Omaha, NE 68114">${esc(j.site)}</textarea></label>
     <label class="f">Property type<select id="nj_pt"><option value="">Not set</option><option value="residential">Residential</option><option value="commercial">Commercial</option></select></label>
     <label class="f">Report level<select id="nj_lv"><option value="">From the service</option><option value="comprehensive">Comprehensive</option><option value="basic">Basic</option><option value="custom">Custom</option></select></label>
     <label class="f full">Service<select id="nj_v">${S().services.map(s => `<option ${s.name === j.service ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
     <label class="f">Flight date <small>(optional)</small><input id="nj_d" type="date" value="${esc(j.date)}"></label><label class="f">Time<input id="nj_t" type="time" value="${esc(j.time || "10:00")}"></label></div>${clientDatalist()}
     <p class="mini">Not scheduled yet? Leave the date blank — you can send an estimate first.</p>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn pri lg" id="nj_go">Create job</button>`,
    onMount: (ov, close) => {
      $("#nj_c", ov).onchange = e => { const c = findClient(e.target.value); if (!c) return; if (!$("#nj_p", ov).value) $("#nj_p", ov).value = c.phone || ""; if (!$("#nj_e", ov).value) $("#nj_e", ov).value = c.email || ""; if (!$("#nj_s", ov).value && c.address) $("#nj_s", ov).value = c.address; j.client = { ...blankClient(), ...c }; delete j.client.t; };
      $("#nj_go", ov).onclick = async () => {
        const name = $("#nj_c", ov).value.trim(), site = $("#nj_s", ov).value.trim();
        if (!name && !site) { toast("Add a client or a property address"); return $("#nj_c", ov).focus(); }
        Object.assign(j, { site, propType: $("#nj_pt", ov).value, level: $("#nj_lv", ov).value, service: $("#nj_v", ov).value, date: $("#nj_d", ov).value, time: $("#nj_d", ov).value ? $("#nj_t", ov).value : "" });
        j.client = { ...j.client, name, phone: $("#nj_p", ov).value.trim(), email: $("#nj_e", ov).value.trim() };
        j.title = autoTitle(j); j.updatedAt = Date.now();
        try { await fb.put("jobs/" + j.id, j); upsert("jobs", clone(j)); close(); location.hash = "#/jobs/" + j.id; toast("Job created"); } catch (e) { toast("Couldn’t save — check your connection"); }
      };
    } });
}

/* ---------- job page ---------- */
let J = null; // working copy of the open job
const saveJob = debounce(async () => {
  if (!J) return; J.updatedAt = Date.now();
  const live = state.jobs.find(x => x.id === J.id); for (const k of ["billNo", "orderToken"]) if (live?.[k] && !J[k]) J[k] = live[k];
  const out = clone(J);
  const st = $("#jState"); try { if (st) st.textContent = "Saving…"; await fb.put("jobs/" + out.id, out); const k = state.jobs.findIndex(x => x.id === out.id); if (k >= 0) state.jobs[k] = out; if (st) st.textContent = "Saved"; drawJobHead(); } catch (e) { if (st) st.textContent = "Not saved — check connection"; }
}, 700);

export function renderJob(el, id, tab = "overview", sub, sub2) {
  const src = state.jobs.find(j => j.id === id);
  if (!src) { el.innerHTML = state.ready.jobs ? `<div class="card"><div class="empty"><b>Job not found</b><a href="#/jobs">Back to jobs</a></div></div>` : `<div class="empty" data-wait>Loading…</div>`; return; }
  if (!J || J.id !== id) J = clone(src);
  el.innerHTML = `<div class="topline jobtop"><a class="btn ghost" href="#/jobs">${ico("back")} Jobs</a><span class="spacer"></span><span class="sub" id="jState"></span>
    <span id="jQuick" class="row"></span><button class="icon-btn" id="jMore" aria-label="More">${ico("more")}</button></div>
   <div class="card jobhead"><div class="jh-main"><h1 id="jTitle"></h1><div class="sub" id="jSub"></div></div><div id="jPipe"></div></div>
   <div class="tabs" id="jTabs"></div><div id="jobTab"></div>`;
  window._jobTab = tab;
  drawJobHead();
  const box = $("#jobTab");
  if (tab === "photos") {
    const rep = repOf(J);
    if (rep) renderPhotosOnly(box, rep.id, { embedded: true, base: `#/jobs/${id}/report`, home: `#/jobs/${id}` });
    else {
      box.innerHTML = `<div class="drop" id="drop0"><b>Drop photos or folders here</b>or <label class="btn sm pri" style="margin:6px 4px 0">${ico("up")} Choose photos<input type="file" id="p0" accept="image/*" multiple hidden></label><label class="btn sm" style="margin:6px 4px 0">${ico("up")} Choose a folder<input type="file" id="d0" webkitdirectory directory multiple hidden></label>
        <p class="mini">Upload straight from the drone card. Subfolders become categories. You can share the photos before the report is written.</p></div>`;
      const go2 = async files => { if (!files.length) return; const r = await ensureReportFor({ ...J, title: autoTitle(J) }); if (!r) return; queuePhotos(files); rerender(); };
      $("#p0").onchange = e => go2([...e.target.files]); $("#d0").onchange = e => go2([...e.target.files]);
      const dz = $("#drop0");
      ["dragenter", "dragover"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add("over"); }));
      dz.addEventListener("dragleave", () => dz.classList.remove("over"));
      dz.addEventListener("drop", async e => { e.preventDefault(); dz.classList.remove("over"); go2(await filesFromDrop(e.dataTransfer)); });
    }
  } else if (tab === "report") {
    const rep = repOf(J);
    if (!rep) { box.innerHTML = `<div class="card"><div class="empty"><b>No report yet</b>Start it once the photos are in — it picks up the client and property from this job.<div style="margin-top:14px"><button class="btn pri lg" id="startRep">${ico("plus")} Start the report</button></div></div></div>`; $("#startRep").onclick = e => { e.currentTarget.disabled = true; newReportFor(J); }; }
    else renderReport(box, rep.id, sub, { embedded: true, base: `#/jobs/${id}/report`, home: `#/jobs/${id}` });
  } else if (tab === "billing") {
    if (sub) renderDoc(box, sub, { back: { href: `#/jobs/${id}/billing`, label: "All billing for this job" }, home: `#/jobs/${id}/billing`, embedded: true });
    else billingTab(box);
  } else overviewTab(box);
  const tabLeave = window._leave; window._leave = () => { tabLeave && tabLeave(); saveJob.flush(); J = null; };
  if (!el._jobBound) { el._jobBound = true; el.addEventListener("click", e => { if (J && $("#jPipe")) jobHeadClick(e); }); }
}
function jobHeadClick(e) {
  const a = e.target.closest("[data-jact]"); if (a) return doJobAct(a.dataset.jact);
  const mb = e.target.closest("#jMore"); if (mb) return menu(mb, [
    { label: "Add to my calendar (.ics)", fn: () => doJobAct("ics") },
    J.status === "cancelled" ? { label: "Reopen job", fn: () => doJobAct("reopen") } : { label: "Mark job cancelled", fn: () => { J.status = "cancelled"; saveJob(); saveJob.flush(); rerender(); } },
    "hr", { label: "Delete job…", danger: true, fn: deleteJob }]);
}
const rerender = () => renderJob($("#view"), J.id, window._jobTab, ...location.hash.split("/").slice(4));
window._drawJobHead = (...a) => drawJobHead(...a);
export function drawJobHead() {
  if (!J || !$("#jPipe")) return; const s = jobState(J), id = J.id, tab = window._jobTab;
  $("#jTitle").innerHTML = `${esc(autoTitle(J))} <span class="pill ${s.cls}" style="vertical-align:middle">${esc(s.label)}</span>`;
  const ono = jobNoLabel(state.jobs.find(x => x.id === J.id) || J);
  $("#jSub").innerHTML = `${jobBadge(J)}${ono ? `<b>Job ${esc(ono)}</b> · ` : ""}${esc(jobLine(J))}${SG.scopeForService(J.service) && !autoTitle(J).includes(SG.scopeForService(J.service).title) ? ` · ${esc(SG.scopeForService(J.service).title)}` : ""}`;
  const photosOnly = (SG.scopeOf(s.rep?.scope) || SG.scopeForService(J.service))?.report === false;
  $("#jPipe").innerHTML = `<div class="pipe">${PIPE.map(p => photosOnly && p === "Report delivered" ? "Photos delivered" : p).map((p, i) => `<div class="ps ${s.done[i] ? "done" : ""} ${i === s.step && J.status !== "cancelled" ? "cur" : ""}"><i>${s.done[i] ? "✓" : i + 1}</i><span>${p}</span></div>`).join("")}</div>
    <div class="nextbar"><div><b>Next</b> ${esc(s.next.msg)}</div><div class="row">${s.next.btns.map(([t, a, pri]) => `<button class="btn ${pri ? "pri" : ""}" data-jact="${a}">${esc(t)}</button>`).join("")}</div></div>`;
  const rep = s.rep, docs = s.docs;
  $("#jTabs").innerHTML = [["overview", "Overview", ""], ["photos", "Photos", rep?.photoCount ? rep.photoCount + (rep.photosShared || rep.published ? " · shared" : "") : "none yet"], ["report", "Report", rep ? SG.STAGES[rep.stage || 0].t : "not started"], ["billing", "Billing", docs.length ? (s.bal ? money(s.bal) + " owed" : docs.length + " doc" + (docs.length > 1 ? "s" : "")) : "none yet"]]
    .map(([k, t, n]) => `<a href="#/jobs/${id}${k === "overview" ? "" : "/" + k}" class="${tab === k ? "on" : ""}">${t}${n ? `<span class="n">${esc(n)}</span>` : ""}</a>`).join("");
  const c = J.client || {};
  const live = state.jobs.find(x => x.id === J.id) || J;
  const lk = rep ? isLocked(rep) : null, paidUp = rep ? payInfo(rep).finalPaid : false;
  $("#jQuick").innerHTML = `${rep && !paidUp ? `<button class="btn sm lockbtn ${lk ? "is-locked" : "is-open"}" data-jact="lock" title="${lk ? "The client sees only a preview and the pay button. Click to give full access (for testing or a second opinion)." : "Anyone with the link can see and download everything. Click to lock it again until the final invoice is paid."}">${lk ? "Locked until paid" : "Unlocked for testing"} · ${lk ? "Unlock" : "Lock"}</button>` : ""}<button class="btn sm ${live.orderToken ? "" : "pri"}" data-jact="order">${ico("link")} ${live.orderToken ? "My Order link" : "Share My Order"}</button>${J.site ? `<a class="btn sm" href="${mapsUrl(J.site)}" target="_blank" rel="noopener">${ico("map")} Directions</a>` : ""}${c.phone ? `<a class="btn sm" href="tel:${esc(c.phone.replace(/[^\d+]/g, ""))}">Call</a><a class="btn sm" href="${smsto(c.phone, "")}">${ico("msg")} Text</a>` : ""}${c.email ? `<a class="btn sm" href="mailto:${esc(c.email)}">${ico("mail")} Email</a>` : ""}`;
}
function confirmText() { const j = J; return `Hi ${firstName(j.client?.name)}, this confirms your SkyGuard drone inspection${j.site ? " at " + j.site.split("\n")[0] : ""}${j.date ? " on " + dayName(j.date) : ""}${j.time ? " at " + fmtTime(j.time) : ""}. Flights depend on the weather — if conditions aren’t safe we’ll reach out to reschedule. Reply here with any questions.\n\n${signature()}`; }
async function doJobAct(a) {
  const id = J.id;
  if (a === "lock") { const rep = jobState(J).rep; if (!rep) return; if (window._openRep?.id === rep.id && window._toggleRepLock) { window._toggleRepLock(); return drawJobHead(); } const unlock = isLocked(rep);
    rep.unlocked = unlock; if (unlock && !lockOn(rep)) rep.payLock = true; await fb.merge("reports/" + rep.id, { unlocked: unlock, ...(lockOn(rep) ? {} : { payLock: true }) }).catch(() => {});
    toast(unlock ? "Unlocked — anyone with the link sees the full report and photos" : "Locked — the client only sees the pay screen until it’s paid"); drawJobHead(); return; }
  if (a === "date") { if (window._jobTab !== "overview") { location.hash = "#/jobs/" + id; setTimeout(() => $('[data-j="date"]')?.focus(), 80); } else $('[data-j="date"]')?.focus(); return; }
  if (a === "est" || a === "inv") { await saveJob.flush(); return startDoc(a === "est" ? "estimate" : "invoice", { ...J, title: autoTitle(J) }); }
  if (a === "flown") { J.status = "completed"; J.checklist = { ...J.checklist }; await saveJob.flush(); toast("Marked as flown"); const rep = repOf(J); if (!rep) return newReportFor({ ...J, title: autoTitle(J) }); go(repRoute(rep)); return; }
  if (a === "reopen") { J.status = "scheduled"; await saveJob.flush(); return rerender(); }
  if (a === "report") return location.hash = `#/jobs/${id}/report`;
  if (a === "order") return orderModal();
  if (a === "startrep") return newReportFor({ ...J, title: autoTitle(J) });
  if (a.startsWith("doc:")) return location.hash = `#/jobs/${id}/billing/${a.slice(4)}`;
  if (a === "ics") return SG.saveBlob(`${autoTitle(J).replace(/[\\/:*?"<>|]/g, "").slice(0, 80)}.ics`, new Blob([icsFor({ ...J, title: autoTitle(J) })], { type: "text/calendar" }));
  if (a === "confirm") {
    const c = J.client || {}, body = confirmText();
    modal({ title: "Confirm with the client", body: `<p style="margin:0 0 10px">Send ${esc(firstName(c.name))} the date and time:</p><textarea class="in ta" rows="6" id="cfTxt">${esc(body)}</textarea>`,
      foot: `<button class="btn" id="cfCopy">Copy</button>${c.phone ? `<a class="btn" id="cfSms" href="#">${ico("msg")} Text</a>` : ""}${c.email ? `<a class="btn pri" id="cfMail" href="#">${ico("mail")} Email</a>` : ""}`,
      onMount: (ov, close) => {
        const txt = () => $("#cfTxt", ov).value, mark = () => { J.checklist = { ...J.checklist, confirmed: true }; saveJob(); setTimeout(close, 300); };
        $("#cfCopy", ov).onclick = () => { navigator.clipboard.writeText(txt()); toast("Copied"); mark(); };
        $("#cfSms", ov)?.addEventListener("click", e => { e.currentTarget.href = smsto(c.phone, txt()); mark(); });
        $("#cfMail", ov)?.addEventListener("click", e => { e.currentTarget.href = mailto(c.email, `Your SkyGuard inspection — ${J.date ? dayName(J.date) : ""}${J.time ? ", " + fmtTime(J.time) : ""}`, txt()); mark(); });
      } });
  }
}
function orderModal() {
  const live = state.jobs.find(x => x.id === J.id) || J, c = J.client || {};
  const draw = ov => {
    const tok = live.orderToken, link = tok ? orderLink(tok) : "";
    const msg = `Hi ${firstName(c.name)}, here’s your SkyGuard order page. You can check the status of your inspection, see and download your report and photos when they’re ready, and view your estimate and invoices:\n\n${link}\n\n${signature()}`;
    $(".modal-b", ov).innerHTML = tok ? `<p style="margin:0 0 12px">${esc(firstName(c.name))}’s private order page shows the job status, the report and photos when ready, and every estimate and invoice you’ve sent. It updates on its own.</p>
      <div class="sharebox"><input readonly value="${esc(link)}" onclick="this.select()" aria-label="My Order link"><button class="btn sm pri" id="oCopy">Copy</button><a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener">Open</a></div>
      <div class="row" style="margin-top:12px">${c.email ? `<a class="btn" href="${mailto(c.email, "Your SkyGuard order" + (jobNoLabel(live) ? " #" + jobNoLabel(live) : ""), msg)}">${ico("mail")} Email ${esc(firstName(c.name))}</a>` : ""}${c.phone ? `<a class="btn" href="${smsto(c.phone, msg)}">${ico("msg")} Text</a>` : ""}<button class="btn ghost" id="oMsg">Copy message</button><span class="spacer"></span><button class="btn danger" id="oOff">Turn off</button></div>
      <p class="mini">Drafts never show. Estimates and invoices appear once you mark them sent.</p>`
      : `<p style="margin:0 0 12px">Give ${esc(firstName(c.name))} one link to follow this job: status, flight date, report and photos, and estimates and invoices with pay buttons.</p><button class="btn pri lg" id="oOn">${ico("link")} Create My Order link</button>`;
    $("#oOn", ov)?.addEventListener("click", async e => { e.target.disabled = true; try { live.orderToken = J.orderToken = token(); await fb.merge("jobs/" + J.id, { orderToken: live.orderToken }); await publishOrder(live); markOrderSynced(live); draw(ov); drawJobHead(); toast("My Order link is on"); } catch (er) { e.target.disabled = false; toast("Couldn’t create the link — check your connection"); } });
    $("#oCopy", ov)?.addEventListener("click", () => copy(link)); $("#oMsg", ov)?.addEventListener("click", () => copy(msg, "Message copied"));
    $("#oOff", ov)?.addEventListener("click", async () => { if (!await confirmBox("Turn off the My Order link?", "The link will stop working. You can make a new one any time.", "Turn off", true)) return; try { await fb.remove("public_orders/" + live.orderToken); live.orderToken = J.orderToken = ""; await fb.merge("jobs/" + J.id, { orderToken: "" }); drawJobHead(); toast("My Order link turned off"); } catch (er) { toast("Couldn’t turn it off — check your connection"); } });
  };
  modal({ title: "My Order page", body: "", onMount: ov => draw(ov) });
}
async function deleteJob() {
  const s = jobState(J);
  if (!await confirmBox("Delete this job?", s.rep || s.docs.length ? "Its report and billing are kept — you’ll still find them under Reports and Billing." : "This can’t be undone.", "Delete job", true)) return;
  saveJob.cancel(); try { const lv = state.jobs.find(x => x.id === J.id); if (lv?.orderToken) await fb.remove("public_orders/" + lv.orderToken).catch(() => {}); await fb.remove("jobs/" + J.id); state.jobs = state.jobs.filter(x => x.id !== J.id); J = null; window._leave = null; location.hash = "#/jobs"; toast("Job deleted"); } catch (e) { toast("Couldn’t delete — check your connection"); }
}

function overviewTab(box) {
  const j = J, s = jobState(j), svcOpts = [...new Set([j.service, ...S().services.map(x => x.name)].filter(Boolean))];
  const v = (p, o = {}) => { const val = p.split(".").reduce((a, k) => a?.[k], j) ?? ""; return o.ta ? `<textarea data-j="${p}" rows="${o.rows || 2}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}>${esc(val)}</textarea>` : `<input data-j="${p}" value="${esc(val)}" ${o.type ? `type="${o.type}"` : ""} ${o.list ? `list="${o.list}" autocomplete="off"` : ""} ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}>`; };
  const rep = s.rep;
  box.innerHTML = `<div class="cols">
   <div style="display:flex;flex-direction:column;gap:16px">
    <section class="card card-b"><h3 style="margin-bottom:12px">Flight</h3><div class="grid2">
     <label class="f">Date${v("date", { type: "date" })}</label><label class="f">Start time${v("time", { type: "time" })}</label>
     <label class="f">Service<select data-j="service">${svcOpts.map(x => `<option ${x === j.service ? "selected" : ""}>${esc(x)}</option>`).join("")}<option value="">Other…</option></select></label>
     <label class="f">Property type<select data-j="propType"><option value="">Not set</option><option value="residential" ${j.propType === "residential" ? "selected" : ""}>Residential</option><option value="commercial" ${j.propType === "commercial" ? "selected" : ""}>Commercial</option></select></label>
     <label class="f">Report level<select data-j="level"><option value="">${jobLevel({ ...j, level: "" }) ? "From the service (" + cap1(jobLevel({ ...j, level: "" })) + ")" : "Not set"}</option>${["comprehensive", "basic", "custom"].map(x => `<option value="${x}" ${j.level === x ? "selected" : ""}>${cap1(x)}</option>`).join("")}</select></label>
     <label class="f">Expected length (hrs)<input data-j="duration" type="number" step="0.25" min="0" value="${esc(j.duration ?? 1)}"></label>
     <label class="f">Due date <small>(when the ${photosOnlyJob(j) ? "photos are" : "report is"} due to the client)</small>${v("dueDate", { type: "date" })}</label><span></span>
     <label class="f full">Property address${v("site", { ta: 1, ph: "123 Main St, Omaha, NE 68144" })}</label>
     <label class="f">Job name <small>(optional)</small>${v("title", { ph: autoTitle({ ...j, title: "" }) })}</label>
     <label class="f">Job number <small>(EST/AINV/INV/RPT-<b>2026-501</b>)</small><input id="jobNoIn" value="${esc(jobNoLabel(j))}" placeholder="Given out with the first estimate"></label></div></section>
    <section class="card card-b"><h3 style="margin-bottom:10px">Pre-flight checklist</h3><div class="checklist">${CHECKS.map(([k, t]) => `<label class="chk"><input type="checkbox" data-chk="${k}" ${j.checklist?.[k] ? "checked" : ""}> ${t}</label>`).join("")}</div></section>
    <section class="card card-b"><label class="f">Notes <small>(private)</small>${v("notes", { ta: 1, rows: 4, ph: "Gate code, roof access, who to call on arrival…" })}</label></section>
   </div>
   <div style="display:flex;flex-direction:column;gap:16px">
    <section class="card card-b"><h3 style="margin-bottom:12px">Client</h3><div class="grid2">
     <label class="f full">Name or organization${v("client.name", { list: "clientList" })}</label><label class="f full">Company / attention${v("client.company")}</label>
     <label class="f">Phone${v("client.phone", { type: "tel" })}</label><label class="f">Email${v("client.email", { type: "email" })}</label>
     <label class="f full">Billing address <small>(if different from the property)</small>${v("client.address", { ta: 1 })}</label></div>${clientDatalist()}</section>
    <section class="card"><div class="card-h"><h3>Report</h3><a class="btn sm ${rep ? "" : "pri"}" href="#/jobs/${j.id}/report">${rep ? "Open" : "Start"}</a></div><div class="card-b">
     ${rep ? `<div class="row"><b style="margin-right:auto">${esc(rep.title || "Report")}</b><span class="pill ${rep.shared ? "live" : ""}">${rep.shared ? (rep.published ? "Shared with client" : "Progress shared") : "Private"}</span></div>
      <div class="bar ${(rep.stage || 0) >= 5 ? "ok" : ""}" style="margin:10px 0 6px"><i style="width:${Math.round(((rep.stage || 0) + 1) / 6 * 100)}%"></i></div><small class="sub">${esc(SG.STAGES[rep.stage || 0].t)} · ${rep.photoCount || 0} photos</small>`
      : `<p class="mini" style="margin:0">Start it after the flight — it picks up the client and property from this job.</p>`}</div></section>
    <section class="card"><div class="card-h"><h3>Billing</h3><a class="btn sm" href="#/jobs/${j.id}/billing">Open</a></div><div class="list">
     ${s.docs.map(d => { const st = statusOf(d); return `<a class="li" href="#/jobs/${j.id}/billing/${esc(d.id)}" style="text-decoration:none;color:inherit;grid-template-columns:auto minmax(0,1fr) auto"><span class="pill ${st}">${LBL[st]}</span><div class="t">${esc(SG.docTitle(d))} ${esc(d.number)}<small>${esc(nextHint(d))}</small></div><div class="r">${money(d.type === "invoice" && !["paid", "void"].includes(st) ? calc(d).balance : calc(d).total)}</div></a>`; }).join("") || `<div class="card-b"><p class="mini" style="margin:0">No estimate or invoice yet.</p></div>`}
    </div><div class="card-b row" style="border-top:1px solid var(--line)"><button class="btn sm" data-jact="est">${ico("plus")} Estimate</button><button class="btn sm" data-jact="inv">${ico("plus")} Invoice</button></div></section>
   </div></div>`;
  box.oninput = e => {
    const t = e.target;
    if (t.dataset.j) { const ks = t.dataset.j.split("."); let o = J; ks.slice(0, -1).forEach(k => o = o[k] = o[k] || {}); o[ks.at(-1)] = t.dataset.j === "duration" ? +t.value || 0 : t.value; if (t.dataset.j !== "title") { const ti = box.querySelector('[data-j="title"]'); if (ti) ti.placeholder = autoTitle({ ...J, title: "" }); } const st = $("#jState"); if (st) st.textContent = "Unsaved…"; saveJob(); }
    if (t.dataset.chk) { J.checklist = { ...J.checklist, [t.dataset.chk]: t.checked }; saveJob(); }
  };
  box.onchange = async e => {
    const t = e.target;
    if (t.id === "jobNoIn") {
      if (t._busy) return; t._busy = true; try { await changeJobNo(t); } finally { t._busy = false; } return;
    }
    if (t.dataset.j === "client.name") { const c = findClient(t.value); if (c) { for (const k of ["company", "phone", "email", "address"]) if (!J.client[k] && c[k]) { J.client[k] = c[k]; const f = box.querySelector(`[data-j="client.${k}"]`); if (f) f.value = c[k]; } saveJob(); } }
    if (t.dataset.j === "service" && t.value === "") { const n = prompt("Service name:"); if (n) { J.service = n; t.insertAdjacentHTML("afterbegin", `<option selected>${esc(n)}</option>`); saveJob(); } else t.value = J.service; }
    if (t.dataset.j === "dueDate") { const rp = repOf(J); if (rp) { rp.expectedDate = t.value; fb.merge("reports/" + rp.id, { expectedDate: t.value }).catch(() => {}); } }
    if (t.dataset.j === "date" && t.value && !J.time) { J.time = "10:00"; box.querySelector('[data-j="time"]').value = "10:00"; saveJob(); }
  };
}

async function changeJobNo(t) {
  const cur = jobNoLabel(J), m = /^\s*(\d{4})\s*-\s*(\d+)\s*$/.exec(t.value);
  if (!m) { toast("Use the format 2026-501"); t.value = cur; return; }
  const label = `${+m[1]}-${+m[2]}`; if (label === cur) return;
  const nd = state.docs.filter(d => d.jobId === J.id).length;
  if (!await confirmBox(`Change this job to ${label}?`, nd ? `Its estimates, invoices and report will be renumbered to match (for example EST-${label}). If any were already sent, let the client know the number changed.` : "Its estimates, invoices and report will use this number.", "Change number")) { t.value = cur; return; }
  try { const k = await renumberJob(J, +m[1], +m[2]); toast(k ? `Renumbered ${k} document${k > 1 ? "s" : ""} to ${label}` : `Job number set to ${label}`); drawJobHead(); }
  catch (er) { t.value = cur; toast(er.message === "taken" ? `${label} is already used by “${er.job.title || "another job"}”` : "Couldn’t change it — check your connection"); }
}
function billingTab(box) {
  const s = jobState(J), docs = s.docs, est = docs.filter(d => d.type === "estimate"), invs = docs.filter(d => d.type === "invoice" && d.status !== "void");
  // a final invoice already includes its advances, so count each dollar once: total minus advance credits
  const billed = d => { const c = calc(d); return r2(c.total - c.adv); };
  const sentI = invs.filter(d => statusOf(d) !== "draft"), draftI = invs.filter(d => statusOf(d) === "draft");
  const tot = r2(sentI.reduce((a, d) => a + billed(d), 0)), drafted = r2(draftI.reduce((a, d) => a + billed(d), 0));
  const paid = r2(invs.reduce((a, d) => a + calc(d).paid, 0)), estT = r2(est.reduce((a, d) => a + calc(d).total, 0));
  const acc = est.find(d => statusOf(d) === "accepted");
  box.innerHTML = `<div class="kpis"><div class="card kpi"><small>Estimated</small><b>${money(estT)}</b><span>${est.length} estimate${est.length === 1 ? "" : "s"}</span></div><div class="card kpi"><small>Invoiced</small><b>${money(tot)}</b><span>${sentI.length} sent${drafted ? ` · ${money(drafted)} drafted` : ""}</span></div>
    <div class="card kpi"><small>Paid</small><b>${money(paid)}</b><span>payments recorded</span></div><div class="card kpi ${s.bal ? "" : ""}"><small>Balance</small><b>${money(s.bal)}</b><span>${s.bal ? "still owed" : invs.length ? "all paid" : "nothing billed yet"}</span></div></div>
   <section class="card"><div class="card-h"><h2>Estimates & invoices</h2>${acc ? `<a class="btn sm" href="#/jobs/${J.id}/billing/${esc(acc.id)}">Bill ${esc(acc.number)}</a>` : ""}<button class="btn sm" data-jact="est">${ico("plus")} New estimate</button><button class="btn sm pri" data-jact="inv">${ico("plus")} New invoice</button></div>
    ${docs.length ? `<table class="table"><tbody>${docs.map(d => { const st = statusOf(d), c = calc(d); return `<tr class="click" data-open="${esc(d.id)}"><td class="num">${esc(d.number)}<small>${esc(SG.docTitle(d))} · ${fmtD(d.issueDate)}</small></td><td class="next hide-s">${esc(nextHint(d))}</td><td><span class="pill ${st}">${LBL[st] || st}</span></td><td class="amt">${money(d.type === "invoice" && !["paid", "void"].includes(st) ? c.balance : c.total)}</td></tr>`; }).join("")}</tbody></table>`
     : `<div class="empty"><b>Nothing billed yet</b>Most jobs start with an estimate. The client, property and service are filled in from this job.</div>`}</section>`;
  box.onclick = e => { const r = e.target.closest("[data-open]"); if (r) location.hash = `#/jobs/${J.id}/billing/${r.dataset.open}`; };
}
