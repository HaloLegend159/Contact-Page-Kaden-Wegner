// SkyGuard — AI photo identification (Firebase AI Logic → Gemini).
// The AI only says WHAT is in each photo and which way the roof in it faces the camera.
// Which side of the house it's on still comes from the flight data, the front you pick and your corrections.
import { fbApp } from "../portal/fb.js";

const V = "https://www.gstatic.com/firebasejs/13.5.1/";
export const AI_VERSION = 1;                 // bump to make every photo get looked at again
export const DEFAULT_MODEL = "gemini-3.1-flash-lite";
// tried in order when Google retires a model ("no longer available")
const CHAIN = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.6-flash"];
const SPOT_CHAIN = ["gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const gone = e => /404|not found|no longer available|unsupported model|is not available|not supported/i.test(String(e?.message || e));
const nextIn = (chain, cur) => { const i = chain.indexOf(cur); return i >= 0 && i < chain.length - 1 ? chain[i + 1] : null; };
const PER_REQUEST = 6;                       // photos per request: fewer requests, same answers

export const AI_TYPES = {
  top_view: "Top view (straight down, whole house)",
  overview: "Overview (high or far, neighbourhood)",
  side_view: "Side view (one side of the house)",
  roof_slope: "Roof slope (a whole slope or big part of the roof)",
  shingle_closeup: "Shingle close-up",
  test_square: "Chalked test square",
  vent_or_pipe: "Vent, pipe, turbine or other roof penetration",
  flashing: "Flashing / valley metal / drip edge",
  skylight: "Skylight",
  chimney: "Chimney",
  gutter_or_eave: "Gutter, eave or downspout",
  siding_or_trim: "Siding, trim, gable or wall",
  other: "Something else",
};

const PROMPT = `You sort drone photos from a residential/commercial roof inspection by SkyGuard (a drone roof inspection company).
For EACH photo, pick the one type that best describes what the photo is mainly of:
- top_view: camera pointing straight down from high up, the whole house roof in view.
- overview: taken high or far away, showing the neighbourhood or several houses, often with the horizon.
- side_view: angled shot of the house showing one side (front, back, left or right) with walls and roof.
- roof_slope: a whole roof slope or a big part of the roof, usually with roof edges, ridges, hips or valleys visible.
- shingle_closeup: mostly just shingles filling the frame (close-ups for damage), no main object.
- test_square: a chalk-marked test square or chalk marks on the shingles.
- vent_or_pipe: the main subject is a roof vent, plumbing pipe/boot, turbine, exhaust cap or other penetration.
- flashing: the main subject is metal flashing, valley metal, step flashing or drip edge.
- skylight, chimney, gutter_or_eave, siding_or_trim: when that is the main subject.
- other: none of these.
"roof_facing" says how the roof surface in the photo sits compared with the camera:
- "toward": the roof surface faces the camera (it rises away from the camera up to a ridge further away).
- "away": the camera is past a ridge, looking down a surface that slopes away from it.
- "unclear": straight down, flat roof, or you can't tell.
Also report "chalk" (true if chalk marks are visible), "confidence" 0 to 1, and a "note" of at most 8 words.
Answer for every photo number given, in order.`;

let model = null, modelName = null;
async function getModel(cfg) {
  const name = (cfg.aiModel || DEFAULT_MODEL).trim();
  if (model && modelName === name) return model;
  const app = fbApp(); if (!app) throw new Error("Firebase isn't set up");
  if (!cfg.aiSiteKey) throw Object.assign(new Error("Add your reCAPTCHA site key in Settings → AI photo sorting first"), { code: "no-key" });
  const [{ initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider }, { getAI, getGenerativeModel, GoogleAIBackend, Schema }] = await Promise.all([import(V + "firebase-app-check.js"), import(V + "firebase-ai.js")]);
  if (!window._sgAppCheck) window._sgAppCheck = initializeAppCheck(app, { provider: cfg.aiKeyType === "v3" ? new ReCaptchaV3Provider(cfg.aiSiteKey.trim()) : new ReCaptchaEnterpriseProvider(cfg.aiSiteKey.trim()), isTokenAutoRefreshEnabled: true });
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const schema = Schema.object({ properties: { photos: Schema.array({ items: Schema.object({ properties: {
    n: Schema.number(), type: Schema.enumString({ enum: Object.keys(AI_TYPES) }), roof_facing: Schema.enumString({ enum: ["toward", "away", "unclear"] }),
    chalk: Schema.boolean(), confidence: Schema.number(), note: Schema.string() } }) }) } });
  model = getGenerativeModel(ai, { model: name, systemInstruction: PROMPT, generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0, maxOutputTokens: 120 * PER_REQUEST } });
  modelName = name; return model;
}

