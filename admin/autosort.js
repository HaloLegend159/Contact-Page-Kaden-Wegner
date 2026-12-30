// SkyGuard — automatic photo sorting without AI.
// Uses the drone's flight data (GPS, height, camera tilt and heading) plus simple pixel measurements
// (how much grass / sky / roof is in the picture, and smooth bright patches like vents and pipes).

const READ_BYTES = 524288; // flight data sits near the start of the file

/* ---------- reading flight data ---------- */
async function headBytes(src) {
  if (src instanceof Blob) return new Uint8Array(await src.slice(0, READ_BYTES).arrayBuffer());
  const r = await fetch(src, { cache: "no-store" }); if (!r.ok || !r.body) throw new Error("fetch");
  const rd = r.body.getReader(), parts = []; let n = 0;
  while (n < READ_BYTES) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; }
  try { rd.cancel(); } catch (e) {}
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
function exifInfo(b) {
  const out = {};
  for (let i = 2; i < b.length - 10;) {
    if (b[i] !== 0xff) break; const mk = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (mk === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const t = i + 10, le = b[t] === 0x49, dv = new DataView(b.buffer, b.byteOffset);
      const u16 = o => dv.getUint16(t + o, le), u32 = o => dv.getUint32(t + o, le);
      const rat = o => { const d = u32(o + 4); return d ? u32(o) / d : 0; };
      const ifd = (off, cb) => { if (t + off + 2 > b.length) return; const c = u16(off); for (let k = 0; k < c; k++) { const e = off + 2 + k * 12; if (t + e + 12 > b.length) return; cb(u16(e), u16(e + 2), u32(e + 4), e + 8); } };
      let gps = 0, ex = 0;
      ifd(u32(4), (tag, ty, cnt, vo) => { if (tag === 0x8825) gps = u32(vo); if (tag === 0x8769) ex = u32(vo); });
      if (ex) ifd(ex, (tag, ty, cnt, vo) => { if (tag === 0x9003 && cnt >= 19) { const o = u32(vo); let s = ""; for (let k = 0; k < 19; k++) s += String.fromCharCode(b[t + o + k]); out.time = s; }
        if (tag === 0xa405) out.f35 = u16(vo); if (tag === 0x920a) out.focal = rat(u32(vo)); if (tag === 0xa404) out.zoom = rat(u32(vo)); });
      if (gps) { const g = {}; ifd(gps, (tag, ty, cnt, vo) => { if (tag === 1 || tag === 3) g[tag] = String.fromCharCode(b[t + vo]); if (tag === 2 || tag === 4) { const o = u32(vo); g[tag] = rat(o) + rat(o + 8) / 60 + rat(o + 16) / 3600; } if (tag === 6) g[6] = rat(u32(vo)); });
        if (g[2] && g[4]) { out.lat = g[2] * (g[1] === "S" ? -1 : 1); out.lon = g[4] * (g[3] === "W" ? -1 : 1); if (g[6]) out.absAlt = g[6]; } }
      break;
    }
    if (mk === 0xda) break; i += 2 + len;
  }
  return out;
}
function xmpInfo(b) {
  let s = ""; const n = Math.min(b.length, READ_BYTES); for (let i = 0; i < n; i += 65536) s += String.fromCharCode.apply(null, b.subarray(i, Math.min(n, i + 65536)));
  const a = s.indexOf("<x:xmpmeta"); if (a < 0) return {}; const x = s.slice(a, s.indexOf("</x:xmpmeta>", a) + 12 || a + 60000);
  const get = (...names) => { for (const nm of names) { const m = x.match(new RegExp(`(?:drone-dji|drone|Camera):${nm}(?:="([^"]*)"|>([^<]*)<)`, "i")); if (m) { const v = parseFloat(m[1] ?? m[2]); if (isFinite(v)) return v; } } return undefined; };
  return { lat: get("GpsLatitude", "Latitude"), lon: get("GpsLongitude", "GpsLongtitude", "Longitude"), relAlt: get("RelativeAltitude"), pitch: get("GimbalPitchDegree", "GimbalPitch", "Pitch"), yaw: get("GimbalYawDegree", "GimbalYaw", "FlightYawDegree", "Yaw") };
}
const nameTime = n => { const m = String(n || "").match(/(20\d\d)(\d\d)(\d\d)[_-]?(\d\d)(\d\d)(\d\d)/); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0; };
/* flight data for one photo (a File, or the stored original's address) */
export async function readMeta(src, name) {
  const b = await headBytes(src), e = exifInfo(b), x = xmpInfo(b), g = {};
  const lat = x.lat ?? e.lat, lon = x.lon ?? e.lon;
  if (isFinite(lat) && isFinite(lon) && (lat || lon)) { g.lat = +lat.toFixed(7); g.lon = +lon.toFixed(7); }
  if (isFinite(x.relAlt)) g.alt = +x.relAlt.toFixed(1);
  if (isFinite(x.pitch)) g.pitch = +x.pitch.toFixed(1);
  if (isFinite(x.yaw)) g.yaw = +x.yaw.toFixed(1);
  const tm = e.time && e.time.match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
  g.t = tm ? Date.UTC(+tm[1], tm[2] - 1, +tm[3], +tm[4], +tm[5], +tm[6]) : nameTime(name);
  if (e.f35) g.f35 = e.f35; if (e.focal) g.focal = +e.focal.toFixed(2); if (e.zoom && e.zoom > 1) g.zoom = +e.zoom.toFixed(2);
  g.v = 2; return g;
}

