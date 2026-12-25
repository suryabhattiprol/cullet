// Cullet's chemistry, property model and recipe solver. Pure functions, no DOM.
// The website and the tests (test/gate.mjs) run this same file.

// g/mol
export const MOLAR = {
  SiO2: 60.084, Al2O3: 101.961, B2O3: 69.62, CaO: 56.077, MgO: 40.304, Na2O: 61.979,
  K2O: 94.196, Li2O: 29.88, BaO: 153.326, SrO: 103.62, ZnO: 81.38, ZrO2: 123.218,
  TiO2: 79.866, P2O5: 141.945, Fe2O3: 159.687, PbO: 223.2,
};

// Weight % of oxides in the glass each material leaves behind, and `yield`:
// kg of glass per kg charged (carbonates and borax lose gas and water).
export const WASTE = {
  clear: {
    name: "Clear bottles", colour: "clear", source: "PNNL-14227 Table 3.1",
    oxides: { SiO2: 65.40, Na2O: 13.17, K2O: 1.48, Li2O: 0.03, CaO: 9.39, MgO: 0.21, Al2O3: 1.54, B2O3: 0.06, Fe2O3: 0.099, TiO2: 0.06, SrO: 0.03, ZnO: 0.01, ZrO2: 0.22, BaO: 0.07 },
  },
  green: {
    name: "Green bottles", colour: "green", source: "PNNL-14227 Table 3.1",
    oxides: { SiO2: 67.99, Na2O: 14.52, K2O: 1.07, Li2O: 0.04, CaO: 9.99, MgO: 1.40, Al2O3: 1.66, B2O3: 0.07, Fe2O3: 0.337, TiO2: 0.06, SrO: 0.02, ZnO: 0.01, ZrO2: 0.02, BaO: 0.04 },
  },
  amber: {
    name: "Amber bottles", colour: "amber", source: "PNNL-14227 Table 3.1",
    oxides: { SiO2: 67.48, Na2O: 16.11, K2O: 1.35, Li2O: 0.01, CaO: 9.20, MgO: 0.39, Al2O3: 2.11, B2O3: 0.07, Fe2O3: 0.310, TiO2: 0.09, SrO: 0.03, ZnO: 0.01, ZrO2: 0.03, BaO: 0.11 },
  },
  window: {
    name: "Window panes", colour: "clear", source: "typical flat glass, not measured",
    oxides: { SiO2: 73, Na2O: 14, CaO: 9, MgO: 4, Al2O3: 0.15, K2O: 0.03, TiO2: 0.02, Fe2O3: 0.1 },
  },
  boro: {
    name: "Lab and oven borosilicate", colour: "clear", source: "typical borosilicate, not measured",
    oxides: { SiO2: 80.6, B2O3: 13, Na2O: 4, Al2O3: 2.3 },
  },
};

export const ADDITIVES = {
  sodaAsh:   { name: "Soda ash",  oxides: { Na2O: 100 }, yield: 0.5849, co2: 0.415, max: 0.15 },
  potash:    { name: "Potash",    oxides: { K2O: 100 },  yield: 0.6816, co2: 0.318, max: 0.08 },
  limestone: { name: "Limestone", oxides: { CaO: 100 },  yield: 0.5603, co2: 0.440, max: 0.12 },
  borax:     { name: "Borax",     oxides: { Na2O: 30.8, B2O3: 69.2 }, yield: 0.5273, co2: 0, max: 0.10 },
  sand:      { name: "Sand",      oxides: { SiO2: 100 }, yield: 1, co2: 0, max: 0.20 },
};

const material = (id) => WASTE[id] || ADDITIVES[id];

/** Charge masses (kg) -> glass oxide weights (kg) and glass mass. */
export function glassFrom(charge) {
  const ox = {};
  let mass = 0;
  for (const [id, kg] of Object.entries(charge)) {
    if (!(kg > 0)) continue;
    const m = material(id);
    const glass = kg * (m.yield ?? 1);
    const total = Object.values(m.oxides).reduce((a, b) => a + b, 0); // analyses do not sum to 100
    for (const [o, w] of Object.entries(m.oxides)) ox[o] = (ox[o] || 0) + (glass * w) / total;
    mass += glass;
  }
  return { ox, mass };
}

/** Oxide weights -> mol % vector in the model's oxide order. */
export function molPercent(ox, order) {
  const mol = order.map((o) => (ox[o] || 0) / MOLAR[o]);
  const t = mol.reduce((a, b) => a + b, 0);
  return mol.map((v) => (t ? (100 * v) / t : 0));
}

function featureVector(x) {
  const f = x.map((v) => v / 100);
  const out = f.slice();
  for (let i = 0; i < f.length; i++) for (let j = i; j < f.length; j++) out.push(f[i] * f[j]);
  return out;
}

/**
 * Predicted properties with the central 80% range seen on unseen publications.
 * error = predicted - measured, so measured lies in [value - q90, value - q10].
 */
export function predict(model, x) {
  const f = featureVector(x);
  const out = {};
  for (const [name, p] of Object.entries(model.properties)) {
    let v = p.intercept;
    for (let i = 0; i < f.length; i++) v += p.coef[i] * f[i];
    out[name] = { value: v, low: v - p.err_q90, high: v - p.err_q10 };
  }
  return out;
}

