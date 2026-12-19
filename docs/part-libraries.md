# Part libraries, project folders and bundles

## Three tiers

| Tier | What it holds | Where it is | Who changes it |
| --- | --- | --- | --- |
| Standard library | The [standard parts](standard-parts.md) | Shipped with the app, one copy for every project | A release; read-only in the app |
| My library | Your own reusable custom parts | `library/` in the workspace folder, shared by its projects | You |
| Project | Custom parts made for the project | The project's saved documents | You |

In the 3D workspace, open **Standard parts** and choose **Standard library** or **My library**. With a custom part that has a solid on screen, **Save to my library** keeps it. Saving it again adds a version only if the part changed. Removing a part takes it off the list; designs that use it keep their copy. The classic cockpit shows both libraries under **Standard parts library**.

A part from My library is your own design: once placed it can carry a [study](document-schema.md) like any custom part, and it is not counted as a standard part. It is used as it is, so set its material before saving it to your library. Studies on the source part are not kept in the library.

## Pinned versions

A library part in a design names its library, item and version, and nothing changes that by itself. Inserting more of an item keeps to the version the project already builds with.

Saving also copies each referenced version into the project, listed in the manifest's `assets` with its hash, content hash and licence:

```
dependencies/<sha256>/part.json
```

The project reads its own copy first, so a newer app, an edited library or another computer changes nothing. The **Files** view in the left dock shows each version's state:

| State | Meaning |
| --- | --- |
| Up to date | The newest version there is |
| Version N available | A newer version exists; see below |
| Kept in this project only | No shared library has it any more; the copy is used |
| Library differs | The same version now holds something else; the copy is used |
| Copy missing, Copy altered | **Relink…** restores it from the exact original: a stored copy or a bundle that holds it. An exact original still in a shared library is restored without asking. |

A published standard part version never changes, price and mass included, so a newer price is a newer version. `data/standard-parts.versions.json` records the content of each, and a test fails if one is edited without a new version.

### Updating

**Review** lists each newer version with what differs (name, size, facts, ratings, price, or features, ports, material), and what updating does to each assembly: the copies replaced, the selection checks re-run against the new ratings, any mate that loses its port, and any wired pin the new version lacks, which is disconnected. **Update** repoints every assembly that uses the old version and keeps positions, mates and stated demands. The result is unsaved, and Undo takes it back.

## Project folder

The app files each project's saved documents by assembly and the parts it needs:

```
<project>/
  assemblies/<assembly>/
    assembly.mfassembly.json          instances, pinned versions and mates
    parts/<part>/part.mfpart.json     custom parts only this assembly uses
  shared-parts/<part>/part.mfpart.json   custom parts several assemblies use
  parts/<part>/part.mfpart.json       custom parts no assembly uses
  library-references.json             library parts, by pinned version
```

On the desktop this is the project's folder, beside its `.mechaflow/` directory; in the browser it is in the origin's private storage. The **Files** view is the same layout.

These files are written from saved documents and never read back: edit in the app. A file you change is left alone and named in the Files view, and other files you put in these folders are never touched. `layout/index.json` in the managed directory records what the app wrote.

Projects saved before this get their copies and folder the first time they are opened. No document is rewritten.

## Export and import

**Export bundle** (in the Files view or the project switcher) writes one `.mfbundle.json` with the saved documents, the pinned library copies, the references and their attached files, the project's purpose and its cockpit design. It needs saved documents, and no network or library to open elsewhere. [Body measurements](measuring.md#privacy) are left out unless you include them when asked.

**Import project bundle** always makes a new project. Everything is checked against its hash and the same rules as a saved document before anything is written, and no path in the file decides where anything goes. Parts from a bundle stay in that project; they are not added to your library.

## Code

- `src/library/records.ts`: one part at one version; `view.ts`: what a project reads
- `src/library/userLibrary.ts`, `pins.ts`: storage
- `src/library/layout.ts`, `projectFiles.ts`: the folder
- `src/library/upgrade.ts`: the difference and the update; `bundle.ts`: export and import

The hash, licence and relink contract follows the managed part library of the reboot branch.

## Screenshots

[My library](screenshots/library-tiers-my-library.png), [Files view](screenshots/library-tiers-files.png), [update review](screenshots/library-tiers-upgrade.png), [imported bundle](screenshots/library-tiers-imported.png), [cockpit library](screenshots/library-tiers-cockpit.png).
