// SkyGuard admin — boot, sign-in, navigation, overview and settings.
import { fb, SG, state, S, $, $$, repRoute, docRoute, syncOrders, syncLocks, esc, money, r2, today, fmtD, clone, calc, statusOf, LBL, ico, toast, modal, confirmBox, getP, setP, fmtTime, debounce, uid, clientIndex, copy } from "./core.js";
import { renderJobs, renderJob, newJob, jobState, autoTitle, drawJobHead } from "./jobs.js";
import { renderReports, renderReport, newReportFor } from "./reports.js";
import { renderBilling, renderDoc, startDoc, normalizeDoc } from "./billing.js";
import { firebaseConfig } from "../portal/firebase-config.js";
import { testAI, DEFAULT_MODEL } from "./ai.js";

const app = $("#app");
const LOGO = "../assets/SkyGUARD2.png";

/* ---------- sign in ---------- */
function signInView(msg = "", bad = false) {
  app.innerHTML = `<div class="signin"><div class="signin-card">
   <div class="logo"><img src="${LOGO}" alt=""><div><h1>SkyGUARD Admin</h1></div></div>
   ${fb.configured ? `<p>Sign in to manage inspections, reports and billing.</p>
   <form id="si"><label class="f">Email<input type="email" id="em" autocomplete="username" required></label>
   <label class="f">Password<input type="password" id="pw" autocomplete="current-password" required></label>
   <button class="btn pri lg" type="submit">Sign in</button>
   <button class="btn ghost" type="button" id="forgot">Forgot password?</button>
   <div class="signin-msg ${bad ? "bad" : ""}" id="simsg">${esc(msg)}</div></form>`
   : `<div class="notice bad"><b>Firebase isn’t connected yet.</b> Open <code>portal/firebase-config.js</code> and paste your Firebase web config, then reload. The setup guide (PORTAL-SETUP.md) walks through it.</div>`}
  </div></div>`;
  if (!fb.configured) return;
  $("#si").onsubmit = async e => {
    e.preventDefault(); const m = $("#simsg"); m.className = "signin-msg"; m.textContent = "Signing in…";
    try { await fb.signIn($("#em").value.trim(), $("#pw").value); }
    catch (err) { m.className = "signin-msg bad"; m.textContent = /invalid|wrong|user-not-found|credential/.test(err.code || "") ? "That email and password don’t match." : err.code === "auth/too-many-requests" ? "Too many tries — wait a minute and try again." : "Couldn’t sign in — check your connection."; }
  };
  $("#forgot").onclick = async () => {
    const em = $("#em").value.trim(); const m = $("#simsg");
    if (!em) { m.className = "signin-msg bad"; m.textContent = "Type your email first, then tap “Forgot password?”."; return; }
    try { await fb.resetPassword(em); m.className = "signin-msg"; m.textContent = "Check your email for a reset link."; } catch (e) { m.className = "signin-msg bad"; m.textContent = "Couldn’t send the reset email."; }
  };
}
function notAdminView(user) {
  app.innerHTML = `<div class="signin"><div class="signin-card"><div class="logo"><img src="${LOGO}" alt=""><h1>Almost there</h1></div>
   <p>You’re signed in as <b>${esc(user.email)}</b>, but this account isn’t set up as an admin yet.</p>
   <div class="notice">In the Firebase console, open <b>Firestore Database</b>, create a collection named <code>admins</code>, and add a document whose ID is:<br><code style="user-select:all;word-break:break-all">${esc(user.uid)}</code><br>Give it one field, e.g. <code>name</code> = <code>Kaden</code>. Then reload this page.</div>
   <div class="row" style="margin-top:14px"><button class="btn" id="copyUid">Copy ID</button><button class="btn" id="so">Sign out</button><span class="spacer"></span><button class="btn pri" onclick="location.reload()">Reload</button></div></div></div>`;
  $("#so").onclick = () => fb.signOut();
  $("#copyUid").onclick = () => navigator.clipboard.writeText(user.uid).then(() => toast("Copied"));
}

