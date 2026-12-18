// SkyGuard admin — scheduling inspections.
import { fb, SG, state, S, $, $$, esc, today, fmtD, clone, uid, calc, statusOf, LBL, money, ico, toast, drawer, confirmBox, menu, fmtTime, dayName, mapsUrl, debounce, blankClient, clientDatalist, findClient, mailto, smsto, firstName, signature, icsFor } from "./core.js";
import { startDoc } from "./billing.js";
import { newReportFor } from "./reports.js";

const CHECKS = [["airspace", "Airspace checked / LAANC authorization"], ["weather", "Weather and wind checked"], ["confirmed", "Client confirmed date and time"], ["gear", "Batteries charged, cards cleared"], ["hazards", "Site hazards and obstacles reviewed"]];
const STATUS = [["scheduled", "Scheduled"], ["completed", "Flown / completed"], ["cancelled", "Cancelled"]];
let mode = localStorage.getItem("sg_cal") || "agenda", monthOff = 0, showPast = false;

const jobLine = j => [fmtTime(j.time), j.client?.name, (j.site || "").split("\n")[0]].filter(Boolean).join(" · ");
export function renderSchedule(el, openId) {
  const t = today();
  const jobs = state.jobs.slice().sort((a, b) => ((a.date || "9") + (a.time || "")).localeCompare((b.date || "9") + (b.time || "")));
  let body;
  if (mode === "month") {
    const base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + monthOff);
    const y = base.getFullYear(), m = base.getMonth(), first = new Date(y, m, 1), start = new Date(first); start.setDate(1 - first.getDay());
    const cells = [];
    for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); const iso = SG.iso(d); cells.push({ iso, d: d.getDate(), out: d.getMonth() !== m, jobs: jobs.filter(j => j.date === iso) }); if (i === 34 && d.getMonth() !== m) break; }
    body = `<div class="card"><div class="card-h"><button class="icon-btn" data-mo="-1" aria-label="Previous month">${ico("back")}</button><h2 style="margin:0 8px">${base.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</h2><button class="icon-btn" data-mo="1" aria-label="Next month" style="transform:scaleX(-1)">${ico("back")}</button><span class="spacer"></span><button class="btn sm" data-mo="0">Today</button></div>
     <div class="cal">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(d => `<div class="dow">${d}</div>`).join("")}
     ${cells.map(c => `<div class="cell ${c.out ? "out" : ""} ${c.iso === t ? "today" : ""}" data-day="${c.iso}"><span class="d">${c.d}</span>${c.jobs.map(j => `<button class="ev ${j.status}" data-job="${esc(j.id)}" title="${esc(j.title)}">${esc((fmtTime(j.time) ? fmtTime(j.time).replace(":00", "").replace(" ", "").toLowerCase() + " " : "") + (j.client?.name || j.title || "Inspection"))}</button>`).join("")}</div>`).join("")}</div></div>`;
  } else {
    const up = jobs.filter(j => (j.date || "9") >= t && j.status !== "cancelled"), past = jobs.filter(j => (j.date || "9") < t || j.status === "cancelled").reverse();
    const group = list => { const g = []; for (const j of list) { const k = j.date || ""; let x = g.find(y => y.k === k); if (!x) g.push(x = { k, js: [] }); x.js.push(j); } return g; };
    const row = j => { const rep = state.reports.find(r => r.jobId === j.id); return `<button class="li" data-job="${esc(j.id)}"><span class="pill ${j.status}">${STATUS.find(s => s[0] === j.status)?.[1] || j.status}</span><div class="t">${esc(j.title || "Inspection")}<small>${esc(jobLine(j))}</small></div><div class="r">${rep ? `<small>Report: ${esc(SG.STAGES[rep.stage || 0].t)}</small>` : ""}</div></button>`; };
    body = `<section class="card">${up.length ? group(up).map(g => `<div class="day-h ${g.k === t ? "today" : ""}">${g.k ? (g.k === t ? "Today · " : g.k === SG.addDays(t, 1) ? "Tomorrow · " : "") + dayName(g.k) : "No date yet"}</div>${g.js.map(row).join("")}`).join("") : `<div class="empty"><b>No upcoming inspections</b>Tap “Schedule inspection” to add one.</div>`}</section>
     ${past.length ? `<div class="row" style="margin:16px 0 8px"><button class="btn ghost" id="pastT">${showPast ? "Hide" : "Show"} past & cancelled (${past.length})</button></div>${showPast ? `<section class="card">${group(past).map(g => `<div class="day-h">${g.k ? dayName(g.k) + ", " + g.k.slice(0, 4) : "No date"}</div>${g.js.map(row).join("")}`).join("")}</section>` : ""}` : ""}`;
  }
  el.innerHTML = `<div class="topline"><h1>Schedule</h1><div class="seg"><button data-mode="agenda" class="${mode === "agenda" ? "on" : ""}">Upcoming</button><button data-mode="month" class="${mode === "month" ? "on" : ""}">Month</button></div><button class="btn pri" id="newJob">${ico("plus")} Schedule inspection</button></div>${body}`;
  el.onclick = e => {
    const j = e.target.closest("[data-job]"); if (j) { e.stopPropagation(); return openJob(j.dataset.job); }
    const md = e.target.closest("[data-mode]"); if (md) { mode = md.dataset.mode; localStorage.setItem("sg_cal", mode); return renderSchedule(el); }
    const mo = e.target.closest("[data-mo]"); if (mo) { monthOff = +mo.dataset.mo === 0 ? 0 : monthOff + +mo.dataset.mo; return renderSchedule(el); }
    const day = e.target.closest("[data-day]"); if (day) return newJob(day.dataset.day);
    if (e.target.closest("#newJob")) return newJob();
    if (e.target.closest("#pastT")) { showPast = !showPast; renderSchedule(el); }
  };
  if (openId) { history.replaceState(null, "", "#/schedule"); openJob(openId); }
}

