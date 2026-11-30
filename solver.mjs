// Two-phase solver (Kociemba). Phase 1 brings the cube into the subgroup
// G1 (orientations solved, slice edges in the slice); phase 2 solves inside
// G1. The search enumerates phase-1 prefixes depth-first up to a cap; at
// every G1 endpoint phase 2 runs with whatever length still beats the
// incumbent, and failed phase-2 attempts are memoised per endpoint.
//
// Search plan (round 7, probed on the practice set): cap-12 warm-ups in
// three frames are the main producers; two rotation-frame inverse cap-13
// passes hold decompositions no other pass reaches; a reversed-order
// cap-14 dive and two thin inverse cap-14 dives cover proven early hits
// in the cap-14 trees. Every pass carries an absolute node cap sized
// from measured last-improvement offsets, so the pool funds all of the
// producers instead of burning itself out on post-production hunting.
// Everything is budgeted in visited nodes, never wall time, so the same
// input always produces the same output bytes.
import {
  applyMoves, cornerPermCoord, edgePermCoord, flipCoord, fromFacelets,
  invertCube, invertMoveSequence, isSolved, sliceCoord, slicePermCoord, twistCoord,
} from './cube.mjs';
import { PHASE2_MOVES, initTables } from './tables.mjs';
import { ROT_X, ROT_Y, ROT_Z } from './rotations.mjs';

let T = null;

function faceOf(m) { return (m / 3) | 0; }

function allowedNext(m, prev) {
  if (prev < 0) return true;
  const f = faceOf(m), pf = faceOf(prev);
  if (f === pf) return false;
  const opp = pf < 3 ? pf + 3 : pf - 3;
  return !(f === opp && f > pf);
}

function h1(twist, flip, slice) {
  const a = T.sliceFlipPrun[slice * 2048 + flip];
  const b = T.sliceTwistPrun[slice * 2187 + twist];
  const c = T.twistFlipPrun[twist * 2048 + flip];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}

function h2(cperm, eperm, slicePerm) {
  const a = T.cpermSlicePrun[cperm * 24 + slicePerm];
  const b = T.epermSlicePrun[eperm * 24 + slicePerm];
  return a > b ? a : b;
}

// Merge adjacent same-face moves (quarter turns add mod 4; 0 cancels).
// Phase 1 and phase 2 are each internally free of same-face adjacencies,
// but their join need not be, and the checker counts tokens.
export function mergeSeq(seq) {
  const out = [];
  for (const m of seq) {
    const f = faceOf(m), q = (m % 3) + 1;
    const last = out[out.length - 1];
    if (last !== undefined && faceOf(last) === f) {
      const sum = ((last % 3) + 1 + q) % 4;
      out.pop();
      if (sum !== 0) out.push(f * 3 + sum - 1);
    } else out.push(m);
  }
  return out;
}

function phase2DFS(cperm, eperm, slicePerm, depth, limit, prev, seq2, budget) {
  if (budget.left-- < 0) { budget.dead = true; return false; }
  if (cperm === 0 && eperm === 0 && slicePerm === 0) return true;
  if (depth === limit) return false;
  if (h2(cperm, eperm, slicePerm) > limit - depth) return false;
  for (let i = 0; i < 10; i++) {
    const m = PHASE2_MOVES[i];
    if (!allowedNext(m, prev)) continue;
    seq2.push(m);
    const ok = phase2DFS(
      T.cpermMove[cperm * 18 + m],
      T.epermMove[eperm * 10 + i],
      T.slicePermMove[slicePerm * 10 + i],
      depth + 1, limit, m, seq2, budget);
    if (ok) return true;
    seq2.pop();
    if (budget.dead) return false;
  }
  return false;
}

// Move iteration orders for the depth-first phase-1 search. An order is a
// permutation of the 18 moves; permuting the face order (and optionally
// the quarter/half/counter order inside each face) makes the search walk
// a different slice of the tree first.
function faceOrder(faces, ks = [0, 1, 2]) {
  const out = [];
  for (const f of faces) for (const k of ks) out.push(f * 3 + k);
  return out;
}
const ORDER_STD = faceOrder([0, 1, 2, 3, 4, 5]);
const ORDER_REV = Array.from({ length: 18 }, (_, i) => 17 - i);
const ORDERS = [
  ORDER_STD,
  ORDER_REV,
  faceOrder([5, 4, 3, 2, 1, 0]),
  faceOrder([3, 4, 5, 0, 1, 2]),
  faceOrder([0, 1, 2, 3, 4, 5], [2, 1, 0]),
  faceOrder([2, 3, 4, 5, 0, 1]),
  faceOrder([4, 5, 0, 1, 2, 3]),
  faceOrder([1, 0, 3, 2, 5, 4]),
  faceOrder([5, 4, 3, 2, 1, 0], [2, 1, 0]),
];

