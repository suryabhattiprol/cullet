# Cullet

**Track:** Sustainability
**Tagline:** Turn old bottles and windows into glass you can blow.

## The problem

In 2018 the United States sent about 7.6 million tons of glass to landfill, and only 31.3% of glass containers were recycled ([EPA](https://www.epa.gov/facts-and-figures-about-materials-waste-and-recycling/glass-material-specific-data)).

A small glass studio could reuse some of it, but bottles and windows were not made for blowing by hand. A mix may not melt in the studio's furnace, may stiffen before it can be shaped, or may crack against the glass it is joined to. Each way of finding out costs a test melt.

## The solution

Cullet is the glass trade's word for waste glass saved to be melted again. The website suggests which test melt to try first:

1. Say what waste glass you have.
2. Watch it soften in a furnace and come onto the blowpipe.
3. Get a recipe that uses as much of your glass as it can, with small amounts of soda ash, potash, limestone, borax or sand.

The recipe has to meet your furnace limit and expansion target, and the site says so when your pile makes less than you asked for, or when it finds no recipe at all.

## How the AI works

- **Model:** quadratic ridge regression predicts thermal expansion and four viscosity temperatures from a glass's oxide composition.
- **Data:** 33,645 silica glasses from 3,600 publications in the SciGlass database.
- **Search:** a seeded search then looks for the recipe with the most waste glass that passes every limit, using the model for each candidate. It checks the furnace limit at the hot end of the error range.
- **Runs in the browser:** no account, no server, and nothing you enter leaves the page.

## How accurate it is

Testing holds out whole publications, five times, so the model is scored on work it never saw.

| Property | Median error |
|---|---|
| Expansion (10⁻⁷ per °C) | 2.2 to 2.8 |
| Melting temperature (10 Pa.s) | 29 to 39 °C |
| Working temperature (1,000 Pa.s) | 17 to 24 °C |
| Softening point | 15 to 23 °C |
| Annealing point | 9 to 12 °C |

For expansion, always guessing the median is off by about 20 to 23.

## Development process

- **Challenge:** a recipe can look good on paper by leaning on one powder. An early version exceeded its own powder limits in some recipes, and it could quietly return less glass than requested. Both are fixed: limits now apply to the glass actually made.
- **What that cost:** some recipes disappeared. One test pile of bar bottles has no recipe at a 1400 °C furnace limit, though it does at 1450 °C.
- **Learned:** testing on unseen publications matters, and so does saying "no recipe".
- **Next:** test melts with a studio.

## Responsible AI and limits

- **No recipe from Cullet has been melted.** Treat every result as a test melt, for trained studios with ventilation and dust and heat protection.
- On three bottle glasses measured by Pacific Northwest National Laboratory, the model reads the melting temperature 28 to 46 °C low.
- Colour, bubbles, foaming and crystals are not predicted. Matching expansion does not prove two glasses are safe to join.
- Window and borosilicate compositions are typical values, not measurements of your pile.
- Never melt lead crystal, screen glass, mirrors, fluorescent tubes or unidentified glass.
- No carbon saving is claimed. Some powders release CO₂, and each recipe shows how much.

## Impact

The aim is fewer wasted test melts, so more studios can try waste glass. Studios can take only a small share of the glass thrown away, and no studio has been interviewed yet.

## Earlier version and AI disclosure

This project was first built and entered as [Gather](https://devpost.com/software/gather-yp4inh) in the Future Materials Innovation Challenge on December 23, 2026, inside this hackathon's submission period. Since then it was renamed, the two recipe faults above were fixed, and the name gained a hover explanation.

Claude Code, Anthropic's AI coding agent, wrote the code and text.

## Built with

javascript, html5, css, webgl2, python, numpy, sciglass, claude-code

## Links

- Live site: https://suryabhattiprol.github.io/cullet/
- Code: https://github.com/suryabhattiprol/cullet

## Credits

[SciGlass](https://github.com/epam/SciGlass) (Open Database License), [PNNL-14227](https://www.osti.gov/servlets/purl/15010651), [typical soda-lime compositions](https://en.wikipedia.org/wiki/Soda%E2%80%93lime_glass). Fonts: Gloock and Figtree.
