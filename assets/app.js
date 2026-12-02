{
// ---------- helpers ----------
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem("crate." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("crate." + k, JSON.stringify(v)); } catch {} },
};
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isHex = (s) => /^#[0-9a-f]{3,8}$/i.test(s || "");

// ---------- vinyl colour from Discogs format text ----------
const COLORS = [
  ["black", "#141114", "Black"], ["white", "#ece9e4", "White"], ["bone|cream|ivory", "#e8dcc4", "Cream"],
  ["oxblood|maroon|burgundy", "#5e1620", "Oxblood"], ["red|crimson|cherry", "#c3202b", "Red"],
  ["magenta|fuchsia", "#d0308a", "Magenta"], ["pink|rose|bubblegum", "#f28bb3", "Pink"],
  ["orange|tangerine", "#f07a24", "Orange"], ["yellow|mustard|gold|lemon", "#f1c232", "Yellow"],
  ["teal|turquoise|aqua|cyan", "#22a3a8", "Teal"], ["green|mint|olive|seafoam|emerald", "#3fa86a", "Green"],
  ["blue|cobalt|sky|navy|baby blue", "#3460d6", "Blue"], ["purple|violet|lilac|lavender", "#8a5ad8", "Purple"],
  ["grey|gray|silver|smoke", "#8d8d92", "Grey"], ["brown|coke bottle|tan|cola", "#7a4b2a", "Brown"],
];
const rgba = (hex, a) => { const h = hex.replace("#", ""); const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h.slice(0, 6), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };

function vinyl(r) {
  const t = ((isHex(r.color) ? "" : r.color || "") + " " + (r.formatText || "")).toLowerCase();
  const found = COLORS.filter(([re]) => new RegExp("\\b(" + re + ")\\b").test(t));
  const translucent = /translucent|transparent|clear|crystal|see.?through/.test(t);
  let base = isHex(r.color) ? r.color : found[0]?.[1];
  let name = found.map((f) => f[2]).slice(0, 2).join(" / ");
  if (!base && translucent) { base = "#e6e8f0"; name = "Clear"; }
  if (!base) { base = "#141114"; name = name || "Black"; }
  if (isHex(r.color)) name = r.colorName || "Custom";
  const second = found[1]?.[1] || (base === "#ece9e4" ? "#141114" : "#f4f1ec");
  const kind = /splatter|splash/.test(t) ? "splatter" : /marble|swirl|smoke|galaxy/.test(t) ? "marble" : /split|half|side.?by/.test(t) ? "split" : "solid";
  const fill = translucent ? rgba(base, base === "#e6e8f0" ? 0.35 : 0.62) : base;
  let css = fill;
  if (kind === "splatter") {
    const rand = rng(hash(r.id));
    const dots = Array.from({ length: 16 }, () => { const x = 10 + rand() * 80, y = 10 + rand() * 80, s = 1.5 + rand() * 4; return `radial-gradient(circle at ${x.toFixed(1)}% ${y.toFixed(1)}%,${second} 0 ${s.toFixed(1)}%,transparent ${(s + 0.6).toFixed(1)}%)`; });
    css = dots.join(",") + "," + fill;
  } else if (kind === "marble") {
    css = `conic-gradient(from ${hash(r.id) % 360}deg,${fill},${second} 12%,${fill} 24%,${fill} 40%,${second} 52%,${fill} 66%,${second} 82%,${fill}),${fill}`;
  } else if (kind === "split") {
    css = `linear-gradient(90deg,${fill} 50%,${second} 50%),${fill}`;
  }
  const finish = [translucent && "translucent", kind !== "solid" && kind].filter(Boolean).join(", ");
  return { css, name: name + (finish ? ` (${finish})` : ""), coloured: name !== "Black" || kind !== "solid" || translucent, base };
}