function searchCube(cube, budget, maxPhase1, incumbent, order) {
  let best = incumbent ? mergeSeq(incumbent) : null;
  let bestLen = best ? best.length : 25;
  const failedPhase2 = new Map();

  function phase2Attempt(endpoint, limit) {
    const cp = cornerPermCoord(endpoint);
    const ep = edgePermCoord(endpoint);
    const sp = slicePermCoord(endpoint);
    const key = (cp * 40320 + ep) * 24 + sp;
    const failed = failedPhase2.get(key) ?? -1;
    if (limit <= failed) return null;
    for (let d2 = Math.max(h2(cp, ep, sp), failed + 1); d2 <= limit; d2++) {
      const seq2 = [];
      if (phase2DFS(cp, ep, sp, 0, d2, -1, seq2, budget)) return seq2;
      if (budget.dead) return null;
      failedPhase2.set(key, d2);
    }
    return null;
  }

  function dfs1(twist, flip, slice, depth, prev, seq) {
    if (budget.left-- < 0) { budget.dead = true; return; }
    if (twist === 0 && flip === 0 && slice === 0) {
      const rest = phase2Attempt(applyMoves(cube, seq), bestLen - 1 - depth);
      if (rest !== null) {
        const cand = mergeSeq(seq.concat(rest));
        if (cand.length < bestLen) { best = cand; bestLen = cand.length; }
      }
      return;
    }
    if (depth >= maxPhase1) return;
    const h = h1(twist, flip, slice);
    if (depth + h > maxPhase1) return;
    if (depth + h >= bestLen) return;
    for (let oi = 0; oi < 18; oi++) {
      const m = order[oi];
      if (!allowedNext(m, prev)) continue;
      seq.push(m);
      dfs1(
        T.twistMove[twist * 18 + m],
        T.flipMove[flip * 18 + m],
        T.sliceMove[slice * 18 + m],
        depth + 1, m, seq);
      seq.pop();
      if (budget.dead) return;
    }
  }

  dfs1(twistCoord(cube), flipCoord(cube), sliceCoord(cube), 0, -1, []);
  return best;
}

export function solveCube(facelets, nodeBudget = 40000000) {
  if (!T) T = initTables();
  const cube = fromFacelets(facelets);
  if (cube === null) return null;
  if (isSolved(cube)) return [];
  const pool = { left: nodeBudget };
  let gBest = null; // best solution so far, in original-frame moves

  // Run one frame's plan. The frame is a cube object pair (obj, invObj)
  // plus a rotation (null for the identity frame): incumbents are carried
  // in and out through the rotation's move map so every frame searches
  // only for something strictly better than the global best.
  const runFrame = (obj, invObj, rot, plan) => {
    let best = null, bestInv = null;
    if (gBest) {
      const local = rot ? gBest.map(rot.mapMove) : gBest;
      best = local;
      bestInv = invertMoveSequence(local);
    }
    for (const [which, cap, nodes, order] of plan) {
      if (pool.left <= 0) break;
      const allot = Math.min(Math.floor(nodes), pool.left);
      if (allot <= 0) continue;
      const start = which === 'inv' ? invObj : obj;
      let inc = which === 'inv' ? bestInv : best;
      const other = which === 'inv' ? best : bestInv;
      if (other) {
        const crossed = invertMoveSequence(other);
        if (!inc || crossed.length < inc.length) inc = crossed;
      }
      const sub = { left: allot, dead: false };
      const found = searchCube(start, sub, cap, inc, order);
      pool.left -= allot - Math.max(0, sub.left);
      if (found) {
        if (which === 'inv') { if (!bestInv || found.length < bestInv.length) bestInv = found; }
        else if (!best || found.length < best.length) best = found;
      }
    }
    if (best) {
      const cand = rot ? best.map(rot.unmapMove) : best;
      if (!gBest || cand.length < gBest.length) gBest = cand;
    }
    if (bestInv) {
      const back = invertMoveSequence(bestInv);
      const cand = rot ? back.map(rot.unmapMove) : back;
      if (!gBest || cand.length < gBest.length) gBest = cand;
    }
  };

  const inverse = invertCube(cube);
  // Round-7 plan: absolute node caps per pass (the plan tuples carry node
  // counts, not fractions), sized from measured last-improvement offsets
  // on the practice set. The two rotation-frame inverse cap-13 passes are
  // the point of this round: each holds a decomposition the other frames
  // never reach (the Z frame's a 16 at 7.97M nodes into the pass, the X
  // frame's an 18 at 14.88M), and round 6 could only afford one of them
  // because the surrounding passes burned the pool on post-production
  // hunting. Here every cap sits just past its binding find offset, which
  // is what funds both: the cap-12 warm-ups keep their producers (finds
  // at 12.51M / 7.05M / 8.14M / 7.71M / 4.36M into their trees), the
  // identity frame's reversed cap-14 dive keeps its 15 (2.16M in), the X
  // cube cap-14 reversed slice -- zero production on all ten practice
  // positions -- is cut, and the two inverse cap-14 dives behind the
  // rotation frames keep theirs (one 19 sits 0.58M into the reversed
  // dive). The leftover funds one thin standard-order cap-14 pass.
  runFrame(cube, inverse, null, [
    ['cube', 12, 12900000, ORDER_STD],
    ['inv', 12, 7400000, ORDER_STD],
    ['cube', 14, 2350000, ORDER_REV],
  ]);
  const rcZ = fromFacelets(ROT_Z.apply(facelets));
  if (rcZ !== null && pool.left > 0) {
    runFrame(rcZ, invertCube(rcZ), ROT_Z, [
      ['cube', 12, 8500000, ORDER_STD],
      ['inv', 12, 7950000, ORDER_STD],
    ]);
  }
  const rcX = fromFacelets(ROT_X.apply(facelets));
  if (rcX !== null && pool.left > 0) {
    runFrame(rcX, invertCube(rcX), ROT_X, [
      ['cube', 12, 4700000, ORDER_STD],
      ['inv', 13, 15150000, ORDER_STD],
    ]);
  }
  if (rcZ !== null && pool.left > 0) {
    runFrame(rcZ, invertCube(rcZ), ROT_Z, [
      ['inv', 13, 8250000, ORDER_STD],
    ]);
  }
  runFrame(cube, inverse, null, [
    ['inv', 14, 900000, ORDER_REV],
    ['inv', 14, 450000, ORDERS[2]],
  ]);
  runFrame(cube, inverse, null, [['cube', 14, 600000, ORDER_STD]]);
  return gBest;
}
