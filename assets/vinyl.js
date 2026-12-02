// Vinyl renderer: turns a record (Discogs data + photos) into a realistic disc.
// Priority: your own photo > Discogs disc photo > drawing from the pressing notes.
// Exposes window.Vinyl = { spec, html, sides, describe }.
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const isHex = (s) => /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(s || "");
  const hexRGB = (hex) => { const h = hex.replace("#", ""); const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const lum = (hex) => { const [r, g, b] = hexRGB(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
  const mix = (a, b, t) => { const x = hexRGB(a), y = hexRGB(b); return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join(""); };
  let uidN = 0;

  // ---------- pressing notes -> spec ----------
  // Real-world vinyl shades, longest names first so "baby blue" beats "blue".
  const COLORS = [
    ["coke bottle( clear| green)?", "#6f9c84", "Coke bottle", true], ["sea ?glass", "#8fc9b5", "Sea glass", true],
    ["baby blue", "#9cc8ec", "Baby blue"], ["sky blue", "#79b6e6", "Sky blue"], ["light blue", "#8ec1ea", "Light blue"], ["royal blue", "#2747b8", "Royal blue"],
    ["navy", "#1d2b55", "Navy"], ["cobalt", "#1f4fbf", "Cobalt"], ["electric blue", "#1d6bff", "Electric blue"], ["blue", "#2f5fd0", "Blue"],
    ["aqua|cyan", "#3fc6d0", "Aqua"], ["turquoise", "#2bb5b0", "Turquoise"], ["teal", "#178585", "Teal"],
    ["mint", "#9fe0c0", "Mint"], ["seafoam|sea foam", "#8fd6b9", "Seafoam"], ["forest green", "#1f5e3a", "Forest green"], ["emerald", "#169a5a", "Emerald"],
    ["lime|neon green", "#9fd93f", "Lime"], ["olive|army green", "#6d7631", "Olive"], ["green", "#2e9e57", "Green"],
    ["lemon", "#f7e15a", "Lemon"], ["canary|yellow", "#f5cf2f", "Yellow"], ["mustard", "#d9a520", "Mustard"], ["gold|golden", "#d4ad3a", "Gold"],
    ["tangerine|orange", "#f2751f", "Orange"], ["peach|apricot", "#f7b08a", "Peach"], ["coral|salmon", "#f26b5b", "Coral"],
    ["blood red", "#8b0a14", "Blood red"], ["oxblood", "#5b1320", "Oxblood"], ["maroon|burgundy|wine", "#64182a", "Burgundy"], ["crimson|cherry|ruby|red", "#c8202f", "Red"],
    ["hot pink|neon pink", "#ff4f9a", "Hot pink"], ["baby pink|pastel pink|light pink", "#f8c3d6", "Baby pink"], ["rose|blush", "#e88aa3", "Rose"], ["pink", "#f28fb5", "Pink"],
    ["magenta|fuchsia", "#d0308a", "Magenta"], ["lavender", "#b9a2e6", "Lavender"], ["lilac", "#c7a5e0", "Lilac"], ["violet|grape|purple|plum", "#7b3fc4", "Purple"],
    ["bone|ivory", "#e3dac9", "Bone"], ["cream|beige|sand|natural", "#ecdfc3", "Cream"], ["milky|white", "#f1eee8", "White"],
    ["tan|caramel", "#c8a77c", "Tan"], ["brown|chocolate|coffee|cola", "#5e3a22", "Brown"],
    ["silver", "#b9bcc2", "Silver"], ["grey|gray|charcoal", "#7d7f85", "Grey"], ["black", "#141114", "Black"],
  ];
  const COLOR_RE = new RegExp("\\b(" + COLORS.map((c) => c[0]).join("|") + ")\\b", "gi");
  const findColor = (word) => COLORS.find((c) => new RegExp("^(" + c[0] + ")$", "i").test(word));
  const CLEAR = { hex: "#dfe7ec", alpha: 0.2, name: "Clear" };

  function spec(r) {
    if (r.vinyl && typeof r.vinyl === "object") {
      const v = r.vinyl, colors = (v.colors || []).map((c) => (c === "clear" ? { ...CLEAR } : { hex: isHex(c) ? c : "#141114", alpha: v.translucent ? 0.6 : 1, name: c }));
      return finish({ style: v.style || "solid", colors: colors.length ? colors : [{ hex: "#141114", alpha: 1, name: "Black" }], translucent: !!v.translucent, glitter: !!v.glitter, metallic: !!v.metallic, custom: true }, r);
    }
    if (isHex(r.color)) return finish({ style: "solid", colors: [{ hex: r.color, alpha: 1, name: r.colorName || "Custom" }], custom: true }, r);
    let text = [r.color, r.formatText].filter(Boolean).join(" ").toLowerCase();
    // Fall back to release notes, but only sentences that talk about the vinyl itself.
    if (!COLOR_RE.test(text) && r.pressingNotes) text += " " + (String(r.pressingNotes).match(/[^.·]*\b(vinyl|wax|lp|pressing|disc)\b[^.·]*/gi) || []).join(" ").toLowerCase();
    COLOR_RE.lastIndex = 0;
    const desc = (r.descriptions || []).join(" ").toLowerCase();
    const found = [];
    for (const m of text.matchAll(COLOR_RE)) {
      const c = findColor(m[1]);
      if (c && !found.some((f) => f.name === c[2])) found.push({ hex: c[1], alpha: c[3] ? 0.62 : 1, name: c[2], at: m.index, glassy: !!c[3] });
    }
    const translucent = /translucent|transparent|trans\b|see.?through|tinted|ghostly|ultra clear/.test(text) || found.some((f) => f.glassy);
    const clearAt = text.search(/\b(clear|crystal|transparent)\b/);
    let colors = found.map((f) => ({ ...f, alpha: translucent && !f.glassy ? 0.72 : f.alpha }));
    // "Clear with red splatter", "Clear" -> clear base. "Red clear" -> translucent red.
    if (clearAt >= 0 && (!colors.length || clearAt < colors[0].at || /\bin\b|with|w\//.test(text))) {
      if (!colors.length || clearAt < colors[0].at) colors.unshift({ ...CLEAR, at: clearAt });
      else colors.push({ ...CLEAR, at: clearAt });
    } else if (clearAt >= 0) colors = colors.map((c) => ({ ...c, alpha: Math.min(c.alpha, 0.72) }));

    let style = "solid";
    if (/picture disc|pic disc|picture/.test(text + " " + desc)) style = "picture";
    else if (/splatter|splash|splat|spatter/.test(text)) style = "splatter";
    else if (/galaxy|nebula|cosmic/.test(text)) style = "galaxy";
    else if (/marble|marbled|swirl|haze|tie.?dye|psychedelic|vortex|blend|mixed|lava/.test(text)) style = "marble";
    else if (/smoke|smokey|smoky/.test(text)) style = "smoke";
    else if (/colou?r.?in.?colou?r|\binside\b|\bin\b/.test(text) && colors.length > 1) style = "colorincolor";
    else if (/half|split|\/|50.50|side.?a.?side.?b|quad|tri.?colou?r|segment/.test(text) && colors.length > 1) style = "split";
    else if (/striped?|stripes/.test(text) && colors.length > 1) style = "split";

    if (style === "smoke" && colors.length < 2) colors = [colors[0] || { ...CLEAR }, { hex: "#2b2b30", alpha: 1, name: "Smoke" }];
    if (!colors.length) colors = [{ hex: "#141114", alpha: 1, name: "Black" }];
    if (["splatter", "marble", "galaxy"].includes(style) && colors.length < 2) colors.push({ hex: lum(colors[0].hex) > 0.5 ? "#141114" : "#f1eee8", alpha: 1, name: "" });
    return finish({ style, colors, translucent, glitter: /glitter|sparkl|flake|shimmer|metallic/.test(text), metallic: /metallic|gold nugget|chrome/.test(text) }, r);
  }
  function finish(s, r) {
    s.seed = hash(r.id + ":" + (r.title || ""));
    s.dark = lum(s.colors[0].hex) < 0.45 && s.colors[0].alpha > 0.5;
    return s;
  }
  function describe(s, r) {
    if (r && r.disc) return r.disc.key?.startsWith("own") ? "Your photo" : "Photo of this pressing";
    const names = s.colors.map((c) => c.name).filter(Boolean);
    const base = s.style === "picture" ? "Picture disc" : names.join(" / ") + (s.translucent && !names.includes("Clear") ? " translucent" : "");
    const extra = { splatter: "splatter", marble: "marble", galaxy: "galaxy", smoke: "smoke", colorincolor: "colour-in-colour", split: "split" }[s.style];
    return (base + (extra ? " " + extra : "") + (s.glitter ? " with glitter" : "")).trim();
  }
  const isColoured = (r) => { const s = spec(r); return !!r.disc || s.style !== "solid" || s.colors[0].name !== "Black" || s.translucent; };

  // ---------- sides & tracks ----------
  function sides(r) {
    const letters = [];
    for (const t of r.tracklist || []) { const m = String(t.position || "").match(/^([A-Z])/i); if (m && !letters.includes(m[1].toUpperCase())) letters.push(m[1].toUpperCase()); }
    return letters.length ? letters : ["A", "B"];
  }
  const secs = (d) => { const m = String(d || "").match(/^(\d+):(\d{2})$/); return m ? +m[1] * 60 + +m[2] : 0; };

  // ---------- SVG pieces ----------
  const fill = (c) => `fill="${c.hex}"${c.alpha < 1 ? ` fill-opacity="${c.alpha}"` : ""}`;
  // A photo placed so its detected circle fills a circle of radius R at the origin.
  function photo(p, R, clip) {
    const [cx, cy, r] = p.crop || [0.5, 0.5, 0.5], W = p.w || 600, H = p.h || 600, rp = r * Math.min(W, H) || 1, k = R / rp;
    return `<image href="${esc(p.src)}" x="${(-cx * W * k).toFixed(2)}" y="${(-cy * H * k).toFixed(2)}" width="${(W * k).toFixed(2)}" height="${(H * k).toFixed(2)}" preserveAspectRatio="none" clip-path="url(#${clip})"/>`;
  }
  function noise(id, seed, freq, color, k, b, oct = 3) {
    const [r, g, bl] = hexRGB(color).map((v) => (v / 255).toFixed(3));
    return `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${oct}" seed="${seed % 997}"/><feColorMatrix values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${bl} ${k} 0 0 0 ${b}"/><feComposite in2="SourceGraphic" operator="in"/></filter>`;
  }
  function body(s, r, u) {
    const [a, b = a, c] = s.colors, rand = rng(s.seed);
    let defs = "", out = "";
    switch (s.style) {
      case "picture": {
        if (r.cover) { out = `<circle r="100" fill="#ddd"/><image href="${esc(r.cover)}" x="-96" y="-96" width="192" height="192" preserveAspectRatio="xMidYMid slice" clip-path="url(#pc${u})"/><circle r="98" fill="none" stroke="#dfe7ec" stroke-opacity=".45" stroke-width="4"/>`; defs += `<clipPath id="pc${u}"><circle r="96"/></clipPath>`; }
        else out = `<circle r="100" ${fill(a)}/>`;
        break;
      }
      case "split": {
        const n = Math.min(4, s.colors.length), off = -90 + (s.seed % 40);
        for (let i = 0; i < n; i++) {
          const a0 = ((off + (i * 360) / n) * Math.PI) / 180, a1 = ((off + ((i + 1) * 360) / n) * Math.PI) / 180;
          out += `<path d="M0 0 L${(100 * Math.cos(a0)).toFixed(2)} ${(100 * Math.sin(a0)).toFixed(2)} A100 100 0 ${n < 2 ? 1 : 0} 1 ${(100 * Math.cos(a1)).toFixed(2)} ${(100 * Math.sin(a1)).toFixed(2)}Z" ${fill(s.colors[i])}/>`;
        }
        break;
      }
      case "colorincolor": {
        defs += `<filter id="w${u}"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="${s.seed % 97}"/><feDisplacementMap in="SourceGraphic" scale="16"/></filter>`;
        out = `<circle r="100" ${fill(b)}/><circle r="58" cx="${(rand() * 6 - 3).toFixed(1)}" cy="${(rand() * 6 - 3).toFixed(1)}" ${fill(a)} filter="url(#w${u})"/>`;
        break;
      }
      case "marble": {
        // Swirled: noise bands, warped by a second noise field, with a soft blended halo.
        const swirl = (id, seed, col, k, bb) => {
          const [r1, g1, b1] = hexRGB(col).map((v) => (v / 255).toFixed(3));
          return `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.009 0.022" numOctaves="3" seed="${seed % 997}" result="n"/><feTurbulence type="turbulence" baseFrequency="0.012" numOctaves="2" seed="${(seed + 3) % 997}" result="w"/><feDisplacementMap in="n" in2="w" scale="48" xChannelSelector="R" yChannelSelector="G" result="d"/><feColorMatrix in="d" values="0 0 0 0 ${r1} 0 0 0 0 ${g1} 0 0 0 0 ${b1} ${k} 0 0 0 ${bb}"/><feComposite in2="SourceGraphic" operator="in"/></filter>`;
        };
        defs += swirl(`m${u}`, s.seed, b.hex, 7, -3.1) + swirl(`h${u}`, s.seed, mix(a.hex, b.hex, 0.5), 3, -1.05) + (c ? swirl(`n${u}`, s.seed + 11, c.hex, 8, -4.1) : "");
        out = `<circle r="100" ${fill(a)}/><g transform="rotate(${s.seed % 180})"><circle r="100" fill="#fff" filter="url(#h${u})" opacity=".55"/><circle r="100" fill="#fff" filter="url(#m${u})" opacity="${b.alpha}"/></g>` + (c ? `<circle r="100" fill="#fff" filter="url(#n${u})" opacity="${c.alpha}"/>` : "");
        break;
      }
      case "galaxy": {
        defs += noise(`m${u}`, s.seed, "0.016", b.hex, 4.2, -1.75, 4) + (c ? noise(`n${u}`, s.seed + 5, "0.022", c.hex, 4.5, -2.1, 4) : "");
        out = `<circle r="100" ${fill(a)}/><circle r="100" fill="#fff" filter="url(#m${u})"/>` + (c ? `<circle r="100" fill="#fff" filter="url(#n${u})"/>` : "");
        for (let i = 0; i < 70; i++) { const ang = rand() * 6.283, d = 36 + rand() * 62; out += `<circle cx="${(d * Math.cos(ang)).toFixed(1)}" cy="${(d * Math.sin(ang)).toFixed(1)}" r="${(0.15 + rand() * 0.45).toFixed(2)}" fill="#fff" opacity="${(0.4 + rand() * 0.6).toFixed(2)}"/>`; }
        break;
      }
      case "smoke": {
        defs += noise(`m${u}`, s.seed, "0.013 0.02", b.hex, 5, -2.1, 4);
        out = `<circle r="100" ${fill(a)}/><circle r="100" fill="#fff" filter="url(#m${u})" opacity=".85"/>`;
        break;
      }
      case "splatter": {
        defs += `<filter id="s${u}" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.22" numOctaves="2" seed="${s.seed % 89}"/><feDisplacementMap in="SourceGraphic" scale="3.2"/></filter>`;
        out = `<circle r="100" ${fill(a)}/><g filter="url(#s${u})" clip-path="url(#cl${u})">`;
        const splats = s.colors.slice(1);
        splats.forEach((col, ci) => {
          const count = 9 + Math.floor(rand() * 5);
          for (let i = 0; i < count; i++) {
            const ang = rand() * 6.283, d = 12 + rand() * 84, x = d * Math.cos(ang), y = d * Math.sin(ang), big = 2 + rand() * (ci ? 5 : 7.5);
            out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${big.toFixed(1)}" ${fill(col)}/>`;
            const drops = 3 + Math.floor(rand() * 6);
            for (let j = 0; j < drops; j++) {
              const da = rand() * 6.283, dd = big + 1 + rand() * big * 2.4;
              out += `<circle cx="${(x + dd * Math.cos(da)).toFixed(1)}" cy="${(y + dd * Math.sin(da)).toFixed(1)}" r="${(0.3 + rand() * big * 0.32).toFixed(2)}" ${fill(col)}/>`;
            }
          }
          for (let i = 0; i < 40; i++) { const ang = rand() * 6.283, d = 5 + rand() * 93; out += `<circle cx="${(d * Math.cos(ang)).toFixed(1)}" cy="${(d * Math.sin(ang)).toFixed(1)}" r="${(0.2 + rand() * 0.55).toFixed(2)}" ${fill(col)}/>`; }
        });
        out += "</g>";
        break;
      }
      default: out = `<circle r="100" ${fill(a)}/>`;
    }
    if (s.translucent || a.alpha < 0.5) {
      defs += `<radialGradient id="tg${u}"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".55" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".16"/></radialGradient>`;
      out += `<circle r="100" fill="url(#tg${u})"/>`;
    }
    if (s.glitter) for (let i = 0; i < 160; i++) { const ang = rand() * 6.283, d = 36 + rand() * 62; out += `<circle cx="${(d * Math.cos(ang)).toFixed(1)}" cy="${(d * Math.sin(ang)).toFixed(1)}" r="${(0.2 + rand() * 0.45).toFixed(2)}" fill="${rand() > 0.5 ? "#fff" : "#f3d98a"}" opacity="${(0.35 + rand() * 0.6).toFixed(2)}"/>`; }
    return { defs, out };
  }

  // Grooves: lead-in, programme bands split at real track lengths, run-out, matrix etching.
  function grooves(s, r, side, u) {
    const light = !s.dark, ink = light ? "#000" : "#fff";
    const tracks = (r.tracklist || []).filter((t) => String(t.position || "").toUpperCase().startsWith(side));
    let defs = `<radialGradient id="gr${u}" gradientUnits="userSpaceOnUse" r="1.4" spreadMethod="repeat"><stop offset="0" stop-color="${ink}" stop-opacity="0"/><stop offset=".55" stop-color="${ink}" stop-opacity="${light ? 0.07 : 0.06}"/><stop offset="1" stop-color="${light ? "#fff" : "#000"}" stop-opacity="${light ? 0.05 : 0.1}"/></radialGradient>`;
    let out = `<path d="M0-97.2A97.2 97.2 0 1 1 0 97.2A97.2 97.2 0 1 1 0-97.2ZM0-41A41 41 0 1 0 0 41A41 41 0 1 0 0-41Z" fill="url(#gr${u})" fill-rule="evenodd"/>`;
    out += `<circle r="98.6" fill="none" stroke="${ink}" stroke-opacity="${light ? 0.08 : 0.07}" stroke-width="2.4"/>`; // smooth outer rim
    const lens = tracks.map((t) => secs(t.duration)), known = lens.length && lens.every((x) => x > 0);
    const total = known ? lens.reduce((x, y) => x + y, 0) : tracks.length || 5, outerR = 96.4, innerR = 42 + (known ? Math.max(0, 1 - total / 1500) * 18 : 4);
    let acc = 0;
    const n = tracks.length || 5;
    for (let i = 0; i < n - 1; i++) {
      acc += known ? lens[i] : 1;
      const rr = outerR - (acc / total) * (outerR - innerR);
      out += `<circle r="${rr.toFixed(2)}" fill="none" stroke="${light ? "#000" : "#fff"}" stroke-opacity="${light ? 0.13 : 0.1}" stroke-width=".55"/><circle r="${(rr - 0.5).toFixed(2)}" fill="none" stroke="${light ? "#fff" : "#000"}" stroke-opacity=".12" stroke-width=".35"/>`;
    }
    out += `<circle r="${innerR.toFixed(2)}" fill="none" stroke="${ink}" stroke-opacity=".12" stroke-width=".4"/>`; // end of programme
    out += `<circle r="36.2" fill="none" stroke="${ink}" stroke-opacity=".18" stroke-width=".25"/>`; // locked groove
    // matrix / runout etching
    const mats = r.matrix || [], idx = side.charCodeAt(0) - 65;
    const m = mats.find((x) => new RegExp(`\\bside ?${side}\\b|^${side}$`, "i").test(x.side)) || mats.find((x) => new RegExp(`[-\\s]${side}\\d?\\b`).test(x.value)) || mats[idx];
    if (m) {
      defs += `<path id="mx${u}" d="M-37.8 0A37.8 37.8 0 1 1 37.8 0A37.8 37.8 0 1 1 -37.8 0"/>`;
      out += `<text font-family="ui-monospace,Menlo,monospace" font-size="2.3" fill="${ink}" fill-opacity="${light ? 0.35 : 0.28}" letter-spacing=".25"><textPath href="#mx${u}" startOffset="58%">${esc(String(m.value).slice(0, 60))}</textPath></text>`;
    }
    return { defs, out };
  }

  function wrap(text, max) {
    const words = String(text || "").split(/\s+/), lines = [""];
    for (const w of words) { if ((lines[lines.length - 1] + " " + w).trim().length > max && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = (lines[lines.length - 1] + " " + w).trim(); }
    if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].slice(0, max - 1) + "…"; }
    return lines;
  }
  // Printed centre label when there's no photo of it.
  function printedLabel(r, side, u) {
    const base = r.labelColor || r.coverColor || `hsl(${hash(r.label || r.title) % 360} 45% 55%)`;
    const bg = isHex(base) ? base : "#c9b48a", dark = isHex(bg) ? lum(bg) < 0.55 : false, ink = dark ? "#f6f1ea" : "#16110f";
    const tracks = (r.tracklist || []).filter((t) => String(t.position || "").toUpperCase().startsWith(side)).slice(0, 7);
    let out = `<circle r="33.6" fill="${bg}"/><circle r="33.6" fill="url(#lg${u})"/><circle r="31.6" fill="none" stroke="${ink}" stroke-opacity=".35" stroke-width=".35"/>`;
    const defs = `<radialGradient id="lg${u}"><stop offset=".7" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".12"/></radialGradient><path id="la${u}" d="M-26 0A26 26 0 0 1 26 0"/><path id="lb${u}" d="M-28.2 0A28.2 28.2 0 0 0 28.2 0"/>`;
    const f = `font-family="Inter Tight,Helvetica,Arial,sans-serif" fill="${ink}"`;
    if (r.label) out += `<text ${f} font-size="4.4" font-weight="700" letter-spacing=".7" text-anchor="middle"><textPath href="#la${u}" startOffset="50%">${esc(r.label.toUpperCase().slice(0, 26))}</textPath></text>`;
    out += `<text ${f} font-size="4.3" font-weight="700" text-anchor="middle" y="-13">${esc(String(r.artist).slice(0, 26))}</text>`;
    wrap(r.title, 24).forEach((l, i) => (out += `<text ${f} font-size="3.4" text-anchor="middle" y="${-8 + i * 3.8}">${esc(l)}</text>`));
    out += `<text ${f} font-size="3" text-anchor="middle" x="-18" y="1.1">33⅓</text><text ${f} font-size="3.6" font-weight="700" text-anchor="middle" x="18" y="1.3">${esc(side)}</text>`;
    out += `<text ${f} font-size="2" text-anchor="middle" x="-18" y="4">RPM</text><text ${f} font-size="2" text-anchor="middle" x="18" y="4">SIDE</text>`;
    tracks.forEach((t, i) => (out += `<text ${f} font-size="2.15" text-anchor="middle" y="${8.4 + i * 2.7}">${esc(String(t.position) + ". " + String(t.title).slice(0, 30))}</text>`));
    const small = [r.catno, r.year ? "℗ " + r.year : ""].filter(Boolean).join("  ·  ");
    if (small) out += `<text ${f} font-size="2.2" text-anchor="middle" letter-spacing=".3"><textPath href="#lb${u}" startOffset="50%">${esc(small)}</textPath></text>`;
    return { defs, out };
  }

  // ---------- public: full disc ----------
  function html(r, opts = {}) {
    const side = (opts.side || "A").toUpperCase(), u = ++uidN, s = spec(r);
    const sideIdx = sides(r).indexOf(side), onB = sideIdx % 2 === 1;
    // The vinyl looks the same on both sides, so side B can reuse the side A photo with side B's label on top.
    const discPhoto = onB ? r.discB || r.disc || null : r.disc || null;
    const borrowed = onB && !r.discB && !!r.disc;
    const labelPhoto = onB ? r.labelB : r.labelA;
    let defs = `<clipPath id="cl${u}"><circle r="100"/></clipPath><clipPath id="lc${u}"><circle r="33.6"/></clipPath>`, out = "";
    if (discPhoto) {
      out += `<circle r="100" fill="#111"/>` + photo(discPhoto, 100, `cl${u}`);
      if (borrowed) {
        if (labelPhoto) out += `<circle r="33.6" fill="#ddd"/>` + photo(labelPhoto, 33.6, `lc${u}`);
        else { const lb = printedLabel(r, side, u); defs += lb.defs; out += lb.out; }
      }
      out += `<circle r="99.4" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="1.2"/>`;
    } else {
      const bd = body(s, r, u), gv = grooves(s, r, side, u);
      defs += bd.defs + gv.defs;
      out += `<g clip-path="url(#cl${u})">${bd.out}${gv.out}</g>`;
      if (s.style !== "picture" || !r.cover) {
        if (labelPhoto) out += `<circle r="33.6" fill="#ddd"/>` + photo(labelPhoto, 33.6, `lc${u}`) + `<circle r="33.6" fill="none" stroke="#000" stroke-opacity=".2" stroke-width=".4"/>`;
        else { const lb = printedLabel(r, side, u); defs += lb.defs; out += lb.out; }
      }
    }
    out += `<circle r="2.5" style="fill:var(--hole,#120c0e)"/><circle r="2.5" fill="none" stroke="#000" stroke-opacity=".4" stroke-width=".3"/>`;
    const cls = ["disc", opts.className || "", discPhoto ? "is-photo" : "", s.dark ? "is-dark" : "is-light", s.translucent ? "is-clear" : "", s.metallic ? "is-metal" : ""].filter(Boolean).join(" ");
    return `<div class="${cls}" data-side="${side}"${opts.id ? ` id="${esc(opts.id)}"` : ""}><div class="face"><svg viewBox="-100 -100 200 200" aria-hidden="true" focusable="false"><defs>${defs}</defs>${out}</svg></div><div class="sheen"></div></div>`;
  }

  window.Vinyl = { spec, html, sides, describe, isColoured };
})();
