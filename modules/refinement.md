# Brief refinement v1

Run `node --test refinement.test.mjs` offline. The fixture in that file shows both JSON documents.

List repository-relative files such as `src/probe.mjs` in each design’s `files` array. Absolute paths and paths that climb above the repository root block that story with `INVALID_ARCHITECTURE`. Validation treats both slash styles as separators and does not resolve symlinks.

In repository mode submit the brief through the usual Start action. The coordinator asks the PO for an epic and zero or more stories, then requests designs keyed by story key from the architect. It saves the version, epic, mappings and jobs in the history snapshot before passing Ready jobs to implementation. Inspect `jobs[].errors` in the snapshot for individual decisions. Correct the brief and resubmit. Invalid envelopes block the run.

For offline use call `refine(plan, architecture, previous.mappings)` with parsed objects, omitting mappings on the first call. Store the returned mappings intact. Keep the epic ID and story key stable across wording changes. A single prior key in `sources` declares a confirmed continuation, including a rename. A new key with empty sources creates a new UUID. Multiple prior keys or competing claims block affected stories. Clarify which story retains each existing identity and identify any genuinely new stories before resubmitting. Identity depends on declared lineage, not inferred text similarity.

Write identical conditions using the same wording in `examples[].when`. Validation ignores case and repeated whitespace in conditions and compares trimmed outcomes literally. List story-specific decisions in the story or design assumptions array. Top-level `assumptions` in both the plan and architecture must be absent or an empty array. Any other value blocks the entire run with `UNRESOLVED_ASSUMPTIONS`. Supply migration and rollback together, using null for both when inapplicable.

Use current story keys in `dependencies`. Unknown keys and self-dependencies block the story. Cycles and blocked prerequisites prevent dependent stories from reaching Ready. The delivery board shows validation errors and outstanding assumptions.
