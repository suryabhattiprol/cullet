# Cullet

Tip in the waste glass you have, see how it would behave on the blowpipe, and get the recipe that uses the most of it.

No recipe from Cullet has been melted. Treat every output as a starting point for a small test melt by a trained studio.

**Live site: https://suryabhattiprol.github.io/cullet/**

## Run it

    python3 -m http.server 4173 --directory site

Then open http://localhost:4173.

Cullet is one screen with seven steps: Start, Your glass, Melt, Blow, Recipe, Trust and Limits. Left and right arrows (or the large Back and Next buttons) move between them. Up and down change the furnace heat, reheat or cool the gather, or switch the property on the Trust chart. Space blows into the gather. Enter finds the recipe.

The animations are illustrations driven by each material's predicted viscosity, not a physics simulation.

## Reproduce the numbers

Download `sciglass/select/SciGK.csv.zip` from https://github.com/drcassar/SciGlass into `~/.cache/cullet/`, then:

    python3 -I model/train.py   # fits and tests the models (needs numpy)
    node test/gate.mjs          # recipe tests and the three bottle glasses

## How it works

1. Each material is turned into oxide weights, allowing for the gas and water lost from soda ash, limestone, potash and borax.
2. Quadratic ridge regression predicts expansion and four temperatures from the oxide mole fractions. It is trained on 33,645 silica glasses from 3,600 publications.
3. Testing holds out whole publications, five times. Ranges shown on the site are the central 80% of those test errors.
4. A seeded search finds the most waste glass that meets the expansion target, the furnace limit (checked at the hot end of the range) and a minimum working range.

## Results

| Property | Median error on unseen publications |
|---|---|
| Expansion (10⁻⁷ per °C) | 2.2 to 2.8 |
| Temperature at 10 Pa.s | 29 to 39 °C |
| Temperature at 1,000 Pa.s | 17 to 24 °C |
| Softening point | 15 to 23 °C |
| Annealing point | 9 to 12 °C |

On three measured bottle glasses (PNNL-14227) the model reads the melting temperature 28 to 46 °C low.

At a 1400 °C furnace limit, two of the three test piles got a recipe (81 to 92% waste), the bar clear-out got none, and adding soda ash alone failed on all three. At 1450 °C all three got a recipe. At 1450 °C, soda ash alone does just as well on the two piles made mostly of window glass. The 1400 °C default was chosen after seeing this.

## Limits

Cullet cannot predict colour, bubbles, foaming or crystallisation, or certify that two glasses are safe to join. Window and borosilicate compositions are typical values. The expansion data mixes several measurement temperature ranges.

## Credits

- SciGlass database, Open Database License: https://github.com/epam/SciGlass
- Pacific Northwest National Laboratory report PNNL-14227: https://www.osti.gov/servlets/purl/15010651
- Typical soda-lime compositions: https://en.wikipedia.org/wiki/Soda%E2%80%93lime_glass
- Related work: SciGlass Next (GlassNet), GlassPanacea, and Ercoli (https://doi.org/10.1111/ijag.70029)
- Fonts: Gloock and Figtree (Google Fonts)

## Data licence

`site/model.json`, `site/report.json` and `model/report.json` are derived from the SciGlass database and are shared under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

## Earlier version

Cullet was first built and entered as [Gather](https://github.com/suryabhattiprol/gather) in the Future Materials Innovation Challenge 2026. This repository keeps that commit history; the change here is the new name.

## AI disclosure

Built during the Future Materials Innovation Challenge 2026 with an AI coding agent (Claude Code), which wrote the code and text.