/** Oxides outside what 99% of the training glasses contain. */
export function outOfRange(model, x) {
  const p = model.properties.expansion;
  return model.oxides.filter((o, i) => x[i] < p.lo[i] - 0.3 || x[i] > p.hi[i] + 0.3);
}

export const DEFAULTS = {
  target: 96,        // expansion, 1e-7/K ("COE 96" studio glass)
  tolerance: 3,
  furnace: 1400,     // highest furnace temperature, deg C
  minWorkingRange: 280, // deg C between softening point and 1000 Pa.s
  batch: 10,         // kg of glass
  mixColours: false,
};

export function evaluate(model, charge, opts) {
  const { ox, mass } = glassFrom(charge);
  const x = molPercent(ox, model.oxides);
  const props = predict(model, x);
  let wasteGlass = 0, co2 = 0;
  for (const [id, kg] of Object.entries(charge)) {
    if (WASTE[id]) wasteGlass += Math.max(kg, 0);
    else co2 += Math.max(kg, 0) * ADDITIVES[id].co2;
  }
  const workingRange = props.working.value - props.softening.value;
  const fails = {
    expansion: Math.max(0, Math.abs(props.expansion.value - opts.target) - opts.tolerance),
    furnace: Math.max(0, props.melt.high - opts.furnace), // upper band, not the central guess
    workingRange: Math.max(0, opts.minWorkingRange - workingRange),
    domain: outOfRange(model, x).length,
    // each powder stays under its share of the glass actually made, also in a short batch
    caps: Object.entries(charge).reduce((over, [id, kg]) =>
      over + (ADDITIVES[id] && mass ? Math.max(0, kg / mass - ADDITIVES[id].max - 1e-9) : 0), 0),
  };
  return { x, mass, props, workingRange, wasteShare: mass ? wasteGlass / mass : 0, co2, fails,
           feasible: Object.values(fails).every((v) => v === 0) };
}

const penalty = (f) => f.expansion / 1 + f.furnace / 10 + f.workingRange / 10 + f.domain * 5 + f.caps * 100;

function random(seed) { // mulberry32, so the same pile always gives the same recipe
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Most waste that meets every limit. stock = { wasteId: kg available }.
 * `additives` limits which additives may be used.
 */
export function solve(model, stock, options = {}, additives = Object.keys(ADDITIVES)) {
  const opts = { ...DEFAULTS, ...options };
  const colours = [...new Set(Object.keys(stock).filter((k) => stock[k] > 0).map((k) => WASTE[k].colour))];
  // unless colours may be mixed, solve each colour family on its own and keep the best
  const groups = opts.mixColours || colours.length < 2 ? [null] : colours;
  let best = null;
  for (const colour of groups) {
    const ids = Object.keys(stock).filter((k) => stock[k] > 0 && (!colour || WASTE[k].colour === colour));
    if (!ids.length) continue;
    const r = search(model, ids, stock, opts, additives);
    if (!best || better(r, best)) best = { ...r, colour: colour || (colours.length === 1 ? colours[0] : null) };
  }
  return best;
}

function better(a, b) {
  if (a.result.feasible !== b.result.feasible) return a.result.feasible;
  return a.score > b.score + 1e-9;
}

function search(model, ids, stock, opts, additives) {
  const vars = [...ids, ...additives];
  const upper = vars.map((v) => (WASTE[v] ? Math.min(stock[v], opts.batch * 1.02) : ADDITIVES[v].max * opts.batch));
  const toCharge = (z) => {
    const charge = Object.fromEntries(vars.map((v, i) => [v, z[i]]));
    const { mass } = glassFrom(charge);
    if (!mass) return null;
    // scale to the batch size, never beyond what is in stock
    let k = opts.batch / mass;
    for (const id of ids) if (charge[id] * k > stock[id]) k = stock[id] / charge[id];
    for (const v of vars) charge[v] *= k;
    return charge;
  };
  const score = (z) => {
    const charge = toCharge(z);
    if (!charge) return { score: -Infinity };
    const result = evaluate(model, charge, opts);
    const short = Math.max(0, 1 - result.mass / opts.batch); // not enough stock for a full batch
    const s = result.feasible
      ? 1000 + 100 * result.wasteShare - 0.5 * result.co2 - 5 * short
      : -penalty(result.fails) - 5 * short + result.wasteShare;
    return { score: s, result, charge };
  };
  const rand = random(7);
  let best = null;
  for (let start = 0; start < 24; start++) {
    let z = vars.map((v, i) => (start === 0 ? (WASTE[v] ? upper[i] : 0) : rand() * upper[i] * (WASTE[v] ? 1 : 0.6)));
    let cur = score(z);
    for (let step = 0.25; step > 0.002; step *= 0.6) {
      for (let improved = true, guard = 0; improved && guard < 40; guard++) {
        improved = false;
        // single moves, then paired moves that swap one material for another
        for (let i = 0; i < vars.length; i++) {
          for (let j = -1; j < vars.length; j++) {
            if (j === i) continue;
            for (const dir of [1, -1]) {
              const n = z.slice();
              n[i] = Math.min(upper[i], Math.max(0, n[i] + dir * step * opts.batch));
              if (j >= 0) n[j] = Math.min(upper[j], Math.max(0, n[j] - dir * step * opts.batch));
              const c = score(n);
              if (c.score > cur.score + 1e-9) { z = n; cur = c; improved = true; }
            }
          }
        }
      }
    }
    if (!best || cur.score > best.score) best = cur;
  }
  return best;
}
