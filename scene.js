// The studio scenes. Motion is driven by predicted properties: a piece rounds, slumps and pools
// according to its own viscosity at the current temperature. gl.js makes it look like glass.
// These are illustrations, not a physics simulation.
import { createRenderer, SDF_SPAN } from "./gl.js";

const TAU = Math.PI * 2;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, k) => a + (b - a) * k;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const PAGE = [14 / 255, 17 / 255, 24 / 255]; // --wall in style.css

// rgb: chip colour in the lists. tint: colour of light after crossing a typical thickness.
export const LOOK = {
  clear: { rgb: [196, 232, 226], kind: "bottle", tint: [0.82, 0.95, 0.92] },
  green: { rgb: [46, 148, 84], kind: "bottle", tint: [0.16, 0.66, 0.26] },
  amber: { rgb: [188, 112, 24], kind: "bottle", tint: [0.82, 0.40, 0.055] },
  window: { rgb: [150, 208, 196], kind: "pane", tint: [0.72, 0.93, 0.88] },
  boro: { rgb: [220, 228, 246], kind: "tube", tint: [0.90, 0.93, 0.99] },
  sodaAsh: { rgb: [244, 244, 240], kind: "powder", tint: [0.86, 0.86, 0.83] },
  potash: { rgb: [218, 204, 180], kind: "powder", tint: [0.76, 0.69, 0.57] },
  limestone: { rgb: [178, 172, 160], kind: "powder", tint: [0.56, 0.54, 0.49] },
  borax: { rgb: [222, 208, 232], kind: "crystal", tint: [0.80, 0.73, 0.86] },
  sand: { rgb: [218, 180, 112], kind: "powder", tint: [0.72, 0.55, 0.30] },
};
const KIND = { bottle: 0, pane: 1, tube: 2, powder: 3, crystal: 4 };

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Outline of one broken piece, in units where the crucible is 100 wide. */
function outline(kind, variant) {
  if (kind === "bottle" && variant < 2) // a snapped-off neck: lip, collar, shoulder
    return [[-4, -13], [4, -13], [4.3, -11.6], [3.2, -11], [3.2, -10], [4, -9.4], [2.8, -8.6], [3, -2], [4.6, 1], [7.4, 4], [6.6, 8.6], [4, 6], [1, 10], [-2, 5.4], [-6, 8], [-7.6, 3.6], [-4.6, 1], [-3, -2], [-2.8, -8.6], [-4, -9.4], [-3.2, -10], [-3.2, -11], [-4.3, -11.6]];
  if (kind === "bottle") { // a curved wall fragment with jagged ends
    const r = 12 + rnd() * 5, a0 = -2.1 + rnd() * 0.4, a1 = a0 + 1.0 + rnd() * 0.6, w = 4 + rnd() * 2.5;
    const arc = (rad, from, to) => Array.from({ length: 7 }, (_, i) => { const a = lerp(from, to, i / 6), j = i % 6 ? (rnd() - 0.5) * 0.7 : 0; return [Math.cos(a) * (rad + j), Math.sin(a) * (rad + j) + r * 0.8]; });
    const jag = (a) => [Math.cos(a) * (r - w * (0.3 + rnd() * 0.4)) + (rnd() - 0.5) * 4, Math.sin(a) * (r - w / 2) + r * 0.8 + (rnd() - 0.5) * 2];
    return [...arc(r, a0, a1), jag(a1), ...arc(r - w, a1, a0), jag(a0)];
  }
  if (kind === "tube") { // a length of tubing with broken ends
    const l = 8 + rnd() * 6, h = 2.3 + rnd() * 0.5;
    return [[-l, -h], [l, -h], [l + 1.4, -h * 0.2], [l - 0.4, h * 0.3], [l + 0.6, h], [-l, h], [-l - 1, h * 0.1]];
  }
  if (kind === "pane") { // flat, angular, long straight edges
    const s = 8 + rnd() * 4, j = () => (rnd() - 0.5) * s * 0.35;
    return [[-s + j(), -s * 0.45 + j()], [s * (rnd() - 0.3) * 0.5, -s * 0.75], [s + j(), -s * 0.2 + j()], [s * 0.5 + j(), s * 0.55 + j()], [-s * 0.6 + j(), s * 0.4 + j()]];
  }
  const s = kind === "crystal" ? 3.6 : 3.4; // small heap of powder or crystals
  const base = [[s * 1.6, s * 0.55], [-s * 1.6, s * 0.55]];
  for (let i = 0; i <= 8; i++) base.push([lerp(-s * 1.3, s * 1.3, i / 8), s * 0.3 - Math.sin((i / 8) * Math.PI) * s * (0.8 + rnd() * (kind === "crystal" ? 0.9 : 0.4))]);
  return base;
}