/* ---------- reading the picture ---------- */
export async function pixelFeatures(src) {
  let blob = src; if (!(src instanceof Blob)) { const r = await fetch(src, { cache: "no-store" }); if (!r.ok) throw new Error("img"); blob = await r.blob(); }
  const bm = await createImageBitmap(blob), W = 384, H = Math.max(8, Math.round(W * bm.height / bm.width));
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const c = cv.getContext("2d", { willReadFrequently: true }); c.drawImage(bm, 0, 0, W, H); bm.close && bm.close();
  const d = c.getImageData(0, 0, W, H).data, N = W * H, L = new Float32Array(N), S = new Float32Array(N);
  let green = 0, gray = 0, sky = 0, skyN = 0;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const r = d[p] / 255, g = d[p + 1] / 255, b = d[p + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = (mx - mn) / (mx + 1e-6);
    L[i] = .3 * r + .59 * g + .11 * b; S[i] = s;
    if (g > r * 1.08 && g > b * 1.05 && s > .2) green++;
    if (s < .18) gray++;
    if (i < W * Math.floor(H / 6)) { skyN++; if (b >= r && mx > .6 && s < .35) sky++; }
  }
  // smooth bright patches (vent caps, pipes, skylights) on an otherwise grainy shingle surface
  const k = 6, bw = Math.floor(W / k), bh = Math.floor(H / k), sd = [], mu = [];
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { let s1 = 0, s2 = 0; for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { const v = L[(by * k + y) * W + bx * k + x]; s1 += v; s2 += v * v; } const m = s1 / 36; mu.push(m); sd.push(Math.sqrt(Math.max(0, s2 / 36 - m * m))); }
  const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] || 0; }, msd = med(sd), mmu = med(mu);
  const oddM = new Uint8Array(sd.length); let odd = 0; for (let i = 0; i < sd.length; i++) if (sd[i] < msd * .55 && mu[i] > mmu + .04) { oddM[i] = 1; odd++; }
  // white things (pipes, vent caps): blocks that are mostly much brighter than the shingles
  const hist = new Uint32Array(256); for (let i = 0; i < N; i++) hist[Math.min(255, L[i] * 255 | 0)]++;
  let acc = 0, p90 = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= N * .9) { p90 = v / 255; break; } }
  const wt = Math.max(.72, p90 + .12), whM = new Uint8Array(sd.length);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { let c = 0; for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { const i = (by * k + y) * W + bx * k + x; if (L[i] > wt && S[i] < .15) c++; } if (c > 18) whM[by * bw + bx] = 1; }
  // only count a patch if it sits inside the photo and is shaped like an object — edges, gutters, siding and ridge lines run off the side or are long and thin
  const blobOf = (M, maxAsp, minFill, minN) => { const seen = new Uint8Array(M.length); let best = 0;
    for (let i0 = 0; i0 < M.length; i0++) { if (!M[i0] || seen[i0]) continue; const st = [i0]; seen[i0] = 1; let n = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
      while (st.length) { const i = st.pop(), x = i % bw, y = (i / bw) | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue; const j = ny * bw + nx; if (M[j] && !seen[j]) { seen[j] = 1; st.push(j); } } }
      if (n < minN || x0 === 0 || y0 === 0 || x1 === bw - 1 || y1 === bh - 1) continue; const w = x1 - x0 + 1, h = y1 - y0 + 1;
      if (Math.max(w, h) / Math.min(w, h) > maxAsp || n / (w * h) < minFill) continue; best = Math.max(best, n / M.length); }
    return best; };
  // how many shingle rows fit in the photo (a wide shot of a test area shows more rows than a tight close-up)
  const y0 = Math.floor(H / 6), y1 = H - y0, x0 = Math.floor(W / 6), x1 = W - x0, prof = [];
  let gxs = 0, gys = 0, gn = 0;
  for (let y = y0; y < y1 - 1; y++) { let r = 0; for (let x = x0; x < x1 - 1; x++) { const i = y * W + x, gy = Math.abs(L[i + W] - L[i]), gx = Math.abs(L[i + 1] - L[i]); gxs += gx; gys += gy; gn++; if (gy > gx * 1.5) r += gy; } prof.push(r); }
  const pm = prof.reduce((a, b) => a + b, 0) / Math.max(1, prof.length), pr = prof.map(v => v - pm), ac = [];
  for (let l = 0; l < Math.floor(pr.length * 2 / 3); l++) { let t = 0; for (let i = 0; i + l < pr.length; i++) t += pr[i] * pr[i + l]; ac.push(t); }
  let lag = 0, st = 0; for (let l = 6; l < ac.length - 1; l++) if (ac[l] > ac[l - 1] && ac[l] >= ac[l + 1] && ac[l] / (ac[0] || 1) > st) { st = ac[l] / (ac[0] || 1); lag = l; }
  const h8 = new Array(8).fill(0); let sat = 0; for (let i = 0; i < N; i++) { h8[Math.min(7, L[i] * 8 | 0)]++; sat += S[i]; }
  return { green: green / N, gray: gray / N, sky: skyN ? sky / skyN : 0, odd: sd.length ? odd / sd.length : 0, blob: blobOf(oddM, 3.5, .35, 3), white: blobOf(whM, 5, .25, 2),
    rows: lag && st > .15 ? +(H / lag).toFixed(2) : 0, tex: +msd.toFixed(4), sat: +(sat / N).toFixed(4), gx: +(gxs / Math.max(1, gn)).toFixed(4), gy: +(gys / Math.max(1, gn)).toFixed(4), hist: h8.map(v => +(v / N).toFixed(4)), v: 3 };
}

