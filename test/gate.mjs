// The checkpoint tests. Run: node test/gate.mjs
import { readFileSync } from "node:fs";
import { WASTE, DEFAULTS, solve, predict, molPercent } from "../site/core.js";

const model = JSON.parse(readFileSync(new URL("../site/model.json", import.meta.url)));

console.log("PNNL cullets, predicted vs measured (never in training)");
const measured = { clear: [98.2, 1456, 1016], green: [97.0, 1443, 1013], amber: [100.1, 1443, 980] };
for (const [id, [cte, melt, working]] of Object.entries(measured)) {
  const p = predict(model, molPercent(WASTE[id].oxides, model.oxides));
  console.log(`  ${id}: expansion ${p.expansion.value.toFixed(1)}/${cte}  10 Pa.s ${p.melt.value.toFixed(0)}/${melt}  1000 Pa.s ${p.working.value.toFixed(0)}/${working}`);
}

const piles = {
  "bar clear-out": { clear: 6, green: 4, amber: 4 },
  "renovation skip": { window: 12, clear: 3 },
  "amber and windows": { amber: 5, window: 8 },
};
const list = (c) => Object.entries(c).filter(([, v]) => v > 0.005).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", ");

for (const furnace of [1450, 1400]) {
  for (const mixColours of [false, true]) {
    console.log(`\nfurnace ${furnace} C, mix colours ${mixColours}`);
    for (const [name, pile] of Object.entries(piles)) {
      const opts = { ...DEFAULTS, furnace, mixColours };
      const t = Date.now();
      const a = solve(model, pile, opts);
      const ms = Date.now() - t;
      const base = solve(model, pile, opts, ["sodaAsh"]);
      const again = solve(model, pile, opts);
      const r = a.result;
      console.log(`  ${name}: ${r.feasible ? "OK " : "NO "} waste ${(100 * r.wasteShare).toFixed(0)}%  [${list(a.charge)}]  exp ${r.props.expansion.value.toFixed(1)}  melt ${r.props.melt.value.toFixed(0)} (to ${r.props.melt.high.toFixed(0)})  range ${r.workingRange.toFixed(0)}  ${ms} ms  repeat ${list(a.charge) === list(again.charge)}`);
      if (!r.feasible) console.log("     fails", JSON.stringify(r.fails));
      console.log(`     soda ash only: ${base.result.feasible ? "OK " : "NO "} waste ${(100 * base.result.wasteShare).toFixed(0)}%`);
    }
  }
}