/* ---------- shell ---------- */
const NAV = [["overview", "Overview", "home"], ["jobs", "Jobs", "cal"], ["reports", "Reports", "rep"], ["billing", "Billing", "bill"], ["settings", "Settings", "gear"]];
function shell() {
  app.innerHTML = `<div class="shell"><nav class="side" aria-label="Admin">
   <div class="brand"><img src="${LOGO}" alt=""><div><b>SkyGUARD</b><small>Admin portal</small></div></div>
   ${NAV.map(([k, t, i]) => `<button class="nav-btn" data-nav="${k}">${ico(i)}<span>${t}</span><span class="count" id="cnt-${k}" hidden></span></button>`).join("")}
   <div class="grow"></div><a class="nav-btn" href="../" style="text-decoration:none">${ico("back")}<span>Public site</span></a>
   <button class="nav-btn nav-signout" id="signout">${ico("x")}<span>Sign out</span></button><div class="who">${esc(state.user.email)}</div></nav>
   <main class="main" id="view"></main></div>`;
  $(".side").onclick = e => { const b = e.target.closest("[data-nav]"); if (b) location.hash = "#/" + b.dataset.nav; };
  $("#signout").onclick = async () => { if (await confirmBox("Sign out?", "You’ll need your password to get back in.", "Sign out")) fb.signOut(); };
}
function counts() {
  const set = (k, n) => { const el = $("#cnt-" + k); if (el) { el.hidden = !n; el.textContent = n; } };
  set("jobs", state.jobs.filter(j => j.status !== "cancelled" && jobState(j).step < 5).length);
  set("reports", state.reports.filter(r => (r.stage || 0) < 5).length);
  set("billing", state.docs.filter(d => d.type === "invoice" && ["sent", "partial", "overdue"].includes(statusOf(d))).length);
}

/* ---------- routing ---------- */
let route = { parts: [] };
export const view = () => $("#view");
function onRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "schedule") parts[0] = "jobs";
  route = { parts, sec: parts[0] || "overview" };
  $$(".nav-btn[data-nav]").forEach(b => b.classList.toggle("on", b.dataset.nav === route.sec));
  window._drawer?.close(); document.querySelectorAll(".ov,.lightbox,.menu-pop").forEach(x => x.remove());
  if (window._leave) { const f = window._leave; window._leave = null; f(); }
  window.scrollTo(0, 0);
  render();
}
export function render() {
  const [sec, id, sub] = route.parts;
  const v = view(); v.onclick = v.oninput = v.onchange = null; // drop the last page's handlers
  if (sec === "jobs") return id ? renderJob(view(), id, sub || "overview", route.parts[3]) : renderJobs(view());
  if (sec === "reports") return id ? renderReport(view(), id, sub) : renderReports(view());
  if (sec === "billing") return id ? renderDoc(view(), id) : renderBilling(view());
  if (sec === "settings") return renderSettings(view());
  renderOverview(view());
}
const liveViews = () => { const [sec, id] = route.parts; return !id && sec !== "settings"; };
function refresh() { counts(); syncOrders(); syncLocks();
  // a page opened straight from a link (or a refresh) shows "Loading…" until its data arrives — draw it again once it has
  if (view()?.querySelector("[data-wait]") && !document.querySelector(".drawer,.ov")) return render();
  if (liveViews() && !document.querySelector(".drawer,.ov")) render(); else if (route.sec === "jobs") drawJobHead(); }

