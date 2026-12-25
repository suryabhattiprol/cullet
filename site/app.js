import { WASTE, ADDITIVES, DEFAULTS, evaluate, solve, predict, molPercent } from "./core.js";
import { createScene, LOOK } from "./scene.js";

const $ = (s) => document.querySelector(s);
const [model, report] = await Promise.all(["model.json", "report.json"].map((u) => fetch(u).then((r) => r.json())));
const MATERIALS = { ...WASTE, ...ADDITIVES };
const NAMES = Object.fromEntries(Object.entries(MATERIALS).map(([id, m]) => [id, m.name]));
const SAMPLE = { window: 6, amber: 3 };
const pile = { ...SAMPLE };
const scene = createScene();
let state = null; // the current pile, evaluated
let recipe = null; // the last recipe found

const deg = (v) => `${Math.round(v)} °C`;
const range = (q) => `${Math.round(q.low)} to ${Math.round(q.high)}`;

// ---------- viscosity ----------
// log10(viscosity / Pa.s) at the temperatures the model predicts
const POINTS = [["melt", 1], ["working", 3], ["softening", 6.6], ["annealing", 12]];
function logViscosity(props, T) {
  const p = POINTS.map(([k, n]) => [props[k].value, n]); // temperature falls as n rises
  let i = 0;
  while (i < p.length - 2 && T < p[i + 1][0]) i++;
  const [t1, n1] = p[i], [t2, n2] = p[i + 1];
  const u = (t) => 1 / (Math.max(t, 20) + 273.15); // close to straight in 1/T
  return n1 + ((n2 - n1) * (u(T) - u(t1))) / (u(t2) - u(t1));
}
const fluidity = (n) => Math.min(1, Math.max(0, (8 - n) / 6)); // 0 rigid, 1 runny

// each material on its own, for how its pieces behave in the furnace
const OWN = Object.fromEntries(Object.entries(MATERIALS).map(([id, m]) =>
  [id, WASTE[id] ? predict(model, molPercent(m.oxides, model.oxides)) : null]));

// ---------- stations ----------
const screens = [...document.querySelectorAll(".screen")];
const ids = screens.map((s) => s.dataset.id);
let at = Math.max(0, ids.indexOf(location.hash.slice(1)));
screens.forEach((s, i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = s.dataset.name;
  b.onclick = () => go(i);
  $("#stations").append(b);
});

