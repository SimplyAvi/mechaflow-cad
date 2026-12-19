# Fabrication recommendations and process labels

Every custom part has a **process label**, a short code for how it is made. MechaFlow can recommend the choices behind it, each with its reason and what it rests on. Nothing is applied until you accept it.

## Not decided until you or the analysis say

A new part's process is **Not decided**. Choosing a material does not choose one, even a material that is usually printed. Project creation, the charter, the start card and the part breakdown set none.

It is set only:

| How | What happens |
| --- | --- |
| You pick it under **Manufacturing process** | Set on that part. |
| The project purpose, or a design's own sentence, says the thing is 3D printed | Each part starts as that print process when opened. Where the sentence names only some parts (“with 3D printed fingers”), only parts of that name do. |
| You tick **I will 3D print every part I make** on the project | Each part starts as printed when opened. |
| You accept a recommendation | Offered once the part has a solved [study](part-solver.md) of its present shape and material. |

A process applied from your words says where it came from under the part's process, and Undo takes it back. Setting the part to **Not decided** keeps it there. Rejecting or changing the **Process** suggestion in the charter stops the purpose from being applied. A part whose material no printer takes is left alone. Sentences are read by rule, and one that is not clear (“a frame for a 3D printer”) sets nothing.

Until a part is analyzed, **Recommend fabrication** is off and the lookup shows `X` and **Needs analysis**. When a study is solved, the study panel asks how the part should be made. The reason for the recommended process names the study's safety factor. A print is weaker across its layers, so the study reads as out of date once a print process is set, until it is solved again. A [drawing](drawings.md) of an undecided part states no general tolerance class or deburring note.

A circuit board laminate is the exception: FR4 is only made as a board, so its label reads `PCB`.

## Where to find it

| Where | What it does |
| --- | --- |
| **Recommend fabrication** on an open part, or in a solved study | Puts recommendations in the part's **Proposals** queue. |
| **Fabrication lookup** in the header | Lists every custom part of the project by label. Search names, labels and meanings, filter by process or status, and read what each code means and why it was chosen. A typed label is spelled out even when no part carries it. |
| **Recommend fabrication** on a node of the system tree | A first word on a part that is not modeled yet, from its name alone. |
| [Rationale report](design-rationale.md) | A table of labels, and each accepted choice as a decision record. |
| [2D drawing](drawings.md) | The label, in the title block. |

![The fabrication lookup, with one part's label spelled out](screenshots/fabrication-lookup.png)

## The label

```
PROCESS-MATERIAL-TREATMENT-FINISH-MARKING
CNC-AL6061-0-AN2-LM
```

is a CNC milled 6061 aluminium part, not heat treated, Type II anodized and laser marked.

| Position | Codes |
| --- | --- |
| Process | `FDM`, `SLA`, `SLS`, `CNC`, `SHT` sheet metal, `CAST` sand casting, `MOLD` injection molding, `PCB` |
| Material | `AL6061`, `LCS` low-carbon steel, `ST4140`, `PLA`, `PETG`, `PACF` carbon fiber nylon, `RESIN`, `PA12`, `TPU`, `EVA` foam, `FR4`. A casting or molding names its feedstock: `CASTAL`, `GIRON`, `CSTEEL`, `BRASS`, `ABS`, `POM`, `PA`, `PC`, `PE`, `PP` |
| Heat treatment | `0` none, `QT` quench and temper, `CH` case harden, `PCU` post-cure, `ANN` anneal |
| Finish | `0` as made, `AN2` anodize, `AN3` hard anodize, `BOX` black oxide, `ZN` zinc plate, `PC` powder coat, `BB` media blast |
| Marking | `0` none, `LM` laser, `EN` engraved, `MI` modeled in |

`X` in any position means nobody has decided it. The codes are in `data/fabrication.seed.json`; `src/fabrication/label.ts` encodes and decodes them. A [2D drawing](drawings.md) carries the label in its title block; its finish and heat treatment notes name the accepted choices, unless something else is typed on the drawing.

### Why it is built this way

- **Five fixed positions.** A label reads the same for every part, so two can be compared at a glance, and a missing choice shows as `X` instead of shifting the others.
- **Order of work.** Forming, then what it is made of, then what is done to it, in the order a shop does it.
- **`0` and `X` differ.** "No heat treatment" is a decision; "not decided" is not.
- **Short enough to mark on a part.** Codes are capital letters and digits, with no hyphen inside one.
- **Worked out, never stored.** The label comes from the part's process, material and fabrication steps each time, so it cannot disagree with them. The part's name and revision identify it; the label says how it is made, and parts made the same way share one.

The lookup shows suggestions in the positions nobody has decided, dashed, and says so in the row's status. Everywhere else (the part's card, the report, a drawing) shows only what is decided.

## What is recommended

The engine (`src/fabrication/recommend.ts`) reads the part's material, process, shape and name, and what the designs using it record: joints it turns or slides on, loads in its studies, and whether the brief says it works outdoors. It does no stress or fatigue analysis.

| Choice | How it is picked |
| --- | --- |
| Process | Only for an analyzed part with none chosen, from the processes the material catalog lists. A flat extrusion thin enough for the generic sheet profile goes to sheet metal; other metal is milled; polymers are printed. |
| Heat treatment | 4140 that is loaded, moves on a joint or is named like a wearing part is quenched and tempered. Low-carbon steel that rubs is case hardened, never quench hardened. 6061-T6 is left alone. Resin prints are post-cured. |
| Finish | Aluminium is anodized, hard anodized where it slides or wears. Steel is zinc plated, black oxided where fits matter, or powder coated as sheet. SLS parts and sand castings are blasted. |
| Marking | Laser on milled and sheet metal, modeled in for printed, molded and cast parts, none where no face is 10 × 5 mm or more. |

### What each recommendation rests on

Every recommendation carries one or more of these, shown beside it:

| Basis | Meaning |
| --- | --- |
| Standard | A named standard, with a link. It is also listed in the report's standards matrix. MechaFlow does not check that a part meets it. |
| Published | A page that says it, with a link. |
| Material data | The built-in material catalog's starter values. |
| Process rule | A limit from [process rules](process-rules.md), with its source. |
| Rule of thumb | Common shop practice that no source here states. |
| Your choice | You picked something else. The recommendation's sources are not carried over to it. |

The sources are listed in `data/fabrication.seed.json` with the date they were read. Each supports the sentence that cites it and nothing more.

## Review, records and staleness

Each choice is its own proposal, with the process first and the rest waiting for it. **Edit** picks another choice; changing the process recalculates what follows. Accepting sets the choice on the part and writes a [decision record](design-rationale.md) with the options, why the others lost and the basis. Undoing takes both back.

Asking again replaces what is not yet accepted and leaves alone what was decided on the same grounds. When the material, process or use of a part changes, asking again proposes over the earlier record and keeps its history. A record that no longer matches its part shows as **Check record**.

## Parts that are not modeled

A node of the system tree has only a name, so its advice is a route for that kind of part (forged, cast, formed from sheet, or machined or printed), read from the name with the list under `byName` in the data file. A name that says nothing gets no advice. It is shown only when asked for, says that it decides nothing, is not recorded as a decision and sets nothing.

## Limits

- Heat treatment, finish and marking are one choice each. Masking, case depth, coating thickness and hardness callouts are not recorded.
- Lead times, cost and which shop can do a finish are not covered.
- The advice is a starting point. Confirm it with whoever makes the part.