/** Signed distance from each texel to the outline, packed into a byte. */
function distanceField(pts, n = 96) {
  const out = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * 2 * SDF_SPAN, y = ((j + 0.5) / n - 0.5) * 2 * SDF_SPAN;
    let best = 1e9, inside = false;
    for (let k = 0, q = pts.length - 1; k < pts.length; q = k++) {
      const [ax, ay] = pts[q], [bx, by] = pts[k], dx = bx - ax, dy = by - ay;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
      best = Math.min(best, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
      if (ay > y !== by > y && x < ax + (dx * (y - ay)) / dy) inside = !inside;
    }
    out[j * n + i] = Math.round(clamp((Math.sqrt(best) * (inside ? -1 : 1)) / 16 + 0.5) * 255);
  }
  return out;
}

export function createScene() {
  const canvas = document.querySelector("#gl");
  const gl = createRenderer(canvas, PAGE);

  // six shapes of each kind, shared by every piece of that kind
  const shapes = {};
  function shapeOf(kind, v) {
    const list = (shapes[kind] ||= []);
    if (!list[v]) {
      seed = 101 + v * 977 + KIND[kind] * 131;
      const pts = outline(kind, v);
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      const centred = pts.map((p) => [p[0] - cx, p[1] - cy]);
      const rad = centred.reduce((a, p) => a + Math.hypot(p[0], p[1]), 0) / centred.length * (kind === "tube" || kind === "bottle" ? 0.72 : 0.9);
      list[v] = { rad, neck: kind === "bottle" && v < 2, sdf: gl && gl.distanceTexture(distanceField(centred), 96) };
    }
    return list[v];
  }

  let bits = [], sheet = 3, clock = 0, station_ = "";
  let pieces = [], heights = new Array(50).fill(0), pooled = 0;

  function makePiece(id, i) {
    const kind = LOOK[id].kind;
    sheet = (sheet * 48271) % 2147483647;
    const r = (k) => ((sheet >> k) % 1000) / 1000;
    return { id, kind, ...shapeOf(kind, i % 6), seed: (i * 1.73 + KIND[kind]) % 17,
      x: 12 + r(1) * 76, y: -125 - r(4) * 90, vy: 0, angle: (r(7) - 0.5) * 1.3, spin: (r(10) - 0.5) * 5,
      round: 0, melt: 0, squash: 0, settled: false };
  }

  const PIECES_PER_KG = 2.4, MAX = 56;
  function setPile(pile) {
    const want = Object.entries(pile).filter(([, kg]) => kg > 0);
    const total = want.reduce((a, [, kg]) => a + kg * PIECES_PER_KG, 0);
    const scale = Math.min(1, MAX / (total || 1));
    for (const id of Object.keys(LOOK)) {
      const n = Math.ceil((pile[id] || 0) * PIECES_PER_KG * scale);
      const have = pieces.filter((p) => p.id === id);
      for (let i = have.length; i < n; i++) pieces.push(makePiece(id, i));
      if (have.length > n) { const drop = new Set(have.slice(n)); pieces = pieces.filter((p) => !drop.has(p)); }
    }
    restack();
  }
  function restack() { // settled pieces fall again into whatever room there is now
    heights.fill(0);
    pooled = 0;
    for (const p of pieces) if (p.settled) { p.settled = false; p.vy = 0; p.y = Math.min(p.y, -30); }
  }
  function cold() { for (const p of pieces) { p.round = 0; p.melt = 0; } pooled = 0; bits = []; }

  const columns = (p) => {
    const half = p.rad * 1.1;
    return [clamp(Math.floor((p.x - half) / 2), 0, 49), clamp(Math.floor((p.x + half) / 2), 0, 49)];
  };
  const hotness = (T) => clamp((T - 520) / 320);

  function ember(x, y, vx, vy, size) { if (!still && bits.length < 160) bits.push({ x, y, vx, vy, size, life: 1 }); }
  function embers(dt) {
    const data = [];
    bits = bits.filter((b) => (b.life -= dt * 0.8) > 0);
    for (const b of bits) {
      b.x += (b.vx + Math.sin(clock * 5 + b.size * 9) * 22) * dt;
      b.y += b.vy * dt;
      data.push(b.x, b.y, b.size, b.life);
    }
    gl.sparks(data);
  }

  const draw = (p, x, y, unit, T, extra) => gl.shard({ sdf: p.sdf, rad: p.rad, seed: p.seed, kind: KIND[p.kind], tint: LOOK[p.id].tint,
    x, y, unit, angle: p.angle, T, hot: hotness(T), ...extra });

  // ----- crucible in the furnace, shared by the pile and melt screens -----
  function crucible(w, h, T, dt, fluidity) {
    const s = Math.min(w / 204, h / 184);
    const cx = w / 2, ox = cx - 50 * s, floor = h / 2 + 59 * s;
    const hot = clamp((T - 450) / 850), flow = fluidity || 0;
    const back = { mode: 0, geo: [cx, floor, s, 0], T, hot };
    gl.begin(back, still ? 0 : clock);

    const depth = Math.min(62, pooled / 130);
    let tint = [0.8, 0.9, 0.9];
    if (depth > 0.2) {
      const sum = [0, 0, 0];
      let n = 0;
      for (const p of pieces) if (p.melt > 0) { LOOK[p.id].tint.forEach((v, i) => (sum[i] += v * p.melt)); n += p.melt; }
      tint = sum.map((v) => v / (n || 1));
      gl.pool({ cx, floor, unit: s, depth: depth + 6, flow: still ? 0 : 0.25 + flow * 0.75, T, tint });
    }

    heights.fill(0);
    const order = [...pieces].sort((a, b) => (b.settled ? b.y : -1e9) - (a.settled ? a.y : -1e9));
    let melted = 0;
    for (const p of order) {
      const f = fluidity === null ? 0 : p.fluid || 0;
      if (f > 0) {
        p.round = Math.min(1, p.round + f * f * dt * 1.4);            // corners go first
        if (f > 0.45) p.melt = Math.min(1, p.melt + (f - 0.45) * dt * 0.55); // then it runs
      }
      melted += p.melt * p.rad * p.rad * 2.4;
      if (p.melt >= 1) continue;
      const size = 1 - p.melt * 0.7;
      const [a, b] = columns(p);
      let rest = 0;
      for (let c = a; c <= b; c++) rest = Math.max(rest, heights[c]);
      const thick = 1.25 * p.rad * (p.kind === "tube" ? 0.3 : p.kind === "pane" ? 0.45 : p.neck ? 0.75 : 0.5) * size * (1 - 0.45 * p.melt);
      const target = -Math.max(rest, depth * 0.85) - thick;
      if (!p.settled) {
        p.vy += 300 * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;
        if (p.y >= target) {
          p.y = target;
          if (p.vy > 55) { if (p.vy > 140) p.squash = 1; p.vy *= -0.22; p.spin *= 0.35; } else { p.settled = true; p.vy = 0; }
          if (p.kind === "powder" || p.kind === "crystal") p.settled = true;
        }
      } else {
        p.y = lerp(p.y, target, Math.min(1, dt * 7));
        p.angle = lerp(p.angle, p.angle * (1 - f), dt); // softened pieces lie down flat
      }
      for (let c = a; c <= b; c++) heights[c] = Math.max(heights[c], -p.y + thick * 0.8);

      p.squash = Math.max(0, p.squash - dt * 4);
      // glass is rigid: only softened pieces change shape
      const slump = p.round * f, sq = Math.sin(p.squash * Math.PI) * 0.05;
      const inPot = p.y > -78;
      draw(p, ox + clamp(p.x, 5, 95) * s, floor + p.y * s, 1.25 * s * size, p.settled || inPot ? T : 20,
        { round: p.round, sx: 1 + slump * 0.55 + sq, sy: 1 - slump * 0.5 - sq });
    }
    pooled = melted;

    gl.front(back);
    if (hot > 0.05 && rnd() < hot * dt * 26) ember(cx + (rnd() - 0.5) * 130 * s, floor - rnd() * 70 * s, (rnd() - 0.5) * 20, -(30 + rnd() * 70) * s * 0.4, (2 + rnd() * 3.5) * Math.min(2, s / 2.5));
    embers(dt);
  }

  // ----- the gather on the pipe -----
  const N = 40;
  let sag = 0.2, spin = 0, puff = 0, puffV = 0, flare = 0, dripWait = 0, drips = [];
  function kick(what) {
    if (what === "reheat") flare = 1;
    if (what === "blow") puffV += 2.4;
  }
  function pipe(w, h, st, dt) {
    const { T, fluidity, mass, off } = st;
    const s = Math.min(w / 150, h / 136);
    const axis = h * 0.44, head = w * 0.38;
    flare = Math.max(0, flare - dt * 0.8);
    const gx = w * 0.62, gy = axis + 5 * s;
    gl.begin({ mode: 1, geo: [gx, gy, 45 * s, 0], pipe: [axis, mass ? head + 4 * s : head, 3.3 * s], T: mass ? T : 20, flare }, still ? 0 : clock);
    if (!mass) return;

    const goal = Math.pow(fluidity, 1.4);
    sag += (goal - sag) * Math.min(1, dt * (0.15 + 2.5 * fluidity)); // stiff glass keeps its shape
    spin += dt * (1.2 + fluidity * 2.5);
    // the bubble grows on a spring, so each breath overshoots and settles
    puffV += ((st.blown - puff) * 60 - puffV * 7) * dt;
    puff += puffV * dt;

    const R = s * 22 * (0.75 + 0.3 * Math.min(1.6, Math.cbrt(mass / 9)));
    const blow = 1 + puff * 0.42;
    const H = R * 0.82 * blow * (1 - 0.14 * sag), L = R * 1.9 * blow * (1 + 0.12 * sag);
    const droop = sag * R * 1.15, wob = still ? 0 : Math.sin(spin * 2) * R * 0.07 * fluidity;
    const start = head - 4 * s, neck = 3.5 * s, u0 = 0.57;
    const top = new Float32Array(N), bot = new Float32Array(N);
    for (let i = 0; i < N; i++) { // narrow at the pipe, full towards the far end
      const u = i / (N - 1);
      let half = u < u0 ? neck + (H - neck) * Math.pow(Math.sin((u / u0) * (Math.PI / 2)), 1.6)
        : H * Math.sqrt(Math.max(0, 1 - Math.pow((u - u0) / (1 - u0), 2)));
      if (!still) half *= 1 + 0.035 * fluidity * Math.sin(u * 11 - clock * 2.3);
      const mid = axis + (droop + wob) * Math.pow(u, 2.2);
      top[i] = mid - half;
      bot[i] = mid + half * (1 + 0.2 * sag * u);
    }
    const bx = start + L * u0, by = axis + (droop + wob) * Math.pow(u0, 2.2);
    const crack = Math.abs(off) > 8 && T < 700 ? clamp((700 - T) / 150) : 0;
    gl.gather({ top, bot, start, len: L, unit: s, T, fluid: fluidity, spin, crack, tint: st.tint,
      bubble: [bx, by, Math.max(0, L * 0.3 * puff), Math.max(0, H * 0.66 * puff)] });

    dripWait -= dt;
    if (!still && fluidity > 0.72 && dripWait <= 0) { // runny glass drips off the pipe
      dripWait = 0.6 - 0.35 * fluidity;
      const i = 16 + Math.floor(rnd() * 16);
      drips.push({ x: start + (i / (N - 1)) * L, y: bot[i] - 2 * s, v: 10, rad: 1.3 + rnd() * 1.4 });
    }
    drips = drips.filter((d) => d.y < h + 30);
    for (const d of drips) {
      d.v += 420 * dt;
      d.y += d.v * dt;
      gl.shard({ sdf: shapeOf("powder", 0).sdf, rad: d.rad, seed: d.rad, kind: 0, tint: st.tint, x: d.x, y: d.y, unit: s, angle: 0, T, hot: hotness(T), round: 1, sx: 0.65, sy: 1 + Math.min(1.8, d.v / 200) });
    }
    if (T > 940 && rnd() < dt * 9) ember(bx + (rnd() - 0.5) * L, by - H * rnd(), (rnd() - 0.5) * 30, -(30 + rnd() * 60), 2 + rnd() * 3);
    if (flare > 0.3 && rnd() < dt * 40) ember(gx + (rnd() - 0.5) * 70 * s, gy + (rnd() - 0.5) * 50 * s, (rnd() - 0.5) * 80, -60 - rnd() * 120, 3 + rnd() * 4);
    embers(dt);
  }

  // ----- the batch: cullet and powders layered in a jar by weight -----
  let poured = 0, chargeKey = "";
  function batch(g, box, w, h, charge, names, dt) {
    const rows = Object.entries(charge).filter(([, kg]) => kg >= 0.005).sort((a, b) => b[1] - a[1]);
    const key = rows.map(([id, kg]) => id + kg.toFixed(2)).join();
    if (key !== chargeKey) { chargeKey = key; poured = still ? 1 : 0; }
    poured = Math.min(1, poured + dt / 3);
    const total = rows.reduce((a, [, kg]) => a + kg, 0);
    const narrow = w < 460;
    const jw = Math.min(w * (narrow ? 0.36 : 0.42), 290), jh = Math.min(h * 0.70, 470);
    const x = w * (narrow ? 0.08 : 0.15), bottom = h / 2 + jh / 2, rim = bottom - jh;
    const geo = [x, rim, jw, bottom];
    gl.begin({ mode: 2, geo }, still ? 0 : clock);
    const labels = [];
    let y = bottom, before = 0, labelY = Infinity;
    rows.forEach(([id, kg], row) => {
      const share = kg / total, lh = share * (jh - 12);
      const fill = clamp((poured - before) / share);
      before += share;
      const top = y - lh * fill, look = LOOK[id];
      if (fill > 0) {
        const loose = look.kind === "powder" || look.kind === "crystal";
        if (loose) gl.grain({ left: x, width: jw, top, bottom: y, tint: look.tint, seed: row * 7.3 });
        else {
          gl.clip(x, rim - 14, jw, bottom - rim + 14);
          const unit = 2.5, cellW = 30, cellH = 19;
          seed = 5 + id.length * 31 + row;
          for (let gy = y - 9, course = 0; gy > top + 4; gy -= cellH, course++) {
            for (let gx = x + 6 + (course % 2) * cellW * 0.5; gx < x + jw + 8; gx += cellW) {
              const i = Math.floor(rnd() * 24);
              const p = { id, kind: look.kind, ...shapeOf(look.kind, i % 6), seed: i * 0.71, angle: (rnd() - 0.5) * (look.kind === "tube" ? 1.4 : 5) };
              draw(p, gx + (rnd() - 0.5) * 12, gy + (rnd() - 0.5) * 9, unit, 20);
            }
          }
          gl.unclip();
        }
        if (fill < 1 && !still) { // pieces tumbling in from above
          for (let i = 0; i < 8; i++) {
            const t = (clock * 1.4 + i / 8) % 1;
            const p = { id, kind: look.kind, ...shapeOf(look.kind, i % 6), seed: i, angle: t * 6 + i };
            draw(p, x + jw / 2 + Math.sin(i * 7.3) * jw * 0.28, lerp(rim - 100, top, t * t), loose ? 1.4 : 2.4, 20);
          }
        }
        if (fill > 0.6) {
          labelY = Math.max(24 + 42 * (rows.length - 1 - row), Math.min(labelY - 42, y - lh / 2));
          labels.push({ id, kg, share, mid: y - lh / 2, ly: labelY });
        }
      }
      y -= lh;
    });
    gl.jar(geo);

    // names and weights, on the flat layer above
    g.textBaseline = "middle"; g.textAlign = "left";
    for (const l of labels) {
      const X = box.x + x + jw, Y = box.y;
      g.strokeStyle = "rgba(214,226,246,.55)"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(X - 6, Y + l.mid); g.lineTo(X + 24, Y + l.ly); g.lineTo(X + 36, Y + l.ly); g.stroke();
      g.fillStyle = "#ffffff"; g.font = `700 ${narrow ? 14 : 17}px Figtree, system-ui`;
      g.fillText(names[l.id], X + 44, Y + l.ly - 9);
      g.fillStyle = "#c4cee2"; g.font = `500 ${narrow ? 13 : 15}px Figtree, system-ui`;
      g.fillText(`${l.kg.toFixed(2)} kg, ${Math.round(l.share * 100)}%`, X + 44, Y + l.ly + 11);
    }
  }

  // ----- proof: glass beads travel from "guess the average" to what the model predicts -----
  function bead(r, mid, edge) {
    const c = document.createElement("canvas");
    c.width = c.height = r * 8;
    const g = c.getContext("2d"), m = r * 4;
    g.scale(1, 1);
    const body = g.createRadialGradient(m + r, m + r * 1.3, r * 0.4, m, m, r * 3.4);
    body.addColorStop(0, "#fff0bd"); body.addColorStop(0.35, mid); body.addColorStop(1, edge);
    g.fillStyle = body;
    g.beginPath(); g.arc(m, m, r * 3.4, 0, TAU); g.fill();
    g.fillStyle = "rgba(255,255,255,.95)";
    g.beginPath(); g.ellipse(m - r * 1.2, m - r * 1.4, r, r * 0.65, -0.7, 0, TAU); g.fill();
    return c;
  }
  const amberBead = bead(8, "#eb8f12", "#6e3403"), blueBead = bead(8, "#3f8ce8", "#0b2b63");
  let fly = 0, flyKey = "";
  function proof(g, box, st, dt) {
    const { key, points, average, marks, unit } = st;
    if (key !== flyKey) { flyKey = key; fly = still ? 1 : -0.35; }
    fly = Math.min(1, fly + dt / 1.6);
    const size = Math.min(box.w - 90, box.h - 90);
    if (size < 60) return;
    const x = box.x + (box.w - size) / 2 + 20, y = box.y + (box.h - size) / 2 - 10;
    const all = points.map((p) => p[0]).sort((a, b) => a - b);
    const q = (f) => all[Math.floor(f * (all.length - 1))];
    const pad = (q(0.98) - q(0.02)) * 0.1, lo = q(0.02) - pad, hi = q(0.98) + pad; // a few outliers fall off the chart
    const X = (v) => x + ((v - lo) / (hi - lo)) * size, Y = (v) => y + size - ((v - lo) / (hi - lo)) * size;
    const line = (x1, y1, x2, y2, width, color) => { g.lineWidth = width; g.strokeStyle = color; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
    const pane = g.createLinearGradient(x, y, x + size, y + size);
    pane.addColorStop(0, "rgba(150,190,230,.13)"); pane.addColorStop(0.5, "rgba(150,190,230,.04)"); pane.addColorStop(1, "rgba(150,190,230,.09)");
    g.fillStyle = pane; g.fillRect(x - 8, y - 8, size + 16, size + 16);
    g.lineWidth = 1; g.strokeStyle = "rgba(200,225,255,.35)"; g.strokeRect(x - 8, y - 8, size + 16, size + 16);
    for (let i = 1; i < 4; i++) {
      line(x + (size * i) / 4, y, x + (size * i) / 4, y + size, 1, "rgba(170,195,235,.12)");
      line(x, y + (size * i) / 4, x + size, y + (size * i) / 4, 1, "rgba(170,195,235,.12)");
    }
    const narrow = box.w < 460;
    g.font = `700 ${narrow ? 12 : 15}px Figtree, system-ui`; g.textBaseline = "middle"; g.textAlign = "center";
    g.fillStyle = "#ffffff";
    g.fillText(`Measured in a lab (${unit})`, x + size / 2, y + size + 42);
    g.save(); g.translate(x - 30, y + size / 2); g.rotate(-Math.PI / 2); g.fillText(`Gather's guess (${unit})`, 0, 0); g.restore();
    g.fillStyle = "#c4cee2"; g.font = "500 14px Figtree, system-ui";
    g.fillText(Math.round(lo), x + 8, y + size + 22); g.fillText(Math.round(hi), x + size - 8, y + size + 22);
    g.save();
    g.beginPath(); g.rect(x, y, size, size); g.clip();
    g.setLineDash([9, 7]);
    line(X(lo), Y(lo), X(hi), Y(hi), 2, "#9fe8d6");
    g.setLineDash([]);
    const k = clamp(fly), ease = 1 - Math.pow(1 - k, 3);
    points.forEach(([m, p], i) => {
      const e = clamp(ease * 1.25 - (i % 50) / 200);
      g.drawImage(amberBead, X(m) - 4.5, Y(lerp(average, p, e)) - 4.5, 9, 9);
    });
    for (const [m, p] of marks) {
      const px = X(m), py = Y(lerp(average, p, ease));
      g.drawImage(blueBead, px - 10, py - 10, 20, 20);
      g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.beginPath(); g.arc(px, py, 11, 0, TAU); g.stroke();
    }
    g.restore();
    g.textAlign = "left"; g.font = `700 ${narrow ? 12 : 14}px Figtree, system-ui`; g.fillStyle = "#9fe8d6";
    g.fillText("dashed line = exactly right", x + 10, y + 16);
  }

  // ----- the opening picture: old glass, plus powders, makes glass you can blow -----
  const heap = [["amber", -26, 6], ["green", 4, 8], ["window", 30, 5], ["clear", -12, 4], ["amber", 16, -6], ["window", -30, -5], ["green", -8, -9], ["clear", 34, -10],
    ["amber", 2, -18], ["window", -20, -20], ["green", 22, -22], ["amber", -2, -32]];
  function intro(g, box, w, h, dt) {
    gl.begin({ mode: 2, geo: [w * 0.32, h * 0.12, w * 0.36, h * 0.66] }, still ? 0 : clock);
    const third = w / 3, s = Math.min(third / 105, h / 130), base = h * 0.66;
    heap.forEach(([id, x, y], i) => {
      const kind = LOOK[id].kind;
      const p = { id, kind, ...shapeOf(kind, i % 6), seed: i * 1.7, angle: Math.sin(i * 12.3) * 1.4 };
      draw(p, third / 2 + x * s, base + (y - 24) * s, s * 1.1, 20);
    });
    const jw = 54 * s, jx = w / 2 - jw / 2, rim = base - 62 * s;
    gl.grain({ left: jx, width: jw, top: base - 20 * s, bottom: base, tint: LOOK.sodaAsh.tint, seed: 3 });
    gl.grain({ left: jx, width: jw, top: base - 33 * s, bottom: base - 20 * s, tint: LOOK.borax.tint, seed: 9 });
    gl.grain({ left: jx, width: jw, top: base - 41 * s, bottom: base - 33 * s, tint: LOOK.potash.tint, seed: 5 });
    gl.jar([jx, rim, jw, base]);

    const cx = w - third / 2 + 8 * s, cy = base - 32 * s, R = 31 * s * (1 + (still ? 0 : 0.04 * Math.sin(clock * 1.6)));
    const start = cx - R * 1.25, len = R * 2.25, top = new Float32Array(N), bot = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), u0 = 0.56;
      const half = u < u0 ? 3 * s + (R - 3 * s) * Math.pow(Math.sin((u / u0) * (Math.PI / 2)), 1.6) : R * Math.sqrt(Math.max(0, 1 - Math.pow((u - u0) / (1 - u0), 2)));
      top[i] = cy - half; bot[i] = cy + half;
    }
    gl.gather({ top, bot, start, len, unit: s, T: 1010, fluid: 0.5, spin: clock * 1.6, crack: 0, tint: [0.82, 0.55, 0.2],
      bubble: [start + len * 0.56, cy, len * 0.3, R * 0.68] });

    // the pipe, the signs and the three names
    const X = box.x, Y = box.y;
    const rod = g.createLinearGradient(0, Y + cy - 3 * s, 0, Y + cy + 3 * s);
    rod.addColorStop(0, "#aeb8ca"); rod.addColorStop(0.4, "#dfe6f2"); rod.addColorStop(1, "#38404f");
    g.fillStyle = rod; g.fillRect(X + start - 20 * s, Y + cy - 2.6 * s, 22 * s, 5.2 * s);
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#ffb457";
    g.strokeStyle = "#ffb457"; g.lineWidth = 6; g.lineCap = "round"; g.lineJoin = "round";
    const mark = (x, y, d) => { g.beginPath(); d.forEach(([a, b, c, e]) => { g.moveTo(x + a, y + b); g.lineTo(x + c, y + e); }); g.stroke(); };
    const r = Math.min(20, third * 0.07), my = Y + base - 30 * s;
    mark(X + third, my, [[-r, 0, r, 0], [0, -r, 0, r]]);
    mark(X + third * 2 - 16 * s, my, [[-r, 0, r, 0], [r, 0, 0, -r * 0.8], [r, 0, 0, r * 0.8]]);
    const size = Math.max(13, Math.min(21, third * 0.066));
    [["Your old glass", "bottles, windows"], ["A few powders", "Gather works out how much"], ["Glass to blow", "a recipe to test"]].forEach(([a, b], i) => {
      const x = X + third * (i + 0.5);
      g.fillStyle = "#fff"; g.font = `800 ${size}px Figtree, system-ui`;
      g.fillText(third < 120 ? ["Old glass", "Powders", "To blow"][i] : a, x, Y + base + 30);
      if (third > 190) { g.fillStyle = "#c0cbdf"; g.font = `500 ${size * 0.78}px Figtree, system-ui`; g.fillText(b, x, Y + base + 30 + size * 1.35); }
    });
  }

  // ----- a thermometer marking where each glass in the pot goes soft -----
  function thermometer(g, box, width, { T, marks }) {
    const narrow = width < 100;
    const x = box.x + box.w - width + (narrow ? 34 : 28), top = box.y + box.h * 0.1, bottom = box.y + box.h * 0.86;
    const Y = (t) => bottom - clamp((t - 400) / 1100) * (bottom - top);
    const tube = (w, color) => { g.lineCap = "round"; g.lineWidth = w; g.strokeStyle = color; g.beginPath(); g.moveTo(x, bottom); g.lineTo(x, top); g.stroke(); };
    tube(20, "rgba(190,210,240,.35)"); tube(16, "#141a26");
    const fill = g.createLinearGradient(0, bottom, 0, top);
    fill.addColorStop(0, "#c2241c"); fill.addColorStop(0.55, "#ff7a1c"); fill.addColorStop(1, "#ffd96a");
    g.strokeStyle = fill; g.lineWidth = 10; g.beginPath(); g.moveTo(x, bottom); g.lineTo(x, Y(T)); g.stroke();
    g.fillStyle = "#c2241c"; g.beginPath(); g.arc(x, bottom + 8, 13, 0, TAU); g.fill();
    g.textAlign = "left"; g.textBaseline = "middle";
    let last = Infinity;
    for (const m of [...marks].sort((a, b) => a.T - b.T)) {
      const at = Y(m.T), label = Math.min(at, last - 36), done = T >= m.T;
      last = label;
      g.lineWidth = 2; g.strokeStyle = done ? "#ffd08a" : "rgba(190,205,230,.6)";
      g.beginPath(); g.moveTo(x - 13, at); g.lineTo(x + 14, at); g.lineTo(x + 22, label); g.stroke();
      g.fillStyle = `rgb(${m.rgb})`; g.beginPath(); g.arc(x + 29, label, 6, 0, TAU); g.fill();
      if (!narrow) {
        g.fillStyle = done ? "#fff" : "#aab6cc"; g.font = "700 14px Figtree, system-ui";
        g.fillText(m.name.replace("Lab and oven borosilicate", "Borosilicate"), x + 41, label - 8);
        g.font = "500 13px Figtree, system-ui";
        g.fillStyle = done ? "#ffd08a" : "#8f9bb3";
        g.fillText(done ? "soft" : `soft at ${Math.round(m.T)}°`, x + 41, label + 9);
      }
    }
  }

  // ----- a stiff-to-runny meter under the gather, with the advice in large type -----
  function meter(g, box, height, { n, verdict, T }) {
    const w = Math.min(box.w - 24, 560), x = box.x + (box.w - w) / 2, y = box.y + box.h - height + 46;
    const at = (v) => x + clamp((9 - v) / 8) * w; // stiff on the left, runny on the right
    const zones = [[9, 6.6, "#4d5f86", "too stiff"], [6.6, 3.6, "#a98545", "firm"], [3.6, 2, "#43c69a", "just right"], [2, 1, "#d8552f", "too runny"]];
    g.textAlign = "center"; g.textBaseline = "middle";
    g.save(); g.beginPath(); g.roundRect(x, y, w, 16, 8); g.clip();
    for (const [a, b, c] of zones) { g.fillStyle = c; g.fillRect(at(a), y, at(b) - at(a) + 1, 16); }
    g.restore();
    g.font = "700 13px Figtree, system-ui"; g.fillStyle = "#c0cbdf";
    for (const [a, b, , name] of zones) {
      if (w < 420 && name === "firm") continue;
      if (w < 420 && name === "too runny") { g.textAlign = "right"; g.fillText("runny", x + w, y + 30); g.textAlign = "center"; }
      else g.fillText(name, (at(a) + at(b)) / 2 - (w < 420 && name === "just right" ? 14 : 0), y + 30);
    }
    const px = at(n);
    g.fillStyle = "#fff"; g.beginPath(); g.moveTo(px, y + 6); g.lineTo(px - 9, y - 9); g.lineTo(px + 9, y - 9); g.closePath(); g.fill();
    g.font = `400 ${box.w < 460 ? 19 : 28}px Gloock, serif`;
    g.fillText(verdict, box.x + box.w / 2, y - 30);
    g.font = "700 14px Figtree, system-ui"; g.fillStyle = "#c0cbdf"; g.textAlign = "right";
    g.fillText(`${Math.round(T)} °C`, x + w, y - 30);
  }

  let placed = "";
  function place(box) { // the glass canvas sits under the drawing area, with room for its glow
    const w = Math.round(box.w + 48), h = Math.round(box.h + 16);
    const css = `left:${box.x - 32}px;top:${box.y - 8}px;width:${w}px;height:${h}px`;
    if (css !== placed) { placed = css; canvas.style.cssText = css; }
    gl.resize(w, h);
    return { w, h };
  }

  return {
    setPile, cold, kick,
    draw(g, station, box, st, dt) {
      clock += dt;
      if (station !== station_) { station_ = station; bits = []; drips = []; }
      const solid = gl && (station === "start" || station === "pile" || station === "furnace" || station === "pipe" || station === "recipe") && box.w > 40 && box.h > 40;
      canvas.hidden = !solid;
      if (station === "proof") return proof(g, box, st, dt);
      if (!solid) return;
      // the melt and blow pictures leave room for their gauges
      const gaugeW = station === "furnace" ? (box.w < 460 ? 70 : 185) : 0, gaugeH = station === "pipe" ? 92 : 0;
      const { w, h } = place({ x: box.x, y: box.y, w: box.w - gaugeW, h: box.h - gaugeH });
      // the glass canvas starts 32 px left of and 8 px above the drawing area
      const inner = { x: box.x - 32, y: box.y - 8 };
      if (station === "start") intro(g, inner, w, h, dt);
      else if (station === "pile") crucible(w, h, 20, dt, null);
      else if (station === "furnace") {
        for (const p of pieces) p.fluid = st.fluidOf(p.id);
        crucible(w, h, st.T, dt, st.fluidity);
      } else if (station === "pipe") pipe(w, h, st, dt);
      else batch(g, inner, w, h, st.charge, st.names, dt);
      gl.end();
      if (station === "furnace") thermometer(g, box, gaugeW, st);
      if (station === "pipe" && st.mass) meter(g, box, gaugeH, st);
    },
  };
}
