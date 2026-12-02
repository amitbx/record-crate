// Small pure-JS image helpers for the sync: decode, resize, average colour,
// and "is this photo a record or a centre label, and where is the circle?"
import jpeg from "jpeg-js";

export function decode(buf) {
  return jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 2048, maxResolutionInMP: 200, formatAsRGBA: true });
}

// Box-filter downscale so the longest side is <= max, re-encoded as JPEG.
export function resizeJpeg(buf, max = 900, quality = 84) {
  const img = decode(buf);
  const s = Math.min(1, max / Math.max(img.width, img.height));
  if (s === 1 && buf.length < 400_000) return { buf, width: img.width, height: img.height };
  const w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s));
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y / s), y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) / s)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x / s), x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) / s)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * img.width + xx) * 4; r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
      }
      const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { buf: jpeg.encode({ data: out, width: w, height: h }, quality).data, width: w, height: h };
}

// Sample the image into a small grid of averaged cells (aspect preserved).
function grid(img, N = 72) {
  const s = N / Math.max(img.width, img.height);
  const gw = Math.max(8, Math.round(img.width * s)), gh = Math.max(8, Math.round(img.height * s));
  const g = new Float32Array(gw * gh * 3);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const x0 = Math.floor((x / gw) * img.width), x1 = Math.max(x0 + 1, Math.floor(((x + 1) / gw) * img.width));
    const y0 = Math.floor((y / gh) * img.height), y1 = Math.max(y0 + 1, Math.floor(((y + 1) / gh) * img.height));
    let r = 0, gg = 0, b = 0, n = 0;
    const step = Math.max(1, Math.floor((x1 - x0) / 4));
    for (let yy = y0; yy < y1; yy += step) for (let xx = x0; xx < x1; xx += step) {
      const i = (yy * img.width + xx) * 4; r += img.data[i]; gg += img.data[i + 1]; b += img.data[i + 2]; n++;
    }
    const o = (y * gw + x) * 3; g[o] = r / n; g[o + 1] = gg / n; g[o + 2] = b / n;
  }
  return { g, gw, gh };
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function averageColor(buf) {
  try {
    const { g } = grid(decode(buf), 32);
    let r = 0, gg = 0, b = 0; const n = g.length / 3;
    for (let i = 0; i < g.length; i += 3) { r += g[i]; gg += g[i + 1]; b += g[i + 2]; }
    return "#" + [r, gg, b].map((v) => Math.round(v / n).toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

// Radial statistics around a centre: per-ring mean colour and spread.
function rings(G, cx, cy, maxR, nb) {
  const { g, gw, gh } = G;
  const sum = new Float64Array(nb * 3), sq = new Float64Array(nb), cnt = new Float64Array(nb);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (d >= maxR) continue;
    const b = Math.min(nb - 1, Math.floor((d / maxR) * nb)), o = (y * gw + x) * 3;
    sum[b * 3] += g[o]; sum[b * 3 + 1] += g[o + 1]; sum[b * 3 + 2] += g[o + 2];
    sq[b] += g[o] * g[o] + g[o + 1] * g[o + 1] + g[o + 2] * g[o + 2]; cnt[b]++;
  }
  const mean = [], std = [];
  for (let b = 0; b < nb; b++) {
    const n = cnt[b] || 1, m = [sum[b * 3] / n, sum[b * 3 + 1] / n, sum[b * 3 + 2] / n];
    mean.push(m);
    std.push(Math.sqrt(Math.max(0, sq[b] / n - (m[0] ** 2 + m[1] ** 2 + m[2] ** 2))));
  }
  return { mean, std, cnt };
}

function bandStats(G, cx, cy, r0, r1) {
  const { g, gw, gh } = G; let s = [0, 0, 0], q = 0, n = 0;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (d < r0 || d >= r1) continue;
    const o = (y * gw + x) * 3; s[0] += g[o]; s[1] += g[o + 1]; s[2] += g[o + 2];
    q += g[o] ** 2 + g[o + 1] ** 2 + g[o + 2] ** 2; n++;
  }
  if (!n) return null;
  const m = s.map((v) => v / n);
  return { mean: m, std: Math.sqrt(Math.max(0, q / n - (m[0] ** 2 + m[1] ** 2 + m[2] ** 2))) };
}

// Returns { kind: "disc" | "label" | "other", score, crop: [cx, cy, r] }.
// crop is normalised: cx, cy as fractions of width/height, r as a fraction of the shorter side.
export function analyze(buf) {
  let img;
  try { img = decode(buf); } catch { return { kind: "other", score: 0, crop: [0.5, 0.5, 0.5], width: 0, height: 0 }; }
  const G = grid(img), { gw, gh } = G, short = Math.min(gw, gh), nb = 26;
  // global spread
  let gs = [0, 0, 0], gq = 0; const N = gw * gh;
  for (let i = 0; i < G.g.length; i += 3) { gs[0] += G.g[i]; gs[1] += G.g[i + 1]; gs[2] += G.g[i + 2]; gq += G.g[i] ** 2 + G.g[i + 1] ** 2 + G.g[i + 2] ** 2; }
  const gm = gs.map((v) => v / N), gstd = Math.sqrt(Math.max(1, gq / N - (gm[0] ** 2 + gm[1] ** 2 + gm[2] ** 2)));

  // 1. Find the centre that makes the picture most rotationally symmetric.
  let best = null;
  for (let fx = 0.3; fx <= 0.701; fx += 0.025) for (let fy = 0.3; fy <= 0.701; fy += 0.025) {
    const cx = fx * gw, cy = fy * gh, maxR = Math.min(cx, gw - cx, cy, gh - cy);
    if (maxR < short * 0.25) continue;
    const R = rings(G, cx, cy, maxR, nb);
    // Within-ring spread vs. total spread inside the circle: a centred round object
    // varies a lot from ring to ring but little around each ring.
    let ws = 0, wn = 0, cs = [0, 0, 0], cq = 0;
    for (let b = 0; b < nb; b++) {
      const n = R.cnt[b]; if (!n) continue;
      if (b > 0) ws += R.std[b] ** 2 * n;
      wn += n; cs[0] += R.mean[b][0] * n; cs[1] += R.mean[b][1] * n; cs[2] += R.mean[b][2] * n;
      cq += (R.std[b] ** 2 + R.mean[b][0] ** 2 + R.mean[b][1] ** 2 + R.mean[b][2] ** 2) * n;
    }
    const cm = cs.map((v) => v / wn), cvar = Math.max(1, cq / wn - (cm[0] ** 2 + cm[1] ** 2 + cm[2] ** 2));
    const content = Math.sqrt(cvar);
    const roundness = content < 28 ? 0 : 1 - Math.sqrt(ws / wn / cvar);
    const score = roundness + 0.15 * (maxR / (short / 2));
    if (!best || score > best.score) best = { score, roundness, cx, cy, maxR, R };
  }
  const { cx, cy, maxR, R, roundness } = best;

  // 2. Find circular edges: peaks of colour change between rings.
  const binW = maxR / nb, edges = [];
  for (let b = 2; b < nb - 1; b++) {
    const d = dist(R.mean[b + 1], R.mean[b - 1]);
    edges.push({ b, d, r: (b + 0.5) * binW });
  }
  const peaks = edges.filter((e, i) => e.d > 22 && (!edges[i - 1] || e.d >= edges[i - 1].d) && (!edges[i + 1] || e.d >= edges[i + 1].d));
  const strong = peaks.filter((p) => p.d > 0.45 * Math.max(...peaks.map((q) => q.d), 1));
  const outer = strong.length ? strong[strong.length - 1] : null;
  const Rout = outer && outer.r > maxR * 0.3 ? outer.r : maxR;

  // 3. Disc or label? A record has a ring of fairly even vinyl and a centre label inside ~1/3 of its radius.
  const innerEdge = peaks.some((p) => p.r > Rout * 0.24 && p.r < Rout * 0.46);
  const B1 = bandStats(G, cx, cy, Rout * 0.52, Rout * 0.9), B0 = bandStats(G, cx, cy, 0, Rout * 0.26);
  const evenVinyl = B1 && B1.std / gstd < 0.5, labelContrast = B1 && B0 ? dist(B0.mean, B1.mean) : 0;
  let kind = "other";
  if (roundness > 0.45 && maxR > short * 0.36) kind = (innerEdge && labelContrast > 25) || (evenVinyl && labelContrast > 40) ? "disc" : "label";
  if (kind === "label" && (roundness < 0.55 || !outer)) kind = "other";

  // Pull the crop slightly inside the detected edge so no background shows around the rim.
  const r = Math.min(Rout, maxR) * (kind === "label" ? 0.965 : 0.975);
  return {
    kind, score: +roundness.toFixed(3),
    crop: [+(cx / gw).toFixed(4), +(cy / gh).toFixed(4), +(r / short).toFixed(4)],
    width: img.width, height: img.height,
  };
}