/* ---------- overview ---------- */
function renderOverview(el) {
  const t = today(), wk = SG.addDays(t, 7);
  const up = state.jobs.filter(j => j.status === "scheduled" && (j.date || "") >= t).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  const prog = state.reports.filter(r => (r.stage || 0) < 5).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const unpaid = state.docs.filter(d => d.type === "invoice" && ["sent", "partial", "overdue"].includes(statusOf(d))).sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""));
  const out = r2(unpaid.reduce((s, d) => s + calc(d).balance, 0)), od = unpaid.filter(d => statusOf(d) === "overdue");
  const hr = new Date().getHours(), hi = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const name = (S().ownerName || "Kaden").split(" ")[0];
  const estOpen = state.docs.filter(d => d.type === "estimate" && statusOf(d) === "sent");
  el.innerHTML = `<div class="topline"><div><h1>${hi}, ${esc(name)}</h1><div class="sub">${new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</div></div>
   <button class="btn" data-a="est">${ico("bill")} Quick estimate</button><button class="btn pri" data-a="job">${ico("plus")} New job</button></div>
  <div class="kpis">
   <div class="card kpi"><small>This week</small><b>${up.filter(j => j.date <= wk).length}</b><span>inspection${up.filter(j => j.date <= wk).length === 1 ? "" : "s"} scheduled</span></div>
   <div class="card kpi"><small>Reports in progress</small><b>${prog.length}</b><span>${state.reports.filter(r => r.stage >= 5).length} delivered</span></div>
   <div class="card kpi"><small>Outstanding</small><b>${money(out)}</b><span>${unpaid.length} unpaid invoice${unpaid.length === 1 ? "" : "s"}</span></div>
   <div class="card kpi ${od.length ? "bad" : ""}"><small>Overdue</small><b>${od.length ? money(r2(od.reduce((s, d) => s + calc(d).balance, 0))) : "None"}</b><span>${od.length ? od.length + " invoice" + (od.length > 1 ? "s" : "") : "You’re all caught up"}</span></div>
  </div>
  <div class="cols">
   <section class="card"><div class="card-h"><h2>Upcoming flights</h2><a class="btn ghost sm" href="#/jobs">All jobs</a></div><div class="list">
    ${up.slice(0, 6).map(j => `<a class="li" href="#/jobs/${esc(j.id)}" style="text-decoration:none;color:inherit"><div class="datebox"><i>${new Date(j.date + "T12:00").toLocaleDateString("en-US", { month: "short" })}</i><b>${+j.date.slice(8)}</b></div>
     <div class="t">${esc(autoTitle(j))}<small>${esc([fmtTime(j.time), j.client?.name, (j.site || "").split("\n")[0]].filter(Boolean).join(" · "))}</small></div><div class="r">${j.date === t ? '<span class="pill scheduled">Today</span>' : ""}</div></a>`).join("") || `<div class="empty"><b>Nothing scheduled</b>Create a job and give it a date.</div>`}
   </div></section>
   <section class="card"><div class="card-h"><h2>Reports in progress</h2><a class="btn ghost sm" href="#/reports">All reports</a></div><div class="list">
    ${prog.slice(0, 6).map(r => `<a class="li" href="${repRoute(r)}" style="text-decoration:none;color:inherit"><span>${ico("rep")}</span><div class="t">${esc(r.title || "Untitled report")}<small>${esc(SG.STAGES[r.stage || 0].t)}${r.expectedDate ? " · due " + fmtD(r.expectedDate) : ""}</small><div class="bar" style="margin-top:6px"><i style="width:${Math.round(((r.stage || 0) + 1) / 6 * 100)}%"></i></div></div><div class="r">${r.shared ? '<span class="pill live">Client link on</span>' : ""}</div></a>`).join("") || `<div class="empty"><b>No reports in progress</b>Start one from a scheduled inspection.</div>`}
   </div></section>
   <section class="card"><div class="card-h"><h2>Waiting on payment</h2><a class="btn ghost sm" href="#/billing">Billing</a></div><div class="list">
    ${unpaid.slice(0, 6).map(d => { const s = statusOf(d); return `<a class="li" href="${docRoute(d)}" style="text-decoration:none;color:inherit"><span class="pill ${s}">${LBL[s]}</span><div class="t">${esc(d.client?.name || "No client")}<small>${esc(d.number)}${d.dueDate ? " · due " + fmtD(d.dueDate) : ""}</small></div><div class="r">${money(calc(d).balance)}</div></a>`; }).join("") || `<div class="empty"><b>Nothing owed</b>Unpaid invoices show up here.</div>`}
   </div></section>
   ${estOpen.length ? `<section class="card"><div class="card-h"><h2>Estimates awaiting an answer</h2></div><div class="list">${estOpen.slice(0, 6).map(d => `<a class="li" href="${docRoute(d)}" style="text-decoration:none;color:inherit"><span class="pill sent">Sent</span><div class="t">${esc(d.client?.name || "No client")}<small>${esc(d.number)} · ${fmtD(d.issueDate)}</small></div><div class="r">${money(calc(d).total)}</div></a>`).join("")}</div></section>` : ""}
  </div>`;
  el.onclick = e => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "job") newJob(); if (a === "est") startDoc("estimate"); if (a === "rep") newReportFor(null);
  };
}

