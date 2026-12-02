// Pulls your Discogs collection into data/collection.json, caches cover art and
// pressing photos, and works out which photos show the disc and the centre labels.
// Usage: DISCOGS_USERNAME=you DISCOGS_TOKEN=xxxx node scripts/sync-discogs.mjs
// Node 20+. Run `npm install` once first (one small dependency: jpeg-js).
import { readFile, writeFile, mkdir, access, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { analyze, averageColor, resizeJpeg } from "./image-tools.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const USER = process.env.DISCOGS_USERNAME;
const TOKEN = process.env.DISCOGS_TOKEN;
const UA = "VinylCrate/2.0 +https://github.com";
const PHOTO_VERSION = 2;        // bump to re-analyse every release's photos
const MAX_PHOTOS = 12;          // per release
if (!USER) { console.error("Set DISCOGS_USERNAME"); process.exit(1); }
if (!TOKEN) console.warn("No DISCOGS_TOKEN: Discogs only shares pressing photos with signed-in requests, so discs will be drawn from the pressing notes.");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => access(p).then(() => true, () => false);
const headers = { "User-Agent": UA, ...(TOKEN ? { Authorization: `Discogs token=${TOKEN}` } : {}) };
const cleanName = (s) => String(s || "").replace(/\s\(\d+\)$/, "").replace(/\*$/, "").trim();
const rel = (...p) => join(ROOT, ...p);

async function api(path, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch("https://api.discogs.com" + path, { headers });
    if (res.status === 429) { console.log("Rate limited, waiting 60s…"); await sleep(60_000); continue; }
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${path}`);
    const left = Number(res.headers.get("x-discogs-ratelimit-remaining") ?? 60);
    if (left < 4) await sleep(15_000); else await sleep(TOKEN ? 1100 : 2500);
    return res.json();
  }
  throw new Error("Gave up on " + path);
}
async function download(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (res.status === 429) { await sleep(20_000); continue; }
      if (!res.ok) throw new Error(res.status + "");
      await sleep(250);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) { if (i === 2) throw e; await sleep(2000); }
  }
}
async function readJSON(p, fallback) { try { return JSON.parse(await readFile(p, "utf8")); } catch { return fallback; } }

const prev = await readJSON(rel("data/collection.json"), { records: [] });
const cache = new Map(prev.records.map((r) => [r.id, r]));
const overrides = await readJSON(rel("data/overrides.json"), {});
await mkdir(rel("covers/thumbs"), { recursive: true });
await mkdir(rel("discs"), { recursive: true });
const ownFiles = new Set((await readdir(rel("discs")).catch(() => [])).map((f) => f.toLowerCase()));

// Custom collection fields: a field named like "Signed" marks signed copies; "Notes" is shown on the record.
let signedField = null, notesField = null;
try {
  const { fields = [] } = await api(`/users/${encodeURIComponent(USER)}/collection/fields`);
  signedField = fields.find((f) => /sign/i.test(f.name))?.id ?? null;
  notesField = fields.find((f) => /note/i.test(f.name))?.id ?? null;
} catch (e) { console.warn("Could not read custom fields:", e.message); }

const items = [];
for (let page = 1, pages = 1; page <= pages; page++) {
  const data = await api(`/users/${encodeURIComponent(USER)}/collection/folders/0/releases?per_page=100&page=${page}&sort=added&sort_order=desc`);
  pages = data.pagination?.pages || 1;
  items.push(...(data.releases || []));
  console.log(`Page ${page}/${pages}: ${items.length} records`);
}

// Turn a photo choice ("d3", "own", "own-b") into a stored, cropped image.
async function materialise(id, role, key, photos, cropOverride) {
  if (!key || key === "none") return null;
  const target = `covers/${id}-${role}.jpg`;
  let p;
  if (key === "own" || key === "own-b") p = photos.find((x) => x.key === key);
  else p = photos.find((x) => x.key === key);
  if (!p) return null;
  const marker = `${key}`;
  const prevRec = cache.get(id)?.[role];
  if (!(await exists(rel(target))) || prevRec?.key !== marker) {
    try {
      const raw = p.local ? await readFile(rel(p.local)) : await download(p.uri);
      const small = resizeJpeg(raw, 900);
      await writeFile(rel(target), small.buf);
    } catch (e) { console.warn(`  could not fetch ${role} photo for ${id}:`, e.message); return null; }
  }
  return { key: marker, src: target, w: p.w, h: p.h, crop: cropOverride || p.crop, auto: !cropOverride };
}

await mkdir(rel("covers"), { recursive: true });
const seen = new Set();
const records = [];
for (const it of items) {
  const b = it.basic_information || {};
  if (seen.has(b.id)) continue;
  seen.add(b.id);
  const old = cache.get(b.id) || {};
  const o = overrides[String(b.id)] || {};
  const fmt = b.formats || [];
  const fieldVal = (id) => (it.notes || []).find((n) => n.field_id === id)?.value?.trim() || "";
  const notes = notesField ? fieldVal(notesField) : "";
  const signedVal = signedField ? fieldVal(signedField) : "";
  const signed = /^(y|yes|true|signed|1|✓)/i.test(signedVal) || /\bsigned\b/i.test(notes);
  const name = `${cleanName(b.artists?.[0]?.name)} – ${b.title}`;

  // Release details + photo analysis, cached until PHOTO_VERSION changes.
  let detail = old.photoVersion === PHOTO_VERSION && old.tracklist ? old : null;
  if (!detail) {
    detail = { photos: [] };
    try {
      const r = await api(`/releases/${b.id}`);
      detail = {
        tracklist: (r.tracklist || []).filter((t) => (t.type_ || "track") === "track").map((t) => ({ position: t.position, title: t.title, duration: t.duration })),
        country: r.country || "",
        released: r.released_formatted || r.released || "",
        uri: r.uri || "",
        matrix: (r.identifiers || []).filter((i) => /matrix|runout/i.test(i.type)).map((i) => ({ value: i.value, side: i.description || "" })).slice(0, 8),
        pressingNotes: [r.notes, ...(r.formats || []).map((f) => f.text)].filter(Boolean).join(" · ").slice(0, 600),
        photos: [],
      };
      const imgs = (r.images || []).slice(0, MAX_PHOTOS);
      for (let n = 0; n < imgs.length; n++) {
        const im = imgs[n];
        if (n === 0 && im.type === "primary") continue; // that's the cover
        const thumb = `covers/thumbs/${b.id}-d${n}.jpg`;
        try {
          const buf = await download(im.uri150 || im.uri);
          await writeFile(rel(thumb), buf);
          const a = analyze(buf);
          detail.photos.push({ key: "d" + n, uri: im.uri, thumb, w: im.width || a.width, h: im.height || a.height, kind: a.kind, score: a.score, crop: a.crop });
        } catch (e) { console.warn("  photo failed:", e.message); }
      }
      console.log(`  ${name}: ${detail.photos.length} photos (${detail.photos.filter((p) => p.kind === "disc").length} disc, ${detail.photos.filter((p) => p.kind === "label").length} label)`);
    } catch (e) { console.warn("  no details for", b.id, e.message); }
    detail.photoVersion = PHOTO_VERSION;
  }

  // Your own photos: discs/<release id>.jpg (side A) and discs/<release id>-b.jpg (side B).
  const photos = (detail.photos || []).filter((p) => !p.key.startsWith("own"));
  for (const [key, file] of [["own", `${b.id}.jpg`], ["own-b", `${b.id}-b.jpg`]]) {
    const alt = file.replace(".jpg", ".jpeg");
    const f = ownFiles.has(file) ? file : ownFiles.has(alt) ? alt : null;
    if (!f) continue;
    try {
      const raw = await readFile(rel("discs", f));
      const small = resizeJpeg(raw, 1200, 86);
      const local = `covers/${b.id}-${key}-src.jpg`;
      await writeFile(rel(local), small.buf);
      const thumb = `covers/thumbs/${b.id}-${key}.jpg`;
      await writeFile(rel(thumb), resizeJpeg(small.buf, 220).buf);
      const a = analyze(small.buf);
      photos.unshift({ key, local, thumb, w: small.width, h: small.height, kind: "disc", score: a.score, crop: a.crop });
      console.log(`  ${name}: using your photo ${f}`);
    } catch (e) { console.warn(`  could not read discs/${f}:`, e.message, "(use .jpg photos)"); }
  }

  // Pick photos for each role: your choice in overrides, else your own photo, else the best auto match.
  const discs = photos.filter((p) => p.kind === "disc").sort((x, y) => y.score - x.score);
  const labels = photos.filter((p) => p.kind === "label");
  const pick = (role, auto) => (o[role] !== undefined ? o[role] : auto?.key);
  const ownA = photos.find((p) => p.key === "own"), ownB = photos.find((p) => p.key === "own-b");
  const disc = await materialise(b.id, "disc", pick("disc", ownA || discs[0]), photos, o.discCrop);
  const discB = await materialise(b.id, "discB", pick("discB", ownB), photos, o.discBCrop);
  const labelA = await materialise(b.id, "labelA", pick("labelA", labels[0]), photos, o.labelACrop);
  const labelB = await materialise(b.id, "labelB", pick("labelB", labels[1]), photos, o.labelBCrop);

  // Cover art.
  let cover = null, coverColor = old.coverColor || null;
  const coverPath = rel("covers", `${b.id}.jpg`);
  if (await exists(coverPath)) cover = `covers/${b.id}.jpg`;
  else if (b.cover_image && !/spacer\.gif/.test(b.cover_image)) {
    try { await writeFile(coverPath, resizeJpeg(await download(b.cover_image), 700).buf); cover = `covers/${b.id}.jpg`; }
    catch (e) { console.warn("  cover failed for", b.id, e.message); }
  }
  if (cover && !coverColor) coverColor = averageColor(await readFile(coverPath));

  records.push({
    id: b.id,
    artist: (b.artists || []).map((a) => cleanName(a.name) + (a.join && a.join !== "," ? ` ${a.join}` : "")).join(", ").replace(/\s+,/g, ",") || "Unknown artist",
    title: b.title,
    year: b.year || 0,
    label: cleanName(b.labels?.[0]?.name),
    catno: b.labels?.[0]?.catno || "",
    formatText: fmt.map((f) => f.text).filter(Boolean).join(", "),
    descriptions: [...new Set(fmt.flatMap((f) => [Number(f.qty) > 1 ? `${f.qty}×${f.name}` : null, ...(f.descriptions || [])]).filter(Boolean))],
    discCount: fmt.filter((f) => /vinyl/i.test(f.name)).reduce((n, f) => n + (Number(f.qty) || 1), 0) || 1,
    genres: b.genres || [],
    styles: b.styles || [],
    cover, coverColor,
    signed, notes,
    rating: it.rating || 0,
    added: it.date_added || "",
    ...detail,
    photos,
    disc, discB, labelA, labelB,
  });
}

// Simple fields from overrides (signed, notes, vinyl, color...) are baked in too; the browser also applies them.
const ROLE_KEYS = new Set(["disc", "discB", "labelA", "labelB", "discCrop", "discBCrop", "labelACrop", "labelBCrop"]);
for (const r of records) for (const [k, v] of Object.entries(overrides[String(r.id)] || {})) if (!ROLE_KEYS.has(k)) r[k] = v;

await writeFile(rel("data/collection.json"), JSON.stringify({ username: USER, updated: new Date().toISOString(), records }, null, 1));
const withDisc = records.filter((r) => r.disc).length, withLabel = records.filter((r) => r.labelA).length;
console.log(`Wrote ${records.length} records (${records.filter((r) => r.signed).length} signed, ${withDisc} with a disc photo, ${withLabel} with label photos).`);
