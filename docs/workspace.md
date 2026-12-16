# Workspace and projects

A workspace is a set of projects. The header's project switcher creates, opens, switches, renames, closes and deletes them, in both the 3D workspace and the classic cockpit. Closing a project puts it on the recent list and deletes nothing. Undo (Ctrl/Cmd+Z) reverses a create or close until you change a document, or switch, rename or delete a project.

Each project has its own documents, open tabs, undo history, [references](reference-index.md) and cockpit design. Nothing is shared between projects yet.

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
  projects/<name>/             one folder per project
    project.mfproject.json     project identity
    documents/index.json       one head per saved document
    versions/                  immutable document revisions
    references/                this project's imported references and attached files
    cockpit/session.json       the classic cockpit's design and reference images
```

The index is `{format: "mechaflow-cad.workspace", schema_version: "1.0", activeProjectId, projects, deleted}`. Each project entry holds `id` (the same as its manifest's), `name`, `folder`, `open` and `lastOpenedAt`. A `folder` is `""` (the workspace root) or `projects/<name>`; anything else is refused. A `deleted` entry also holds `deletedAt` and `trashed`; an index without the list has none. `movingTo` is present only while a rename is moving files, and the next launch uses it to find them if the rename was interrupted.

In the browser the workspace is this origin's private storage (OPFS), so it is separate per origin and port. On the desktop it is a folder on disk, and the files of each location above sit inside a `.mechaflow/` directory: `<workspace>/.mechaflow/workspace.mfworkspace.json` and `<workspace>/projects/<name>/.mechaflow/...`.

## Earlier single-project data

The first load without an index builds one, and moves nothing it does not have to:

- Saved documents and imported references from before workspaces stay where they are and become a project with `folder: ""`.
- The cockpit's `mechaflow.recent-projects.v1` browser storage is written into projects: the newest design into the active project, any others into new closed projects. Each entry is removed only after it has been written.

## Desktop workspace folder

`Open workspace folder…` in the switcher chooses another folder with the system dialog. A folder reached through a link is resolved to its real path; links inside a workspace are refused. A folder that cannot be used leaves the current one open. The app remembers the choice. At startup it uses the first of:

1. `MECHAFLOW_WORKSPACE_ROOT`
2. `MECHAFLOW_PROJECT_ROOT`, the earlier single-folder setting
3. the remembered folder
4. `MECHAFLOW_DEFAULT_WORKSPACE_ROOT`, which `npm start` points at `.mechaflow-project/` in the repository

Only the default is created if missing. The renderer never names a native path: it names a project by its folder inside the workspace, and the main process refuses links and anything outside (`desktop/workspace-store.mjs`, `desktop/project-ipc.mjs`).

## Code

- `src/workspace/workspace.ts`: the index
- `src/workspace/workspaceDirectory.ts`: browser and desktop storage
- `src/workspace/useWorkspace.ts`: switching and undo
- `src/workspace/cockpitSession.ts`: the cockpit's per-project design

## Where later steps attach

Neither is implemented.

- **Project charter (F28):** `ProjectNameDialog.tsx` is where creating a project can require it, and `project.mfproject.json` can hold it. Reading a manifest ignores fields it does not know.
- **Library tiers and folder layout (F29):** a project's folder is where its layout goes, and its manifest has an empty `assets` list. See the [document schema](document-schema.md#extension-points) for library references.