/* a 768px JPEG of the photo, as base64 (small enough to be cheap, big enough to tell a vent from flashing) */
async function photoB64(p) {
  const r = await fetch(p.webUrl || p.thumbUrl, { cache: "no-store" }); if (!r.ok) throw new Error("photo");
  const bm = await createImageBitmap(await r.blob()), W = Math.min(768, bm.width), H = Math.round(W * bm.height / bm.width);
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; cv.getContext("2d").drawImage(bm, 0, 0, W, H); bm.close && bm.close();
  return cv.toDataURL("image/jpeg", .8).split(",")[1];
}
const wait = ms => new Promise(r => setTimeout(r, ms));

/* Look at the photos that don't have an AI answer yet. onTag(photo, tag) is called as each answer comes in (save it there), onProg(done, total). */
export async function tagPhotos(photos, cfg, { onTag, onProg, signal } = {}) {
  const todo = photos.filter(p => !p.aiTag || p.aiTag.v !== AI_VERSION);
  const groups = []; for (let i = 0; i < todo.length; i += PER_REQUEST) groups.push(todo.slice(i, i + PER_REQUEST));
  let done = 0, failed = 0, gi = 0, fatal = null; onProg && onProg(0, todo.length);
  let m = await getModel(cfg);
  const one = async g => {
    const parts = [];
    for (let k = 0; k < g.length; k++) { let d; try { d = await photoB64(g[k]); } catch (e) { continue; } parts.push({ text: `Photo ${k + 1}:` }, { inlineData: { data: d, mimeType: "image/jpeg" } }); }
    if (!parts.length) { failed += g.length; return; }
    for (let tries = 0; ; tries++) {
      try {
        const res = await m.generateContent(parts), out = JSON.parse(res.response.text() || "{}").photos || [];
        out.forEach(o => { const p = g[(o.n || 0) - 1]; if (!p || !AI_TYPES[o.type]) return;
          const tag = { v: AI_VERSION, type: o.type, facing: o.roof_facing || "unclear", chalk: !!o.chalk, conf: Math.max(0, Math.min(1, +o.confidence || 0)), note: String(o.note || "").slice(0, 80), model: modelName, at: Date.now() };
          p.aiTag = tag; onTag && onTag(p, tag); });
        failed += g.filter(p => !p.aiTag || p.aiTag.v !== AI_VERSION).length; return;
      } catch (e) {
        const msg = String(e?.message || e), code = e?.code || "";
        if (gone(e) && !cfg.aiModel && nextIn(CHAIN, modelName)) { model = null; m = await getModel({ ...cfg, aiModel: nextIn(CHAIN, modelName) }); continue; }
        if (/app.?check|appcheck|403|permission|API key|billing|not been used|disabled/i.test(msg + code)) { fatal = e; return; }
        if (tries < 4 && /429|quota|rate|resource.?exhausted|503|overloaded|unavailable|fetch/i.test(msg)) { await wait(2500 * 2 ** tries); continue; }
        failed += g.length; return;
      }
    }
  };
  const worker = async () => { while (gi < groups.length && !fatal && !(signal && signal.aborted)) { const g = groups[gi++]; await one(g); done += g.length; onProg && onProg(done, todo.length); } };
  await Promise.all([worker(), worker(), worker()]);
  if (fatal) throw fatal;
  return { asked: todo.length, failed };
}

/* one quick request to check everything is switched on */
export async function testAI(cfg) {
  let m = await getModel(cfg); const cv = document.createElement("canvas"); cv.width = cv.height = 64; const c = cv.getContext("2d"); c.fillStyle = "#777"; c.fillRect(0, 0, 64, 64);
  const part = [{ text: "Photo 1:" }, { inlineData: { data: cv.toDataURL("image/jpeg").split(",")[1], mimeType: "image/jpeg" } }]; let r;
  for (;;) { try { r = await m.generateContent(part); break; } catch (e) { const nx = !cfg.aiModel && nextIn(CHAIN, modelName); if (gone(e) && nx) { model = null; m = await getModel({ ...cfg, aiModel: nx }); continue; } throw e; } }
  return { model: modelName, ok: !!JSON.parse(r.response.text() || "{}").photos };
}