/* ---------- settings ---------- */
const CORS_CMD = `echo '[{"origin":["https://skyguard-services.com","https://www.skyguard-services.com","https://halolegend159.github.io"],"method":["GET","HEAD"],"responseHeader":["Content-Type","Content-Length","Content-Disposition"],"maxAgeSeconds":3600}]' > cors.json && gcloud storage buckets update gs://${firebaseConfig.storageBucket} --cors-file=cors.json`;
function renderSettings(el) {
  const d = clone(S()); let dirty = false;
  const f = (p, label, o = {}) => `<label class="f ${o.full ? "full" : ""}">${label}${o.ta ? `<textarea data-s="${p}" rows="${o.rows || 3}">${esc(getP(d, p) ?? "")}</textarea>` : `<input data-s="${p}" ${o.type ? `type="${o.type}" step="any"` : ""} value="${esc(getP(d, p) ?? "")}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ""}>`}</label>`;
  el.innerHTML = `<div class="topline"><h1>Settings</h1><span class="sub" id="setState"></span><button class="btn pri" id="setSave" disabled>Save changes</button></div>
  <div style="display:flex;flex-direction:column;gap:16px;max-width:900px">
  <section class="card"><div class="card-h"><h2>Business</h2></div><div class="card-b grid2">
   ${f("biz.name", "Business name")}${f("ownerName", "Your name <small>(signs emails)</small>")}${f("biz.phone", "Phone")}${f("biz.email", "Billing email")}${f("biz.web", "Website")}
   ${f("biz.address", "Mailing address <small>(prints on estimates & invoices)</small>", { ta: 1, rows: 2, full: 1 })}
  </div></section>
  <section class="card"><div class="card-h"><h2>Logo on estimates & invoices</h2></div><div class="card-b">
   <div class="row"><img id="logoImg" alt="Logo preview" style="max-height:64px;max-width:160px;border:1px solid var(--line);border-radius:8px;padding:4px;background:#fff"><label class="btn">Upload logo<input type="file" accept="image/*" id="logoIn" hidden></label><button class="btn" id="logoReset">Use SkyGuard shield</button><button class="btn danger" id="logoDel">No logo</button></div>
   <div class="grid2" style="margin-top:12px">${f("logoLine1", "Caption line 1")}${f("logoLine2", "Caption line 2")}</div></div></section>
  <section class="card"><div class="card-h"><h2>Billing defaults</h2></div><div class="card-b">
   <p class="mini" style="margin:0 0 12px">Numbers are shared per job: <b>EST-${new Date().getFullYear()}-${+d.numStart || 501}</b>, <b>AINV-${new Date().getFullYear()}-${+d.numStart || 501}</b> and <b>INV-${new Date().getFullYear()}-${+d.numStart || 501}</b> all belong to the same job. The year updates on its own, and numbering restarts at the start number each January.</p>
   <div class="grid3">${f("numStart", "Start number each year", { type: "number" })}${f("taxRate", "Sales tax %", { type: "number" })}${f("estDays", "Estimates valid (days)", { type: "number" })}${f("invDays", "Invoice due (days, 0 = on receipt)", { type: "number" })}${f("depositPct", "Deposit % on estimates", { type: "number" })}${f("advPct", "Default advance %", { type: "number" })}</div>
   <details class="more"><summary>Default wording</summary><div class="grid2">
    ${f("estReqs", "Qualifications & insurance (estimates, one per line)", { ta: 1, full: 1 })}${f("payTerms", "Payment terms (estimates)", { ta: 1, rows: 2, full: 1 })}
    ${f("estTerms", "Estimate closing text", { ta: 1, rows: 4, full: 1 })}${f("invTerms", "Invoice closing text", { ta: 1, rows: 4, full: 1 })}${f("advTerms", "Advance invoice closing text", { ta: 1, rows: 4, full: 1 })}
   </div><p class="mini"><code>{email}</code> prints your billing email; <code>{link}</code> prints that invoice’s own payment link.</p></details></div></section>
  <section class="card"><div class="card-h"><h2>Services & rates</h2><button class="btn sm" id="svcAdd">${ico("plus")} Add service</button></div><div class="card-b"><p class="mini" style="margin:0 0 10px">Name · detail line (optional) · unit · rate. These appear in the “Add service” list on estimates, invoices and inspections.</p><div id="svcList"></div></div></section>
  <section class="card"><div class="card-h"><h2>Report defaults</h2></div><div class="card-b grid2">
   ${f("pilot", "Remote pilot")}${f("aircraft", "Aircraft", { ph: "e.g. DJI Mavic 3 Enterprise" })}${f("reportDisclaimer", "Scope & limitations text", { ta: 1, rows: 5, full: 1 })}</div></section>
  <section class="card" id="dlCard"><div class="card-h"><h2>Client photo downloads</h2><button class="btn sm" id="dlTest">Test downloads</button></div><div class="card-b">
   <p style="margin:0 0 8px">Clients bundle photos into a ZIP right in their browser. For that to work, your photo storage has to allow your website to read the files — a one-time setting called <b>CORS</b>. Click <b>Test downloads</b> to check it.</p>
   <div id="dlRes"></div>
   <details class="more" id="dlHow"><summary>How to turn it on (about 2 minutes, one time)</summary><ol class="steps">
    <li>Open <a href="https://console.cloud.google.com/storage/browser?project=${esc(firebaseConfig.projectId)}&cloudshell=true" target="_blank" rel="noopener">Google Cloud Console</a> and sign in with the same Google account you use for Firebase. A black <b>Cloud Shell</b> panel opens at the bottom (if not, click the <b>&gt;_</b> icon at the top right). Click <b>Authorize</b> if asked.</li>
    <li>Click <b>Copy command</b> below, paste it into Cloud Shell, and press <b>Enter</b>.<div class="cmd"><code id="corsCmd">${esc(`${CORS_CMD}`)}</code><button class="btn sm" id="corsCopy">Copy command</button></div></li>
    <li>When it says <b>Updated</b> (or shows no error), come back here and click <b>Test downloads</b>.</li></ol>
    <p class="mini">Until it’s on, clients can still save photos one at a time — the download buttons fall back to that automatically.</p></details></div></section>
  <section class="card" id="aiCard"><div class="card-h"><h2>AI photo sorting</h2><button class="btn sm" id="aiTest">Test AI</button></div><div class="card-b">
   <p style="margin:0 0 8px">Auto-sort can ask Google's Gemini AI what's in each photo (vent, flashing, skylight, chimney, gutter, test square…) and which way the roof in it faces. Sides still come from your flight data. Each photo is looked at once and the answer is saved, so re-sorting costs nothing. Expect about 1–2¢ per job.</p>
   <div class="grid2">${f("aiSiteKey", "reCAPTCHA Enterprise site key", { ph: "from step 2 below" })}${f("aiModel", "AI model <small>(leave blank for the cheapest)</small>", { ph: DEFAULT_MODEL })}</div>
   <label class="f" style="max-width:420px">Key type <small>(must match what you picked in App Check)</small><select class="in" data-s="aiKeyType"><option value="">reCAPTCHA Enterprise</option><option value="v3" ${S().aiKeyType === "v3" ? "selected" : ""}>reCAPTCHA v3</option></select></label>
   <div id="aiRes"></div>
   <details class="more" ${S().aiSiteKey ? "" : "open"}><summary>How to turn it on (about 10 minutes, one time)</summary><ol class="steps">
    <li>Open <a href="https://console.firebase.google.com/project/${esc(firebaseConfig.projectId)}/ailogic" target="_blank" rel="noopener">Firebase console → AI Logic</a>, click <b>Get started</b>, choose <b>Gemini Developer API</b>, and finish the steps. You're already on the Blaze plan, so it uses pay-as-you-go pricing.</li>
    <li>Open <a href="https://console.firebase.google.com/project/${esc(firebaseConfig.projectId)}/appcheck" target="_blank" rel="noopener">Firebase console → App Check</a> → <b>Apps</b>, pick your web app, and register it with <b>reCAPTCHA Enterprise</b>. If it asks for a site key, create one in <a href="https://console.cloud.google.com/security/recaptcha?project=${esc(firebaseConfig.projectId)}" target="_blank" rel="noopener">Google Cloud → reCAPTCHA</a> (type: <b>Website</b>, domain: <b>skyguard-services.com</b>). Paste the site key above and click <b>Save</b> at the bottom of this page.</li>
    <li>Back in <b>App Check</b> → <b>APIs</b>, find <b>Firebase AI Logic</b> and click <b>Enforce</b>. This makes sure only your website can use your AI. Only turn it on for AI Logic, not Firestore or Storage.</li>
    <li>Set a spending cap: <a href="https://console.cloud.google.com/billing/budgets?project=${esc(firebaseConfig.projectId)}" target="_blank" rel="noopener">Google Cloud → Budgets &amp; alerts</a> → <b>Create budget</b>, e.g. $5 a month with email alerts.</li>
    <li>Reload this page, then click <b>Test AI</b>.</li></ol></details></div></section>
  <section class="card"><div class="card-h"><h2>Data</h2></div><div class="card-b">
   <p style="margin:0 0 12px">Bring in your estimates and invoices from the offline <b>SkyGuard Billing</b> file: open it, choose <b>Documents → Export backup</b>, then import that .json file here.</p>
   <div class="row"><button class="btn pri" id="imp">Import billing backup</button><input type="file" id="impIn" accept=".json,application/json" hidden><button class="btn" id="exp">${ico("dl")} Export everything</button></div>
   <p class="mini">Export saves inspections, billing and report details (not the photo files) to one .json file for safekeeping.</p></div></section>
  </div>`;
  const svcRender = () => { $("#svcList").innerHTML = d.services.map((s, i) => `<div class="svc" data-si="${i}"><input class="in" data-sk="name" value="${esc(s.name)}" placeholder="Service name" aria-label="Service name"><input class="in sd" data-sk="detail" value="${esc(s.detail || "")}" placeholder="Detail line" aria-label="Detail"><input class="in" data-sk="unit" value="${esc(s.unit)}" placeholder="unit" aria-label="Unit"><input class="in" data-sk="rate" type="number" step="0.01" value="${esc(s.rate)}" aria-label="Rate"><button class="icon-btn" data-sdel aria-label="Remove">${ico("x")}</button></div>`).join(""); };
  const logoRender = () => { const i = $("#logoImg"); const src = d.noLogo ? "" : d.logo === "default" ? "../portal/invoice-logo.png" : d.logo; i.hidden = !src; if (src) i.src = src; $("#logoReset").hidden = d.logo === "default" && !d.noLogo; $("#logoDel").hidden = d.noLogo; };
  svcRender(); logoRender();
  const mark = () => { dirty = true; $("#setSave").disabled = false; $("#setState").textContent = "Unsaved changes"; };
  window._leave = () => { if (dirty && confirm("Save your settings changes?")) save(); };
  const NUM = ["taxRate", "estDays", "invDays", "depositPct", "advPct", "numStart"];
  el.oninput = e => {
    const t = e.target;
    if (t.dataset.s) { setP(d, t.dataset.s, NUM.includes(t.dataset.s) ? +t.value || 0 : t.value); mark(); }
    const r = t.closest("[data-si]"); if (r && t.dataset.sk) { d.services[+r.dataset.si][t.dataset.sk] = t.dataset.sk === "rate" ? +t.value || 0 : t.value; mark(); }
  };
  $("#svcList").onclick = e => { const b = e.target.closest("[data-sdel]"); if (!b) return; d.services.splice(+b.closest("[data-si]").dataset.si, 1); svcRender(); mark(); };
  $("#svcAdd").onclick = () => { d.services.push({ name: "", detail: "", unit: "EA", rate: 0 }); svcRender(); mark(); $$("#svcList .svc").at(-1).querySelector("input").focus(); };
  $("#logoIn").onchange = e => { const fl = e.target.files[0]; if (!fl) return; const rd = new FileReader(); rd.onload = () => { const img = new Image(); img.onload = () => { const sc = Math.min(1, 360 / img.width, 360 / img.height), cv = document.createElement("canvas"); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc); cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); d.logo = cv.toDataURL("image/png"); d.noLogo = false; logoRender(); mark(); }; img.src = rd.result; }; rd.readAsDataURL(fl); e.target.value = ""; };
  $("#logoReset").onclick = () => { d.logo = "default"; d.noLogo = false; logoRender(); mark(); };
  $("#logoDel").onclick = () => { d.noLogo = true; logoRender(); mark(); };
  const save = async () => {
    d.services = d.services.filter(s => String(s.name).trim());
    $("#setState").textContent = "Saving…";
    try { await fb.put("biz/settings", d); await SG.setSettings(d); state.settings = d; dirty = false; $("#setSave").disabled = true; $("#setState").textContent = "Saved"; toast("Settings saved"); }
    catch (e) { $("#setState").textContent = "Couldn’t save — check your connection"; }
  };
  $("#setSave").onclick = save;
  $("#corsCopy").onclick = () => copy($("#corsCmd").textContent, "Command copied — paste it into Cloud Shell");
  $("#aiTest").onclick = async () => { const b = $("#aiTest"), out = $("#aiRes"); if (!d.aiSiteKey) { out.innerHTML = `<p class="bad">Add the site key first (step 2), then click Save.</p>`; return; }
    b.disabled = true; b.textContent = "Testing…"; out.innerHTML = "";
    try { const r = await testAI(d); out.innerHTML = `<p class="good">✓ The AI is working (model ${esc(r.model)}). Auto-sort will use it.</p>`; }
    catch (e) { const m = String(e?.message || e); out.innerHTML = `<p class="bad">✗ ${esc(m.slice(0, 220))}</p><p class="mini">${/app.?check|attestation|recaptcha/i.test(m) ? "App Check isn't set up yet, or the site key is wrong (steps 2–3). If you just saved the key, reload this page and test again." : /not been used|disabled|enable/i.test(m) ? "AI Logic isn't switched on yet (step 1). It can take a few minutes after enabling." : /quota|429|billing/i.test(m) ? "Google refused because of a quota or billing limit. Check your billing in Google Cloud." : "Check steps 1–3, then reload and try again."}</p>`; }
    finally { b.disabled = false; b.textContent = "Test AI"; } };
  $("#dlTest").onclick = async () => { const res = $("#dlRes"), b = $("#dlTest"); b.disabled = true; b.textContent = "Testing…"; res.innerHTML = "";
    try { const r = state.reports.find(r => r.shared) || state.reports[0]; if (!r) { res.innerHTML = `<p class="note">Upload some photos to a report first, then test.</p>`; return; }
      const ps = await new Promise((ok, no) => { let un = null, d = false; un = fb.watch(`reports/${r.id}/photos`, (l, c) => { if (d || (c && !l.length)) return; d = true; setTimeout(() => un && un()); ok(l); }, no); });
      const p = ps.find(p => p.origUrl); if (!p) { res.innerHTML = `<p class="note">That report has no photos yet — upload some, then test.</p>`; return; }
      let good = false; try { const x = await fetch(p.thumbUrl || p.origUrl, { mode: "cors", credentials: "omit", cache: "no-store" }); good = x.ok; } catch (e) { good = false; }
      res.innerHTML = good ? `<p class="note ok">✓ Downloads work — clients can bundle photos into ZIP files.</p>` : `<p class="note bad">✗ Your storage isn’t allowing ZIP downloads yet. Follow the steps below — it’s a one-time fix.</p>`;
      if (!good) $("#dlHow").open = true;
    } catch (e) { res.innerHTML = `<p class="note bad">Couldn’t run the test — check your connection.</p>`; }
    finally { b.disabled = false; b.textContent = "Test downloads"; } };
  $("#exp").onclick = () => { const blob = new Blob([JSON.stringify({ app: "skyguard-portal", v: 1, exportedAt: new Date().toISOString(), settings: S(), docs: state.docs, jobs: state.jobs, reports: state.reports }, null, 1)], { type: "application/json" }); SG.saveBlob(`SkyGuard backup ${today()}.json`, blob); };
  $("#imp").onclick = () => $("#impIn").click();
  $("#impIn").onchange = e => { const fl = e.target.files[0]; e.target.value = ""; if (!fl) return; const rd = new FileReader(); rd.onload = () => importBackup(rd.result); rd.readAsText(fl); };
}
async function importBackup(text) {
  let j; try { j = JSON.parse(text); } catch (e) { return toast("That file isn’t a SkyGuard backup"); }
  const isBilling = j?.app === "skyguard-billing", isPortal = j?.app === "skyguard-portal";
  if (!(isBilling || isPortal) || !Array.isArray(j.docs)) return toast("That file isn’t a SkyGuard backup");
  const have = new Map(state.docs.map(d => [d.id, d]));
  const incoming = j.docs.filter(d => d && d.id && Array.isArray(d.items) && (!have.has(d.id) || (d.updatedAt || 0) > (have.get(d.id).updatedAt || 0)));
  const jobs = isPortal ? (j.jobs || []).filter(x => x?.id && !state.jobs.some(y => y.id === x.id)) : [];
  const ok = await confirmBox("Import backup?", `Adds or updates ${incoming.length} estimate/invoice${incoming.length === 1 ? "" : "s"}${jobs.length ? ` and ${jobs.length} inspection${jobs.length === 1 ? "" : "s"}` : ""}${j.settings ? ", and replaces your billing settings with the ones in the file" : ""}. Nothing already here is deleted.`, "Import");
  if (!ok) return;
  try {
    if (j.settings) { const ns = SG.mergeSettings({ ...S(), ...j.settings, ownerName: S().ownerName, pilot: S().pilot, aircraft: S().aircraft, reportDisclaimer: S().reportDisclaimer }); await fb.put("biz/settings", ns); await SG.setSettings(ns); }
    await fb.putMany([...incoming.map(d => { const c = normalizeDoc(clone(d)); SG.fixDoc(c); return { path: "docs/" + c.id, data: c }; }), ...jobs.map(x => ({ path: "jobs/" + x.id, data: x }))]);
    toast(`Imported ${incoming.length} document${incoming.length === 1 ? "" : "s"}`); render();
  } catch (e) { console.error(e); toast("Import failed — check your connection and try again"); }
}

/* ---------- boot ---------- */
let unsubs = [];
fb.onUser(async user => {
  unsubs.forEach(u => u()); unsubs = [];
  state.user = user;
  if (!user) return signInView();
  let admin = null; try { admin = await fb.getOne("admins/" + user.uid); } catch (e) { }
  if (!admin) return notAdminView(user);
  try { const s = await fb.getOne("biz/settings"); state.settings = s; await SG.setSettings(s || {}); } catch (e) { await SG.setSettings({}); }
  await SG.ready; await SG.measureLogo();
  shell();
  const err = e => { console.error(e); toast("Lost connection to your data — reload the page"); };
  const sub = (col, key, map = x => x) => unsubs.push(fb.watch(col, list => { state[key] = list.map(map); state.ready[key] = true; refresh(); }, err));
  sub("jobs", "jobs"); sub("docs", "docs"); sub("reports", "reports");
  if (!window._routed) { window._routed = true; addEventListener("hashchange", onRoute); }
  onRoute();
});
addEventListener("beforeunload", e => { if (window._dirty) { e.preventDefault(); e.returnValue = ""; } });
