// Rubik's Cube solver entry: for every instance in the input directory, read
// its cube.txt (a 54-letter facelet string), solve it with the two-phase
// search in solver.mjs, and write the move string to solution.txt.
// The search is budgeted in visited nodes, never by the clock, and reads no
// clock, so two executions on the same set write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { moveName } from './cube.mjs';
import { solveCube } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// One node budget for the whole set, split evenly; an instance whose search
// finishes early simply leaves its share unspent, and one that runs out
// keeps the best solution it found along the way.
const ids = readdirSync(I).sort();
const share = Math.floor(550000000 / Math.max(1, ids.length));

for (const id of ids) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const solution = solveCube(facelets, share);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (solution ?? []).map(moveName).join(' ') + '\n');
}
