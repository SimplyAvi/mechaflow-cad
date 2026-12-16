# Design rationale - Classroom arm

## About this report

Project: Classroom arm. Made on 2026-12-16. Purpose: An industrial pick-and-place arm for a classroom in Europe, 3D printed, 2 kg payload

- Design template: Industrial pick-and-place
- Payload: 2 kg
- Process: FDM 3D printing
- Region: European Union
- Standard: ISO 10218-1:2025

Every figure is labeled. A Result came from a solver run; an Estimate did not, and that includes catalog material values and hand calculations. No solver has run for any decision here, so this report contains no analysis results. It does not certify that anything is safe or compliant.

## Requirement coverage

| No. | Design | Requirement | Value | Source | Parts it bears on | Decisions | References | Coverage |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | Arm assembly | Design type | Robot arm | Inferred | None named | None | None | Not addressed |
| R2 | Arm assembly | Kind | Industrial pick-and-place | Inferred | None named | None | None | Not addressed |
| R3 | Arm assembly | Payload | 2 kg | You said | None named | D2 | Prompt for an explicit safety factor target: Does not meet | Decision recorded |
| R4 | Arm assembly | Reach | 0.5 m | You said | None named | D3 | None | Decision recorded |
| R5 | Arm assembly | Cycle time | 5 s | Assumed | None named | None | None | Not addressed |
| R6 | Arm assembly | Process | FDM 3D printing | You said | None named | None | None | Not addressed |
| R7 | Arm assembly | Region | European Union | You said | None named | None | None | Not addressed |

## Decisions and options considered

### D1. How is the arm driven?

Subject: Arm assembly. Chosen: Hobby servos at each joint. Recorded by you on 2026-12-16.

#### Options considered for D1

| Option | Outcome |
| --- | --- |
| Hobby servos at each joint | Chosen |
| Stepper motors with belt drives | Rejected: Needs drivers, tensioning and more assembly time. |

Why: Students can wire and program them in one lesson.

- Linked to no requirement or reference.

### D2. Which material and process for Elbow beam?

Subject: Elbow beam. Chosen: Generic PETG printed polymer, FDM 3D printing. Recorded by you on 2026-12-16.

#### Options considered for D2

| Option | Mass | Stiffness (elastic modulus) | Yield strength | Heat deflection temperature | Deflection under Elbow beam study | Peak stress under Elbow beam study | Yield strength over stress | Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Aluminum 6061-T6, CNC machining | 207.4 g (Estimate) | 68.9 GPa (Estimate) | 276 MPa (Estimate) | 150 °C (Estimate) | 0.09449 mm (Estimate) | 3.906 MPa (Estimate) | 70.66 × (Estimate) | Rejected: Needs a CNC mill, which the classroom does not have. |
| Generic PLA printed polymer, FDM 3D printing | 95.23 g (Estimate) | 2 GPa (Estimate) | 45 MPa (Estimate) | 55 °C (Estimate) | 3.255 mm (Estimate) | 3.906 MPa (Estimate) | 11.52 × (Estimate) | Rejected: Lower heat deflection temperature than PETG near the shoulder motor. |
| Generic PETG printed polymer, FDM 3D printing | 97.54 g (Estimate) | 2.1 GPa (Estimate) | 40 MPa (Estimate) | 70 °C (Estimate) | 3.1 mm (Estimate) | 3.906 MPa (Estimate) | 10.24 × (Estimate) | Chosen |

Why: Prints in class and stays within the deflection a student can see and measure.

- Serves R3, Payload: 2 kg
- Relies on Prompt for an explicit safety factor target

How the figures were obtained:

- Mass (Aluminum 6061-T6, CNC machining): Modeled volume 76800 mm³ × catalog density 2700 kg/m³.
- Stiffness (elastic modulus), Yield strength, Service temperature limit, Heat deflection temperature: Typical value from the built-in material catalog, not a supplier certificate or coupon test.
- Deflection under Elbow beam study, Peak stress under Elbow beam study: Hand calculation, not analysis: a 200 × 24 × 16 mm rectangular cantilever held at one X end, each force taken as a point load at the middle of where it acts, self-weight left out. It ignores stress concentrations, how much the joint itself gives and buckling.
- Yield strength over stress: Catalog yield strength over the hand-calculated stress. Not a safety factor from analysis.
- Mass (Generic PLA printed polymer, FDM 3D printing): Modeled volume 76800 mm³ × catalog density 1240 kg/m³.
- Mass (Generic PETG printed polymer, FDM 3D printing): Modeled volume 76800 mm³ × catalog density 1270 kg/m³.

- Check this record: The geometry or the study has changed since it was recorded, so its figures may be out of date.

### D3. What size for Elbow beam?

Subject: Elbow beam. Chosen: 24 mm. Recorded by you on 2026-12-16.

#### Options considered for D3