// ---------- art ----------
function genCover(r) {
  const h = hash(r.artist + r.title), rand = rng(h), hue = h % 360;
  const bg = `linear-gradient(${Math.round(rand() * 360)}deg,hsl(${hue} 58% 42%),hsl(${(hue + 50) % 360} 62% 22%))`;
  const shapes = Array.from({ length: 2 }, (_, i) => {
    const s = 40 + rand() * 70, x = rand() * 80 - 20, y = rand() * 80 - 10;
    return `<span class="shape" style="width:${s.toFixed(0)}%;height:${s.toFixed(0)}%;left:${x.toFixed(0)}%;top:${y.toFixed(0)}%;background:hsl(${(hue + 160 + i * 40) % 360} 70% ${55 + i * 10}% / .55)"></span>`;
  }).join("");
  return `<div class="gen" style="background:${bg}">${shapes}<small>${esc(r.artist)}</small><b>${esc(r.title)}</b></div>`;
}
const sleeveHTML = (r, extra = "") => `<div class="sleeve ${extra}">${r.cover ? `<img src="${esc(r.cover)}" alt="" loading="lazy" draggable="false">` : genCover(r)}${r.signed ? '<span class="signed-tag">Signed</span>' : ""}</div>`;
function discHTML(r, extra = "") {
  const v = vinyl(r), lab = `hsl(${hash(r.title) % 360} 55% 60%)`;
  return `<div class="disc ${extra}" style="--vinyl:${v.css}"><div class="label" style="--labelbg:${lab}">${r.cover ? `<img src="${esc(r.cover)}" alt="" draggable="false">` : ""}</div></div>`;
}

// ---------- state ----------
let all = [], list = [], idx = 0, meta = {};
let view = store.get("view", "crate"), sort = store.get("sort", "added"), filter = "all", query = "";
const crate = $("#crate"), wall = $("#wall"), sheet = $("#sheet");
let slots = [];

function normalise(data, overrides) {
  return (data.records || []).map((r) => {
    const o = overrides[String(r.id)] || {};
    const rec = { ...r, ...o };
    rec.signed = !!rec.signed;
    rec.year = Number(rec.year) || 0;
    rec._v = vinyl(rec);
    rec._search = [rec.artist, rec.title, rec.label, rec.catno, rec.year || "", ...(rec.genres || []), ...(rec.styles || []), rec._v.name].join(" ").toLowerCase();
    return rec;
  });
}

function filters() {
  const f = [["all", "All", all.length], ["signed", "Signed", all.filter((r) => r.signed).length], ["colour", "Coloured vinyl", all.filter((r) => r._v.coloured).length]];
  const decades = {};
  all.forEach((r) => { if (r.year) { const d = Math.floor(r.year / 10) * 10; decades[d] = (decades[d] || 0) + 1; } });
  Object.keys(decades).sort().forEach((d) => f.push(["d" + d, d + "s", decades[d]]));
  const artists = {};
  all.forEach((r) => (artists[r.artist] = (artists[r.artist] || 0) + 1));
  Object.entries(artists).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([a, n]) => f.push(["a:" + a, a, n]));
  return f.filter(([k, , n]) => k === "all" || n > 0);
}

function apply() {
  const q = query.trim().toLowerCase();
  list = all.filter((r) => {
    if (filter === "signed" && !r.signed) return false;
    if (filter === "colour" && !r._v.coloured) return false;
    if (filter.startsWith("d") && filter !== "all" && Math.floor(r.year / 10) * 10 !== Number(filter.slice(1))) return false;
    if (filter.startsWith("a:") && r.artist !== filter.slice(2)) return false;
    return !q || q.split(/\s+/).every((w) => r._search.includes(w));
  });
  const by = {
    added: (a, b) => String(b.added || "").localeCompare(String(a.added || "")),
    artist: (a, b) => a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" }) || a.year - b.year,
    new: (a, b) => b.year - a.year,
    old: (a, b) => (a.year || 9999) - (b.year || 9999),
  }[sort];
  list.sort(by);
}

