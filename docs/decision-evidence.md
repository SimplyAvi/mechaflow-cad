# What a decision rests on

A [decision](design-rationale.md) used to be words: a typed reason beside some catalog figures. It now says how far it is backed, and by what.

## What a decision reads

| Reading | When |
| --- | --- |
| **Backed by analysis** | A check or study the decision links to passes now, nothing linked fails or is old, and every requirement the decision serves that Checks judges also passes. Only here does the app say **approved for this use**. |
| **Partly backed** | One linked analysis passes and another is not checked or is out of date, or the linked analysis passes while a requirement the decision serves is not yet shown to hold. |
| **Chosen by you, not analyzed** | Nothing linked passes: no link at all, or links that read Not checked. This is the reading of a decision that has only the user's word. It is a normal and honest state, and analysis is never required. |
| **Out of date** | The only analysis linked was worked out before the design changed. Resizing a linked part does this to a study: its solve no longer matches the part. |
| **Contradicted** | A linked check or study fails now. It goes under Open items in the [report](design-rationale.md#the-report), beside the failing check itself. |

The reading is worked out each time from the open design's [Checks](checks.md) entries (`src/precision/evidence.ts`), never stored, so it cannot go stale on its own: change the part and it turns Out of date by itself, solve again and it turns back. A fail outranks everything; a pass is never counted while something linked is old.

## Evidence, by kind

Every piece of evidence says what kind it is, so a learner sees the ladder from a calculated result down to a promise.

| Kind | What it is | Backs the decision? |
| --- | --- | --- |
| Analysis result | An entry of the Checks panel, a study's included (`study:<id>`), with its state and the figure it gave. Linked in the decision form under **Analysis it rests on**; **Show me** goes to it. | Yes, while it passes and is current. |
| Hand calculation | Working you wrote, one step each, or a figure the decision worked out from the catalog (mass, deflection, stress, margin over yield) with its method. Always labelled an estimate. | No |
| Rule of thumb | A rule you relied on, said as one. | No |
| Your word | The decision's reason. Always listed, last. | No |

A requirement the decision serves is listed with what Checks says of it (Payload: Not checked), so a decision never reads as settled while the need it serves is open.

Checks whose identity changes every time the design is edited (process rules and printer fit of a part version, one fit finding, a downloaded file) cannot be linked. Whatever is linked and later disappears is kept and says "No longer listed in Checks", reading Not checked, never Pass.

A check can only be read where it is judged: a decision recorded in a part document reads its links while that part is open. In the report, a decision from another document says "Open it to read this" for each link, never Pass.

## In the report

The report has an **Evidence behind the decisions** table, and so does its Markdown: No., Decision, Chosen, Standing and **Evidence**, each piece with its kind and, for an analysis, its state. Each decision's section carries the same with the steps of every hand calculation. The figure labels (**Result** or **Estimate**) and the worked figures under each option stay as they were.

The saved shape is in the [document schema](document-schema.md#decisions): an optional `evidence` list on a decision, each `analysis` naming its `check`, each `hand-calculation` showing its `steps`.

## Each figure and its working

Every figure an option is compared by opens onto **How it was worked out**: the kind of source it is, and the steps, one each. The same is under the weight on the part panel, in the design tree and in the report (**How each figure was worked out, and what kind of source it is**, under each decision's table).

| Figure | Source it reads as |
| --- | --- |
| Mass, deflection, stress, yield over stress | Hand calculation, each step shown |
| Stiffness, yield strength, temperature limit (catalog) | Rule of thumb: a typical figure looked up, not worked out for this part |
| A figure a solver run made | Analysis result |
| A weight you typed after weighing the part | Your word |

The working is kept as sentences in the metric text of the figure's `method`, one step to a sentence, and is shown in the project's units (`src/precision/evidence.ts`, `figureSource`).

### One weight

A decision's mass is the weight the part panel shows for the same shape (`weighShape`, `src/precision/printedMaterial.ts`, which [weights](weights.md) also use). An option made by FDM printing, or a part whose own process is FDM, is a **printed estimate**: a 1.2 mm solid shell and the infill share inside, at the part's own infill (the profile's 20% for a part not yet printed, which the working says). Anything else is **solid**. The solid figure is in the working ("If it were solid it would weigh 203.2 g"). In episode 4's (Make) plate the decision table and the part panel both read 71.85 g, printed estimate, and 203.2 g if solid; `learning.test.tsx` asserts it. A decision recorded before this change keeps the solid figure it recorded; revise it to bring it in line.

The deflection and stress estimates still carry the part's own weight as solid, the way the solver loads it.

## Learning

The **Learning** switch at the end of the command bar above the ribbon is a setting of the person, kept in this browser or desktop profile (`mechaflow.learning`) and not in any project or export. It is off until turned on.

While it is on:

- Analysis is never asked for. The decision form no longer says a study would add a deflection and a stress, and links to Checks sit under a collapsed **Link analysis (optional)**. The report's Open items do not list the analyses MechaFlow does not do; the table of them stays.
- Claims are as honest as ever. A choice nobody analyzed still reads **Chosen by you, not analyzed**, with the added line that analysis is not needed here, and "approved" is still said only when a linked check passes and is current.
- Every figure keeps its working, and the report says Learning is on.

## On the part's page

A part's page lists each decision about it with what it rests on, read from the assemblies and never copied into the part: see [how the design uses a part](part-rollup.md).
