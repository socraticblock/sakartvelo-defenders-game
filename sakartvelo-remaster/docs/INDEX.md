# Sakartvelo Defenders remaster — documentation index

**One screen that says which document is the authority for what.**

An agent landing in this repository should not have to guess. This file is the map;
`tools/docs-check.js` is the instrument that keeps it true — it fails the gate when a document is
not reachable from here, when a document points at a file that does not exist, or when a claim that
was true once comes back.

**Two rules, and they are the whole idea**

1. **One home per fact.** A rule lives in exactly one place and the other places point at it. If two
   documents disagree, the disagreement is the bug.
2. **Live or record, never in between.** A document here is *live*: it says what must be true now.
   Dated reports, acceptance records, experiment logs and superseded designs are **not** kept in this
   repository — Git history is their archive. This index names everything that is left, so nothing in
   `docs/` can be a document nobody routed to.

## Where the rules live

- **`AGENTS.md`** is the policy: how to work here, what an agent may decide, what is prohibited.
- **`tools/docs-check.js`** enforces this map. **`tools/verify.js`** is the gate.
- A **merge to `main` is a deploy.** It is not an approval of the game.

## A — Start here

| Document | What it is |
| --- | --- |
| [`../AGENTS.md`](../AGENTS.md) | The rules every agent follows — **policy** |

## B — What must stay true

| Document | What it is |
| --- | --- |
| [`UNIFIED-3D-BASELINE.md`](UNIFIED-3D-BASELINE.md) | The runtime contract and the source-ownership map the shipped game is built on |

## C — Engineering

| Document | What it is |
| --- | --- |
| [`engineering/VERIFICATION.md`](engineering/VERIFICATION.md) | What the gate checks, and what a green run does and does not mean |

## What is deliberately not here yet

A document is written when the system it governs exists. The following are **planned owners**, not
documents, and none of them may be linked from this index until the file they describe is in the
tree:

- `docs/SAVE-POLICY.md` — arrives with `js/state.js`. There is no save system, so there is no save
  policy. Do not write one in advance.
- `docs/visual/PROCEDURAL_3D_CONTENT_GUIDE.md` — arrives with the geometry kits.
- `docs/visual/TOWER_KIT.md`, `docs/visual/ENEMY_KIT.md` — arrive with `js/3d/tower-kit.js` and
  `js/3d/enemy-kit.js`.
- `docs/combat/TOWER_DEFENSE_V1.md` — the approved ruleset, arrives with `js/game.js`.
- `docs/foundation/NORTH_STAR.md`, `docs/foundation/DECISIONS.md` — arrive when there are decisions
  to record.

An index entry pointing at a document that does not exist is a defect, not a plan. `docs-check`
will fail the build for it.

## What is deliberately not here at all

Historical milestone reports, dated QA and review records, experiment logs, archived art and
standalone prototypes are not kept in this repository. Git history is their archive.

The predecessor project `socraticblock/sakartvelo-defenders-game` is the archive for the Three.js
implementation, its 200-level dataset, its 128 MB of models and its 172 MB of audio. None of it is
carried into this tree, and nothing in this repository may depend on it at runtime.