// ---------- render ----------
function render(keepId) {
  const keep = keepId ?? list[idx]?.id;
  apply();
  $("#chips").innerHTML = filters().map(([k, label, n]) => `<button class="chip${k === filter ? " on" : ""}" type="button" data-f="${esc(k)}">${esc(label)}<i>${n}</i></button>`).join("");
  const signed = all.filter((r) => r.signed).length, artists = new Set(all.map((r) => r.artist)).size;
  $("#stats").innerHTML = `<b>${all.length}</b> records · <b>${signed}</b> signed · <b>${artists}</b> artists` + (list.length !== all.length ? ` · showing ${list.length}` : "");
  crate.innerHTML = list.map((r, i) => `<div class="slot" data-i="${i}"><div class="rec">${discHTML(r)}${sleeveHTML(r)}</div></div>`).join("");
  wall.innerHTML = list.map((r, i) => `<button class="tile" type="button" data-i="${i}"><div class="art">${discHTML(r)}${sleeveHTML(r)}</div><p>${esc(r.title)}<span>${esc(r.artist)}${r.year ? " · " + r.year : ""}</span></p></button>`).join("");
  slots = [...crate.children];
  $("#empty").hidden = list.length > 0;
  $("#scrub").max = Math.max(0, list.length - 1);
  $("#scrub").hidden = list.length < 2;
  $("#prev").hidden = $("#next").hidden = list.length < 2;
  const found = list.findIndex((r) => r.id === keep);
  idx = -1;
  showView();
  requestAnimationFrame(() => { scrollToIndex(found >= 0 ? found : 0, false); layout(); });
}

function showView() {
  $("#crate-view").hidden = view !== "crate";
  $("#grid-view").hidden = view !== "grid";
  $("#v-crate").classList.toggle("on", view === "crate");
  $("#v-grid").classList.toggle("on", view === "grid");
  if (view === "crate") requestAnimationFrame(() => { scrollToIndex(Math.max(idx, 0), false); layout(); });
}

function setActive(i) {
  if (i === idx || !list[i]) return;
  slots[idx]?.firstChild.classList.remove("active");
  idx = i;
  slots[i].firstChild.classList.add("active");
  const r = list[i];
  const meta = [r.year || "", r.label || "", r._v.coloured ? r._v.name + " vinyl" : ""].filter(Boolean);
  $("#now").innerHTML = `<p class="a">${esc(r.artist)}</p><h2 id="now-title" title="Open record">${esc(r.title)}</h2><div class="meta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}${r.signed ? '<span class="sig">Signed</span>' : ""}</div>`;
  $("#scrub").value = i;
}

function layout() {
  if (!slots.length || view !== "crate") return;
  const w = slots[0].offsetWidth || 1, mid = crate.scrollLeft + crate.clientWidth / 2, s = crate.querySelector(".rec")?.offsetWidth || 300;
  let best = 0, bd = Infinity;
  slots.forEach((slot, i) => {
    const d = (slot.offsetLeft + w / 2 - mid) / w, ad = Math.abs(d), rec = slot.firstChild;
    if (ad < bd) { bd = ad; best = i; }
    if (ad > 9) { rec.style.visibility = "hidden"; return; }
    rec.style.visibility = "";
    const c = clamp(d, -1, 1);
    rec.style.transform = `translateX(${(c * s * 0.14).toFixed(1)}px) translateZ(${(-Math.min(ad, 4) * 70 - Math.abs(c) * 60).toFixed(1)}px) rotateY(${(-c * 58).toFixed(1)}deg)`;
    rec.style.zIndex = String(1000 - Math.round(ad * 10));
    rec.style.opacity = ad > 6 ? String(clamp(7 - ad, 0, 1)) : "";
  });
  setActive(best);
}

