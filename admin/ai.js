// SkyGuard — AI photo identification (Firebase AI Logic → Gemini).
// The AI only says WHAT is in each photo and which way the roof in it faces the camera.
// Which side of the house it's on still comes from the flight data, the front you pick and your corrections.
import { fbApp } from "../portal/fb.js";

const V = "https://www.gstatic.com/firebasejs/13.5.1/";
export const AI_VERSION = 1;                 // bump to make every photo get looked at again
export const DEFAULT_MODEL = "gemini-2.5-flash-lite";
const FALLBACK_MODEL = "gemini-3.1-flash-lite";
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
  const [{ initializeAppCheck, ReCaptchaEnterpriseProvider }, { getAI, getGenerativeModel, GoogleAIBackend, Schema }] = await Promise.all([import(V + "firebase-app-check.js"), import(V + "firebase-ai.js")]);
  if (!window._sgAppCheck) window._sgAppCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(cfg.aiSiteKey.trim()), isTokenAutoRefreshEnabled: true });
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
        if (/not found|404|unsupported model|is not available/i.test(msg) && modelName !== FALLBACK_MODEL && !cfg.aiModel) { model = null; m = await getModel({ ...cfg, aiModel: FALLBACK_MODEL }); continue; }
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
  const m = await getModel(cfg); const cv = document.createElement("canvas"); cv.width = cv.height = 64; const c = cv.getContext("2d"); c.fillStyle = "#777"; c.fillRect(0, 0, 64, 64);
  const r = await m.generateContent([{ text: "Photo 1:" }, { inlineData: { data: cv.toDataURL("image/jpeg").split(",")[1], mimeType: "image/jpeg" } }]);
  return { model: modelName, ok: !!JSON.parse(r.response.text() || "{}").photos };
}
