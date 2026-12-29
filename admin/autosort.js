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
      if (ex) ifd(ex, (tag, ty, cnt, vo) => { if (tag === 0x9003 && cnt >= 19) { const o = u32(vo); let s = ""; for (let k = 0; k < 19; k++) s += String.fromCharCode(b[t + o + k]); out.time = s; } });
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
  g.v = 1; return g;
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
  return { green: green / N, gray: gray / N, sky: skyN ? sky / skyN : 0, odd: sd.length ? odd / sd.length : 0, blob: blobOf(oddM, 3.5, .35, 3), white: blobOf(whM, 5, .25, 2), v: 2 };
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
    q.metal = q.roof && (q.f.blob > .012 || q.f.white > .0062);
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
  if (front == null) { const c = centers[0], first = sorted.find(q => !q.roof && !q.nadir && q.x != null); front = first && c ? bearing(first.x - c.x, first.y - c.y) : null; }
  const out = new Map(), why = new Map(), C = (q, cat, w) => { out.set(q.p.id, cat); why.set(q.p.id, w); };
  const bpre = q => { const n = bName(bldOf(q)); return n ? n + SEP : ""; };
  const relOf = q => { const c = centers[bldOf(q)]; if (q.tx == null || !c) return null; return bearing(q.tx - c.x, q.ty - c.y); };
  const angled = q => isFinite(q.g.pitch) && q.g.pitch > -75 && isFinite(q.g.yaw);
  const faceOf = q => { if (angled(q)) return (q.g.yaw + 180 + 360) % 360; const c = centers[bldOf(q)]; if (q.x == null || !c) return null; return bearing(q.x - c.x, q.y - c.y); };
  const howFound = q => angled(q) ? `camera looking ${dirName((q.g.yaw + 360) % 360)}, so this side faces ${dirName(faceOf(q))}` : `taken over the ${dirName(faceOf(q))} side of the roof`;
  const slopeName = q => { const b = faceOf(q); if (b == null || front == null) return null; const rel = (b - front + 360) % 360; return rel < 45 || rel >= 315 ? "Front Slope" : rel < 135 ? "Left Slope" : rel < 225 ? "Rear Slope" : "Right Slope"; };
  const roofSec = q => { const b = faceOf(q); return b == null ? null : `${dirName(b)} Roof`; };
  // wide shots straight down: the one showing the most roof near the middle is the top view
  const wideNadir = P.filter(q => !q.roof && q.nadir), slopeShots = P.filter(q => !q.roof && q.f.gray > .68 && !(q.f.sky > .12)), topCands = wideNadir.filter(q => !slopeShots.includes(q));
  const tops = new Map(); topCands.forEach(q => { const i = bldOf(q), cur = tops.get(i), c = centers[i], dist = q.x != null && c ? Math.hypot(q.x - c.x, q.y - c.y) : 0, sc = q.f.gray - dist / 200; if (!cur || sc > cur.sc) tops.set(i, { q, sc }); });
  const topSet = new Set([...tops.values()].map(v => v.q));
  for (const q of P) {
    const pre = bpre(q);
    if (topSet.has(q)) { C(q, pre + (res ? "Top View" : "Overview"), "Straight down, whole roof in view"); continue; }
    if (!q.roof && q.nadir && !slopeShots.includes(q)) { C(q, pre + "Overviews", "Wide shot straight down"); continue; }
    if (!q.roof && !q.nadir && !slopeShots.includes(q)) { const far = q.f.sky > .35 || (q.x != null && centers[bldOf(q)] && Math.hypot(q.x - centers[bldOf(q)].x, q.y - centers[bldOf(q)].y) > 70); C(q, pre + (far ? "Overviews" : "Side Views"), far ? "Wide angled shot with the horizon" : "Angled shot of the building"); continue; }
    if (q.roof && isFinite(q.g.pitch) && q.g.pitch > -35 && res) { C(q, "Other Details", "Close angled shot (trim, siding or edge)"); continue; }
    if (q.metal) { if (res) C(q, "Roof Metals", "Vent, pipe, skylight or flashing found"); else { const s = roofSec(q); C(q, pre + (s ? s + SEP : "") + "Elements", "Vent, pipe, skylight or flashing found"); } continue; }
    if (q.roof && !q.nadir && q.f.sky > .04 && res) { C(q, "Other Details", "Close angled shot (trim, siding or edge)"); continue; }
    // roof close-ups and slope photos
    if (res) { const s = slopeName(q); const isSlope = slopeShots.includes(q); if (s) C(q, isSlope ? s : s + SEP + "Close-ups", (isSlope ? "Roof slope" : "Shingle close-up") + " — " + howFound(q)); else C(q, isSlope ? "Roof Slopes (pick a side)" : "Roof Close-ups", isSlope ? "Roof slope from above — no flight data to tell which side" : "Shingle close-up — no flight data to tell which slope"); }
    else { const s = roofSec(q); C(q, pre + (s ? s + SEP : "Roof" + SEP) + (slopeShots.includes(q) ? "Overview" : "Close up Sequences"), "Roof close-up"); }
  }
  // order: categories in report order; side views one per direction first
  const order = [];
  const sideKey = q => { const c = centers[bldOf(q)]; if (q.x == null || !c) return 999; const b = bearing(q.x - c.x, q.y - c.y); return res ? (front == null ? 0 : (360 - ((b - front + 360) % 360)) % 360) : (315 - b + 360) % 360; };
  const byCat = new Map(); for (const q of sorted) { const c = out.get(q.p.id); if (!byCat.has(c)) byCat.set(c, []); byCat.get(c).push(q); }
  for (const [c, list] of byCat) if (/Side Views$/.test(c)) {
    const used = new Set(), first = [];
    for (let s = 0; s < 8; s++) { let best = null, bd = 1e9; list.forEach(q => { if (used.has(q)) return; const k = sideKey(q); if (k === 999) return; const d = Math.min(Math.abs(k - s * 45), 360 - Math.abs(k - s * 45)); if (d < 22.5 && d < bd) { bd = d; best = q; } }); if (best) { used.add(best); first.push(best); } }
    byCat.set(c, [...first, ...list.filter(q => !used.has(q))]);
  }
  const rank = c => { const l = c.split(SEP).pop(); const i = ["Top View", "Overview", "Overviews", "Side Views"].indexOf(l); if (i >= 0) return i; const sl = ["Front Slope", "Right Slope", "Rear Slope", "Left Slope"].findIndex(x => c.includes(x)); if (sl >= 0) return 10 + sl; if (/Roof Metals/.test(c)) return 20; if (/Other/.test(c)) return 30; return 15; };
  const cats = [...byCat.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, undefined, { numeric: true }));
  cats.forEach(c => byCat.get(c).forEach(q => order.push(q.p.id)));
  return { cats: cats.map(c => ({ cat: c, ids: byCat.get(c).map(q => q.p.id) })), order, why, front: front == null ? null : dirName(front), geoCount: withGeo.length, buildings: multi ? centers.length : 1 };
}