export function newJob(date) {
  const svc = S().services.find(s => /inspection/i.test(s.name)) || S().services[0];
  openJob(null, { id: uid(), title: "", client: blankClient(), site: "", service: svc?.name || "", date: date || "", time: "10:00", duration: 1, status: "scheduled", checklist: {}, notes: "", createdAt: Date.now() });
}
const autoTitle = j => j.title?.trim() || `${j.service || "Inspection"}${(j.site || j.client?.name) ? " — " + ((j.site || "").split("\n")[0] || j.client.name) : ""}`;

export function openJob(id, fresh) {
  const orig = fresh || state.jobs.find(j => j.id === id); if (!orig) return toast("That inspection was deleted");
  const j = clone(orig), isNew = !!fresh; let saved = !isNew;
  const svcOpts = [...new Set([j.service, ...S().services.map(s => s.name)].filter(Boolean))];
  const v = (p, o = {}) => { const val = p.split(".").reduce((a, k) => a?.[k], j) ?? ""; return o.ta ? `<textarea data-j="${p}" rows="${o.rows || 2}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}>${esc(val)}</textarea>` : `<input data-j="${p}" value="${esc(val)}" ${o.type ? `type="${o.type}"` : ""} ${o.list ? `list="${o.list}" autocomplete="off"` : ""} ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}>`; };
  const body = `
   <section class="card card-b"><div class="grid2">
    <label class="f full">Service<select data-j="service">${svcOpts.map(s => `<option ${s === j.service ? "selected" : ""}>${esc(s)}</option>`).join("")}<option value="">Other…</option></select></label>
    <label class="f">Date${v("date", { type: "date" })}</label><label class="f">Start time${v("time", { type: "time" })}</label>
    <label class="f">Expected length (hrs)<input data-j="duration" type="number" step="0.25" min="0" value="${esc(j.duration)}"></label>
    <label class="f">Status<select data-j="status">${STATUS.map(([k, t]) => `<option value="${k}" ${k === j.status ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    <label class="f full">Property address${v("site", { ta: 1, ph: "123 Main St, Omaha, NE 68144" })}</label>
    <label class="f full">Title <small>(optional — made from the service and address)</small>${v("title", { ph: autoTitle(j) })}</label>
   </div></section>
   <section class="card card-b"><h3 style="margin-bottom:10px">Client</h3><div class="grid2">
    <label class="f full">Name or organization${v("client.name", { list: "clientList", ph: "Start typing to pick a past client" })}</label>
    <label class="f full">Company / attention${v("client.company")}</label>
    <label class="f">Phone${v("client.phone", { type: "tel" })}</label><label class="f">Email${v("client.email", { type: "email" })}</label>
    <label class="f full">Billing address <small>(if different from the property)</small>${v("client.address", { ta: 1 })}</label>
   </div>${clientDatalist()}</section>
   <section class="card card-b"><h3 style="margin-bottom:10px">Pre-flight checklist</h3><div class="checklist">${CHECKS.map(([k, t]) => `<label class="chk"><input type="checkbox" data-chk="${k}" ${j.checklist?.[k] ? "checked" : ""}> ${t}</label>`).join("")}</div></section>
   <section class="card card-b"><label class="f">Notes <small>(private)</small>${v("notes", { ta: 1, rows: 3, ph: "Gate code, roof access, who to call on arrival…" })}</label></section>
   <section class="card card-b" id="jobLinks"></section>`;
  const foot = isNew ? `<button class="btn" data-close>Cancel</button><span class="spacer"></span><button class="btn pri lg" id="jSave">Schedule inspection</button>`
    : `<button class="btn danger" id="jDel">Delete</button><span class="spacer"></span><span class="sub" id="jState">Saved</span><button class="btn pri" data-close>Done</button>`;
  const dr = drawer(isNew ? "Schedule an inspection" : "Inspection", body, foot);
  const el = dr.el;
  $$(".drawer-f [data-close]", el).forEach(b => b.onclick = () => dr.close());
  const st = t => { const s = $("#jState", el); if (s) s.textContent = t; };
  const save = debounce(async () => {
    if (isNew && !saved) return; j.updatedAt = Date.now(); const out = clone(j); out.title = out.title?.trim() ? out.title : autoTitle(out);
    try { st("Saving…"); await fb.put("jobs/" + j.id, out); st("Saved"); } catch (e) { st("Not saved — check connection"); }
  }, 700);
  dr.onClose = () => save.flush();
  const links = () => {
    const box = $("#jobLinks", el);
    const mk = (h, kind) => `<div class="row" style="margin-bottom:10px"><h3 style="margin-right:auto">${h}</h3>${kind}</div>`;
    const q = [fmtTime(j.time), j.date ? dayName(j.date) : ""].filter(Boolean);
    const conf = `Hi ${firstName(j.client?.name)}, this confirms your SkyGuard drone inspection${j.site ? " at " + j.site.split("\n")[0] : ""}${j.date ? " on " + dayName(j.date) : ""}${j.time ? " at " + fmtTime(j.time) : ""}. Flights depend on the weather — if conditions aren’t safe we’ll reach out to reschedule. Reply here with any questions.\n\n${signature()}`;
    if (isNew) { box.innerHTML = `<p class="mini" style="margin:0">After you schedule it, you can start the report, send an estimate and send the client a confirmation from here.</p>`; return; }
    const rep = state.reports.find(r => r.jobId === j.id), docs = state.docs.filter(d => d.jobId === j.id);
    box.innerHTML = `${mk("Report", rep ? "" : `<button class="btn sm pri" data-l="rep">${ico("plus")} Start report</button>`)}
     <div class="linked">${rep ? `<a href="#/reports/${esc(rep.id)}">${ico("rep")}<span class="grow"><b>${esc(rep.title || "Report")}</b><br><small class="sub">${esc(SG.STAGES[rep.stage || 0].t)}</small></span><span class="pill ${rep.shared ? "live" : ""}">${rep.shared ? "Client link on" : "Private"}</span></a>` : `<p class="mini" style="margin:0">No report yet.</p>`}</div>
     <div style="height:14px"></div>${mk("Estimates & invoices", `<button class="btn sm" data-l="est">${ico("plus")} Estimate</button><button class="btn sm" data-l="inv">${ico("plus")} Invoice</button>`)}
     <div class="linked">${docs.map(d => { const s = statusOf(d); return `<a href="#/billing/${esc(d.id)}">${ico("bill")}<span class="grow"><b>${esc(d.number)}</b> <small class="sub">${esc(SG.docTitle(d))}</small></span><span class="pill ${s}">${LBL[s]}</span><b>${money(d.type === "invoice" && s !== "paid" ? calc(d).balance : calc(d).total)}</b></a>`; }).join("") || `<p class="mini" style="margin:0">Nothing billed for this inspection yet.</p>`}</div>
     <div style="height:14px"></div><h3 style="margin-bottom:10px">Quick actions</h3><div class="row">
      ${j.site ? `<a class="btn sm" href="${mapsUrl(j.site)}" target="_blank" rel="noopener">${ico("map")} Directions</a>` : ""}
      ${j.date ? `<button class="btn sm" data-l="ics">${ico("cal")} Add to my calendar</button>` : ""}
      ${j.client?.email ? `<a class="btn sm" href="${mailto(j.client.email, "Your SkyGuard inspection" + (q.length ? " — " + q.reverse().join(", ") : ""), conf)}">${ico("mail")} Email confirmation</a>` : ""}
      ${j.client?.phone ? `<a class="btn sm" href="${smsto(j.client.phone, conf)}">${ico("msg")} Text confirmation</a><a class="btn sm" href="tel:${esc(j.client.phone.replace(/[^\d+]/g, ""))}">Call</a>` : ""}
     </div>`;
  };
  links();
  el.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.j) { const ks = t.dataset.j.split("."); let o = j; ks.slice(0, -1).forEach(k => o = o[k] = o[k] || {}); o[ks.at(-1)] = t.dataset.j === "duration" ? +t.value || 0 : t.value; if (t.dataset.j !== "title") { const ti = el.querySelector('[data-j="title"]'); ti.placeholder = autoTitle({ ...j, title: "" }); } save(); }
    if (t.dataset.chk) { j.checklist = j.checklist || {}; j.checklist[t.dataset.chk] = t.checked; save(); }
  });
  el.addEventListener("change", e => {
    const t = e.target;
    if (t.dataset.j === "client.name") { const c = findClient(t.value); if (c) { for (const k of ["company", "phone", "email", "address"]) if (!j.client[k] && c[k]) { j.client[k] = c[k]; const f = el.querySelector(`[data-j="client.${k}"]`); if (f) f.value = c[k]; } if (!j.site && c.address) { j.site = c.address; el.querySelector('[data-j="site"]').value = c.address; } save(); } }
    if (t.dataset.j === "service" && t.value === "") { const n = prompt("Service name:"); if (n) { j.service = n; t.insertAdjacentHTML("afterbegin", `<option selected>${esc(n)}</option>`); save(); } }
    if (["date", "time", "client.email", "client.phone", "site", "status"].includes(t.dataset.j)) links();
  });
  el.addEventListener("click", async e => {
    const l = e.target.closest("[data-l]")?.dataset.l; if (!l) return;
    await save.flush(); const out = { ...j, title: autoTitle(j) };
    if (l === "rep") { dr.close(); newReportFor(out); }
    if (l === "est" || l === "inv") { dr.close(); startDoc(l === "est" ? "estimate" : "invoice", out); }
    if (l === "ics") SG.saveBlob(`${(out.title || "Inspection").replace(/[\\/:*?"<>|]/g, "").slice(0, 80)}.ics`, new Blob([icsFor(out)], { type: "text/calendar" }));
  });
  $("#jSave", el)?.addEventListener("click", async () => {
    if (!j.date) { toast("Pick a date first"); el.querySelector('[data-j="date"]').focus(); return; }
    saved = true; j.updatedAt = Date.now(); const out = clone(j); out.title = autoTitle(out);
    try { await fb.put("jobs/" + j.id, out); const k = state.jobs.findIndex(x => x.id === out.id); k < 0 ? state.jobs.push(out) : state.jobs[k] = out; toast("Inspection scheduled"); dr.onClose = null; dr.close(); openJob(j.id); } catch (err) { saved = false; toast("Couldn’t save — check your connection"); }
  });
  $("#jDel", el)?.addEventListener("click", async () => {
    const rep = state.reports.find(r => r.jobId === j.id);
    if (!await confirmBox("Delete this inspection?", rep || state.docs.some(d => d.jobId === j.id) ? "Its report and billing documents are kept — they just won’t be linked to an inspection anymore." : "This can’t be undone.", "Delete", true)) return;
    save.cancel(); dr.onClose = null; try { await fb.remove("jobs/" + j.id); dr.close(); toast("Inspection deleted"); } catch (err) { toast("Couldn’t delete — check your connection"); }
  });
  if (isNew) setTimeout(() => el.querySelector(j.date ? '[data-j="site"]' : '[data-j="date"]').focus(), 50);
}