function scrollToIndex(i, smooth = true) {
  i = clamp(i, 0, list.length - 1);
  const slot = slots[i];
  if (!slot) return;
  crate.scrollTo({ left: slot.offsetLeft + slot.offsetWidth / 2 - crate.clientWidth / 2, behavior: smooth ? "smooth" : "auto" });
  if (!smooth) setActive(i);
}
const go = (n) => scrollToIndex(idx + n);

// ---------- crate interaction ----------
let raf = 0;
crate.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; layout(); }); }, { passive: true });

let wheelAt = 0;
crate.addEventListener("wheel", (e) => {
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || Math.abs(e.deltaY) < 4) return;
  e.preventDefault();
  const now = Date.now();
  if (now - wheelAt < 130) return;
  wheelAt = now;
  go(e.deltaY > 0 ? 1 : -1);
}, { passive: false });

let drag = null, suppressUntil = 0;
crate.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  drag = { x: e.clientX, left: crate.scrollLeft, moved: false, id: e.pointerId, vx: 0, t: performance.now(), lx: e.clientX };
});
window.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  if (!drag.moved && Math.abs(dx) > 5) { drag.moved = true; crate.classList.add("dragging"); }
  if (drag.moved) {
    crate.scrollLeft = drag.left - dx;
    const now = performance.now();
    drag.vx = (e.clientX - drag.lx) / Math.max(1, now - drag.t); drag.lx = e.clientX; drag.t = now;
  }
});
window.addEventListener("pointerup", () => {
  if (!drag) return;
  const d = drag; drag = null;
  if (!d.moved) return;
  crate.classList.remove("dragging");
  suppressUntil = Date.now() + 80;
  const fling = Math.abs(d.vx) > 0.4 ? clamp(Math.round(-d.vx * 3) || Math.sign(-d.vx), -6, 6) : 0;
  scrollToIndex(idx + fling);
});
crate.addEventListener("click", (e) => {
  if (Date.now() < suppressUntil) return;
  const slot = e.target.closest(".slot");
  if (!slot) return;
  const i = Number(slot.dataset.i);
  i === idx ? open(i) : scrollToIndex(i);
});
$("#now").addEventListener("click", (e) => { if (e.target.closest("h2")) open(idx); });
$("#prev").onclick = () => go(-1);
$("#next").onclick = () => go(1);
$("#scrub").addEventListener("input", (e) => scrollToIndex(Number(e.target.value), false));

// ---------- wall interaction ----------
wall.addEventListener("click", (e) => { const t = e.target.closest(".tile"); if (t) { idx = Number(t.dataset.i); open(idx); } });
wall.addEventListener("pointermove", (e) => {
  const t = e.target.closest(".tile");
  if (!t || e.pointerType !== "mouse") return;
  const b = t.getBoundingClientRect(), x = (e.clientX - b.left) / b.width - 0.5, y = (e.clientY - b.top) / b.height - 0.5;
  t.style.setProperty("--ry", (x * 18).toFixed(1) + "deg");
  t.style.setProperty("--rx", (-y * 18).toFixed(1) + "deg");
});
wall.addEventListener("pointerout", (e) => { const t = e.target.closest(".tile"); if (t && !t.contains(e.relatedTarget)) { t.style.removeProperty("--rx"); t.style.removeProperty("--ry"); } });

// ---------- controls ----------
$("#chips").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (c) { filter = c.dataset.f; render(); } });
let qt = 0;
$("#q").addEventListener("input", (e) => { clearTimeout(qt); qt = setTimeout(() => { query = e.target.value; render(); }, 120); });
$("#sort").value = sort;
$("#sort").addEventListener("change", (e) => { sort = e.target.value; store.set("sort", sort); render(); });
$("#v-crate").onclick = () => { view = "crate"; store.set("view", view); showView(); };
$("#v-grid").onclick = () => { view = "grid"; store.set("view", view); showView(); };
$("#shuffle").onclick = randomPull;

