{
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ROLES = [["disc", "Disc"], ["discB", "Disc, side B"], ["labelA", "Label A"], ["labelB", "Label B"]];
const SHORT = { disc: "Disc", discB: "Disc B", labelA: "A", labelB: "B" };
const KIND = { disc: "looks like a disc", label: "looks like a label", other: "other photo" };
let cropObs = null;
let records = [], fileOver = {}, over = {}, cur = null, role = "disc", side = "A", spin = false, q = "", fil = "all";

const toast = (t) => { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2200); };
const save = () => { try { localStorage.setItem("crate.picker", JSON.stringify(over)); } catch {} renderOut(); };
const o = (id) => (over[String(id)] = over[String(id)] || {});
const tidy = () => { for (const k of Object.keys(over)) if (!k.startsWith("_") && !Object.keys(over[k]).length) delete over[k]; };

function choice(r, rl) {
  const ov = over[String(r.id)] || {};
  if (ov[rl] !== undefined) return { key: ov[rl], mine: true };
  return { key: r[rl]?.key || null, mine: false };
}
function photoFor(r, rl) {
  const ov = over[String(r.id)] || {}, { key } = choice(r, rl);
  if (!key || key === "none") return null;
  const p = (r.photos || []).find((x) => x.key === key);
  const src = p?.thumb || r[rl]?.src;
  if (!src) return null;
  const crop = ov[rl + "Crop"] || (r[rl]?.key === key && r[rl].crop) || p?.crop || [0.5, 0.5, 0.48];
  return { key, src, w: p?.w || r[rl]?.w, h: p?.h || r[rl]?.h, crop };
}
function preview(r) {
  const ov = over[String(r.id)] || {}, x = { ...r };
  for (const k of ["vinyl", "color", "colorName", "labelColor"]) if (ov[k] !== undefined) x[k] = ov[k];
  for (const [rl] of ROLES) x[rl] = photoFor(r, rl);
  return x;
}
const status = (r) => { const x = preview(r); return x.disc?.key?.startsWith("own") ? "own" : x.disc ? "photo" : "drawn"; };

// ---------- list ----------
function renderList() {
  const counts = { all: records.length, photo: 0, drawn: 0, own: 0 };
  records.forEach((r) => counts[status(r)]++);
  $("#fchips").innerHTML = [["all", "All"], ["drawn", "Drawn"], ["photo", "Photo"], ["own", "Your photo"]].map(([k, l]) => `<button class="chip${fil === k ? " on" : ""}" data-f="${k}" type="button">${l}<i>${counts[k]}</i></button>`).join("");
  const ql = q.toLowerCase();
  const shown = records.filter((r) => (fil === "all" || status(r) === fil) && (!ql || (r.artist + " " + r.title).toLowerCase().includes(ql)));
  $("#rl").innerHTML = shown.map((r) => {
    const st = status(r);
    return `<li><button type="button" data-id="${esc(r.id)}" class="${cur && cur.id === r.id ? "on" : ""}">${r.cover ? `<img src="${esc(r.cover)}" alt="">` : '<span class="ph"></span>'}<span><b>${esc(r.title)}</b><small>${esc(r.artist)}</small></span><span class="tag ${st === "photo" ? "ok" : st === "own" ? "own" : ""}">${st === "own" ? "yours" : st}</span></button></li>`;
  }).join("") || '<li class="hint">Nothing matches.</li>';
}
$("#rl").addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b) select(records.find((r) => String(r.id) === b.dataset.id)); });
$("#fchips").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (c) { fil = c.dataset.f; renderList(); } });
$("#q").addEventListener("input", (e) => { q = e.target.value; renderList(); });

function select(r) { cur = r; side = "A"; role = "disc"; renderList(); renderMain(); }

