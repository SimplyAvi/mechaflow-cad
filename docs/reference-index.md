# Reference index

The index is where a design is cross-referenced against standards, regulations, datasheets and library parts, with the reasoning recorded. Open it with **References** on the 3D workspace view bar, or with **+ Reference** under a requirement.

It holds our own short paraphrases and links to official sources. It never holds copyrighted standards text (see [data and standards](data-and-standards.md)). A compliance state is the user's judgement, not a certification.

## Entries

| Field | Notes |
| --- | --- |
| `kind` | `standard`, `regulation`, `datasheet`, `library-part` or `advisory-rule` |
| `issuingBody`, `identifier`, `title` | required |
| `edition` | optional |
| `summary` | required, paraphrased, at most 1,500 characters so clauses cannot be pasted in |
| `url` | the official source, `http` or `https`; required for standards and regulations |
| `tags` | applicability, such as `wire-harness` or `emissions` |
| `license`, `retrievedOn` | optional; the date is `YYYY-MM-DD` |

An entry's identity is its kind, issuing body, identifier and edition. A new edition is a new entry, so links stay on the edition they were checked against.

The four rules in `data/standards-advisory-rules.seed.json` ship with the app as read-only `advisory-rule` entries. They are this project's heuristics, not standards. The sources of the [standard-parts library](standard-parts.md) ship as read-only `datasheet` entries. `data/vehicle-references.seed.json` adds read-only pointers to vehicle emissions, fuel economy, test cycle and fuel, tire label, safety, tell-tale and warning, diagnostics, approval and road-load rules: paraphrased, linked to the official source and never a finding that one applies or is met. The [car analyses](analyses.md) cite them, and so do the published [MF-1 car figures](car-figures.md).

## Import

**Import JSON or CSV…** takes a JSON list (or `{"references": [...]}`) or a CSV file with a header row. Keys and headers are `kind`, `issuing_body`, `identifier`, `edition`, `title`, `summary`, `url`, `tags`, `license` and `retrieved_on`; `issuingBody` style works too. Separate CSV tags with semicolons.

```csv
kind,issuing_body,identifier,edition,title,summary,url,tags
datasheet,Example Motors,M-7,,Gear motor M-7,Torque and speed curves of a small gear motor.,https://example.org/m-7,motor;actuator
```

Importing an identity again updates it and keeps its attached file. One invalid row imports nothing, and unknown columns are refused. A file is at most 2 MB and 1,000 rows.

## Where it is stored

In the same project storage as saved documents (browser private storage, or the desktop project's `.mechaflow` folder):

```
references/index.json                      imported entries
references/files/<sha256>/<filename>       attached copies, at most 10 MB each
```

Attached files stay there. They are not bundled with the app, written into documents, or included in a document download. **Download copy** checks the content hash first. **Remove** takes an entry out of the index; the storage has no delete, so an attached copy stays until site data or the project folder is cleared.

## Links

Links and their reasons are part of the assembly document, described in [the document schema](document-schema.md#reference-links). Save the design to keep them.

The code is in `src/references/`.