function randomPull() {
  if (list.length < 1) return;
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === idx) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
  if (view === "crate") { scrollToIndex(i); setTimeout(() => open(i), 750); } else open(i);
}

// ---------- detail sheet ----------
let detail = -1, playing = false, lastFocus = null;
const tt = $("#tt");

function fill(r) {
  const v = r._v;
  $("#d-artist").textContent = r.artist;
  $("#d-title").textContent = r.title;
  $("#d-disc").outerHTML = discHTML(r, "big").replace('class="disc big"', 'class="disc big" id="d-disc"');
  $("#d-sleeve").outerHTML = sleeveHTML(r, "big").replace('class="sleeve big"', 'class="sleeve big" id="d-sleeve"');
  const badges = [];
  if (r.signed) badges.push('<span class="badge signed">✍ Signed copy</span>');
  badges.push(`<span class="badge" style="--vinyl:${v.base}"><span class="dot"></span>${esc(v.name)} vinyl</span>`);
  (r.descriptions || []).slice(0, 4).forEach((d) => badges.push(`<span class="badge">${esc(d)}</span>`));
  $("#d-badges").innerHTML = badges.join("");
  const facts = [
    ["Released", r.released || r.year || ""], ["Label", r.label], ["Cat. no.", r.catno], ["Country", r.country],
    ["Genre", [...(r.genres || []), ...(r.styles || [])].join(", ")], ["Pressing", r.formatText],
    ["Rating", r.rating ? "★".repeat(r.rating) + "☆".repeat(5 - r.rating) : ""],
    ["Added", r.added ? new Date(r.added).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : ""],
  ].filter(([, val]) => val);
  $("#d-facts").innerHTML = facts.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join("");
  $("#d-notes").innerHTML = r.notes ? `<p class="notes">${esc(r.notes)}</p>` : "";
  const tracks = r.tracklist || [];
  if (tracks.length) {
    const sides = {};
    tracks.forEach((t) => { const s = (String(t.position || "").match(/^[A-Z]/i) || ["Tracks"])[0].toUpperCase(); (sides[s] = sides[s] || []).push(t); });
    $("#d-tracks").innerHTML = Object.entries(sides).map(([s, ts]) => `<h3>${s.length === 1 ? "Side " + esc(s) : esc(s)}</h3><ol>${ts.map((t) => `<li><span>${esc(t.position)}</span><span>${esc(t.title)}</span><span>${esc(t.duration)}</span></li>`).join("")}</ol>`).join("");
  } else {
    $("#d-tracks").innerHTML = `<p class="soon">${meta.demo ? "Tracklists appear here once your crate syncs from Discogs." : "No tracklist on Discogs for this release."}</p>`;
  }
  const link = $("#d-link");
  link.hidden = !!meta.demo;
  link.href = r.uri || `https://www.discogs.com/release/${encodeURIComponent(r.id)}`;
  if (playing) $("#d-disc").classList.add("spin");
}

function open(i) {
  const r = list[i];
  if (!r) return;
  const wasOpen = !sheet.hidden;
  detail = i;
  if (!wasOpen) { lastFocus = document.activeElement; sheet.hidden = false; document.body.style.overflow = "hidden"; }
  sheet.classList.remove("in");
  fill(r);
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add("in")));
  try { history.replaceState(null, "", "#r-" + r.id); } catch {}
  if (!wasOpen) $("#card .x").focus();
}
function close() {
  if (sheet.hidden) return;
  needle(false);
  sheet.hidden = true; sheet.classList.remove("in");
  document.body.style.overflow = "";
  try { history.replaceState(null, "", location.pathname + location.search); } catch {}
  if (view === "crate" && detail >= 0 && detail !== idx) scrollToIndex(detail, false);
  lastFocus?.focus?.();
}
function step(n) {
  if (!list.length) return;
  const i = (detail + n + list.length) % list.length;
  open(i);
  if (view === "crate") scrollToIndex(i, false);
}
sheet.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) close(); });
$("#d-prev").onclick = () => step(-1);
$("#d-next").onclick = () => step(1);
$("#needle").onclick = () => needle(!playing);