/* ---------- finding odd-angle roof photos on the top view ----------
   The top view is sent with numbered dots (where the drone was) and arrows (which way the camera pointed),
   together with up to 6 close-ups. The AI finds the spot each close-up shows and says which way that roof surface slopes down.
   Sides then come from the roof itself, not from the angle the photo was taken at. */
export const SPOT_VERSION = 1;
export const SPOT_MODEL = SPOT_CHAIN[0];       // a slightly stronger model for this — only a handful of photos per job
const SPOT_PER = 6, DIRS8 = ["up", "up_right", "right", "down_right", "down", "down_left", "left", "up_left"];
const SPOT_PROMPT = `Image A is a drone photo looking straight down at a house roof. Image A's "up" is NOT north.
Each numbered yellow dot in image A is where the drone was when it took close-up photo of that number, and the red arrow from the dot shows the direction the camera was pointing. A red ring instead of an arrow means the camera pointed straight down, so the close-up shows the roof right under the dot.
For each numbered close-up photo: find the spot on the roof in image A that the close-up shows (use the dot, the arrow, and the shapes you can see: ridges, hips, valleys, vents, pipes, chimneys, roof edges).
Then say which way THAT roof surface slopes downhill in image A: up, up_right, right, down_right, down, down_left, left, up_left, or flat.
A vent or pipe is on the roof surface around it, not the one beyond the ridge. Give x and y of the spot as fractions of image A (0,0 top-left, 1,1 bottom-right), a confidence 0-1, and a note of at most 8 words.`;
let spotModel = null, spotName = null;
async function getSpotModel(cfg) {
  const name = (cfg.aiSpotModel || SPOT_MODEL).trim(); if (spotModel && spotName === name) return spotModel;
  await getModel(cfg); // sets up App Check
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = await import(V + "firebase-ai.js");
  const ai = getAI(fbApp(), { backend: new GoogleAIBackend() });
  const schema = Schema.object({ properties: { photos: Schema.array({ items: Schema.object({ properties: {
    n: Schema.number(), x: Schema.number(), y: Schema.number(), downhill: Schema.enumString({ enum: [...DIRS8, "flat"] }), confidence: Schema.number(), note: Schema.string() } }) }) } });
  spotModel = getGenerativeModel(ai, { model: name, systemInstruction: SPOT_PROMPT, generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0, maxOutputTokens: 120 * SPOT_PER } });
  spotName = name; return spotModel;
}
/* where a photo was taken, in fractions of the top-view image, from both photos' flight data */
export function onTopView(top, g) {
  const T = top.sortGeo || {}; if (![T.lat, T.lon, T.alt, T.yaw, g?.lat, g?.lon].every(isFinite)) return null;
  const R = Math.PI / 180, ar = top.w && top.h ? top.h / top.w : 9 / 16, widthM = Math.max(5, T.alt) * 36 / (T.f35 || 24);
  const ex = (g.lon - T.lon) * 111320 * Math.cos(T.lat * R), ny = (g.lat - T.lat) * 110540, a = T.yaw * R;
  const u = ex * Math.cos(a) - ny * Math.sin(a), v = ex * Math.sin(a) + ny * Math.cos(a);
  const x = .5 + u / widthM, y = .5 - v / (widthM * ar), d = ((g.yaw ?? 0) - T.yaw) * R;
  return { x, y, dx: Math.sin(d), dy: -Math.cos(d), down: (g.pitch ?? -45) <= -80 };
}
async function topCanvas(top, items) {
  const r = await fetch(top.webUrl || top.thumbUrl, { cache: "no-store" }); const bm = await createImageBitmap(await r.blob());
  const W = 1024, H = Math.round(W * bm.height / bm.width), cv = document.createElement("canvas"); cv.width = W; cv.height = H; const c = cv.getContext("2d"); c.drawImage(bm, 0, 0, W, H); bm.close && bm.close();
  items.forEach((it, k) => { const X = Math.max(14, Math.min(W - 14, it.pos.x * W)), Y = Math.max(14, Math.min(H - 14, it.pos.y * H)), L = 70;
    if (it.pos.down) { c.strokeStyle = "#ff1e1e"; c.lineWidth = 4; c.beginPath(); c.arc(X, Y, 26, 0, 7); c.stroke(); }
    else { c.strokeStyle = "#ff1e1e"; c.lineWidth = 5; c.beginPath(); c.moveTo(X, Y); const X2 = X + it.pos.dx * L, Y2 = Y + it.pos.dy * L; c.lineTo(X2, Y2); c.stroke();
    const ang = Math.atan2(Y2 - Y, X2 - X); c.beginPath(); c.moveTo(X2, Y2); c.lineTo(X2 - 16 * Math.cos(ang - .5), Y2 - 16 * Math.sin(ang - .5)); c.lineTo(X2 - 16 * Math.cos(ang + .5), Y2 - 16 * Math.sin(ang + .5)); c.closePath(); c.fillStyle = "#ff1e1e"; c.fill(); }
    c.fillStyle = "#ffe600"; c.beginPath(); c.arc(X, Y, 13, 0, 7); c.fill(); c.fillStyle = "#000"; c.font = "bold 18px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(k + 1), X, Y + 1); });
  return cv.toDataURL("image/jpeg", .85).split(",")[1];
}
/* items: [{ p, pos }] — pos from onTopView. Saves p.aiSpot = { v, top, x, y, down (degrees in the top view, 0 = up), conf, note } */
export async function spotPhotos(top, items, cfg, { onSpot, onProg } = {}) {
  const todo = items.filter(it => !it.p.aiSpot || it.p.aiSpot.v !== SPOT_VERSION || it.p.aiSpot.top !== top.id);
  // dots in one request are kept apart so the AI can't mix them up
  const groups = [], left = [...todo]; while (left.length) { const g = []; for (let i = 0; i < left.length && g.length < SPOT_PER; i++) { const it = left[i]; if (g.every(o => Math.hypot(o.pos.x - it.pos.x, (o.pos.y - it.pos.y) * .56) > .08)) { g.push(it); left.splice(i--, 1); } } groups.push(g); }
  let done = 0, failed = 0; onProg && onProg(0, todo.length); if (!todo.length) return { asked: 0, failed: 0 };
  let m = await getSpotModel(cfg);
  for (const g of groups) {
    try {
      const parts = [{ text: "Image A:" }, { inlineData: { data: await topCanvas(top, g), mimeType: "image/jpeg" } }];
      for (let k = 0; k < g.length; k++) parts.push({ text: `Close-up photo ${k + 1}:` }, { inlineData: { data: await photoB64(g[k].p), mimeType: "image/jpeg" } });
      let res; for (let t = 0; ; t++) { try { res = await m.generateContent(parts); break; } catch (e) { if (gone(e) && !cfg.aiSpotModel && nextIn(SPOT_CHAIN, spotName)) { spotModel = null; m = await getSpotModel({ ...cfg, aiSpotModel: nextIn(SPOT_CHAIN, spotName) }); t--; continue; } if (t < 3 && /429|quota|rate|exhausted|503|overloaded|unavailable/i.test(String(e?.message || e))) { await wait(3000 * 2 ** t); continue; } throw e; } }
      (JSON.parse(res.response.text() || "{}").photos || []).forEach(o => { const it = g[(o.n || 0) - 1]; if (!it) return; const di = DIRS8.indexOf(o.downhill);
        const spot = { v: SPOT_VERSION, top: top.id, x: +o.x || 0, y: +o.y || 0, down: di >= 0 ? di * 45 : null, conf: Math.max(0, Math.min(1, +o.confidence || 0)), note: String(o.note || "").slice(0, 80), model: spotName };
        it.p.aiSpot = spot; onSpot && onSpot(it.p, spot); });
    } catch (e) { if (/app.?check|403|permission|billing|disabled/i.test(String(e?.message || e))) throw e; failed += g.length; }
    done += g.length; onProg && onProg(done, todo.length);
  }
  return { asked: todo.length, failed };
}
export { topCanvas as _topCanvas };
