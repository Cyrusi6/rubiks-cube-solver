// Move tables and pruning tables for the two-phase search, all generated at
// startup from cube.mjs by fixed, deterministic work (breadth-first searches
// that never look at a clock), so two runs build byte-identical tables.
import {
  applyMove, cubeFromCornerPermCoord, cubeFromEdgePermCoord, cubeFromFlipCoord,
  cubeFromSliceCoord, cubeFromSlicePermCoord, cubeFromTwistCoord,
  cornerPermCoord, edgePermCoord, flipCoord, sliceCoord, slicePermCoord, twistCoord,
} from './cube.mjs';

// Phase 2 keeps the slice edges in the slice: U and D quarter turns and the
// half turns of R, F, L, B. Indices into the 18 moves, in a fixed order.
export const PHASE2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

let built = null;

function buildMoveTable(size, cubeFromCoord, coordOf) {
  const table = new Uint16Array(size * 18);
  for (let coord = 0; coord < size; coord++) {
    const cube = cubeFromCoord(coord);
    for (let m = 0; m < 18; m++) table[coord * 18 + m] = coordOf(applyMove(cube, m));
  }
  return table;
}

function bfsPruning(size, transitions) {
  // transitions(state, visit) calls visit(nextState) for every move.
  const dist = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const state = queue[head++];
    const d = dist[state] + 1;
    transitions(state, (next) => {
      if (dist[next] === -1) { dist[next] = d; queue[tail++] = next; }
    });
  }
  return dist;
}

export function initTables() {
  if (built) return built;

  const twistMove = buildMoveTable(2187, cubeFromTwistCoord, twistCoord);
  const flipMove = buildMoveTable(2048, cubeFromFlipCoord, flipCoord);
  const sliceMove = buildMoveTable(495, cubeFromSliceCoord, sliceCoord);
  const cpermMove = buildMoveTable(40320, cubeFromCornerPermCoord, cornerPermCoord);

  // Phase 2 coordinate tables over the 10 phase-2 moves.
  const epermMove = new Uint16Array(40320 * 10);
  for (let coord = 0; coord < 40320; coord++) {
    const cube = cubeFromEdgePermCoord(coord);
    for (let i = 0; i < 10; i++) epermMove[coord * 10 + i] = edgePermCoord(applyMove(cube, PHASE2_MOVES[i]));
  }
  const slicePermMove = new Uint16Array(24 * 10);
  for (let coord = 0; coord < 24; coord++) {
    const cube = cubeFromSlicePermCoord(coord);
    for (let i = 0; i < 10; i++) slicePermMove[coord * 10 + i] = slicePermCoord(applyMove(cube, PHASE2_MOVES[i]));
  }
  // Corner permutation under phase-2 moves, for the combined pruning tables.
  const cpermMoveP2 = new Uint16Array(40320 * 10);
  for (let coord = 0; coord < 40320; coord++) {
    for (let i = 0; i < 10; i++) cpermMoveP2[coord * 10 + i] = cpermMove[coord * 18 + PHASE2_MOVES[i]];
  }

  // Phase 1 pruning: exact distances of (slice, flip) and (slice, twist).
  const sliceFlipPrun = bfsPruning(495 * 2048, (state, visit) => {
    const slice = (state / 2048) | 0, flip = state % 2048;
    for (let m = 0; m < 18; m++) {
      visit(sliceMove[slice * 18 + m] * 2048 + flipMove[flip * 18 + m]);
    }
  });
  const sliceTwistPrun = bfsPruning(495 * 2187, (state, visit) => {
    const slice = (state / 2187) | 0, twist = state % 2187;
    for (let m = 0; m < 18; m++) {
      visit(sliceMove[slice * 18 + m] * 2187 + twistMove[twist * 18 + m]);
    }
  });

  // Phase 2 pruning: exact distances of (corner perm, slice perm) and of
  // (edge perm, slice perm) under the 10 phase-2 moves.
  const cpermSlicePrun = bfsPruning(40320 * 24, (state, visit) => {
    const cp = (state / 24) | 0, sp = state % 24;
    for (let i = 0; i < 10; i++) {
      visit(cpermMoveP2[cp * 10 + i] * 24 + slicePermMove[sp * 10 + i]);
    }
  });
  const epermSlicePrun = bfsPruning(40320 * 24, (state, visit) => {
    const ep = (state / 24) | 0, sp = state % 24;
    for (let i = 0; i < 10; i++) {
      visit(epermMove[ep * 10 + i] * 24 + slicePermMove[sp * 10 + i]);
    }
  });


  // Phase 1 pruning, third table: exact distances of (twist, flip) combined.
  const twistFlipPrun = bfsPruning(2187 * 2048, (state, visit) => {
    const twist = (state / 2048) | 0, flip = state % 2048;
    for (let m = 0; m < 18; m++) {
      visit(twistMove[twist * 18 + m] * 2048 + flipMove[flip * 18 + m]);
    }
  });

  built = {
    twistMove, flipMove, sliceMove, cpermMove, epermMove, slicePermMove,
    sliceFlipPrun, sliceTwistPrun, twistFlipPrun, cpermSlicePrun, epermSlicePrun,
  };
  return built;
}