function go(i) {
  if (i < 0 || i >= screens.length) return;
  at = i;
  screens.forEach((s, k) => { s.classList.toggle("on", k === i); s.classList.toggle("before", k < i); s.inert = k !== i; });
  [...$("#stations").children].forEach((b, k) => (k === i ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current")));
  $("#back").disabled = i === 0;
  $("#next").disabled = i === screens.length - 1;
  $("#back b").textContent = screens[i - 1]?.dataset.name || "";
  $("#next b").textContent = screens[i + 1]?.dataset.name || "";
  $("#where").textContent = "Your ← → keys work too";
  history.replaceState(null, "", `#${ids[i]}`);
  if (ids[i] === "furnace") { scene.cold(); furnaceT = 420; ramp = true; }
  if (ids[i] === "pile") scene.cold();
  if (ids[i] === "pipe") { pipeT = 1100; blown = 0; showPipe(); }
}
$("#begin").onclick = () => go(at + 1);
$("#back").onclick = () => go(at - 1);
$("#next").onclick = () => go(at + 1);

// ---------- pile ----------
function row(id, m) {
  const li = document.createElement("li");
  li.innerHTML = `<span class="chip" style="background:rgb(${LOOK[id].rgb})"></span><span>${m.name}</span>
    <span class="amount"><button type="button" data-d="-1" aria-label="Less ${m.name}">−</button>
    <output data-id="${id}"></output><button type="button" data-d="1" aria-label="More ${m.name}">+</button></span>`;
  li.querySelectorAll("button").forEach((b) => (b.onclick = () => {
    const step = ADDITIVES[id] ? 0.25 : 1;
    pile[id] = Math.max(0, +((pile[id] || 0) + step * +b.dataset.d).toFixed(2));
    update();
  }));
  return li;
}
for (const [id, m] of Object.entries(WASTE)) $("#stock").append(row(id, m));
for (const [id, m] of Object.entries(ADDITIVES)) $("#extra").append(row(id, m));
const setPile = (next) => { Object.keys(pile).forEach((k) => delete pile[k]); Object.assign(pile, next); update(); };
$("#sample").onclick = () => setPile(SAMPLE);
$("#clear").onclick = () => setPile({});
$("#more").onclick = () => {
  const open = $("#extra").hidden;
  $("#extra").hidden = !open;
  $("#more").setAttribute("aria-expanded", String(open));
};

// ---------- furnace ----------
let furnaceT = 420, ramp = true;
function showFurnace() {
  $("#furnaceTemp").textContent = furnaceT < 30 ? "Cold" : deg(furnaceT);
  $("#furnaceRange").value = furnaceT;
}
const setHeat = (T) => { ramp = false; furnaceT = Math.min(1500, Math.max(20, T)); showFurnace(); };
$("#furnaceRange").oninput = (e) => setHeat(+e.target.value);
$("#hotter").onclick = () => setHeat(furnaceT + 50);
$("#cooler").onclick = () => setHeat(furnaceT - 50);

// ---------- pipe ----------
let pipeT = 1100, blown = 0, note = "";
function verdictFor(n) {
  if (n < 2) return "Too runny, let it cool";
  if (n < 3.6) return "Just right, blow now";
  if (n < 6.6) return "Getting firm, reheat soon";
  return "Too stiff, reheat it";
}
const X = (T) => 8 + ((T - 500) / 1000) * 304;
const Y = (n) => 8 + (Math.min(13, Math.max(0, n)) / 13) * 140;
function drawCurve() {
  if (!state.mass) { $("#curve").innerHTML = ""; return; }
  const p = state.props;
  const line = (key) => POINTS.map(([k, n]) => `${X(p[k][key])},${Y(n)}`);
  $("#curve").innerHTML =
    [600, 900, 1200, 1500].map((t) => `<text x="${X(t)}" y="166" text-anchor="${t === 1500 ? "end" : "middle"}">${t}°</text>`).join("") +
    `<rect x="8" y="${Y(2)}" width="304" height="${Y(3.6) - Y(2)}" fill="#9fdccf" opacity=".14"/>` +
    `<text x="10" y="${Y(2.8) + 4}">just right</text><text x="10" y="18">runny</text><text x="312" y="148" text-anchor="end">stiff</text>` +
    `<polygon points="${[...line("low"), ...line("high").reverse()].join(" ")}" fill="#ffb457" opacity=".22"/>` +
    `<polyline points="${line("value").join(" ")}" fill="none" stroke="#ffb457" stroke-width="2.5"/>` +
    `<circle id="marker" r="5" fill="#fff"/>`;
}
function showPipe() {
  const text = !state.mass ? "The pipe is empty" : note || verdictFor(logViscosity(state.props, pipeT));
  if ($("#verdict").textContent !== text) $("#verdict").textContent = text;
  const m = $("#marker");
  if (m && state.mass) { m.setAttribute("cx", X(Math.max(500, pipeT))); m.setAttribute("cy", Y(logViscosity(state.props, pipeT))); }
}
let noteTimer;
function say(t) { note = t; clearTimeout(noteTimer); noteTimer = setTimeout(() => (note = ""), 1800); showPipe(); }
function reheat() { pipeT = Math.min(1350, pipeT + 120); note = ""; scene.kick("reheat"); showPipe(); }
function blow() {
  if (!state.mass) return;
  const n = logViscosity(state.props, pipeT);
  if (n < 2) say("Too runny, the bubble bursts");
  else if (n > 5.5) say("Too stiff to blow");
  else if (blown >= 1) say("Any thinner and it breaks");
  else { blown = Math.min(1, blown + 0.34); scene.kick("blow"); say("It swells with your breath"); }
}
$("#reheat").onclick = reheat;
$("#blow").onclick = blow;

function tintOf() {
  const c = [0, 0, 0];
  let all = 0;
  for (const [id, kg] of Object.entries(pile)) {
    if (!WASTE[id] || !kg) continue;
    const weight = kg * (id === "green" || id === "amber" ? 3 : 1); // strong colourants dominate
    LOOK[id].tint.forEach((v, i) => (c[i] += v * weight));
    all += weight;
  }
  return all ? c.map((v) => v / all) : [0.85, 0.95, 0.92];
}

// ---------- everything that depends on the pile ----------
function update() {
  document.querySelectorAll("output[data-id]").forEach((o) => (o.textContent = `${pile[o.dataset.id] || 0} kg`));
  scene.setPile(pile);
  state = evaluate(model, pile, settings());
  const warnings = [];
  if (state.mass) {
    const p = state.props, s = settings();
    $("#numbers").innerHTML = [
      ["Grows when heated", p.expansion.value.toFixed(0), range(p.expansion), "expansion"],
      ["Best to blow at", deg(p.working.value), range(p.working), "working point"],
      ["Cool slowly at", deg(p.annealing.value), range(p.annealing), "so it does not crack later"],
    ].map(([k, v, r, why]) => `<div><dt>${k}<small>${why}</small></dt><dd>${v}<small>likely ${r}</small></dd></div>`).join("");
    const off = p.expansion.value - s.target;
    if (Math.abs(off) > s.tolerance) warnings.push(`May crack if joined to your target glass.`);
    if (state.fails.domain) warnings.push("Unusual mix: treat the numbers as guesses.");
    const colours = new Set(Object.keys(pile).filter((id) => WASTE[id] && pile[id]).map((id) => WASTE[id].colour));
    if (colours.size > 1) warnings.push("Mixed colours: final colour unknown.");
  } else $("#numbers").innerHTML = "";
  $("#warnings").textContent = warnings.join(" ");
  drawCurve();
  showPipe();
}

// ---------- recipe ----------
function settings() {
  const f = $("#settings").elements;
  return { ...DEFAULTS, target: +f.target.value || DEFAULTS.target, furnace: +f.furnace.value || DEFAULTS.furnace,
    batch: Math.max(1, +f.batch.value || DEFAULTS.batch), mixColours: f.mixColours.checked };
}
const invite = "";
$("#result").innerHTML = invite;

function findRecipe() {
  const stock = Object.fromEntries(Object.entries(pile).filter(([id, kg]) => WASTE[id] && kg > 0));
  const out = $("#result");
  if (!Object.keys(stock).length) { out.innerHTML = "<p>There is no waste glass in your pile. Go back to the first screen and add some.</p>"; return; }
  out.innerHTML = "<p>Searching…</p>";
  $("#settings").parentElement.classList.add("searched");
  setTimeout(() => {
    const opts = settings();
    const best = solve(model, stock, opts);
    const r = best.result, p = r.props;
    if (!r.feasible) {
      recipe = null;
      const why = [];
      if (r.fails.furnace) why.push("will not melt at your furnace heat");
      if (r.fails.expansion) why.push("cannot reach your expansion");
      if (r.fails.workingRange) why.push("stiffens too fast to work");
      if (r.fails.caps) why.push("needs more powder than the limits allow");
      if (r.fails.domain) why.push("is too unusual to predict");
      out.innerHTML = `<p class="big">No recipe yet</p><p>This pile ${why.join(" and ")}. Try a hotter furnace or add window or bottle glass.</p>`;
      return;
    }
    recipe = best.charge;
    const plain = solve(model, stock, opts, ["sodaAsh"]).result;
    const left = opts.mixColours || !best.colour ? [] : Object.keys(stock).filter((id) => WASTE[id].colour !== best.colour).map((id) => NAMES[id].toLowerCase());
    const amounts = (set) => Object.entries(recipe).filter(([id, kg]) => set[id] && kg >= 0.005)
      .map(([id, kg]) => `<li><span class="chip" style="background:rgb(${LOOK[id].rgb})"></span>${NAMES[id]}<b>${kg.toFixed(2)} kg</b></li>`).join("");
    const buy = amounts(ADDITIVES);
    out.innerHTML = `<p class="huge">${Math.round(100 * r.wasteShare)}%<small>old glass</small></p>
      ${r.mass < opts.batch * 0.99 ? `<p class="warn" role="status"><strong>Makes ${r.mass.toFixed(1)} kg, not ${opts.batch} kg.</strong> ${left.length ? "One colour of your glass runs short." : "Your pile runs short."}</p>` : ""}
      <h3>From your pile</h3><ul class="amounts">${amounts(WASTE)}</ul>
      ${buy ? `<h3>Add</h3><ul class="amounts">${buy}</ul>` : ""}
      ${left.length ? `<p class="hint">Left out to keep colour: ${left.join(", ")}.</p>` : ""}
      <p class="warn">Untested: melt a small batch first. Trained studios only. No lead, screen or mirror glass.</p>
      <div class="buttons"><button type="button" id="take">Melt this</button><button type="button" id="print">Print</button></div>
      <details><summary>Predicted numbers</summary>
        <table><tbody>
          <tr><th></th><th>Guess</th><th>Likely</th></tr>
          <tr><th>Expansion</th><td>${p.expansion.value.toFixed(1)}</td><td>${range(p.expansion)}</td></tr>
          <tr><th>Melts °C</th><td>${Math.round(p.melt.value)}</td><td>${range(p.melt)}</td></tr>
          <tr><th>Blow °C</th><td>${Math.round(p.working.value)}</td><td>${range(p.working)}</td></tr>
          <tr><th>Anneal °C</th><td>${Math.round(p.annealing.value)}</td><td>${range(p.annealing)}</td></tr>
        </tbody></table>
        <p class="hint">${plain.feasible ? `Soda ash alone would also work (${Math.round(100 * plain.wasteShare)}% old glass).` : "Soda ash alone would not work."} Powders release about ${r.co2.toFixed(2)} kg CO₂.</p>
      </details>`;
    $("#take").onclick = () => { setPile(Object.fromEntries(Object.entries(recipe).filter(([, kg]) => kg >= 0.005).map(([id, kg]) => [id, +kg.toFixed(2)]))); go(ids.indexOf("furnace")); };
    $("#print").onclick = () => print();
  }, 30);
}
$("#settings").onsubmit = (e) => { e.preventDefault(); findRecipe(); };
$("#settings").oninput = () => { $("#settings").parentElement.classList.remove("searched"); recipe = null; $("#result").innerHTML = invite; update(); };

// ---------- proof ----------
const PROPS = { expansion: ["Expansion", ""], melt: ["Melting", "°C"], working: ["Blowing", "°C"], softening: ["Softening", "°C"], annealing: ["Slow cooling", "°C"] };
const MEASURED = { clear: { expansion: 98.2, melt: 1456, working: 1016 }, green: { expansion: 97.0, melt: 1443, working: 1013 }, amber: { expansion: 100.1, melt: 1443, working: 980 } };
let prop = "expansion";
const span = (a, d) => `${Math.min(...a).toFixed(d)} to ${Math.max(...a).toFixed(d)}`;
function showProp(key) {
  prop = key;
  [...$("#propTabs").children].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === key)));
  const runs = report.properties[key].runs, d = key === "expansion" ? 1 : 0, unit = PROPS[key][1] || "units";
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const ours = runs.map((r) => r.median), theirs = runs.map((r) => r.baseline_median);
  const u = unit === "units" ? "points" : unit;
  $("#bars").innerHTML = `<p class="bar"><span>Cullet is usually off by <b>${span(ours, d)} ${u}</b></span><i style="width:${Math.max(3, (100 * mean(ours)) / mean(theirs))}%"></i></p>
    <p class="bar other"><span>Just guessing: <b>${span(theirs, d)} ${u}</b></span><i style="width:100%"></i></p>`;
  const marks = Object.entries(MEASURED).filter(([, m]) => m[key]);
  $("#cullet").innerHTML = marks.length
    ? `<tr><th>Real bottle</th><th>Guess</th><th>Lab</th></tr>` + marks.map(([id, m]) => `<tr><td>${NAMES[id]}</td><td>${OWN[id][key].value.toFixed(d)}</td><td>${m[key].toFixed(d)}</td></tr>`).join("")
    : "<tr><td>The laboratory did not measure this one the same way.</td></tr>";
}
for (const [key, [name]] of Object.entries(PROPS)) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = name; b.dataset.k = key;
  b.onclick = () => showProp(key);
  $("#propTabs").append(b);
}