/* ---------- what kind of photo a category holds (for learning from your sorted jobs) ---------- */
export function catKind(cat) {
  const sg = String(cat || "").split(" / ").map(x => x.trim()).filter(Boolean); if (!sg.length) return null; const l = sg[sg.length - 1], all = sg.join(" ");
  if (/test|square/i.test(all)) return "square";
  if (/roof metal|flashing/i.test(l)) return "flashing";
  if (/metal|element|vent|pipe|skylight/i.test(l)) return "metals";
  if (/gutter|downspout/i.test(l)) return "gutters";
  if (/top/i.test(l)) return "top";
  if (/overview/i.test(l)) return sg.length > 1 && /slope|roof/i.test(sg[sg.length - 2]) ? "slope" : "overview";
  if (/side|elevation/i.test(l)) return "side";
  if (/close|sequence|surface|row/i.test(l)) return "closeup";
  if (/slope|roof$/i.test(l)) return "slope";
  if (/other|detail|anomal|damage|issue/i.test(l)) return "other";
  return null;
}
export const KIND_LABEL = { top: "Top View", overview: "Overviews", side: "Side Views", slope: "Slope photo", closeup: "Close-up", square: "Test Square", metals: "Elements (vents, pipes)", flashing: "Roof Metals (flashing)", gutters: "Gutters", other: "Other Details" };
const vecOf = f => f && f.v >= 3 ? [f.green * 3, f.gray * 2, f.sky * 2, f.odd * 4, f.blob * 20, f.white * 20, ...f.hist.map(x => x * 2), f.sat * 3, f.tex * 15, f.gx * 15, f.gy * 15, Math.log(1 + (f.rows || 0)) / 2] : null;
/* compare each photo with your already-sorted photos from other jobs and see which kind it looks most like */
export function makeMatcher(lib) {
  const L = lib.map(x => ({ k: x.kind, v: vecOf(x.f), pitch: x.pitch })).filter(x => x.v); if (L.length < 40) return null;
  const D = L[0].v.length, mean = new Array(D).fill(0), sd = new Array(D).fill(0);
  L.forEach(x => x.v.forEach((v, i) => mean[i] += v / L.length)); L.forEach(x => x.v.forEach((v, i) => sd[i] += (v - mean[i]) ** 2 / L.length)); sd.forEach((v, i) => sd[i] = Math.sqrt(v) || 1);
  const z = v => v.map((x, i) => (x - mean[i]) / sd[i]); L.forEach(x => x.z = z(x.v));
  const kinds = {}; L.forEach(x => kinds[x.k] = (kinds[x.k] || 0) + 1);
  return { size: L.length, kinds, match(f, pitch) { const v = vecOf(f); if (!v) return null; const q = z(v);
    const near = L.map(x => { let d = 0; for (let i = 0; i < D; i++) d += (q[i] - x.z[i]) ** 2; if (isFinite(pitch) && isFinite(x.pitch)) d += ((pitch - x.pitch) / 25) ** 2; return { k: x.k, d: Math.sqrt(d) }; }).sort((a, b) => a.d - b.d).slice(0, 7);
    const w = {}; let tot = 0; near.forEach(n => { const ww = 1 / (n.d + .3); w[n.k] = (w[n.k] || 0) + ww; tot += ww; });
    const best = Object.keys(w).sort((a, b) => w[b] - w[a])[0]; return { kind: best, share: w[best] / tot, n: near.filter(n => n.k === best).length }; } };
}

/* ---------- deciding the categories ---------- */
const R2D = 180 / Math.PI, bearing = (dx, dy) => (Math.atan2(dx, dy) * R2D + 360) % 360;
const DIRS = ["North", "North East", "East", "South East", "South", "South West", "West", "North West"];
export const FRONT_OPTS = DIRS;
const dirName = b => DIRS[Math.round(b / 45) % 8];
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

