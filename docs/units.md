# Units: metric or US customary

A project is shown and typed in one unit system, Metric or US customary. It is a view: nothing stored changes with it.

## What is stored

Every stored value stays in one fixed unit per quantity, so a saved project opens unchanged in either system and switching to US customary and back moves no number:

| Quantity | Stored in | Metric shows | US customary shows |
| --- | --- | --- | --- |
| length | mm | mm, m from 1 m | in, ft from 3 ft |
| area, volume | mm², mm³ | mm², m² / mm³, cm³ | in², ft² / in³, ft³ |
| mass | kg | g below 1 kg, kg | oz below 1 lb, lb |
| force | N | N, kN from 10 kN | lbf |
| torque | N·m | N·m | lbf·in, lbf·ft from 100 lbf·in |
| stress | MPa | MPa, GPa from 1000 MPa | psi |
| stiffness, a spring's or band's rate | N/m | N/m | lbf/in |
| temperature | °C | °C | °F |
| temperatureRise | °C | °C | °F |
| current | A | mA below 0.1 A, A | mA below 0.1 A, A |
| voltage | V | mV below 1 V, V, kV from 1000 V | the same |
| power | W | mW below 1 W, W, kW from 1000 W | the same |
| density | kg/m³ | kg/m³ | lb/in³ |
| acceleration | m/s² | m/s² | ft/s² |
| distance between places (shops) | km | km | mi |

The choice is the `unitSystem` field of the project's manifest (`project.mfproject.json`), written by `Workspace.updateUnitSystem` and carried in a project bundle. A project that has not chosen one is metric.

## Showing and typing a number

All of it goes through `src/units/units.ts`; do not format a quantity by hand in a component.

```ts
const units = useUnits();                      // from UnitsContext, the project's system
units.text('force', 20);                       // "20 N", or "4.5 lbf" in US customary
units.label('Size', 'force');                  // "Size (N)" or "Size (lbf)"
units.read('force', input, original);          // what was typed, as newtons
```

- A stored value is passed in its stored unit. `text` picks the unit that fits its size; `figure` gives the number alone in the system's base unit, for a column or a label that names the unit.
- Typed values accept a unit of either system: `5 lbf`, `2 in`, `3/4 in`, `5 ft 6 in`, `1 lb 8 oz`, `44 lbf in`, `1800 psi`, `70 °F`. A bare number is read in the unit on the field's label.
- A field prefilled with a stored value reads back as that stored value when it is left as it was (`readField`), so opening a field and pressing Apply does not move the number by rounding.
- A proposal's edit form left open while the display units or the unit system change shows each length again in the new length unit, and each force and torque again in the new system, from the number its field read as, so **Update proposal** takes that number. Text that reads as no number stays as typed.
- Standard parts stay metric (ISO); a US size is shown beside the nearest one. An inch-series library is not part of this.
- Liquids, such as a car's fuel tank and engine oil, show in L, or in US gallons (gal) in US customary.
- A gas pressure, such as the pressure in an engine's cylinder, shows in bar where a screen asks for it (`{ unit: 'bar' }`), or in psi in US customary. Stress stays in MPa.

## Where it is chosen

- **Unit system** in the status bar is the project's setting. It is saved with the project, so a project reopens in the system it was left in, and a project that never chose one follows its document's length unit (inches mean US customary).
- **Display units** beside it is the document's length unit and keeps working: it offers mm, cm and m in the metric system and in in US customary. Switching the system never rewrites a document.
- Stored prose such as a recommendation's reasons is written in metric and converted when it is shown (`units.prose`), so no stored text changes either.
- A proposal's value picked from a list, such as the hand assist's spring, is kept as the list's label, written in metric. The Proposals panel shows such a value and the list's choices converted in the same way, and keeps the label as written.
- The hand assist's grip and stiffness are written into such prose to the six figures their fields show wherever the sentence's own rounding would drop any (`typedText` in `src/units/typedFigure.ts`), so a figure typed in US customary converts back as typed, to the three figures prose shows: 1 lbf reads 1 lbf, not the 0.989 lbf of 4.4 N.
- Drawings are dimensioned in the shown length unit; the title block says which.
- The arm assist in-use bar tells the wearer how hard they push against the arm in newtons with the mass that weighs as much, and in US customary in pounds-force alone: a pound-force is what a pound weighs, so a mass beside it would repeat the figure.
- Not converted yet: the library upgrade dialog, and flow rates and speeds such as mm³/s and mm/s.