// ---------- editor ----------
function renderMain() {
  const r = cur;
  if (!r) return;
  const sides = Vinyl.sides(r), sp = Vinyl.spec(preview(r)), ov = over[String(r.id)] || {}, solid = sp.colors.filter((c) => c.name !== "Clear");
  $("#main").innerHTML = `
    <div class="head"><h2>${esc(r.title)}</h2><p>${esc(r.artist)}${r.year ? " · " + r.year : ""}${r.formatText ? " · " + esc(r.formatText) : ""} ${r.uri ? `· <a href="${esc(r.uri)}" target="_blank" rel="noopener">Discogs page ↗</a>` : ""}</p></div>
    <div class="edit">
      <div>
        <div class="stage" id="stage"></div>
        <div class="row" style="margin-top:10px">
          ${sides.map((s) => `<button class="pill${s === side ? " accent" : ""}" data-side="${esc(s)}" type="button">Side ${esc(s)}</button>`).join("")}
          <button class="pill" id="spin" type="button">${spin ? "Stop" : "Spin"}</button>
        </div>
      </div>
      <div>
        <p class="lbl">1. What are you setting?</p>
        <div class="row roles">${ROLES.map(([k, l]) => `<button class="pill${k === role ? " on" : ""}" data-role="${k}" type="button">${l}</button>`).join("")}</div>
        <p class="hint" style="margin:8px 0 14px" id="rolehint"></p>
        <p class="lbl">2. Pick the photo that shows it</p>
        <div class="thumbs" id="thumbs"></div>
        <div class="row" style="margin-top:10px"><button class="pill" id="none" type="button">Use no photo</button><button class="pill" id="auto" type="button">Let the sync choose</button></div>
      </div>
    </div>
    <section class="panel" id="croppanel"></section>
    <section class="panel look">
      <p class="lbl">Drawn vinyl look <span class="hint">(used when there's no disc photo)</span></p>
      <p class="hint">Read from the pressing notes as: <b>${esc(Vinyl.describe(Vinyl.spec({ ...r, vinyl: undefined })))}</b>${ov.vinyl ? " · you've customised it" : ""}</p>
      <div class="row">
        <select id="vstyle" aria-label="Vinyl style">${["solid", "split", "marble", "splatter", "galaxy", "smoke", "colorincolor", "picture"].map((s) => `<option value="${s}"${s === sp.style ? " selected" : ""}>${{ colorincolor: "colour-in-colour", picture: "picture disc" }[s] || s}</option>`).join("")}</select>
        ${[0, 1, 2].map((i) => `<input type="color" id="vc${i}" value="${solid[i]?.hex || ["#141114", "#f1eee8", "#c8202f"][i]}" aria-label="Colour ${i + 1}">`).join("")}
        <label class="row"><input type="checkbox" id="vclear"${sp.colors[0]?.name === "Clear" ? " checked" : ""}> Clear base</label>
        <label class="row"><input type="checkbox" id="vtrans"${sp.translucent ? " checked" : ""}> Translucent</label>
        <label class="row"><input type="checkbox" id="vglit"${sp.glitter ? " checked" : ""}> Glitter</label>
        <button class="pill" id="vreset" type="button">Use pressing notes</button>
      </div>
    </section>`;
  drawStage(); drawRole(); renderOut();
  $("#main").querySelectorAll("[data-side]").forEach((b) => (b.onclick = () => { side = b.dataset.side; renderMain(); }));
  $("#main").querySelectorAll("[data-role]").forEach((b) => (b.onclick = () => { role = b.dataset.role; if (role === "discB" || role === "labelB") side = sides[1] || "B"; else side = sides[0]; renderMain(); }));
  $("#spin").onclick = () => { spin = !spin; renderMain(); };
  $("#none").onclick = () => { o(r.id)[role] = "none"; delete o(r.id)[role + "Crop"]; changed(); };
  $("#auto").onclick = () => { delete o(r.id)[role]; delete o(r.id)[role + "Crop"]; changed(); };
  const look = () => {
    const colors = [0, 1, 2].map((i) => $("#vc" + i).value);
    if ($("#vclear").checked) colors.unshift("clear");
    const st = $("#vstyle").value, n = { solid: 1, picture: 1, colorincolor: 2, smoke: 2, galaxy: 3, marble: 2, splatter: 3, split: 2 }[st] || 2;
    o(r.id).vinyl = { style: st, colors: colors.slice(0, n), translucent: $("#vtrans").checked, glitter: $("#vglit").checked };
    changed(false);
  };
  ["#vstyle", "#vc0", "#vc1", "#vc2", "#vclear", "#vtrans", "#vglit"].forEach((s) => $(s).addEventListener("input", look));
  $("#vreset").onclick = () => { delete o(r.id).vinyl; changed(); };
}
function changed(full = true) { tidy(); save(); renderList(); full ? renderMain() : drawStage(); }

function drawStage() {
  const x = preview(cur);
  $("#stage").innerHTML = Vinyl.html(x, { side, className: spin ? "spin" : "" });
}
function drawRole() {
  const r = cur, c = choice(r, role), photos = r.photos || [];
  const assigned = {};
  for (const [rl] of ROLES) { const k = choice(r, rl).key; if (k && k !== "none") (assigned[k] = assigned[k] || []).push(SHORT[rl]); }
  const covered = role === "labelA" && photoFor(r, "disc") ? " Side A already shows the label inside the disc photo; this one is used if you remove the disc photo." : role === "labelB" && photoFor(r, "discB") ? " Side B already shows the label inside its disc photo." : "";
  $("#rolehint").textContent = (!c.key ? "No photo picked for this yet: it's drawn from the pressing notes." : c.key === "none" ? "Set to no photo." : `${c.mine ? "Your choice" : "Chosen automatically"}: ${c.key.startsWith("own") ? "your photo" : "Discogs photo " + c.key.slice(1)}.`) + covered;
  $("#thumbs").innerHTML = photos.length
    ? photos.map((p) => `<button class="th${c.key === p.key ? " on" : ""}" data-k="${esc(p.key)}" type="button" title="${esc(KIND[p.kind] || "")}"><img src="${esc(p.thumb)}" alt="${esc(p.key)}" loading="lazy"><span>${p.key.startsWith("own") ? "Yours" : esc(p.kind)}</span>${assigned[p.key] ? `<em>${assigned[p.key].join(" · ")}</em>` : ""}</button>`).join("")
    : `<p class="hint">Discogs has no extra photos for this pressing (or the sync ran without a token). Add your own: save a top-down photo as <code>discs/${esc(r.id)}.jpg</code>${Vinyl.sides(r).length > 1 ? ` (and <code>discs/${esc(r.id)}-b.jpg</code> for side B)` : ""}.</p>`;
  $("#thumbs").querySelectorAll(".th").forEach((b) => (b.onclick = () => { o(r.id)[role] = b.dataset.k; delete o(r.id)[role + "Crop"]; changed(); }));
  drawCrop();
}

// ---------- crop ----------
function drawCrop() {
  cropObs?.disconnect(); cropObs = null;
  const r = cur, p = photoFor(r, role), box = $("#croppanel");
  if (!p) { box.innerHTML = `<p class="lbl">3. Line up the circle</p><p class="hint">Pick a photo above first.</p>`; return; }
  const [cx, cy, rr] = p.crop;
  box.innerHTML = `<p class="lbl">3. Line up the circle with the ${role.startsWith("label") ? "edge of the label" : "edge of the record"}</p>
    <div class="crop"><div class="cropbox" id="cb"><img src="${esc(p.src)}" alt="" id="cbimg"><div class="ring" id="ring"></div></div>
    <div class="sliders">
      <label>Left/right<input type="range" id="sx" min="0" max="1" step="0.002" value="${cx}"></label>
      <label>Up/down<input type="range" id="sy" min="0" max="1" step="0.002" value="${cy}"></label>
      <label>Size<input type="range" id="sr" min="0.08" max="0.8" step="0.002" value="${rr}"></label>
      <p class="hint">Drag the circle, scroll over the photo to resize, or use the sliders. Fine-tuning works on the small preview; the full-size photo gets the same crop.</p>
      <button class="pill" id="creset" type="button">Reset crop</button>
    </div></div>`;
  const img = $("#cbimg"), ring = $("#ring");
  const get = () => [+$("#sx").value, +$("#sy").value, +$("#sr").value];
  const place = () => {
    if (!$("#sx") || !img.isConnected) return;
    const [x, y, rad] = get(), W = img.clientWidth, H = img.clientHeight, R = rad * Math.min(W, H);
    Object.assign(ring.style, { left: x * W - R + "px", top: y * H - R + "px", width: 2 * R + "px", height: 2 * R + "px" });
  };
  const commit = () => { o(r.id)[role + "Crop"] = get().map((v) => +v.toFixed(4)); tidy(); save(); drawStage(); place(); };
  img.complete ? place() : (img.onload = place);
  ["#sx", "#sy", "#sr"].forEach((s) => $(s).addEventListener("input", commit));
  $("#creset").onclick = () => { delete o(r.id)[role + "Crop"]; changed(); };
  let drag = null;
  ring.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, c: get() }; ring.setPointerCapture(e.pointerId); });
  ring.addEventListener("pointermove", (e) => {
    if (!drag) return;
    $("#sx").value = Math.min(1, Math.max(0, drag.c[0] + (e.clientX - drag.x) / img.clientWidth));
    $("#sy").value = Math.min(1, Math.max(0, drag.c[1] + (e.clientY - drag.y) / img.clientHeight));
    commit();
  });
  ring.addEventListener("pointerup", () => (drag = null));
  $("#cb").addEventListener("wheel", (e) => { e.preventDefault(); $("#sr").value = Math.min(0.8, Math.max(0.08, +$("#sr").value - Math.sign(e.deltaY) * 0.006)); commit(); }, { passive: false });
  cropObs = new ResizeObserver(place); cropObs.observe(img);
}

// ---------- output ----------
function renderOut() {
  let el = $("#out");
  if (!el) {
    el = document.createElement("section"); el.className = "panel out"; el.id = "out";
    document.body.querySelector(".main").appendChild(el);
  }
  const json = JSON.stringify(over, null, 2), dirty = json !== JSON.stringify(fileOver, null, 2);
  el.innerHTML = `<p class="lbl">4. Save your changes</p>
    <p class="hint">${dirty ? "Replace the contents of <code>data/overrides.json</code> with this, then commit and push (in VS Code: Source Control → Commit → Sync Changes). The sync runs automatically, downloads the full-size photos you picked and updates the site in a few minutes." : "No changes yet. Your picks show up here as you make them."}</p>
    <div class="row" style="margin:10px 0"><button class="pill accent" id="copy" type="button">Copy</button><button class="pill" id="dl" type="button">Download overrides.json</button><button class="pill" id="discard" type="button">Discard my changes</button></div>
    <textarea readonly aria-label="overrides.json">${esc(json)}</textarea>`;
  $("#copy").onclick = async () => { try { await navigator.clipboard.writeText(json + "\n"); toast("Copied"); } catch { el.querySelector("textarea").select(); toast("Press Ctrl+C to copy"); } };
  $("#dl").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([json + "\n"], { type: "application/json" })); a.download = "overrides.json"; a.click(); };
  $("#discard").onclick = () => { over = structuredClone(fileOver); try { localStorage.removeItem("crate.picker"); } catch {} renderList(); renderMain(); renderOut(); toast("Back to the saved file"); };
}

(async () => {
  const get = async (u) => { try { const r = await fetch(u, { cache: "no-cache" }); return r.ok ? r.json() : null; } catch { return null; } };
  const data = await get("data/collection.json");
  fileOver = (await get("data/overrides.json")) || {};
  let draft = null; try { draft = JSON.parse(localStorage.getItem("crate.picker") || "null"); } catch {}
  over = draft || structuredClone(fileOver);
  if (!data?.records?.length) { $("#empty").textContent = "No synced collection yet. Run the Discogs sync first (Actions → Sync Discogs and deploy)."; return; }
  records = data.records;
  renderList();
  select(records.find((r) => status(r) === "drawn") || records[0]);
  renderOut();
  if (draft) toast("Restored your unsaved picks");
})();
}