const stepProp = (by) => { const keys = Object.keys(PROPS); showProp(keys[(keys.indexOf(prop) + by + keys.length) % keys.length]); };
$("#propUp").onclick = () => stepProp(-1);
$("#propDown").onclick = () => stepProp(1);

// ---------- keys ----------
// a mouse click should not leave focus on a button, or space and enter would press it again
addEventListener("click", (e) => { if (e.detail) e.target.closest?.("button")?.blur(); });
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const el = e.target, typing = el.matches?.('input[type="number"]');
  const id = ids[at];
  if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !typing) {
    e.preventDefault();
    go(at + (e.key === "ArrowRight" ? 1 : -1));
  } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !typing) {
    const up = e.key === "ArrowUp" ? 1 : -1;
    if (id === "furnace") { e.preventDefault(); setHeat(furnaceT + 50 * up); }
    else if (id === "pipe") { e.preventDefault(); up > 0 ? reheat() : ((pipeT = Math.max(500, pipeT - 80)), showPipe()); }
    else if (id === "proof") {
      e.preventDefault();
      stepProp(-up);
    }
  } else if (e.key === " " && id === "pipe" && !el.matches("button")) { e.preventDefault(); blow(); }
  else if (e.key === "Enter" && id === "recipe" && !el.matches("button")) { e.preventDefault(); findRecipe(); }
});