| Option | Mass | Stiffness (elastic modulus) | Yield strength | Heat deflection temperature | Deflection under Elbow beam study | Peak stress under Elbow beam study | Yield strength over stress | Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 12 mm | 73.15 g (Estimate) | 2.1 GPa (Estimate) | 40 MPa (Estimate) | 70 °C (Estimate) | 7.349 mm (Estimate) | 6.944 MPa (Estimate) | 5.76 × (Estimate) | Rejected: Sags visibly under the load. |
| 16 mm | 97.54 g (Estimate) | 2.1 GPa (Estimate) | 40 MPa (Estimate) | 70 °C (Estimate) | 3.1 mm (Estimate) | 3.906 MPa (Estimate) | 10.24 × (Estimate) | Rejected: Still bends more than we want at full reach. |
| 24 mm | 146.3 g (Estimate) | 2.1 GPa (Estimate) | 40 MPa (Estimate) | 70 °C (Estimate) | 0.9186 mm (Estimate) | 1.736 MPa (Estimate) | 23.04 × (Estimate) | Chosen |

Why: Least deflection for a few grams more.

- Serves R4, Reach: 0.5 m

How the figures were obtained:

- Mass (12 mm): Modeled volume 57600 mm³ × catalog density 1270 kg/m³.
- Stiffness (elastic modulus), Yield strength, Heat deflection temperature: Typical value from the built-in material catalog, not a supplier certificate or coupon test.
- Deflection under Elbow beam study, Peak stress under Elbow beam study (12 mm): Hand calculation, not analysis: a 200 × 24 × 12 mm rectangular cantilever held at one X end, each force taken as a point load at the middle of where it acts, self-weight left out. It ignores stress concentrations, how much the joint itself gives and buckling.
- Yield strength over stress: Catalog yield strength over the hand-calculated stress. Not a safety factor from analysis.
- Mass (16 mm): Modeled volume 76800 mm³ × catalog density 1270 kg/m³.
- Deflection under Elbow beam study, Peak stress under Elbow beam study (16 mm): Hand calculation, not analysis: a 200 × 24 × 16 mm rectangular cantilever held at one X end, each force taken as a point load at the middle of where it acts, self-weight left out. It ignores stress concentrations, how much the joint itself gives and buckling.
- Mass (24 mm): Modeled volume 115200 mm³ × catalog density 1270 kg/m³.
- Deflection under Elbow beam study, Peak stress under Elbow beam study (24 mm): Hand calculation, not analysis: a 200 × 24 × 24 mm rectangular cantilever held at one X end, each force taken as a point load at the middle of where it acts, self-weight left out. It ignores stress concentrations, how much the joint itself gives and buckling.

## Rejected alternatives

| Decision | Option | Why not |
| --- | --- | --- |
| D1. How is the arm driven? | Stepper motors with belt drives | Needs drivers, tensioning and more assembly time. |
| D2. Which material and process for Elbow beam? | Aluminum 6061-T6, CNC machining | Needs a CNC mill, which the classroom does not have. |
| D2. Which material and process for Elbow beam? | Generic PLA printed polymer, FDM 3D printing | Lower heat deflection temperature than PETG near the shoulder motor. |
| D3. What size for Elbow beam? | 12 mm | Sags visibly under the load. |
| D3. What size for Elbow beam? | 16 mm | Still bends more than we want at full reach. |

## Standards compliance matrix

Each state is the author’s own judgement with its reason. MechaFlow does not verify compliance with any standard.

| Reference | Edition | Requirement | Design | State | Reason | Decisions |
| --- | --- | --- | --- | --- | --- | --- |
| Prompt for an explicit safety factor target | Not stated | R3 Payload | Arm assembly | Does not meet | No safety factor target is set yet. | D2 |
| [ISO 10218-1](<https://www.iso.org/standard/73933.html>) | 2025 | No requirement linked | Project | Not judged | None given | None |

## Studies

### Elbow beam study: Elbow beam

Material: Generic PETG printed polymer. Defined, not solved: no solver has run, so there are no results.

| Kind | Name | Size | Where | Source | Why |
| --- | --- | --- | --- | --- | --- |
| Fixture | Fixed at Left face | Held | Left face | You said | Set by you. |
| Load | Force on Right face | 20 N, Down (−Z) | Right face | You said | Set by you. |

## Standard parts and selection checks

| Design | Qty | Part | Designation | Selection check | Demand against rating | Rating source |
| --- | --- | --- | --- | --- | --- | --- |
| Arm assembly | 1 | M5 × 16 socket head cap screw, class 8.8 | ISO 4762 M5 × 16 8.8 | Not checked | No axial load stated. Rated 8,230 N. No shear load stated. Rated 6,816 N. | [Optimas: ISO metric thread stress areas and proof loads](<https://optimas.com/technical-resources/iso-metric-thread-proof-loads/>) |

## Open items and assumptions

- R5 Cycle time of Arm assembly is assumed (5 s), not stated.
- 5 of 7 requirements have no recorded decision.
- D2 Which material and process for Elbow beam? no longer matches its part and should be checked.

## Automated suggestions reviewed

No automated suggestions have been decided.
