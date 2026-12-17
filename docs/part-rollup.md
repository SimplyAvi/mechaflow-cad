# How the design uses a part

A part is reused, and what the design says about it is recorded where it was decided: a decision about the Upper arm link's material is on the assembly, in the Decisions panel of that component. The part's own document holds only what is true of the part itself.

So the part's page, the card at the top of the left rail while a part is open, has a **How the design uses this part** button that opens a read-only panel beside the part. It is read from the project each time and copied into nothing, so it cannot go stale and cannot contradict a second assembly that uses the same part.

## What it lists

For each assembly of the project that places the part (a part used in two assemblies lists both, each with a button that opens it):

| Row | What it says |
| --- | --- |
| Used as | The component names, and the revision of the part that assembly holds when it is not the current one. |
| Decisions about it | Each question with what was chosen of how many, how far it is backed ([what a decision rests on](decision-evidence.md)), the evidence by kind and the reason. |
| Needs it serves | The requirements those decisions name, and those the part's node in the system tree was planned for, as the design states them. |
| Checks its decisions rest on | The analyses the decisions link, by title, marked as judged in the assembly. |
| Wires at it | Each run that ends on one of its connectors or is routed through a point of it, with its signals. |

Below those, **Recorded on this part** lists decisions recorded on the part itself, and **Checks of this part** its own Checks, each with **Show me**.

## A bought part

A library part (a screw, a motor, a servo, a driver) is bought as it is, so there is no document of it to open. Its component's panel in the assembly has the same **How the design uses this part** button instead, and the page opens beside the assembly with the part's name at the top. It lists the same rows, read from the same project, for every assembly of the project that places the part: how the part is used, the decisions about it with what they rest on, the needs they serve, the checks they link and the wires that end on it. The assembly on screen is already open, so its rows have no **Open** button; any other assembly that places the part has one. A decision or wire not yet saved is read as it stands. Reading it changes nothing.

![The page of a bought stepper driver, read beside the assembly: its decision backed by the driver check, the check it rests on, and the wires that end on it](screenshots/part-rollup-bought-part-1440x900.png)

## What it never does

- **It changes nothing.** Opening the page leaves the part's revision and its saved state as they were.
- **It does not guess at analysis.** A check is read where it is judged, and the Checks panel holds one design at a time. A decision that links analysis of an assembly that is not open says it rests on analysis judged in that assembly and offers to open it. It is never shown as backed, and never as unanalyzed, from here. A decision that links nothing reads **Chosen by you, not analyzed**, as everywhere, and **Learning** adds its usual note.
- **It does not say a wire clears the part.** The list says which runs end on the part or are routed through it. Whether a run clears the part, through an opening, is the assembly's wire check ([wiring](wiring-electronics.md)).

## What is written into the part

Facts about the part itself are part data, as before: its material and process, and the feature a wire needs to pass. The decision form's **Also set it on the part** (when it is made from the part) applies a chosen material or dimension. A decision recorded from an assembly stays in the assembly and the form says so: it shows on the part's page and does not change the part's material or process.

The code is `src/precision/partRollup.ts` (what is read) and `src/precision/UsedByDesign.tsx` (the panel), opened from `DocumentCard` for a part and from `ComponentDetails` for a bought one.
