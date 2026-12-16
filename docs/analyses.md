# Domain analyses

**Analyses** on the ribbon screens a design against its requirements and says what is not analyzed. Cars are the only designs with a registry so far; for any other design the command says so.

## Trust levels

`data/analysis-registry.json` declares one for every analysis, and `src/analysis/registry.ts` reads it strictly.

| `trust` | Shown as | Meaning |
| --- | --- | --- |
| `solver` | Solver result | A solver computed it. Nothing about a whole car is, so the reader refuses it until one is wired in. |
| `screening` | Analytic screening | A hand calculation on stated figures (`check`), or one the app does somewhere else (`where`). |
| `unsupported` | Unsupported | Nothing is computed. It carries `why` and no figure or verdict. |

Each analysis also names the `requirements` it judges, the [reference index](reference-index.md) entries worth checking (`references`, by identifier), the part-tree nodes it bears on (`nodes`, shown on those parts) and, if it belongs to one kind of design, `only`. A domain lists the system templates it `appliesTo` and its `assumptions`, each with a range, a default per kind and why.

## The car's screening checks

The maths is in `src/analysis/vehicle.ts`, on a level road in still air:

- resistance is `½ρ·Cd·A·v² + Crr·m·g`;
- **top speed** is where resistance times speed takes all of peak power times driveline efficiency;
- **acceleration** integrates from rest, pushing with the smaller of tire grip on the driven wheels and power divided by speed;
- **mass budget** compares the mass estimate with the budget. What the placed components weigh is a floor: more than the budget is over it, and less proves nothing while parts are unweighed.

Gearing, rev limits, shift time, rotating inertia and weight transfer are left out, so the speed and time are best cases. A verdict of "Within reach" means a best case does not rule the target out, never that the car will reach it.

Power is a figure the user gives. Nothing predicts it from the engine or motor parts.

## Assumptions

The requirements come from the design brief; changing one there or in the panel is the same change. An assumption the user sets is stored on the assembly with its reason ([schema](document-schema.md#analysis-assumptions)) and appears in the [rationale report](design-rationale.md). One left alone follows the registry's default.

## Adding to it

A new analysis that only says it is unsupported, or points somewhere else, is a registry entry. A new check also needs its calculation in `src/analysis/run.ts` and its id in `checkIds`. A new sort of design needs a registry domain, a [system template](document-schema.md#system-tree) and a front-door template in `src/intent/templates.ts`.
