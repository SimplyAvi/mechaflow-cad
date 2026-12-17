# Workspace and projects

A workspace is a set of projects. The header's project switcher creates, opens, switches, renames, closes and deletes them, in both the 3D workspace and the classic cockpit. Closing a project puts it on the recent list and deletes nothing. Undo (Ctrl/Cmd+Z) reverses a create or close until you change a document, or switch, rename or delete a project.

Each project has its own documents, open tabs, undo history, [references](reference-index.md) and cockpit design. Projects share only the [part libraries](part-libraries.md). A project can be exported as one file and imported anywhere.

![The project switcher in the 3D workspace](screenshots/projects-switcher.png)

## Rename and delete

Both act on the active project.

**Rename** changes the name in the index and the manifest, and renames `projects/<name>/` to match. A folder that is already there is never written into; the new one gets a number instead. The project from before there were several lives in the workspace's root, so only its name changes. Open documents, unsaved work and undo history stay, because they belong to the project's id.

**Delete** asks first, naming the project, and erases nothing. It is refused while the project has unsaved documents.

| Where | What happens to the files | To restore |
| --- | --- | --- |
| Desktop | `projects/<name>/` moves to the system Trash | Move the folder back to `projects/<name>`, then `Restore <name>` |
| Desktop, the root project | They stay in place | `Restore <name>` |
| Browser | They stay in place; the browser has no Trash | `Restore <name>` |

`Restore <name>` is under Recently deleted in the switcher, and on the screen shown when no project is open. A deleted project's folder stays reserved for it. There is no command that erases one for good.

![Confirming a delete on the desktop](screenshots/projects-delete-desktop.png)

## Layout

```
<workspace>/
  workspace.mfworkspace.json   which projects exist, are open, and are active
  library/                     your own parts, shared by every project
  projects/<name>/             one folder per project
    assemblies/, shared-parts/, parts/   the saved documents, organized (see part-libraries.md)
    project.mfproject.json     project identity, charter and pinned library copies
    dependencies/              the pinned copies themselves
    documents/index.json       one head per saved document
    versions/                  immutable document revisions
    references/                this project's imported references and attached files
    cockpit/session.json       the classic cockpit's design and reference images
```

