# Changelog

## [Unreleased]

### Table configs the validator accepts

- The table configs of components, slice ids and relations are shared
  (`isShared: true`), like those of layers and cakes. Before, they set none
  of `isRoot`, `isHead` and `isShared`, which the validator refuses once a
  table is linked to its config.
- A column the chart gives no `type` takes the type of the first value the
  items have for it: `number` or `boolean`, otherwise `string`. Before,
  every such column was `string`, also for numbers.
- The goldens follow: the hashes of table configs and tables change, the
  hashes of rows stay.

### toJson gives an Rljson back as JSON

- `toJson(rljson, chart)` converts an Rljson made by `fromJson` back into
  the items it was made from, in the order of their slice ids. Only what the
  chart reads comes back: properties the chart does not name, and values
  `fromJson` leaves out (`0`, `false`, `''` unless `keepFalsy`), are
  missing, and a slice id made of several properties is not written as a
  property.
- `DecomposeChart._single` marks a sub-type whose `_path` holds one object
  instead of a list. `fromJson` ignores it, `toJson` writes one object.
- The helpers that name tables (`sliceIdsName`, `pluralize`,
  `componentsName`) moved from `converter.ts` to `names.ts`.

### The rljson DNA 0.4.0: docs language first, no prompts hook

- `@rljson/dna-rljson` 0.4.0, on dna-gg 2.0: the guides and templates of the
  DNA live in `doc/en/`, `doc/de/` and `doc/fa/`. The Claude Code hook that
  would keep every prompt in a project management repo is gone, with
  `.claude/hooks` and `.claude/settings.json`. New are the architecture guide
  and the `/gg-review-architecture` skill.
- The own documentation follows: `doc/<file>` to `doc/en/<file>`. The links
  point to the new places.

## [0.1.0]

### CLAUDE.md keeps this repo's own rules

- The rules every rljson repo shares (coverage, pinning, docs, releases,
  reviews) come with the rljson DNA: `doc/guides/rljson-guide.md` and
  `doc/guides/for-ai/rljson-review-guide.md`. `CLAUDE.md` no longer repeats
  them and no longer describes the old `gg one` workflow.

## [0.0.60]

### Developed in gg tickets

- **Developed in gg tickets.** The repo carries the rljson DNA (`@rljson/dna-rljson`): gg's `/gg-*` skills, the guides and the quick check (`.github/workflows/quick_check.yaml`).
- **Pull requests are checked by the quick check** (`gg one did commit`: every commit went through gg's local lint, tests and coverage). `Build and Test` runs on `main` after the merge.
- **`tsconfig.json` lists `node` in `types`:** TypeScript 6 includes no `@types` by default.
- **Dependencies raised to their newest versions** (TypeScript 6 among them).

## [0.0.1]

Initial commit.
