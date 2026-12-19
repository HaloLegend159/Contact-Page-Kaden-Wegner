// SkyGuard admin — estimates & invoices with a guided flow: draft → send → accept → invoice → paid.
import { fb, SG, state, S, $, $$, upsert, finalsOf, repRoute, docRoute, numberFor, swapPrefix, esc, money, r2, today, addDays, fmtD, mdy, uid, clone, calc, statusOf, LBL, ico, toast, modal, confirmBox, menu, debounce, blankClient, clientDatalist, findClient, mailto, smsto, firstName, signature, docLink, copy, nextNum, publishDoc, unpublishDoc } from "./core.js";

const NUMF = ["discount", "taxRate", "depositPct"];
const METHODS = ["Check", "Cash", "Card", "Bank transfer / ACH", "Zelle", "Venmo", "Other"];
const pending = {}; // new, not-yet-saved documents by id
const hasContent = d => d.client?.name || d.project?.title || (d.items || []).some(i => i.desc || +i.rate);
const isSaved = d => state.docs.some(x => x.id === d.id);
const fileSafe = s => String(s).replace(/[\\/:*?"<>|]/g, "").slice(0, 120);

export function normalizeDoc(d) {
  d.client = { ...blankClient(), ...(d.client || {}) }; d.project = { title: "", site: "", date: "", ref: "", ...(d.project || {}) };
  d.items = Array.isArray(d.items) && d.items.length ? d.items : [{ id: uid(), desc: "", detail: "", qty: 1, unit: "EA", rate: 0 }];
  if (d.type === "invoice") { if (!Array.isArray(d.payments)) d.payments = +d.paid > 0 ? [{ id: uid(), date: d.issueDate || today(), amount: r2(+d.paid), method: "Earlier payment", note: "" }] : []; d.paid = SG.payTotal(d); d.advances = d.advances || []; }
  // advance credits follow their advance invoice (number and amount) unless you typed your own amount
  if (d.type === "invoice") for (const a of d.advances || []) { const src = state.docs.find(x => x.id === a.id); if (!src) continue; a.number = src.number; if (!a.custom) a.amount = calc(src).total; }
  if (d.reqs == null) d.reqs = ""; if (d.payTerms == null) d.payTerms = d.type === "estimate" ? S().payTerms : "";
  return d;
}
function newDoc(type, job) {
  const t = today(), est = type === "estimate";
  const d = { id: uid(), type, number: "", status: "draft", issueDate: t, dueDate: addDays(t, est ? S().estDays : S().invDays),
    client: blankClient(), project: { title: "", site: "", date: "", ref: "" }, items: [{ id: uid(), desc: "", detail: "", qty: 1, unit: "EA", rate: 0 }],
    discount: 0, discountType: "pct", taxRate: +S().taxRate || 0, depositPct: est ? (+S().depositPct || 0) : 0, paid: 0, payments: est ? undefined : [], advances: est ? undefined : [],
    reqs: est ? S().estReqs : "", payTerms: est ? S().payTerms : "", notes: "", terms: est ? S().estTerms : S().invTerms, internal: "", jobId: "", payLink: "", createdAt: Date.now() };
  if (job) {
    d.jobId = job.id; d.client = { ...blankClient(), ...clone(job.client) }; if (!d.client.address && job.site) d.client.address = job.site;
    d.project = { title: job.title || "", site: (job.site || "").replace(/\n/g, ", "), date: job.date || "", ref: "" };
    const s = S().services.find(x => x.name === job.service); if (s) d.items = [{ id: uid(), desc: s.name, detail: s.detail || "", qty: 1, unit: s.unit || "EA", rate: +s.rate || 0 }];
    const sc = SG.scopeForService(job.service); if (sc && est && !d.notes) d.notes = sc.summary;
  }
  d.number = numberFor(d, Object.values(pending));
  return d;
}
export function startDoc(type, job) { const d = newDoc(type, job); pending[d.id] = d; location.hash = docRoute(d); }
export const nextHint = d => nextStep(d).hint || "";

/* what's next for a document — drives the flow bar and the list hint */
function nextStep(d) {
  const s = statusOf(d), c = calc(d), kids = state.docs.filter(x => x.estId === d.id && x.type === "invoice" && x.kind !== "advance");
  if (d.type === "estimate") {
    if (s === "draft") return { msg: "When it looks right, send it to your client.", hint: "Ready to send", pri: ["Send to client", "send"] };
    if (s === "sent") return { msg: `Sent ${fmtD(d.sentAt ? new Date(d.sentAt).toISOString().slice(0, 10) : d.issueDate)} — waiting on your client’s answer${d.dueDate ? `. Valid until ${fmtD(d.dueDate)}` : ""}.`, hint: "Waiting on client", pri: ["Client accepted", "accept"], sec: [["Client declined", "decline"], ["Send again", "send"]] };
    const draftFinal = finalsOf(d).find(x => x.status === "draft");
    if (s === "accepted" && draftFinal) return { msg: `Final invoice ${draftFinal.number} is drafted. The estimate stays Accepted until you send it.`, hint: "Final invoice drafted", links: [draftFinal], sec: [["Bill an advance", "advance"]] };
    if (s === "accepted") return { msg: "Accepted. Bill an advance now if you need one, and create the final invoice when the job is done.", hint: "Ready to invoice", pri: ["Create final invoice", "convert"], sec: [["Bill an advance", "advance"]] };
    if (s === "declined") return { msg: "Your client declined this estimate.", hint: "Declined", sec: [["Reopen", "reopen"]] };
    if (s === "invoiced") return { msg: kids.length ? `Invoiced as ${kids.map(k => k.number).join(", ")}.` : "Invoiced.", hint: kids.map(k => k.number).join(", "), links: kids };
  }
  if (s === "draft") return { msg: "When it looks right, send it to your client.", hint: "Ready to send", pri: ["Send to client", "send"] };
  if (s === "void") return { msg: "This invoice is void — it doesn’t count toward what you’re owed.", hint: "Void", sec: [["Restore", "reopen"]] };
  if (s === "paid") { const last = (d.payments || []).map(p => p.date).sort().at(-1); return { msg: `Paid in full${last ? " on " + fmtD(last) : ""}.`, hint: "Paid", sec: [["Send receipt", "send"]] }; }
  const due = d.dueDate && d.dueDate > d.issueDate ? fmtD(d.dueDate) : "on receipt";
  if (s === "overdue") return { msg: `Overdue — ${money(c.balance)} was due ${fmtD(d.dueDate)}.`, hint: "Overdue", pri: ["Record payment", "pay"], sec: [["Send reminder", "send"]] };
  if (s === "partial") return { msg: `Partly paid — ${money(c.balance)} still due ${due}.`, hint: money(c.balance) + " left", pri: ["Record payment", "pay"], sec: [["Send reminder", "send"]] };
  return { msg: `Sent — ${money(c.balance)} due ${due}.`, hint: "Awaiting payment", pri: ["Record payment", "pay"], sec: [["Send again", "send"]] };
}

/* ---------- list ---------- */
let flt = "all", q = "";
export function renderBilling(el) {
  const ys = String(new Date().getFullYear()); let out = 0, od = 0, odAmt = 0, openE = 0, paidY = 0;
  state.docs.forEach(d => { const c = calc(d), s = statusOf(d);
    if (d.type === "invoice" && ["sent", "partial", "overdue"].includes(s)) { out += c.balance; if (s === "overdue") { od++; odAmt += c.balance; } }
    if (d.type === "estimate" && (s === "sent" || s === "draft")) openE += c.total;
    if (d.type === "invoice") (d.payments || []).forEach(p => { if ((p.date || "").startsWith(ys)) paidY += +p.amount || 0; }); });
  const F = { all: () => true, estimate: d => d.type === "estimate", invoice: d => d.type === "invoice", unpaid: d => d.type === "invoice" && ["sent", "partial", "overdue"].includes(statusOf(d)), draft: d => statusOf(d) === "draft" };
  const list = state.docs.filter(F[flt]).filter(d => !q || [d.number, d.client?.name, d.client?.company, d.project?.title, d.project?.site].join(" ").toLowerCase().includes(q))
    .sort((a, b) => (b.issueDate || "").localeCompare(a.issueDate || "") || (b.updatedAt || 0) - (a.updatedAt || 0));
  el.innerHTML = `<div class="topline"><h1>Billing</h1><button class="btn" id="nE">${ico("plus")} New estimate</button><button class="btn pri" id="nI">${ico("plus")} New invoice</button></div>
   <div class="kpis"><div class="card kpi"><small>Outstanding</small><b>${money(r2(out))}</b><span>owed on sent invoices</span></div><div class="card kpi ${od ? "bad" : ""}"><small>Overdue</small><b>${od ? money(r2(odAmt)) : "None"}</b><span>${od ? od + " invoice" + (od > 1 ? "s" : "") : "nothing late"}</span></div>
    <div class="card kpi"><small>Open estimates</small><b>${money(r2(openE))}</b><span>drafts & sent</span></div><div class="card kpi"><small>Collected ${ys}</small><b>${money(r2(paidY))}</b><span>payments recorded</span></div></div>
   <div class="row" style="margin-bottom:12px"><div class="chips">${[["all", "All"], ["estimate", "Estimates"], ["invoice", "Invoices"], ["unpaid", "Unpaid"], ["draft", "Drafts"]].map(([k, t]) => `<button class="chip ${flt === k ? "on" : ""}" data-f="${k}">${t}<span class="n">${state.docs.filter(F[k]).length}</span></button>`).join("")}</div><span class="spacer"></span><input class="search" id="bq" placeholder="Search client, number, project…" value="${esc(q)}" aria-label="Search billing"></div>
   <div class="card" style="overflow:hidden">${list.length ? `<table class="table"><thead><tr><th>Number</th><th>Client</th><th class="hide-s">Date</th><th class="hide-s">Next</th><th>Status</th><th class="amt">Amount</th></tr></thead><tbody>
    ${list.map(d => { const s = statusOf(d), c = calc(d); return `<tr class="click" data-open="${esc(d.id)}"><td class="num">${esc(d.number)}<small>${esc(SG.docTitle(d))}</small></td><td>${esc(d.client?.name || "No client")}<small>${esc(d.project?.title || d.client?.company || "")}</small></td><td class="hide-s">${fmtD(d.issueDate)}</td><td class="hide-s next">${esc(nextStep(d).hint || "")}</td><td><span class="pill ${s}">${LBL[s] || s}</span></td><td class="amt">${money(d.type === "invoice" && !["paid", "void"].includes(s) ? c.balance : c.total)}${d.type === "invoice" && ["partial"].includes(s) ? `<small>of ${money(c.total)}</small>` : ""}</td></tr>`; }).join("")}
   </tbody></table>` : `<div class="empty"><b>${state.docs.length ? "Nothing matches" : "No estimates or invoices yet"}</b>${state.docs.length ? "Try another filter or search." : "Create your first one, or import your offline SkyGuard Billing backup in Settings."}</div>`}</div>`;
  el.onclick = e => { const r = e.target.closest("[data-open]"); if (r) location.hash = docRoute(state.docs.find(x => x.id === r.dataset.open) || { id: r.dataset.open }); const f = e.target.closest("[data-f]"); if (f) { flt = f.dataset.f; renderBilling(el); } if (e.target.closest("#nE")) startDoc("estimate"); if (e.target.closest("#nI")) startDoc("invoice"); };
  $("#bq").oninput = e => { q = e.target.value.toLowerCase(); const p = e.target.selectionStart; renderBilling(el); const i = $("#bq"); i.focus(); i.setSelectionRange(p, p); };
}

/* ---------- editor ---------- */
let cur = null, edView = "edit", dirty = false, curEl = null, curOpts = {};
const setSave = t => { const s = $("#dState"); if (s) s.textContent = t; };
const saveNow = async () => {
  saveSoon.cancel(); if (!cur || !hasContent(cur)) return; dirty = false;
  cur.updatedAt = Date.now(); const d = clone(cur); delete d._numLocked; d.paid = SG.payTotal(d);
  try { setSave("Saving…"); await fb.put("docs/" + d.id, d); delete pending[d.id]; upsert("docs", d);
    cur._numLocked = true; setSave("Saved"); if (d.shareToken) shareSoon(); }
  catch (e) { dirty = true; setSave("Not saved — check your connection"); throw e; }
};
const saveSoon = debounce(() => saveNow().catch(() => {}), 900);
const shareSoon = debounce(async () => { if (cur?.shareToken) try { await publishDoc(cur); } catch (e) { } }, 1500);
function changed(redrawFlow) { if (!hasContent(cur)) return renderSheet(); dirty = true; setSave("Unsaved changes…"); saveSoon(); renderSheet(); renderTotals(); if (redrawFlow) renderFlow(); }

export function renderDoc(el, id, opts = {}) {
  curEl = el; curOpts = opts;
  if (!cur || cur.id !== id) {
    const src = pending[id] || state.docs.find(d => d.id === id);
    if (!src) { el.innerHTML = state.ready.docs ? `<div class="card"><div class="empty"><b>Not found</b><a href="#/billing">Back to billing</a></div></div>` : `<div class="empty">Loading…</div>`; return; }
    cur = normalizeDoc(clone(src)); cur._numLocked = isSaved(cur);
    dirty = false; window._leave = () => { if (cur && dirty) saveNow().catch(() => {}); cur = null; };
  }
  const d = cur, est = d.type === "estimate";
  const jobs = state.jobs.slice().sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 40);
  const f = (p, label, o = {}) => { const v = p.split(".").reduce((a, k) => a?.[k], d) ?? ""; return `<label class="f ${o.full ? "full" : ""}" ${o.id ? `id="${o.id}"` : ""}>${label}${o.ta ? `<textarea data-f="${p}" rows="${o.rows || 2}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}>${esc(v)}</textarea>` : `<input data-f="${p}" value="${esc(v)}" ${o.type ? `type="${o.type}" step="any"` : ""} ${o.list ? `list="${o.list}" autocomplete="off"` : ""} ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}>`}</label>`; };
  const back = opts.back || { href: "#/billing", label: "Billing" };
  el.innerHTML = `<div class="topline"><a class="btn ghost" href="${back.href}">${ico("back")} ${esc(back.label)}</a><h1 style="margin-left:4px${opts.embedded ? ";font-size:20px" : ""}">${esc(SG.docTitle(d))} <span id="hNum">${esc(d.number)}</span></h1><span class="sub" id="dState">${isSaved(d) ? "Saved" : "Starts saving once you add a client or line item"}</span>
    <button class="btn" id="dPdf">${ico("dl")} PDF</button><button class="icon-btn" id="dMore" aria-label="More actions">${ico("more")}</button></div>
   <div class="card" id="flow"></div>
   <div class="seg ed-tabs"><button data-v="edit" class="${edView === "edit" ? "on" : ""}">Edit</button><button data-v="preview" class="${edView === "preview" ? "on" : ""}">Preview</button></div>
   <div class="editor" data-view="${edView}"><div class="ed">
    <section class="card card-b"><div class="row" style="margin-bottom:12px"><h2 style="margin-right:auto">Client</h2>${jobs.length && !opts.embedded ? `<label class="f" style="flex-direction:row;align-items:center;gap:8px;font-weight:500">Job <select class="in" id="jobPick" style="width:auto;min-height:34px;font-size:13px;max-width:240px"><option value="">Not linked</option>${jobs.map(j => `<option value="${esc(j.id)}" ${j.id === d.jobId ? "selected" : ""}>${esc(fmtD(j.date) + " · " + (j.client?.name || j.title))}</option>`).join("")}</select></label>` : ""}</div>
     <div class="grid2">${f("client.name", "Client or organization", { full: 1, list: "clientList", ph: "Start typing — past clients fill in automatically" })}${f("client.company", "Department or attention", { full: 1 })}${f("client.address", "Address", { ta: 1, full: 1, ph: "1300 Q St\nLincoln, NE 68508" })}${f("client.email", "Email <small>(not printed)</small>", { type: "email" })}${f("client.phone", "Phone <small>(not printed)</small>", { type: "tel" })}</div>${clientDatalist()}</section>
    <section class="card card-b"><h2 style="margin-bottom:12px">What you’re billing</h2>
     <div class="items" id="items"></div>
     <div class="row" style="margin-top:10px"><select class="in" id="svcPick" style="flex:1 1 240px;width:auto" aria-label="Add a service">${S().services.map((s, i) => `<option value="${i}">${esc(s.name)} — ${money(+s.rate || 0)}/${esc(s.unit)}</option>`).join("") || `<option value="">Add services in Settings</option>`}</select><button class="btn" id="addSvc">${ico("plus")} Add service</button><button class="btn ghost" id="addBlank">Blank line</button></div>
     <p class="mini">A negative rate (like −100.00 for a promo) subtracts from the total.</p>
     <div style="margin-top:14px" class="totals" id="totals"></div>
     <details class="more"><summary>Discount, tax${est ? " & deposit" : ""}</summary><div class="grid3">
      <label class="f">Discount<input type="number" step="any" min="0" data-f="discount" value="${esc(d.discount)}"></label><label class="f">Discount type<select data-f="discountType"><option value="pct" ${d.discountType !== "amt" ? "selected" : ""}>Percent %</option><option value="amt" ${d.discountType === "amt" ? "selected" : ""}>Dollars $</option></select></label>
      <label class="f">Sales tax %<input type="number" step="any" min="0" data-f="taxRate" value="${esc(d.taxRate)}"></label>${est ? `<label class="f">Deposit required %<input type="number" step="any" min="0" data-f="depositPct" value="${esc(d.depositPct)}"></label>` : ""}</div></details></section>
    ${!est ? `<section class="card card-b" id="paySec"></section>` : ""}
    <section class="card card-b"><h2 style="margin-bottom:12px">Dates & reference</h2><div class="grid2">
     ${f("number", "Number")}${f("project.ref", "PO / reference <small>(printed if filled)</small>")}${f("issueDate", "Date", { type: "date" })}${f("dueDate", est ? "Valid until" : "Due date", { type: "date" })}</div>
     <div class="quick" id="quickDue">${est ? [15, 30, 60].map(n => `<button class="chip" data-due="${n}">${n} days</button>`).join("") : `<button class="chip" data-due="0">On receipt</button><button class="chip" data-due="15">Net 15</button><button class="chip" data-due="30">Net 30</button>`}</div>
     <p class="mini">${est ? "Prints as “Valid until.”" : "The due date prints only when it’s after the invoice date."}</p>
     ${!est ? `<label class="f" style="margin-top:12px">Payment link for this invoice <small>(prints where the closing text says {link}, and becomes the “Pay online” button)</small><input data-f="payLink" value="${esc(d.payLink || "")}" placeholder="https://… from Square, Stripe, PayPal or your bank"></label><p class="mini" id="payWarn" ${(d.payLink || !/\{link\}/.test(d.terms || "")) ? "hidden" : ""} style="color:var(--warn)">The closing text mentions {link}, but this invoice doesn’t have a payment link yet.</p>` : ""}
     ${!est ? `<label class="chk" style="margin-top:10px"><input type="checkbox" id="kindAdv" ${d.kind === "advance" ? "checked" : ""}><span>Advance invoice <small class="sub">— billed before the work; prints “ADVANCE INVOICE”</small></span></label>` : ""}</section>
    <section class="card card-b"><details><summary style="cursor:pointer;font-weight:700;font-size:16px">Wording on the document</summary><div class="grid2" style="margin-top:12px">
     ${f("notes", "Job description", { ta: 1, rows: 4, full: 1, ph: "What the job covers — who’s flying, what’s being captured, and the goal" })}
     ${f("reqs", "Qualifications & insurance <small>(one per line)</small>", { ta: 1, rows: 3, full: 1 })}
     ${est ? f("payTerms", "Payment terms", { ta: 1, rows: 2, full: 1 }) : ""}
     ${f("terms", "Closing text", { ta: 1, rows: 5, full: 1 })}</div><p class="mini"><code>{email}</code> prints your billing email underlined; <code>{link}</code> prints your payment link.</p></details></section>
    <section class="card card-b"><details><summary style="cursor:pointer;font-weight:700;font-size:16px">Private notes <small class="sub">— never printed</small></summary><div class="grid2" style="margin-top:12px">
     ${f("project.title", "Project title", { full: 1, ph: "e.g. Lincoln Landfill 360° tour" })}${f("project.site", "Site address")}${f("project.date", "Flight date", { type: "date" })}${f("internal", "Internal note", { ta: 1, full: 1 })}</div></details></section>
   </div>
   <div class="preview"><div class="pvhead"><span>Live preview — matches the PDF</span><span id="pvPages"></span></div><div id="sheet"></div></div></div>`;
  renderFlow(); renderItems(); renderTotals(); renderPays(); renderSheet();
  bind(el);
}

function renderFlow() {
  const d = cur, s = statusOf(d), box = $("#flow"); if (!box) return;
  const steps = d.type === "estimate" ? [["draft", "Draft"], ["sent", "Sent"], ["accepted", s === "declined" ? "Declined" : "Accepted"], ["invoiced", "Final invoiced"]] : [["draft", "Draft"], ["sent", "Sent"], ["paid", "Paid"]];
  const pos = d.type === "estimate" ? { draft: 0, sent: 1, accepted: 2, declined: 2, invoiced: 3 }[s] ?? 0 : { draft: 0, sent: 1, overdue: 1, partial: 1, paid: 2, void: 0 }[s] ?? 0;
  const done = d.type === "estimate" ? s === "invoiced" : s === "paid";
  const n = nextStep(d);
  box.innerHTML = `<div class="flow"><div class="steps">${steps.map(([k, t], i) => `${i ? '<span class="sep"></span>' : ""}<span class="st ${i < pos || (done && i === pos) ? "done" : ""} ${i === pos && !done ? "cur" : ""} ${s === "declined" && i === 2 ? "bad" : ""}"><i>${i < pos || (done && i === pos) ? "✓" : s === "declined" && i === 2 ? "✕" : i + 1}</i>${t}</span>`).join("")}</div>
   ${(n.sec || []).map(([t, a]) => `<button class="btn" data-act="${a}">${esc(t)}</button>`).join("")}${n.pri ? `<button class="btn pri lg" data-act="${n.pri[1]}">${esc(n.pri[0])}</button>` : ""}
   ${(n.links || []).map(k => `<a class="btn" href="${docRoute(k)}">Open ${esc(k.number)}</a>`).join("")}
   <div class="next-msg">${esc(n.msg)}${d.shareToken ? ` · <a href="${esc(docLink(d.shareToken))}" target="_blank" rel="noopener">Client link is on</a>` : ""}</div></div>`;
  const st = $("#dState"); const hp = $("#hNum"); if (hp) hp.textContent = d.number;
}
function renderItems() {
  const box = $("#items"); if (!box) return;
  box.innerHTML = cur.items.map((it, i) => `<div class="item" data-i="${i}"><div class="desc"><input class="in" data-k="desc" value="${esc(it.desc)}" placeholder="Description" aria-label="Description"><textarea class="in" data-k="detail" rows="1" placeholder="Detail line (optional, printed small)" aria-label="Detail">${esc(it.detail)}</textarea></div>
   <label class="num">Qty<input class="in n" data-k="qty" type="number" step="any" inputmode="decimal" value="${esc(it.qty)}"></label><label class="num">Unit<input class="in" data-k="unit" value="${esc(it.unit)}"></label>
   <label class="num">Rate $<input class="in n" data-k="rate" type="number" step="0.01" inputmode="decimal" value="${esc(it.rate)}"></label><div class="amt">${money(r2((+it.qty || 0) * (+it.rate || 0)))}</div>
   <div class="acts"><button data-a="up" aria-label="Move up">▲</button><button data-a="down" aria-label="Move down">▼</button><button data-a="del" aria-label="Remove line">✕</button></div></div>`).join("");
}
function renderTotals() {
  const box = $("#totals"); if (!box) return; const d = cur, c = calc(d), est = d.type === "estimate";
  box.innerHTML = `${c.disc || c.tax ? `<div><span>Subtotal</span><span>${money(c.sub)}</span></div>` : ""}${c.disc ? `<div><span>Discount${d.discountType === "pct" ? ` (${+d.discount}%)` : ""}</span><span>−${money(c.disc)}</span></div>` : ""}${c.tax ? `<div><span>Sales tax (${+d.taxRate}%)</span><span>${money(c.tax)}</span></div>` : ""}
   <div class="big"><span>Total</span><span>${money(c.total)}</span></div>
   ${est && c.deposit ? `<div><span>Deposit due (${+d.depositPct}%)</span><span>${money(c.deposit)}</span></div>` : ""}
   ${!est ? `${(d.advances || []).map(a => `<div><span>Less advance ${esc(a.number)}</span><span>−${money(+a.amount || 0)}</span></div>`).join("")}${c.paid ? `<div><span>Paid</span><span>−${money(c.paid)}</span></div>` : ""}<div class="due"><span>Balance due</span><span>${money(c.balance)}</span></div>` : ""}`;
}
function renderPays() {
  const box = $("#paySec"); if (!box) return; const d = cur;
  box.innerHTML = `<div class="row" style="margin-bottom:10px"><h2 style="margin-right:auto">Payments</h2>${statusOf(d) !== "void" ? `<button class="btn sm" data-act="pay">${ico("plus")} Record payment</button>` : ""}</div>
   <div style="display:flex;flex-direction:column;gap:6px">${(d.advances || []).map((a, i) => { const src = state.docs.find(x => x.id === a.id); return `<div class="pay"><span>Less advance <b style="margin:0">${esc(a.number)}</b></span>${src ? `<span class="pill ${statusOf(src)}">${LBL[statusOf(src)]}</span>` : ""}<span class="spacer"></span>${a.custom && src ? `<button data-advreset="${i}" style="color:var(--accent)">Match ${esc(src.number)}</button>` : ""}<label style="display:flex;align-items:center;gap:4px;font-weight:700">−$<input class="in" type="number" step="0.01" min="0" data-adva="${i}" value="${r2(+a.amount || 0)}" style="width:110px;min-height:34px;text-align:right" aria-label="Credit amount"></label><button data-advdel="${i}">Remove</button></div>`; }).join("")}
   ${(() => { const opts = advCandidates(d); return opts.length ? `<div class="row" style="margin-top:4px"><select class="in" id="advPick" style="width:auto;flex:1;min-height:36px">${opts.map(x => `<option value="${esc(x.id)}">${esc(x.number)} — ${money(calc(x).total)}</option>`).join("")}</select><button class="btn sm" data-act="advadd">${ico("plus")} Add advance credit</button></div>` : ""; })()}
   ${(d.payments || []).map((p, i) => `<div class="pay"><span>${fmtD(p.date)} · ${esc(p.method || "Payment")}${p.note ? ` <small class="sub">${esc(p.note)}</small>` : ""}</span><b>${money(+p.amount || 0)}</b><button data-paydel="${i}">Remove</button></div>`).join("")}
   ${!(d.payments || []).length && !(d.advances || []).length ? `<p class="mini" style="margin:0">No payments yet. When your client pays, record it here — the invoice marks itself paid when the balance hits zero.</p>` : ""}</div>`;
}
function renderSheet() {
  const sh = $("#sheet"); if (!sh || !cur) return; const p = SG.layout(cur);
  sh.innerHTML = p.map(SG.toSVG).join(""); const pp = $("#pvPages"); if (pp) pp.textContent = `US Letter · ${p.length} page${p.length > 1 ? "s" : ""}`;
}

function bind(el) {
  el.oninput = e => {
    const t = e.target;
    if (t.dataset.f) { let v = t.value; if (NUMF.includes(t.dataset.f)) v = v === "" ? "" : +v; const ks = t.dataset.f.split("."); let o = cur; ks.slice(0, -1).forEach(k => o = o[k] = o[k] || {}); o[ks.at(-1)] = v; if (t.dataset.f === "number") cur._numLocked = true; if (t.dataset.f === "payLink" || t.dataset.f === "terms") { const w = $("#payWarn"); if (w) w.hidden = !!cur.payLink || !/\{link\}/.test(cur.terms || ""); } changed(["issueDate", "dueDate", "number"].includes(t.dataset.f)); return; }
    const row = t.closest(".item"); if (row && t.dataset.k) { const it = cur.items[+row.dataset.i], k = t.dataset.k; it[k] = (k === "qty" || k === "rate") ? (t.value === "" ? "" : +t.value) : t.value; row.querySelector(".amt").textContent = money(r2((+it.qty || 0) * (+it.rate || 0))); changed(); }
  };
  el.onchange = e => {
    const t = e.target;
    if (t.dataset.f === "client.name") { const prev = findClient(t.value); if (prev) { let n = 0; ["company", "email", "phone", "address"].forEach(k => { if (!cur.client[k] && prev[k]) { cur.client[k] = prev[k]; const x = el.querySelector(`[data-f="client.${k}"]`); if (x) x.value = prev[k]; n++; } }); if (n) { toast("Filled in saved client details"); changed(); } } }
    if (t.id === "jobPick") { const j = state.jobs.find(x => x.id === t.value); cur.jobId = t.value; if (j && statusOf(cur) === "draft") cur.number = numberFor(cur); if (j) { if (!cur.client.name) { cur.client = { ...blankClient(), ...clone(j.client) }; } if (!cur.project.title) cur.project.title = j.title; if (!cur.project.site) cur.project.site = (j.site || "").replace(/\n/g, ", "); if (!cur.project.date) cur.project.date = j.date; renderDoc(curEl, cur.id, curOpts); } changed(); }
    if (t.dataset.adva != null) { const a = cur.advances[+t.dataset.adva]; a.amount = r2(Math.max(0, +t.value || 0)); a.custom = true; afterPayChange(); return; }
    if (t.id === "kindAdv") { cur.kind = t.checked ? "advance" : ""; { const nn = swapPrefix(cur.number, t.checked ? "AINV" : "INV"); if (nn !== cur.number) { cur.number = nn; const nf = el.querySelector('[data-f="number"]'); if (nf) nf.value = nn; } } if (t.checked && cur.terms === S().invTerms) cur.terms = S().advTerms; if (!t.checked && cur.terms === S().advTerms) cur.terms = S().invTerms; const tt = el.querySelector('[data-f="terms"]'); if (tt) tt.value = cur.terms; changed(true); }
  };
  el.onclick = async e => {
    const v = e.target.closest("[data-v]"); if (v) { edView = v.dataset.v; $(".editor").dataset.view = edView; $$(".ed-tabs button").forEach(b => b.classList.toggle("on", b === v)); return; }
    const a = e.target.closest("[data-a]"); if (a) { const i = +a.closest(".item").dataset.i, it = cur.items;
      if (a.dataset.a === "del") { it.splice(i, 1); if (!it.length) it.push({ id: uid(), desc: "", detail: "", qty: 1, unit: "EA", rate: 0 }); }
      if (a.dataset.a === "up" && i > 0) [it[i - 1], it[i]] = [it[i], it[i - 1]];
      if (a.dataset.a === "down" && i < it.length - 1) [it[i + 1], it[i]] = [it[i], it[i + 1]];
      renderItems(); changed(); return; }
    if (e.target.closest("#addSvc")) { const s = S().services[+$("#svcPick").value]; if (s) addLine({ desc: s.name, detail: s.detail || "", unit: s.unit || "EA", rate: +s.rate || 0 }); return; }
    if (e.target.closest("#addBlank")) return addLine({ desc: "", detail: "", unit: "EA", rate: 0 });
    const dq = e.target.closest("[data-due]"); if (dq) { cur.dueDate = addDays(cur.issueDate, +dq.dataset.due); el.querySelector('[data-f="dueDate"]').value = cur.dueDate; changed(true); return; }
    const pd = e.target.closest("[data-paydel]"); if (pd) { if (!await confirmBox("Remove this payment?", "", "Remove", true)) return; cur.payments.splice(+pd.dataset.paydel, 1); afterPayChange(); return; }
    const ad = e.target.closest("[data-advdel]"); if (ad) { cur.advances.splice(+ad.dataset.advdel, 1); afterPayChange(); return; }
    const ar = e.target.closest("[data-advreset]"); if (ar) { const a = cur.advances[+ar.dataset.advreset], src = state.docs.find(x => x.id === a.id); delete a.custom; if (src) a.amount = calc(src).total; afterPayChange(); return; }
    if (e.target.closest("#dPdf")) return downloadPdf();
    const mb = e.target.closest("#dMore"); if (mb) return menu(mb, moreItems());
    const act = e.target.closest("[data-act]")?.dataset.act; if (act) doAct(act);
  };
}
function addLine(l) { const blank = cur.items.length === 1 && !cur.items[0].desc && !+cur.items[0].rate; if (blank) cur.items = []; cur.items.push({ id: uid(), qty: 1, ...l }); renderItems(); changed(); $$("#items .item").at(-1)?.querySelector(l.desc ? "[data-k=qty]" : "[data-k=desc]").focus(); }
function afterPayChange() { const c = calc(cur); if (cur.type === "invoice" && cur.status !== "void" && cur.status !== "draft") cur.status = c.balance <= 0.004 && (c.paid || c.adv) ? "paid" : "sent"; renderPays(); changed(true); }

function moreItems() {
  const d = cur, s = statusOf(d), est = d.type === "estimate";
  const st = (est ? ["draft", "sent", "accepted", "declined", "invoiced"] : ["draft", "sent", "void"]).filter(x => x !== d.status).map(x => ({ label: "Mark as " + LBL[x].toLowerCase(), fn: () => setStatus(x) }));
  return [{ label: "Send to client…", fn: () => doAct("send") }, { label: "Copy text summary", fn: () => copy(summaryText(), "Summary copied — paste it into a text or email") }, { label: "Duplicate", fn: duplicate },
    ...(est ? [{ label: "Bill an advance…", fn: () => doAct("advance") }, { label: "Create final invoice", fn: () => doAct("convert") }] : []), "hr", ...st,
    ...(d.shareToken ? ["hr", { label: "Turn off client link", fn: async () => { await unpublishDoc(cur); changed(true); toast("Client link turned off"); } }] : []),
    "hr", { label: "Delete…", danger: true, fn: del }];
}
async function setStatus(s) { if (s === "void" && cur.status !== "void") { const was = cur.status; cur.status = "void"; await rollBack(cur).catch(() => {}); cur.status = was; }
  cur.status = s; if (s === "sent" && !cur.sentAt) cur.sentAt = Date.now(); try { await saveNow(); } catch (e) { } renderFlow(); renderSheet(); }
async function doAct(a) {
  if (a === "send") return sendModal();
  if (a === "accept") { await setStatus("accepted"); toast("Marked accepted — create the invoice when the job is done"); }
  if (a === "decline") await setStatus("declined");
  if (a === "reopen") await setStatus(cur.type === "estimate" ? "sent" : "sent");
  if (a === "pay") return payModal();
  if (a === "convert") return convert();
  if (a === "advance") return advanceModal();
  if (a === "advadd") { const src = state.docs.find(x => x.id === $("#advPick")?.value); if (src) { cur.advances = cur.advances || []; cur.advances.push({ id: src.id, number: src.number, amount: calc(src).total }); afterPayChange(); toast(`Credited ${src.number}`); } }
}

/* send */
async function sendModal() {
  if (!hasContent(cur)) return toast("Add a client and line items first");
  const d = cur, c = calc(d), est = d.type === "estimate", title = SG.docTitle(d), s = statusOf(d);
  const email = () => {
    const link = d.shareToken ? docLink(d.shareToken) : "";
    const what = d.project?.title ? ` for ${d.project.title}` : "";
    const lines = est ? [`Here is your estimate ${d.number}${what} from ${S().biz.name}.`, `Total: ${money(c.total)}${c.deposit ? ` (deposit due: ${money(c.deposit)})` : ""}`]
      : s === "paid" ? [`Thank you — your payment for invoice ${d.number}${what} has been received. Your invoice shows it paid in full.`]
      : [`Here is ${d.kind === "advance" ? "your advance invoice" : "your invoice"} ${d.number}${what} from ${S().biz.name}.`, `Amount due: ${money(c.balance)}${d.dueDate && d.dueDate > d.issueDate ? ` by ${fmtD(d.dueDate)}` : ""}`, SG.payLinkOf(d) ? `Pay online: ${SG.payLinkOf(d)}` : ""];
    return `Hi ${firstName(d.client.name)},\n\n${lines.filter(Boolean).join("\n")}\n\n${link ? `View or download it here: ${link}\n\n` : ""}If you have any questions, just reply to this email or call ${S().biz.phone}.\n\nThanks,\n${signature()}`;
  };
  const subj = () => `${S().biz.name} ${title} ${d.number}${d.project?.title ? " — " + d.project.title : ""}`;
  const draw = ov => {
    const b = $(".modal-b", ov), link = d.shareToken ? docLink(d.shareToken) : "";
    b.innerHTML = `<p style="margin:0 0 12px">Send <b>${esc(title)} ${esc(d.number)}</b> to <b>${esc(d.client.name || "your client")}</b>${d.client.email ? ` (${esc(d.client.email)})` : ""}.</p>
     <div class="card card-b" style="box-shadow:none;margin-bottom:12px"><h3 style="margin-bottom:6px">1. Customer link</h3><p class="mini" style="margin:0 0 10px">A private page where your client can view it${est ? "" : ", pay online"} and download the PDF. It stays in sync as you edit.</p>
      ${link ? `<div class="sharebox"><input readonly value="${esc(link)}" onclick="this.select()" aria-label="Customer link"><button class="btn sm" id="sCopy">Copy</button><a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener">Open</a></div>` : `<button class="btn pri" id="sMake">${ico("link")} Create customer link</button>`}</div>
     <div class="card card-b" style="box-shadow:none"><h3 style="margin-bottom:10px">2. Send it</h3><div class="row">
      ${d.client.email ? `<a class="btn" id="sMail" href="${mailto(d.client.email, subj(), email())}">${ico("mail")} Email ${esc(firstName(d.client.name))}</a>` : `<span class="mini">Add the client’s email to send from here.</span>`}
      ${d.client.phone ? `<a class="btn" href="${smsto(d.client.phone, `${title} ${d.number} from ${S().biz.name}: ${link || money(c.total)}`)}">${ico("msg")} Text</a>` : ""}
      <button class="btn" id="sPdf">${ico("dl")} PDF to attach</button><button class="btn ghost" id="sTxt">Copy message</button></div>
      ${!link ? `<p class="mini">Tip: create the customer link first so the email includes it.</p>` : ""}</div>`;
    $("#sMake", ov)?.addEventListener("click", async e => { e.target.disabled = true; try { await saveNow(); await publishDoc(cur); await saveNow(); draw(ov); renderFlow(); toast("Customer link created"); } catch (er) { e.target.disabled = false; toast("Couldn’t create the link — check your connection"); } });
    $("#sCopy", ov)?.addEventListener("click", () => copy(link));
    $("#sPdf", ov).onclick = downloadPdf; $("#sTxt", ov).onclick = () => copy(email(), "Message copied");
  };
  const unsent = s === "draft";
  modal({ title: unsent ? "Send to client" : s === "paid" ? "Send receipt" : "Send again", wide: false, body: "", foot: `<button class="btn" data-close>Close</button>${unsent ? `<button class="btn pri" id="sDone">${ico("check")} Mark as sent</button>` : ""}`,
    onMount: (ov, close) => { draw(ov); $("#sDone", ov)?.addEventListener("click", async () => { close(); await setStatus("sent"); toast(`${title} marked sent`); }); } });
}

/* payment */
function payModal() {
  const c = calc(cur);
  modal({ title: "Record a payment", body: `<div class="grid2"><label class="f">Amount $<input type="number" step="0.01" min="0" id="pAmt" value="${c.balance > 0 ? c.balance.toFixed(2) : ""}"></label><label class="f">Date received<input type="date" id="pDate" value="${today()}"></label>
    <label class="f">Method<select id="pMeth">${METHODS.map(m => `<option>${m}</option>`).join("")}</select></label><label class="f">Note <small>(check #, reference)</small><input id="pNote"></label></div>
    <p class="mini">Balance due now: <b>${money(c.balance)}</b></p>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn ok" id="pSave">${ico("check")} Record payment</button>`,
    onMount: (ov, close) => { $("#pSave", ov).onclick = () => { const amt = r2(+$("#pAmt", ov).value || 0); if (!(amt > 0)) return toast("Enter the amount received");
      cur.payments = cur.payments || []; cur.payments.push({ id: uid(), date: $("#pDate", ov).value || today(), amount: amt, method: $("#pMeth", ov).value, note: $("#pNote", ov).value.trim() });
      if (cur.status === "draft") cur.status = "sent"; close(); afterPayChange(); const b = calc(cur).balance; toast(b <= 0 ? "Paid in full 🎉" : `Recorded — ${money(b)} still due`); }; } });
}

/* estimate → invoice */
const advancesFor = estId => state.docs.filter(x => x.type === "invoice" && x.kind === "advance" && x.estId === estId && x.status !== "void").sort((a, b) => (a.issueDate || "").localeCompare(b.issueDate || ""));
let making = false; // stops a double-click from creating two documents
async function convert() {
  if (making) return;
  if (!hasContent(cur)) return toast("Add line items first");
  const already = finalsOf(cur).find(x => x.status === "draft"); if (already) { location.hash = docRoute(already); return toast(`${already.number} is already drafted`); }
  making = true; setTimeout(() => making = false, 1500);
  const est = cur, t = today(), advs = advancesFor(est.id);
  const inv = { ...clone(est), id: uid(), type: "invoice", status: "draft", issueDate: t, dueDate: addDays(t, S().invDays), paid: 0, payments: [], depositPct: 0, terms: S().invTerms, reqs: "", payTerms: "", notes: "",
    fromEstimate: est.number, estId: est.id, kind: "", advances: advs.map(a => ({ id: a.id, number: a.number, amount: calc(a).total })), createdAt: Date.now(), internal: [est.internal, `From estimate ${est.number}.`].filter(Boolean).join("\n") };
  delete inv._numLocked; delete inv.shareToken; delete inv.sentAt; inv.payLink = ""; inv.number = numberFor(inv, [], est);
  if (est.status === "draft" || est.status === "sent") est.status = "accepted";
  try { await saveNow(); await fb.put("docs/" + inv.id, inv); upsert("docs", inv); toast(`Created ${inv.number}` + (advs.length ? ` — credits ${advs.map(a => a.number).join(", ")}` : "")); location.hash = docRoute(inv); }
  catch (e) { toast("Couldn’t create the invoice — check your connection"); }
}
function advanceModal() {
  const c = calc(cur); if (!(c.total > 0)) return toast("Add line items to the estimate first");
  const prev = advancesFor(cur.id), prevAmt = r2(prev.reduce((s, a) => s + calc(a).total, 0)), total = c.total;
  modal({ title: "Bill an advance", body: `<p style="margin:0 0 12px">Estimate ${esc(cur.number)} total: <b>${money(total)}</b>.${prev.length ? ` Already billed in advance: ${money(prevAmt)} (${prev.map(a => esc(a.number)).join(", ")}).` : ""}</p>
    <div class="grid2"><label class="f">Percent of estimate<input type="number" step="any" min="0" id="aPct"></label><label class="f">Amount $<input type="number" step="0.01" min="0" id="aAmt"></label></div>
    <div class="quick"><button class="chip" data-p="25">25%</button><button class="chip" data-p="50">50%</button><button class="chip" data-p="100">${prev.length ? "The rest" : "Full amount"}</button></div>
    <p class="mini">Creates a new advance invoice. The final invoice subtracts it automatically.</p>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn pri" id="aGo">Create advance invoice</button>`,
    onMount: (ov, close) => {
      const setPct = p => { p = Math.max(0, +p || 0); $("#aPct", ov).value = r2(p); $("#aAmt", ov).value = r2(total * p / 100).toFixed(2); };
      setPct(prev.length ? (total - prevAmt) / total * 100 : (+S().advPct || 50));
      $("#aPct", ov).oninput = e => { $("#aAmt", ov).value = r2(total * Math.max(0, +e.target.value || 0) / 100).toFixed(2); };
      $("#aAmt", ov).oninput = e => { $("#aPct", ov).value = total ? r2((+e.target.value || 0) / total * 100) : 0; };
      $$("[data-p]", ov).forEach(b => b.onclick = () => setPct(b.dataset.p === "100" && prev.length ? (total - prevAmt) / total * 100 : b.dataset.p));
      $("#aGo", ov).onclick = async e => {
        if (making) return;
        const amt = r2(+$("#aAmt", ov).value || 0), pct = +$("#aPct", ov).value || 0; if (!(amt > 0)) return toast("Enter an amount");
        const est = cur, full = Math.abs(amt - total) < .005, inv = newDoc("invoice");
        Object.assign(inv, { kind: "advance", estId: est.id, fromEstimate: est.number, jobId: est.jobId || "", client: clone(est.client), project: clone(est.project), taxRate: 0, discount: 0, terms: S().advTerms, internal: `Advance on estimate ${est.number}.`, payLink: "",
          items: [{ id: uid(), desc: full ? "Advance payment (full amount)" : `Advance payment (${Number.isInteger(pct) ? pct : pct.toFixed(1)}%)`, detail: `For Estimate ${est.number}, total ${money(total)}. Credited on your final invoice.`, qty: 1, unit: "EA", rate: amt }] });
        making = true; e.currentTarget.disabled = true; setTimeout(() => making = false, 1500);
        inv.number = numberFor(inv, [], est);
        if (est.status === "draft" || est.status === "sent") est.status = "accepted";
        close(); try { await saveNow(); await fb.put("docs/" + inv.id, inv); upsert("docs", inv); toast(`Created advance invoice ${inv.number} for ${money(amt)}`); location.hash = docRoute(inv); } catch (e) { toast("Couldn’t create it — check your connection"); }
      };
    } });
}
async function duplicate() {
  await saveNow().catch(() => {}); const t = today(), d = { ...clone(cur), id: uid(), status: "draft", issueDate: t, dueDate: addDays(t, cur.type === "estimate" ? S().estDays : S().invDays), paid: 0, payments: cur.type === "invoice" ? [] : undefined, advances: cur.type === "invoice" ? [] : undefined, createdAt: Date.now() };
  delete d._numLocked; delete d.fromEstimate; delete d.estId; delete d.shareToken; delete d.sentAt; d.payLink = ""; d.number = numberFor(d, Object.values(pending)); pending[d.id] = d; cur = null; location.hash = docRoute(d); toast("Duplicated as " + d.number);
}
/* advance invoices on the same estimate or job that this invoice doesn't credit yet */
function advCandidates(d) {
  if (d.type !== "invoice" || d.kind === "advance") return [];
  const have = new Set((d.advances || []).map(a => a.id));
  return state.docs.filter(x => x.id !== d.id && x.type === "invoice" && x.kind === "advance" && x.status !== "void" && !have.has(x.id) && ((d.estId && x.estId === d.estId) || (d.jobId && x.jobId === d.jobId)));
}
/* undo what a document did to others when it's deleted or voided */
async function rollBack(d) {
  const ch = [];
  if (d.type === "invoice" && d.kind !== "advance" && d.estId) {
    const est = state.docs.find(x => x.id === d.estId);
    const others = state.docs.some(x => x.id !== d.id && x.estId === d.estId && x.type === "invoice" && x.kind !== "advance" && x.status !== "void");
    if (est && est.status === "invoiced" && !others) { est.status = "accepted"; ch.push(est); }
  }
  if (d.type === "invoice" && d.kind === "advance")
    for (const x of state.docs) if ((x.advances || []).some(a => a.id === d.id)) { x.advances = x.advances.filter(a => a.id !== d.id); ch.push(x); }
  for (const x of ch) { x.updatedAt = Date.now(); await fb.put("docs/" + x.id, x); if (x.shareToken) publishDoc(x).catch(() => {}); }
  return ch;
}
async function del() {
  if (!await confirmBox(`Delete ${cur.number}?`, "This removes it from your documents. If it was shared, the client link stops working. This can’t be undone.", "Delete", true)) return;
  saveSoon.cancel(); const d = cur;
  try { if (d.shareToken) await unpublishDoc(d); if (isSaved(d)) await fb.remove("docs/" + d.id); delete pending[d.id]; state.docs = state.docs.filter(x => x.id !== d.id);
    const ch = await rollBack(d); if (ch.some(x => x.type === "estimate")) setTimeout(() => toast(`${ch.find(x => x.type === "estimate").number} is back to Accepted`), 1600); cur = null; window._leave = null; location.hash = curOpts.home || "#/billing"; toast(d.number + " deleted"); }
  catch (e) { toast("Couldn’t delete — check your connection"); }
}
async function downloadPdf() {
  try { if (hasContent(cur)) await saveNow(); const blob = await SG.buildPDF(cur); SG.saveBlob(SG.docFileName(cur), blob); toast("PDF downloaded"); } catch (e) { console.error(e); toast("Couldn’t create the PDF"); }
}
function summaryText() {
  const d = cur, c = calc(d), est = d.type === "estimate";
  return [`${S().biz.name} — ${SG.docTitle(d)} ${d.number}`, `Date: ${mdy(d.issueDate)}`, d.client.name ? `For: ${[d.client.name, d.client.company].filter(Boolean).join(", ")}` : "", "",
    ...d.items.filter(i => i.desc || +i.rate).map(i => `• ${i.desc} — ${SG.qtyFmt(i.qty)} ${i.unit} × ${SG.num2(+i.rate || 0)} = ${money(r2((+i.qty || 0) * (+i.rate || 0)))}`), "",
    c.disc ? `Discount: -${money(c.disc)}` : "", c.tax ? `Tax: ${money(c.tax)}` : "", `Total: ${money(c.total)}`, est && c.deposit ? `Deposit due: ${money(c.deposit)}` : "",
    ...(!est ? (d.advances || []).map(a => `Less advance ${a.number}: -${money(+a.amount || 0)}`) : []), !est && c.paid ? `Paid: ${money(c.paid)}` : "", !est ? `Balance due: ${money(c.balance)}` : "", "", SG.plainTerms(d.terms)]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n").trim();
}
