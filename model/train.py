"""Train Gather's glass property models on SciGlass and test them on unseen publications.

Data: SciGlass (ODbL), https://github.com/drcassar/SciGlass, file sciglass/select/SciGK.csv.zip.
Run: python3 -I model/train.py   (writes site/model.json and model/report.json)

The cleaning rules below were fixed before the first test run.
"""
import csv, io, json, os, sys, zipfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.expanduser("~/.cache/gather/SciGK.csv.zip")

# mol% columns in SciGK -> names used by the site
OXIDES = {"SIO2": "SiO2", "AL2O3": "Al2O3", "B2O3": "B2O3", "CAO": "CaO", "MgO": "MgO",
          "NA2O": "Na2O", "K2O": "K2O", "Li2O": "Li2O", "BAO": "BaO", "SRO": "SrO",
          "ZNO": "ZnO", "ZRO2": "ZrO2", "TIO2": "TiO2", "P2O5": "P2O5", "FemOn": "Fe2O3",
          "PBO": "PbO"}
NAMES = list(OXIDES.values())

# property: (columns, first non-empty wins; plausible range)
PROPS = {
    "expansion": (["TEC210", "TEC160", "TEC350", "TEC100", "TEC55", "ANY_TEC"], (20, 250)),  # 1e-7/K
    "melt":      (["T2"], (900, 2000)),            # deg C at 10 Pa.s
    "working":   (["T4"], (700, 1700)),            # deg C at 1000 Pa.s
    "softening": (["LPT"], (450, 1000)),           # Littleton point, deg C
    "annealing": (["ANPT", "T13"], (350, 850)),    # deg C
}
LAMBDAS = [1e-3, 1e-2, 1e-1, 1.0, 10.0]
SEEDS = [1, 2, 3, 4, 5]


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return 0.0


def load():
    X, Y, pub = [], {p: [] for p in PROPS}, []
    with zipfile.ZipFile(DATA) as z, z.open("SciGK.csv") as raw:
        for row in csv.DictReader(io.TextIOWrapper(raw, "utf-8", errors="replace"), delimiter="\t"):
            x = [num(row[c]) for c in OXIDES]
            # keep complete, silica-based, essentially lead-free glasses
            if not (99.0 <= sum(x) <= 101.0) or x[0] < 45 or x[NAMES.index("PbO")] >= 1:
                continue
            vals = {}
            for p, (cols, (lo, hi)) in PROPS.items():
                v = next((num(row[c]) for c in cols if num(row[c]) != 0), 0.0)
                vals[p] = v if lo <= v <= hi else np.nan
            if all(np.isnan(v) for v in vals.values()):
                continue
            X.append(x)
            pub.append(row["KOD"])
            for p in PROPS:
                Y[p].append(vals[p])
    return np.array(X), {p: np.array(v) for p, v in Y.items()}, np.array(pub)


def features(X):
    """Linear and pairwise terms of the oxide fractions."""
    F = X / 100.0
    i, j = np.triu_indices(F.shape[1])
    return np.hstack([F, F[:, i] * F[:, j]])


def fit(A, y, lam):
    mu, sd = A.mean(0), A.std(0)
    sd[sd < 1e-8] = 1.0
    Z = (A - mu) / sd
    w = np.linalg.solve(Z.T @ Z + lam * np.eye(Z.shape[1]), Z.T @ (y - y.mean()))
    coef = w / sd
    return coef, y.mean() - mu @ coef


def split_pubs(pub, seed, frac=0.2):
    u = np.unique(pub)
    rng = np.random.default_rng(seed)
    held = set(rng.choice(u, int(len(u) * frac), replace=False))
    return np.array([p in held for p in pub])


def evaluate(A, X, y, pub):
    keys = np.array(["|".join(f"{v:.1f}" for v in r) for r in X])
    runs, resid, points = [], [], []
    for seed in SEEDS:
        test = split_pubs(pub, seed)
        train = ~test
        seen = set(keys[train])
        test &= np.array([k not in seen for k in keys])  # no repeated compositions
        inner = split_pubs(pub[train], seed + 100)        # pick lambda inside training only
        Atr, ytr = A[train], y[train]
        def inner_err(l):
            c, b = fit(Atr[~inner], ytr[~inner], l)
            return np.median(np.abs(Atr[inner] @ c + b - ytr[inner]))
        lam = min(LAMBDAS, key=inner_err)
        c, b = fit(Atr, ytr, lam)
        e = A[test] @ c + b - y[test]                     # predicted minus measured
        base = np.abs(np.median(ytr) - y[test])
        runs.append(dict(seed=seed, lam=lam, glasses=int(test.sum()), papers=int(len(set(pub[test]))),
                         median=float(np.median(np.abs(e))), p90=float(np.percentile(np.abs(e), 90)),
                         baseline_median=float(np.median(base))))
        resid.append(e)
        if seed == SEEDS[0]:  # an even sample of one test split, for the site's chart
            idx = np.random.default_rng(0).permutation(len(e))[:500]
            points = [[round(float(m), 1), round(float(m + d), 1)] for m, d in zip(y[test][idx], e[idx])]
            average = float(np.median(ytr))
    return runs, np.concatenate(resid), points, average


def main():
    X, Y, pub = load()
    print(f"{len(X)} glasses from {len(set(pub))} publications")
    A_all = features(X)
    model = {"oxides": NAMES, "properties": {}}
    report = {"glasses": int(len(X)), "publications": int(len(set(pub))), "properties": {}}
    for p in PROPS:
        m = ~np.isnan(Y[p])
        A, x, y, pb = A_all[m], X[m], Y[p][m], pub[m]
        runs, e, points, average = evaluate(A, x, y, pb)
        lam = float(np.median([r["lam"] for r in runs]))
        c, b = fit(A, y, lam)
        q10, q50, q90 = np.percentile(e, [10, 50, 90])
        model["properties"][p] = dict(
            coef=[float(f"{v:.8g}") for v in c], intercept=float(b),
            # central 80% of held-out (predicted - measured)
            err_q10=float(q10), err_q50=float(q50), err_q90=float(q90),
            lo=[float(v) for v in np.percentile(x, 0.5, axis=0)],
            hi=[float(v) for v in np.percentile(x, 99.5, axis=0)],
            n=int(len(y)))
        med = [r["median"] for r in runs]
        report["properties"][p] = dict(n=int(len(y)), runs=runs,
                                       median_min=min(med), median_max=max(med),
                                       average=average, points=points)
        print(f"{p:10s} n={len(y):6d}  median error {min(med):.1f} to {max(med):.1f}  "
              f"90th pct {min(r['p90'] for r in runs):.1f} to {max(r['p90'] for r in runs):.1f}  "
              f"baseline {np.mean([r['baseline_median'] for r in runs]):.1f}  bias q10/50/90 {q10:.1f}/{q50:.1f}/{q90:.1f}")
    with open(os.path.join(HERE, "..", "site", "model.json"), "w") as f:
        json.dump(model, f, separators=(",", ":"))
    with open(os.path.join(HERE, "report.json"), "w") as f:
        json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