The index is `{format: "mechaflow-cad.workspace", schema_version: "1.0", activeProjectId, projects, deleted}`. Each project entry holds `id` (the same as its manifest's), `name`, `folder`, `open` and `lastOpenedAt`. A `folder` is `""` (the workspace root) or `projects/<name>`; anything else is refused. A `deleted` entry also holds `deletedAt` and `trashed`; an index without the list has none. `movingTo` is present only while a rename is moving files, and the next launch uses it to find them if the rename was interrupted.

In the browser the workspace is this origin's private storage (OPFS), so it is separate per origin and port. On the desktop it is a folder on disk, and the files of each location above, except the [organized folders](part-libraries.md#project-folder), sit inside a `.mechaflow/` directory: `<workspace>/.mechaflow/workspace.mfworkspace.json` and `<workspace>/projects/<name>/.mechaflow/...`.

## Project charter

A project says what it is for in one sentence. Creating a project requires it, typed or spoken through the browser's speech recognition. A project from before charters opens as usual, with a quiet **Add a purpose** button beside the project switcher. The sentence is shown there and in the switcher, and editing it can be undone.

![A new project asks for its purpose](screenshots/charter-new-project.png)

The sentence is read, by rule, into suggestions: the design template (the intent front door's classification), requirements including a budget, fabrication process, region, and standards to check. They wait in the **Project charter** section of the Proposals panel, and each is accepted, edited or rejected there. Only accepted ones count, except that the sentence's own statement that the thing is 3D printed is applied to parts, as is the **I will 3D print every part I make** box (`printEverything` in the manifest); see [fabrication](fabrication.md#not-decided-until-you-or-the-analysis-say). Accepted suggestions are what a new design in the project starts from, where its own sentence does not say otherwise. Accepted standards are recorded on the charter. They are pointers to check, not a compliance claim.

### Required safety factor

A project holds all its parts to one safety factor, kept in the charter (`requiredSafetyFactor` in the manifest, 1 to 100, absent meaning the default of **2**). It is changed in the **Required safety factor** box of the study panel, with undo, and travels with the project in a bundle. A solver result is judged against it: the safety factor view's bands and the one-line verdict follow it (see [part solver](part-solver.md)). The value is read with `requiredSafetyFactorOf(charter)` in `src/workspace/charter.ts`. Screw and motor checks still read their own (`DEFAULT_SAFETY_FACTOR`, 1.5, in `src/library/selection.ts`) until their tasks switch to it. A project with no purpose has no charter to keep it in, so the box is disabled there.

![Suggestions waiting for review](screenshots/charter-review.png)

The intent box names the project it works in. The part tree (see the [document schema](document-schema.md#system-tree)) follows from the design it starts.

![A design starting from the charter](screenshots/charter-intent.png)

The charter is the optional `charter` field of `project.mfproject.json`:

```
{ "version": 1, "purpose": "...", "source": "typed" | "voice",
  "suggestions": [{ "id", "field": "template" | "requirement" | "process" | "region" | "standard",
                    "value", "status": "pending" | "accepted" | "rejected",
                    "basis": "stated" | "inferred" | "edited", "rationale": [] }] }
```

The accepted suggestions are the charter's facts; nothing else is stored for them. Accepting a second template, region or value of one requirement replaces the first. Changing the sentence keeps what was accepted or rejected. A charter this version cannot read is left untouched. The standards offered are in `data/charter-standards.json`, each with its official page and no standard text. Charters do not change the document format.

## Earlier single-project data

The first load without an index builds one, and moves nothing it does not have to:

- Saved documents and imported references from before workspaces stay where they are and become a project with `folder: ""`.
- The cockpit's `mechaflow.recent-projects.v1` browser storage is written into projects: the newest design into the active project, any others into new closed projects. Each entry is removed only after it has been written.

## Desktop workspace folder

The desktop app has its own folder, `MechaFlow` in the user's Documents. It is made at launch if it is missing and used whenever no other folder is chosen. It is in Documents so that it does not depend on where the app is installed and the user can find and back up their work. `MECHAFLOW_DEFAULT_WORKSPACE_ROOT` puts it elsewhere. If it cannot be made or written to, the app says so at launch, naming it, and does not start.

`Open workspace folder…` in the switcher chooses another folder with the system dialog, which starts in the current one. A folder reached through a link is resolved to its real path; links inside a workspace are refused. The app remembers the choice. At startup it uses the first of:

1. `MECHAFLOW_WORKSPACE_ROOT`
2. `MECHAFLOW_PROJECT_ROOT`, the earlier single-folder setting
3. the remembered folder
4. `MECHAFLOW_EARLIER_WORKSPACE_ROOT`, if it holds a workspace. `npm start` points this at `.mechaflow-project/` in the repository, where earlier versions kept projects.
5. the app's own folder

### A folder that cannot be written to

Nothing is ever left view-only. When the chosen or remembered folder, or one project folder in it, cannot be written to, the work moves to the app's own folder and the app says what happened and where it is now:

| When | What happens |
| --- | --- |
| At launch, on choosing it, or when a save finds that permission was lost | The workspace is copied to `<name> copy` inside the app's folder, opened there and remembered. A save that found out is made in the copy. |
| It holds no MechaFlow work | The app's own folder is opened instead. |
| It is chosen again and has not changed since it was copied | The same copy is opened, with the work done there. If it has changed, a new copy is made: `<name> copy 2`. |
| It cannot be read, or is not there, at launch | The app's own folder is opened. The choice is kept, so the folder is used again when it is back. |
| It, or a project folder in it, is moved, deleted or unplugged while open | At the next read or save, the workspace is copied to `<name> copy` from what the app last saw of it, opened and remembered. |

The whole workspace is copied, also when only one project folder is read-only, so that all of it stays in one place. The copy holds what MechaFlow keeps there (`.mechaflow/`, the organized folders and each project's share of them), not the user's other files. The original is not changed. If the app's folder cannot take the copy either, the save fails, the document stays open and the message says to download it.

So that a folder can go without taking the work with it, the main process keeps the bytes of MechaFlow's files in the open workspace in memory. A damaged workspace index and a full disk are not covered: they fail with an error.

The renderer never names a native path: it names a project by its folder inside the workspace, and the main process refuses links and anything outside (`desktop/workspace-store.mjs`, `desktop/workspace-folder.mjs`, `desktop/project-ipc.mjs`).

## Code

- `src/workspace/workspace.ts`: the index
- `src/workspace/workspaceDirectory.ts`: browser and desktop storage
- `src/workspace/useWorkspace.ts`: switching and undo
- `src/workspace/cockpitSession.ts`: the cockpit's per-project design
- `src/workspace/charter.ts`: the charter and its reading; `src/precision/CharterQueue.tsx`: its review

## Where later steps attach

Not implemented.

- **Sourcing (F25, F26):** a project's library references are listed in [part libraries](part-libraries.md#project-folder).
