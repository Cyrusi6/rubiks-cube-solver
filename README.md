# Rubik's Cube solver

A two-phase (Kociemba) solver for the make.fun rubiks-cube-solver bounty,
written from scratch for this entry.

- `main.ts` — the entry: reads `/input/<id>/cube.txt`, writes
  `/output/<id>/solution.txt` (half-turn-metric move string).
- `cube.mjs` — the cubie model (corner/edge permutation and orientation),
  facelet conversion in Kociemba's order, and the coordinates the search uses.
- `tables.mjs` — coordinate move tables and exact BFS pruning tables, all
  generated deterministically at startup; nothing is loaded from disk.
- `solver.mjs` — the search: phase 1 into the subgroup G1, phase 2 inside it,
  then a length-improvement loop, on both the cube and its inverse. All
  budgets are node counts, never wall time, so runs are deterministic.

Node 22, no dependencies.