let sx = null;
$("#card").addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") sx = { x: e.clientX, y: e.clientY }; });
$("#card").addEventListener("pointerup", (e) => {
  if (!sx) return;
  const dx = e.clientX - sx.x, dy = e.clientY - sx.y; sx = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
});

// needle + crackle
let ac = null, noise = null, gain = null, spinT = 0;
function needle(on) {
  playing = on;
  tt.classList.toggle("playing", on);
  $("#needle").textContent = on ? "Lift the needle" : "Drop the needle";
  clearTimeout(spinT);
  if (on) spinT = setTimeout(() => $("#d-disc")?.classList.add("spin"), 700);
  else $("#d-disc")?.classList.remove("spin");
  on ? crackleOn() : crackleOff();
}
function crackleOn() {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    ac.resume?.();
    const len = ac.sampleRate * 3, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      let v = (Math.random() * 2 - 1) * 0.02;
      if (Math.random() < 0.0006) v += (Math.random() * 2 - 1) * 0.7;
      d[i] = v;
    }
    noise = ac.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 700;
    gain = ac.createGain(); gain.gain.setValueAtTime(0, ac.currentTime + 0.6); gain.gain.linearRampToValueAtTime(0.45, ac.currentTime + 1.1);
    noise.connect(hp).connect(gain).connect(ac.destination);
    noise.start();
  } catch {}
}
function crackleOff() {
  try {
    if (!noise) return;
    const n = noise; noise = null;
    gain.gain.cancelScheduledValues(ac.currentTime);
    gain.gain.linearRampToValueAtTime(0, ac.currentTime + 0.25);
    setTimeout(() => { try { n.stop(); } catch {} }, 300);
  } catch {}
}

// ---------- keyboard ----------
document.addEventListener("keydown", (e) => {
  const typing = /input|select|textarea/i.test(e.target.tagName);
  if (!sheet.hidden) {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); needle(!playing); }
    return;
  }
  if (typing) { if (e.key === "Escape") e.target.blur(); return; }
  if (e.key === "/") { e.preventDefault(); $("#q").focus(); }
  else if (e.key === "r" || e.key === "R") randomPull();
  else if (view === "crate" && e.key === "ArrowRight") { e.preventDefault(); go(1); }
  else if (view === "crate" && e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
  else if (view === "crate" && e.key === "Enter" && e.target === crate) open(idx);
});
let rt = 0;
window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { scrollToIndex(idx, false); layout(); }, 100); });

// ---------- load ----------
async function getJSON(url) { try { const r = await fetch(url, { cache: "no-cache" }); return r.ok ? await r.json() : null; } catch { return null; } }
(async () => {
  let data = await getJSON("data/collection.json");
  if (!data || !data.records || !data.records.length) data = window.DEMO_COLLECTION || { records: [], demo: true };
  const overrides = Object.fromEntries(Object.entries((await getJSON("data/overrides.json")) || {}).filter(([k]) => !k.startsWith("_")));
  meta = { demo: !!data.demo, updated: data.updated, username: data.username };
  all = normalise(data, overrides);
  $("#note").textContent = meta.demo
    ? "Sample records. Connect your Discogs account to fill the crate with your real collection."
    : `Synced from Discogs${meta.username ? " (" + meta.username + ")" : ""}${meta.updated ? " on " + new Date(meta.updated).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : ""}.`;
  render();
  const m = location.hash.match(/^#r-(.+)$/);
  if (m) { const i = list.findIndex((r) => String(r.id) === decodeURIComponent(m[1])); if (i >= 0) setTimeout(() => { scrollToIndex(i, false); open(i); }, 50); }
})();
}
