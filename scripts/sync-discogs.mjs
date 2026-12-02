// Pulls your Discogs collection into data/collection.json and caches cover art in covers/.
// Usage: DISCOGS_USERNAME=you DISCOGS_TOKEN=xxxx node scripts/sync-discogs.mjs
// Node 20+, no dependencies. Respects Discogs rate limits (60 req/min with a token).
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const USER = process.env.DISCOGS_USERNAME;
const TOKEN = process.env.DISCOGS_TOKEN;
const UA = "VinylCrate/1.0 +https://github.com";
if (!USER) { console.error("Set DISCOGS_USERNAME"); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => access(p).then(() => true, () => false);
const headers = { "User-Agent": UA, ...(TOKEN ? { Authorization: `Discogs token=${TOKEN}` } : {}) };
const cleanName = (s) => String(s || "").replace(/\s\(\d+\)$/, "").replace(/\*$/, "").trim();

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

async function readJSON(p, fallback) { try { return JSON.parse(await readFile(p, "utf8")); } catch { return fallback; } }

const prev = await readJSON(join(ROOT, "data/collection.json"), { records: [] });
const cache = new Map(prev.records.map((r) => [r.id, r]));
const overrides = await readJSON(join(ROOT, "data/overrides.json"), {});

// Custom collection fields: a field named like "Signed" marks signed copies; "Notes" is shown on the record.
let signedField = null, notesField = null;
try {
  const { fields = [] } = await api(`/users/${encodeURIComponent(USER)}/collection/fields`);
  signedField = fields.find((f) => /sign/i.test(f.name))?.id ?? null;
  notesField = fields.find((f) => /note/i.test(f.name))?.id ?? null;
} catch (e) { console.warn("Could not read custom fields:", e.message); }

// Page through folder 0 (= All).
const items = [];
for (let page = 1, pages = 1; page <= pages; page++) {
  const data = await api(`/users/${encodeURIComponent(USER)}/collection/folders/0/releases?per_page=100&page=${page}&sort=added&sort_order=desc`);
  pages = data.pagination?.pages || 1;
  items.push(...(data.releases || []));
  console.log(`Page ${page}/${pages}: ${items.length} records`);
}

await mkdir(join(ROOT, "covers"), { recursive: true });
const seen = new Set();
const records = [];
for (const it of items) {
  const b = it.basic_information || {};
  if (seen.has(b.id)) continue; // duplicate copies of the same release show once
  seen.add(b.id);
  const old = cache.get(b.id) || {};
  const fmt = b.formats || [];
  const fieldVal = (id) => (it.notes || []).find((n) => n.field_id === id)?.value?.trim() || "";
  const notes = notesField ? fieldVal(notesField) : "";
  const signedVal = signedField ? fieldVal(signedField) : "";
  const signed = /^(y|yes|true|signed|1|✓)/i.test(signedVal) || /\bsigned\b/i.test(notes);

  // Release details (tracklist, country, url) only for records we haven't fetched before.
  let detail = old.tracklist ? old : null;
  if (!detail) {
    try {
      const rel = await api(`/releases/${b.id}`);
      detail = {
        tracklist: (rel.tracklist || []).filter((t) => (t.type_ || "track") === "track").map((t) => ({ position: t.position, title: t.title, duration: t.duration })),
        country: rel.country || "",
        released: rel.released_formatted || rel.released || "",
        uri: rel.uri || "",
      };
      console.log("  details:", cleanName(b.artists?.[0]?.name), "–", b.title);
    } catch (e) { console.warn("  no details for", b.id, e.message); detail = {}; }
  }

  // Cache cover art locally so the site never hotlinks Discogs.
  let cover = old.cover || null;
  const coverPath = join(ROOT, "covers", `${b.id}.jpg`);
  if (b.cover_image && !/spacer\.gif/.test(b.cover_image) && !(await exists(coverPath))) {
    try {
      const res = await fetch(b.cover_image, { headers: { "User-Agent": UA } });
      if (res.ok) { await writeFile(coverPath, Buffer.from(await res.arrayBuffer())); cover = `covers/${b.id}.jpg`; }
      await sleep(400);
    } catch (e) { console.warn("  cover failed for", b.id, e.message); }
  } else if (await exists(coverPath)) cover = `covers/${b.id}.jpg`;

  records.push({
    id: b.id,
    artist: (b.artists || []).map((a) => cleanName(a.name) + (a.join && a.join !== "," ? ` ${a.join}` : "")).join(", ").replace(/\s+,/g, ",") || "Unknown artist",
    title: b.title,
    year: b.year || 0,
    label: cleanName(b.labels?.[0]?.name),
    catno: b.labels?.[0]?.catno || "",
    formatText: fmt.map((f) => f.text).filter(Boolean).join(", "),
    descriptions: [...new Set(fmt.flatMap((f) => [f.qty > 1 ? `${f.qty}×${f.name}` : null, ...(f.descriptions || [])]).filter(Boolean))],
    genres: b.genres || [],
    styles: b.styles || [],
    cover,
    signed,
    notes,
    rating: it.rating || 0,
    added: it.date_added || "",
    ...detail,
  });
}

// Overrides are also applied in the browser; baking them in keeps collection.json self-contained.
for (const r of records) Object.assign(r, Object.fromEntries(Object.entries(overrides[String(r.id)] || {})));

await writeFile(join(ROOT, "data/collection.json"), JSON.stringify({ username: USER, updated: new Date().toISOString(), records }, null, 1));
console.log(`Wrote ${records.length} records (${records.filter((r) => r.signed).length} signed).`);