// ---------- animation ----------
const canvas = $("#art"), g = canvas.getContext("2d");
function fit() {
  const r = canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  canvas.width = r.width * d; canvas.height = r.height * d;
  g.setTransform(d, 0, 0, d, 0, 0);
}
new ResizeObserver(fit).observe(canvas);

let last = performance.now();
function frame(now) {
  // follow the clock in small steps, so a slow or throttled screen does not slow the glass down
  const elapsed = Math.min(1.2, Math.max(0, (now - last) / 1000));
  last = now;
  for (let left = elapsed; left > 0; left -= 0.033) step(Math.min(0.033, left));
  requestAnimationFrame(frame);
}
function step(dt) {
  const id = ids[at], slot = screens[at].querySelector(".slot");
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (slot) {
    // offsets ignore the slide-in transform, so the drawing does not drift
    const box = { x: slot.offsetLeft, y: slot.offsetTop, w: slot.offsetWidth, h: slot.offsetHeight };
    let st = {};
    if (id === "furnace") {
      if (ramp) { furnaceT = Math.min(1350, furnaceT + (furnaceT > 660 && furnaceT < 900 ? 28 : 180) * dt); showFurnace(); ramp = furnaceT < 1350; }
      st = {
        T: furnaceT,
        marks: Object.keys(WASTE).filter((m) => pile[m]).map((m) => ({ name: NAMES[m], rgb: LOOK[m].rgb, T: OWN[m].softening.value })),
        fluidity: state.mass ? fluidity(logViscosity(state.props, furnaceT)) : 0,
        // powders dissolve into whatever glass is already molten
        fluidOf: (m) => OWN[m] ? fluidity(logViscosity(OWN[m], furnaceT)) : fluidity(logViscosity(state.props, furnaceT)),
      };
    } else if (id === "pipe") {
      pipeT = Math.max(500, pipeT - 14 * dt);
      showPipe();
      st = { T: pipeT, n: state.mass ? logViscosity(state.props, pipeT) : 0, verdict: $("#verdict").textContent, mass: state.mass, blown, tint: tintOf(), off: state.mass ? state.props.expansion.value - settings().target : 0,
        fluidity: state.mass ? fluidity(logViscosity(state.props, pipeT)) : 0 };
    } else if (id === "recipe") st = { charge: recipe || pile, names: NAMES };
    else if (id === "proof") {
      const p = report.properties[prop];
      st = { key: prop, points: p.points, average: p.average, unit: PROPS[prop][1] || "expansion",
        marks: Object.entries(MEASURED).filter(([, m]) => m[prop]).map(([mid, m]) => [m[prop], OWN[mid][prop].value]) };
    }
    g.save(); // nothing drawn may spill over the text
    g.beginPath();
    g.rect(box.x - 40, box.y - 12, box.w + 80, box.h + 16);
    g.clip();
    scene.draw(g, id, box, st, dt);
    g.restore();
  }
}

showProp(prop);
update();
go(at);
requestAnimationFrame(frame);
