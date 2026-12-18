# Decision records and the design-rationale report

## Recording a decision

Open a part, or select a component in an assembly, and choose **Decisions** on the ribbon. With no component selected in an assembly, the decision is about the design itself.

| Start with | What it compares |
| --- | --- |
| Compare materials | Material and process pairs the catalog allows: mass, modulus, yield strength and temperature limit. |
| Sweep a dimension | 2 to 8 sizes of one extrusion depth, hole diameter, fillet radius or chamfer distance, each rebuilt by the geometry kernel. |
| Record another choice | Options you name yourself, with no figures. |

Choose one option, say why, and say why not each of the others. A decision links to the requirements it serves and the references it relies on. **Also set it on the part** (open parts only) applies the choice; recording from an assembly changes no part, and the decision shows on that part's page under [How the design uses this part](part-rollup.md).

Revising keeps the earlier choices in the record's history. A record whose part, material or study has changed since is marked, not silently updated. The record format is in the [document schema](document-schema.md#decisions).

A [fabrication choice](fabrication.md) you accept is recorded the same way, with what it rests on in place of figures. It cannot be revised in this form: ask for recommendations again, or edit the proposal before accepting it.

## What a decision rests on

Each decision reads **Backed by analysis**, **Partly backed**, **Chosen by you, not analyzed**, **Out of date** or **Contradicted**, from the checks and studies it links to under **Analysis it rests on**. The app says a decision is approved for its use only while a linked check or study passes and is current. Hand calculations, rules of thumb and your own reason are listed as what they are. See [what a decision rests on](decision-evidence.md). Each figure opens onto how it was worked out, and the **Learning** switch in the command bar removes every prompt toward analysis while keeping the labels and the working ([Learning](decision-evidence.md#learning)).

## What the figures are

No solver exists yet, so every computed figure is labeled **Estimate**. The schema only accepts **Result** for a figure that names the solver run it came from.

Mass is the modeled volume times catalog density. Deflection, stress and margin over yield appear only when the part has a [study](document-schema.md#studies) and the screening in `src/precision/screening.ts` can stand behind them: a plain rectangular block, held at exactly one end, at least three times as long as it is wide or deep, loaded by forces and gravity. It is beam theory by hand, not analysis. Otherwise the figure is left empty with the reason.

## The report

**Report** on the ribbon builds one report for the active project: requirement coverage, the [screening checks and unsupported analyses](analyses.md) of a car design with their trust levels and assumptions, each decision with its options, rejected alternatives, what it rests on (an Evidence column), the [process label](fabrication.md) of every custom part, each printed part's [size against your printers](process-rules.md#printer-size), a standards-compliance matrix, studies, standard parts with their selection checks, open items and reviewed automation proposals.

- **Download Markdown** saves it as a `.md` file.
- **Print or save as PDF** uses the browser's print dialog.

Coverage says whether a decision is recorded or a reference judged, never that a requirement is satisfied. Compliance states are the author's own judgements; MechaFlow does not verify compliance. A [sample report](samples/design-rationale-classroom-arm.md) is checked in, also as [PDF](samples/design-rationale-classroom-arm.pdf).