export function plan(photos, opts = {}) {
  const res = opts.layout !== "commercial", SEP = " / ";
  const P = photos.map(p => ({ p, g: p.sortGeo || {}, f: p.sortPix || {}, t: (p.sortGeo && p.sortGeo.t) || p.takenAt || 0 }));
  const geoOk = q => isFinite(q.g.lat) && isFinite(q.g.lon);
  const withGeo = P.filter(geoOk); const lat0 = withGeo.length ? median(withGeo.map(q => q.g.lat)) : 0, lon0 = withGeo.length ? median(withGeo.map(q => q.g.lon)) : 0;
  const cosL = Math.cos(lat0 / R2D);
  P.forEach(q => {
    q.roof = (q.f.green ?? 1) < .06;                         // nothing but roof in the picture
    q.nadir = isFinite(q.g.pitch) ? q.g.pitch <= -70 : !(q.f.sky > .12);
    q.metal = q.roof && (q.f.blob > .008 || q.f.white > .0062);
    // how much roof the photo covers: distance to the roof (height above it ÷ camera tilt) ÷ lens length. 24mm wide shots cover about 3× what 70mm zoom shots do
    const lens = (q.g.f35 || (q.g.focal ? q.g.focal * 4.5 : 0)) * (q.g.zoom || 1);
    q.reach = isFinite(q.g.alt) && lens ? Math.max(1, q.g.alt - 4) / Math.max(.3, Math.sin(Math.abs(isFinite(q.g.pitch) ? q.g.pitch : -90) / R2D)) / lens : null;
    if (geoOk(q)) {
      q.x = (q.g.lon - lon0) * cosL * 111320; q.y = (q.g.lat - lat0) * 110540;
      q.tx = q.x; q.ty = q.y;
      if (isFinite(q.g.pitch) && q.g.pitch > -80 && isFinite(q.g.yaw)) { const h = Math.max(3, (q.g.alt ?? 30) - 6), dd = Math.min(60, h / Math.tan(Math.max(5, -q.g.pitch) / R2D)); q.tx += Math.sin(q.g.yaw / R2D) * dd; q.ty += Math.cos(q.g.yaw / R2D) * dd; }
    }
  });
  // buildings: group the roof-level shots that are close together
  const roofPts = P.filter(q => q.roof && q.tx != null);
  let groups = [];
  roofPts.forEach(q => { const near = groups.filter(gr => gr.some(o => Math.hypot(o.tx - q.tx, o.ty - q.ty) < 35)); if (!near.length) groups.push([q]); else { const m = near.flat(); groups = groups.filter(gr => !near.includes(gr)); groups.push([...m, q]); } });
  groups = groups.filter(g => g.length >= (groups.length > 1 ? 3 : 1)).sort((a, b) => b.length - a.length);
  if (res || !groups.length) groups = [roofPts.length ? roofPts : P.filter(q => q.tx != null)];
  const centers = groups.map(gr => gr.length ? { x: median(gr.map(q => q.tx)), y: median(gr.map(q => q.ty)) } : { x: 0, y: 0 });
  // a straight-down shot with the whole roof in it marks the middle of the house better than the close-ups do
  const wideDown = P.filter(q => !q.roof && q.nadir && q.x != null && q.f.gray <= .68);
  const roofDown = P.filter(q => q.roof && q.nadir && q.x != null), span = a => a.length ? Math.max(...a) - Math.min(...a) : 0, mid = a => (Math.min(...a) + Math.max(...a)) / 2;
  if (res && roofDown.length >= 4 && Math.max(span(roofDown.map(q => q.x)), span(roofDown.map(q => q.y))) > 6) centers[0] = { x: mid(roofDown.map(q => q.x)), y: mid(roofDown.map(q => q.y)) };
  else if (res && wideDown.length) { const best = wideDown.reduce((a, b) => (b.f.gray > a.f.gray ? b : a)); centers[0] = { x: best.x, y: best.y }; }
  const multi = !res && centers.length > 1;
  const bldOf = q => { if (!multi || q.tx == null) return 0; let bi = 0, bd = 1e9; centers.forEach((c, i) => { const d = Math.hypot(c.x - q.tx, c.y - q.ty); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const bName = i => res ? "" : multi ? `Building ${i + 1}` : (opts.buildingName || "Main Building");
  // which way the front of the house faces (residential): where the first wide angled shot was taken from, unless set
  let front = opts.front != null && opts.front !== "auto" ? DIRS.indexOf(opts.front) * 45 : null;
  const sorted = [...P].sort((a, b) => a.t - b.t || String(a.p.name).localeCompare(String(b.p.name), undefined, { numeric: true }));
  // the front: a side-view photo you picked as the front, otherwise the first angled shot of the flight
  let frontQ = opts.frontPhoto ? P.find(q => q.p.id === opts.frontPhoto && q.x != null) : null;
  if (front == null) { const c = centers[0]; frontQ = frontQ || sorted.find(q => !q.roof && !q.nadir && q.x != null); front = frontQ && c ? bearing(frontQ.x - c.x, frontQ.y - c.y) : null; } else frontQ = null;
  const out = new Map(), why = new Map(), C = (q, cat, w) => { out.set(q.p.id, cat); why.set(q.p.id, w); };
  const bpre = q => { const n = bName(bldOf(q)); return n ? n + SEP : ""; };
  const relOf = q => { const c = centers[bldOf(q)]; if (q.tx == null || !c) return null; return bearing(q.tx - c.x, q.ty - c.y); };
  const angled = q => isFinite(q.g.pitch) && q.g.pitch > -75 && isFinite(q.g.yaw);
  // the side a photo looks at: opposite the way the camera faced — unless the AI saw the roof sloping away from the camera (looking over a ridge)
  const aiFacing = q => { const a = opts.useAI === false ? null : q.p.aiTag; return a && a.conf >= .55 && a.facing !== "unclear" ? a.facing : null; };
  const byFace = q => angled(q) ? (q.g.yaw + (aiFacing(q) === "away" ? 0 : 180) + 360) % 360 : null;
  const byPos = q => { const c = centers[bldOf(q)]; return q.x == null || !c ? null : bearing(q.x - c.x, q.y - c.y); };
  const byAim = q => { const c = centers[bldOf(q)]; return q.tx == null || !c ? null : bearing(q.tx - c.x, q.ty - c.y); };
  const SIDE_FN = { face: byFace, pos: byPos, aim: byAim }, SIDE_WHY = { face: "the way the camera faced", pos: "where the drone was", aim: "where the camera was aimed" };
  const learned = opts.sideMethod || {};
  const faceOf = q => { if (q.face != null) return q.face; const m = learned.shingle; if (m && SIDE_FN[m]) { const b = SIDE_FN[m](q); if (b != null) return b; } return byFace(q) ?? byPos(q); };
  const howFound = q => q.faceWhy ? q.faceWhy : angled(q) ? `camera looking ${dirName((q.g.yaw + 360) % 360)}, so this side faces ${dirName(faceOf(q))}` : `taken over the ${dirName(faceOf(q))} side of the roof`;
  const nameSide = b => { if (front == null) return null; const rel = (b - front + 360) % 360; return rel < 45 || rel >= 315 ? "Front Slope" : rel < 135 ? "Left Slope" : rel < 225 ? "Rear Slope" : "Right Slope"; };
  const slopeName = q => { const b = faceOf(q); if (b == null || front == null) return null; const rel = (b - front + 360) % 360; return rel < 45 || rel >= 315 ? "Front Slope" : rel < 135 ? "Left Slope" : rel < 225 ? "Rear Slope" : "Right Slope"; };
  const roofSec = q => { const b = faceOf(q); return b == null ? null : `${dirName(b)} Roof`; };
  // wide shots straight down: the one showing the most roof near the middle is the top view
  const wideNadir = P.filter(q => !q.roof && q.nadir), slopeShots = P.filter(q => !q.roof && q.f.gray > .68 && !(q.f.sky > .12)), topCands = wideNadir.filter(q => !slopeShots.includes(q));
  const tops = new Map(); topCands.forEach(q => { const i = bldOf(q), cur = tops.get(i), c = centers[i], dist = q.x != null && c ? Math.hypot(q.x - c.x, q.y - c.y) : 0, sc = q.f.gray - dist / 200; if (!cur || sc > cur.sc) tops.set(i, { q, sc }); });
  const topSet = new Set([...tops.values()].map(v => v.q));
  // the top view is normally flown right over the middle of the house: use it as the centre
  // …but a high top view can be off to one side, so when there are enough roof photos the middle of the spots they were aimed at wins
  if (res) { const tq = [...topSet][0]; if (tq && tq.x != null) centers[0] = { x: tq.x, y: tq.y };
    const aims = P.filter(q => q.roof && q.tx != null && (!isFinite(q.g.pitch) || q.g.pitch <= -35)), pct = (a, f) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(f * (s.length - 1))))]; };
    if (aims.length >= 6) { const xs = aims.map(q => q.tx), ys = aims.map(q => q.ty), bx = (pct(xs, .1) + pct(xs, .9)) / 2, by = (pct(ys, .1) + pct(ys, .9)) / 2;
      if (pct(xs, .9) - pct(xs, .1) > 5 || pct(ys, .9) - pct(ys, .1) > 5) centers[0] = { x: bx, y: by }; } }
  if (res && frontQ && frontQ.x != null) front = bearing(frontQ.x - centers[0].x, frontQ.y - centers[0].y); // the front, measured from the better middle
  // 1) what kind of photo each one is, from the rules
  for (const q of P) {
    if (topSet.has(q)) { q.kind = "top"; q.why = "Straight down, whole roof in view"; continue; }
    if (!q.roof && q.nadir && !slopeShots.includes(q)) { q.kind = "overview"; q.why = "Wide shot straight down"; continue; }
    if (!q.roof && !q.nadir && !slopeShots.includes(q)) { if (isFinite(q.g.alt) && q.g.alt <= 13) { q.kind = "other"; q.why = `Low angled shot (${q.g.alt} m) — chimney, eave, gutter or siding`; continue; } const far = (isFinite(q.g.alt) && q.g.alt >= 45) || q.f.sky > .35 || (q.x != null && centers[bldOf(q)] && Math.hypot(q.x - centers[bldOf(q)].x, q.y - centers[bldOf(q)].y) > 70); q.kind = far ? "overview" : "side"; q.why = far ? "Wide angled shot with the horizon" : "Angled shot of the building"; continue; }
    if (q.metal) { q.kind = "metals"; q.why = "Vent or pipe found"; continue; }
    if (q.roof && (isFinite(q.g.pitch) ? q.g.pitch > -35 : q.f.sky > .3)) { q.kind = "other"; q.why = "Close angled shot (trim, siding or edge)"; continue; }
    if (slopeShots.includes(q)) { q.kind = "slope"; q.why = "Roof slope"; continue; }
    // a roof-only shot taken from high up: the shingle rows are too small to count, or there are lots of them
    if (q.reach != null ? q.reach >= .6 : q.f.v >= 3 && (q.f.rows === 0 || q.f.rows >= 18) && !(isFinite(q.g.pitch) && q.g.pitch > -60)) { q.kind = "slope"; q.why = "Whole roof slope from above (shingles too small to be a close-up)"; continue; }
    q.kind = "closeup"; q.why = "Shingle close-up";
  }
  // 1b) what the AI saw in each photo (when it has looked): it decides the type of photo; how much roof a shingle shot covers still decides test square vs close-up
  const AI_KIND = { top_view: "top", overview: "overview", side_view: "side", roof_slope: "slope", shingle_closeup: "closeup", test_square: "square", vent_or_pipe: "metals", flashing: "flashing", skylight: "other", chimney: "other", gutter_or_eave: "other", siding_or_trim: "other", other: "other" };
  const AI_SAY = { top_view: "a top view", overview: "an overview", side_view: "a side view", roof_slope: "a roof slope", shingle_closeup: "a shingle close-up", test_square: "a chalked test square", vent_or_pipe: "a vent or pipe", flashing: "flashing", skylight: "a skylight", chimney: "a chimney", gutter_or_eave: "a gutter or eave", siding_or_trim: "siding or trim", other: "something else" };
  for (const q of P) { const a = opts.useAI === false ? null : q.p.aiTag; if (!a || !AI_KIND[a.type]) continue; q.aiSaw = `${AI_SAY[a.type]} (${Math.round(a.conf * 100)}% sure)${a.note ? " — " + a.note : ""}${a.facing !== "unclear" ? `; roof ${a.facing === "toward" ? "faces the camera" : "slopes away from the camera"}` : ""}`;
    if (a.conf < .55) { q.check = q.check || "The AI wasn't sure what this photo shows — check it"; continue; }
    let k = AI_KIND[a.type];
    if (k === "top" && !topSet.has(q)) k = "overview";            // one top view per house; other straight-down wide shots are overviews
    if (q.kind === "top" && k === "overview") k = "top";
    if (k === "square" && !a.chalk && q.kind !== "closeup") k = q.kind;
    if (k === "closeup" && q.kind === "closeup") { q.ai = 1; q.why += " · the AI agrees"; continue; }
    if (k === q.kind) { q.ai = 1; q.why += " · the AI agrees"; continue; }
    q.why = `The AI saw ${AI_SAY[a.type]}` + (q.kind ? ` (the flight data and picture check said ${KIND_LABEL[q.kind] || q.kind})` : ""); q.kind = k; q.ai = 1; if (k === "square") q.aiSq = 1; }
  // 2) double-check against your sorted photos from other jobs
  let changed = 0;
  if (opts.matcher) for (const q of P) { if (q.ai) continue; const m = opts.matcher.match(q.f, q.g.pitch); if (!m || m.kind === q.kind) continue;
    const big = opts.matcher.size >= 100; if (m.share >= (big ? .62 : .7) && m.n >= (big ? 4 : 5) && !(q.kind === "top" && m.kind === "overview")) { q.why = `Matched ${m.n} of 7 similar photos from your other jobs (${KIND_LABEL[m.kind]}) — the rules said ${KIND_LABEL[q.kind]}`; q.kind = m.kind; q.matched = 1; changed++; } }
  // 3b) which side of the roof each roof photo is on
  //  - vents, pipes and other details: the spot the camera was aimed at, compared with the middle of the house (you circle around them, so the camera direction says little)
  //  - shingle photos: the direction the camera faced; then photos taken in one quick run (same way, seconds apart) share a side, so a stray one follows the rest
  const tgtB = q => { const c = centers[bldOf(q)]; if (q.tx == null || !c) return null; const d = Math.hypot(q.tx - c.x, q.ty - c.y); return { b: bearing(q.tx - c.x, q.ty - c.y), d }; };
  const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const roofKinds = new Set(["slope", "closeup", "square"]);
  // the AI found it on the top view: the side is the way that roof surface slopes down (the most reliable answer, whatever angle the photo was taken from)
  for (const q of P) { const sp = opts.useAI === false ? null : q.p.aiSpot, tq = sp && P.find(o => o.p.id === sp.top);
    if (!sp || sp.down == null || sp.conf < .5 || !tq || !isFinite(tq.g.yaw)) continue;
    q.face = (tq.g.yaw + sp.down + 360) % 360; q.spotted = 1; q.faceWhy = `the AI found it on the top view, on roof that slopes down toward the ${dirName(q.face)} (${Math.round(sp.conf * 100)}% sure${sp.note ? " — " + sp.note : ""})`; q.check = ""; }
  for (const q of P) { if (q.kind !== "metals" && q.kind !== "flashing") continue; if (q.spotted) continue; const t = tgtB(q); if (!t) continue;
    const lm = learned.element && learned.element !== "aim" && SIDE_FN[learned.element](q) != null ? learned.element : null;
    if (aiFacing(q) && angled(q) && !lm) { q.face = byFace(q); q.faceWhy = `the camera faced ${dirName((q.g.yaw + 360) % 360)} and the AI saw the roof ${aiFacing(q) === "toward" ? "facing the camera" : "sloping away from it"}, so this side faces ${dirName(q.face)}`; if (t.d > 4.5 && angDiff(q.face, t.b) > 135) q.check = "The AI's view and the spot it was aimed at point to different sides — check which side it's on"; continue; }
    const nearMid = !lm && t.d < 4.5 && byFace(q) != null; if (nearMid) { q.face = byFace(q); q.faceWhy = `aimed near the middle of the roof (${t.d.toFixed(1)} m), so going by the way the camera faced: the side it looked at faces ${dirName(q.face)}`; if (t.d < 2.5 && angDiff(q.face, t.b) > 90) q.check = "Aimed at the middle of the roof — check which side it's on"; continue; }
    q.face = lm ? SIDE_FN[lm](q) : t.b; q.faceWhy = lm ? `going by ${SIDE_WHY[lm]} — your corrections showed that works best for vents and pipes` : `aimed at the ${dirName(t.b)} part of the roof`; if (angled(q) && angDiff(t.b, byFace(q)) > 120) q.check = "The spot it was aimed at and the way the camera faced point to different sides — check which side it's on"; }
  const seq = P.filter(q => roofKinds.has(q.kind) && q.t && faceOf(q) != null).sort((a, b) => a.t - b.t), runs = [];
  for (const q of seq) { const r = runs[runs.length - 1], last = r && r[r.length - 1];
    if (last && q.t - last.t <= 25000 && (!angled(q) || !angled(last) || angDiff(q.g.yaw, last.g.yaw) <= 35)) r.push(q); else runs.push([q]); }
  for (const r of runs) { if (r.length < 2) continue; const votes = {}; r.forEach(q => { const sl = slopeName(q) || "?"; votes[sl] = (votes[sl] || 0) + 1; });
    const [top, n] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]; if (top === "?") continue;
    if (n / r.length >= .6) { const ref = r.find(q => slopeName(q) === top), f = faceOf(ref); r.forEach(q => { if (slopeName(q) !== top && !q.spotted) { q.face = f; q.faceWhy = `taken in the same quick run as ${n} other ${top} photos`; } }); }
    else r.filter(q => !q.spotted).forEach(q => q.check = "Photos taken around this one point different ways — check which side it's on"); }
  // shingle photos where the camera direction and the aim point disagree a lot
  for (const q of seq) { const t = tgtB(q); if (t && t.d > 4 && angled(q) && !q.check && q.face == null && !q.spotted && angDiff(t.b, faceOf(q)) > 110) q.check = "Camera direction and position point to different sides — check which side it's on"; }
  // 3) test squares vs close-ups: on each slope, the wider shots are the test-area photos and the tight ones are the close-ups.
  //    "Wider" is judged by how much roof fits in the frame: height ÷ lens zoom when the drone saved them, otherwise the number of shingle rows in the picture.
  // split into a wide group and a tight group (Otsu's method on the log scale: the cut that keeps each group tightest)
  const twoGroups = vals => { const srt = vals.map(v => Math.log(v)).sort((a, b) => a - b), n = srt.length; let best = null;
    for (let i = 1; i < n; i++) { if (n - i > Math.ceil(n * .6)) continue; const lo = srt.slice(0, i), hi = srt.slice(i), m1 = lo.reduce((a, b) => a + b, 0) / lo.length, m2 = hi.reduce((a, b) => a + b, 0) / hi.length;
      const sp = [...lo.map(x => (x - m1) ** 2), ...hi.map(x => (x - m2) ** 2)].reduce((a, b) => a + b, 0), ratio = Math.exp(m2 - m1);
      if (ratio >= 1.35 && Math.exp(srt[i] - srt[i - 1]) >= 1.04 && (!best || sp < best.sp)) best = { sp, cut: (srt[i - 1] + srt[i]) / 2, ratio }; }
    return best; };
  const measures = [
    { ok: q => q.reach != null, val: q => q.reach, why: "Covers more of the roof than the other close-ups (height, tilt and lens)" },
    { ok: q => q.f.rows > 1, val: q => q.f.rows, why: "Shows more shingle rows than the other close-ups" },
    { ok: q => isFinite(q.g.alt) && q.g.alt > 0 && (q.g.f35 || q.g.focal), val: q => q.g.alt / ((q.g.f35 || q.g.focal * 4.5) * (q.g.zoom || 1)), why: "Shows more of the roof than the other close-ups (height and lens zoom)" },
    { ok: q => isFinite(q.g.alt) && q.g.alt > 0, val: q => q.g.alt, why: "Taken higher than the other close-ups" },
  ];
  const hints = opts.hints || new Map();
  if (res) { const bySl = new Map(); P.filter(q => q.kind === "closeup" && !q.matched).forEach(q => { const k = slopeName(q) || "?"; if (!bySl.has(k)) bySl.set(k, []); bySl.get(k).push(q); });
    for (const list of bySl.values()) { if (list.length < 2) continue;
      const hinted = list.filter(q => hints.has(q.p.id));
      for (const m of measures) { const use = list.filter(m.ok); if (use.length < Math.max(2, list.length * .8)) continue;
        let g = null; if (hinted.some(m.ok)) { const sq = hinted.filter(q => m.ok(q) && hints.get(q.p.id) === "square").map(q => Math.log(m.val(q))), cl = hinted.filter(q => m.ok(q) && hints.get(q.p.id) === "closeup").map(q => Math.log(m.val(q)));
          const lo = cl.length ? Math.max(...cl) : null, hi = sq.length ? Math.min(...sq) : null; g = { cut: lo != null && hi != null ? (lo < hi ? (lo + hi) / 2 : hi - 1e-6) : hi != null ? hi - 1e-6 : lo + 1e-6, you: 1 }; }
        else g = twoGroups(use.map(m.val));
        if (!g) continue;
        use.forEach(q => { const wide = hints.has(q.p.id) ? hints.get(q.p.id) === "square" : Math.log(m.val(q)) > g.cut; if (wide) { q.kind = "square"; q.why = hints.has(q.p.id) ? "You set this one as a test-area photo" : g.you ? "Wider than the shot you set as a test-area photo" : m.why + " — the test-area photo"; } else q.why = hints.has(q.p.id) ? "You set this one as a close-up" : g.you ? "Tighter than the shots you set as test-area photos" : "Tight shingle close-up"; }); break; } } }
  // 4) the category name for each kind
  for (const q of P) {
    const pre = bpre(q), k = q.kind;
    if (res) {
      const sl = (k === "slope" || k === "closeup" || k === "square" || k === "metals") ? slopeName(q) : null, how = sl ? " — " + howFound(q) : "";
      const name = k === "top" ? "Top View" : k === "overview" ? "Overviews" : k === "side" ? "Side Views" : k === "metals" ? (sl ? sl + SEP + "Elements" : "Roof Metals") : k === "flashing" ? "Roof Metals" : k === "gutters" || k === "other" ? "Other Details"
        : k === "slope" ? (sl || "Roof Slopes (pick a side)") : k === "square" ? (sl ? sl + SEP + "Test Square" : "Test Squares (pick a side)") : (sl ? sl + SEP + "Close-ups" : "Roof Close-ups");
      C(q, name, q.why + (q.matched ? "" : how) + (!sl && ["slope", "closeup", "square", "metals"].includes(k) ? " — no flight data to tell which side" : ""));
    } else {
      const sec = roofSec(q), sp = sec ? sec + SEP : "Roof" + SEP;
      const name = k === "top" ? "Overview" : k === "overview" ? "Overviews" : k === "side" ? "Side Views" : k === "metals" || k === "flashing" ? sp + "Elements" : k === "gutters" ? sp + "Gutters" : k === "other" ? sp + "Anomalies" : k === "slope" ? sp + "Overview" : sp + "Close up Sequences";
      C(q, pre + name, q.why);
    }
  }
  const auto = new Map(out);
  if (opts.overrides) for (const [id, cat] of opts.overrides) if (out.has(id)) { out.set(id, cat); why.set(id, "You moved this one"); }
  // order: categories in report order; side views one per direction first
  const order = [];
  const sideKey = q => { const c = centers[bldOf(q)]; if (q.x == null || !c) return 999; const b = bearing(q.x - c.x, q.y - c.y); return res ? (front == null ? 0 : (360 - ((b - front + 360) % 360)) % 360) : (315 - b + 360) % 360; };
  const byCat = new Map(); for (const q of sorted) { const c = out.get(q.p.id); if (!byCat.has(c)) byCat.set(c, []); byCat.get(c).push(q); }
  for (const [c, list] of byCat) if (/Side Views$/.test(c)) {
    const used = new Set(), first = [];
    for (let s = 0; s < 8; s++) { let best = null, bd = 1e9; list.forEach(q => { if (used.has(q)) return; const k = sideKey(q); if (k === 999) return; const d = Math.min(Math.abs(k - s * 45), 360 - Math.abs(k - s * 45)); if (d < 22.5 && d < bd) { bd = d; best = q; } }); if (best) { used.add(best); first.push(best); } }
    byCat.set(c, [...first, ...list.filter(q => !used.has(q))]);
  }
  const rank = c => { const l = c.split(SEP).pop(); if (/Elements/.test(l) && /Slope/.test(c)) return 10 + ["Front Slope", "Right Slope", "Rear Slope", "Left Slope"].findIndex(x => c.includes(x)) + .3; const i = ["Top View", "Overview", "Overviews", "Side Views"].indexOf(l); if (i >= 0) return i; const sl = ["Front Slope", "Right Slope", "Rear Slope", "Left Slope"].findIndex(x => c.includes(x)); if (sl >= 0) return 10 + sl + (/Test Square/.test(c) ? .1 : /Close/.test(c) ? .2 : 0); if (/Roof Metals/.test(c)) return 20; if (/Other/.test(c)) return 30; return 15; };
  const cats = [...byCat.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true }));
  cats.forEach(c => byCat.get(c).forEach(q => order.push(q.p.id)));
  const checks = new Map(P.filter(q => q.check && out.has(q.p.id)).map(q => [q.p.id, q.check]));
  // everything the sorter knew about each photo, for the "Why?" view
  const facts = new Map(P.map(q => { const t = tgtB(q), f = q.f || {}, g = q.g || {};
    return [q.p.id, { cat: out.get(q.p.id), why: why.get(q.p.id), check: q.check || "", ai: q.aiSaw || "", spot: q.spotted ? q.faceWhy : "", kind: KIND_LABEL[q.kind] || q.kind,
      flight: geoOk(q) ? [isFinite(g.alt) ? `${g.alt} m up` : "", isFinite(g.pitch) ? `camera tilted ${Math.round(-g.pitch)}° down` : "", isFinite(g.yaw) ? `facing ${dirName((g.yaw + 360) % 360)} (${Math.round((g.yaw + 360) % 360)}°)` : "", g.f35 ? `${g.f35}mm lens` : ""].filter(Boolean).join(" · ") : "No flight data",
      place: q.x != null && centers[bldOf(q)] ? `drone ${Math.round(Math.hypot(q.x - centers[bldOf(q)].x, q.y - centers[bldOf(q)].y))} m ${dirName(bearing(q.x - centers[bldOf(q)].x, q.y - centers[bldOf(q)].y))} of the middle of the house` + (t ? ` · aimed ${t.d.toFixed(1)} m ${dirName(t.b)} of the middle` : "") : "",
      side: faceOf(q) != null && ["slope", "closeup", "square", "metals"].includes(q.kind) ? `${slopeName(q) || roofSec(q) || ""} — ${howFound(q)}` : "",
      reach: q.reach != null ? `covers about ${(q.reach * 36).toFixed(1)} m of roof across` : "",
      picture: f.v ? [`${Math.round((f.green || 0) * 100)}% grass/trees`, `${Math.round((f.sky || 0) * 100)}% sky at the top`, `${Math.round((f.gray || 0) * 100)}% roof-coloured`, f.rows ? `about ${f.rows} shingle rows` : "", (f.blob || 0) > .008 || (f.white || 0) > .0062 ? "an object (vent/pipe) found" : ""].filter(Boolean).join(" · ") : "",
      time: q.t ? new Date(q.t).toISOString().slice(11, 19) : "",
      auto: auto.get(q.p.id) || "", group: q.kind === "metals" || q.kind === "flashing" ? "element" : "shingle",
      sides: Object.fromEntries(Object.entries(SIDE_FN).map(([k, fn]) => { const b = fn(q), sl = b == null ? null : nameSide(b); return [k, sl]; }).filter(([, v]) => v)) }]; }));
  return { facts, frontId: frontQ?.p.id || null, checks, changed, cats: cats.map(c => ({ cat: c, ids: byCat.get(c).map(q => q.p.id) })), order, why, front: front == null ? null : dirName(front), geoCount: withGeo.length, buildings: multi ? centers.length : 1 };
}
