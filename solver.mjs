// Two-phase solver (Kociemba). Phase 1 brings the cube into the subgroup
// G1 (orientations solved, slice edges in the slice); phase 2 solves inside
// G1. The search enumerates phase-1 prefixes depth-first up to a cap; at
// every G1 endpoint phase 2 runs with whatever length still beats the
// incumbent, and failed phase-2 attempts are memoised per endpoint.
//
// Round-4 search plan (probed on the practice set): the cap-12 trees of
// both frames are the main producers, so both warm-ups are fed enough to
// nearly exhaust them (final lengths of most positions, and a few
// jackpots, sit inside those trees). A reversed-order cap-14 dive follows
// (one practice position's 15-move decomposition sits 2.2M nodes into it;
// in the standard order it sits past 1.0e9). A thin standard-order cap-13
// slice is kept as insurance, then a handful of cap-14 dives under
// rotating move orders and both frames, each carrying the incumbent so
// far: every dive covers a different slice of the cap-14 tree, and the
// proven ones land early (0.6M-2.2M nodes).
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
  const B = nodeBudget;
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
    for (const [which, cap, frac, order] of plan) {
      if (pool.left <= 0) break;
      const allot = Math.min(Math.floor(B * frac), pool.left);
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
  // Round-6 plan: round-5's frame layout, with the X frame's inverse
  // cap-13 pass fed for real (0.32 share: an offline probe found a
  // practice 18 at 14.9M nodes into that tree, far past the 0.02 slice
  // it had in round 5) and the identity frame's inverse cap-14 dives
  // moved behind the rotation frames so they no longer eat the pool
  // the X pass draws from (see the note at the identity-B call below).
  // Round-5 plan: the cap-12 trees are the producers in EVERY frame, and
  // the rotation frames' cap-12 trees hold decompositions the identity
  // frame does not reach at any probed budget (practice probes found an
  // 18 -> 16 and a 20 -> 19 inside the R/L-axis cap-12 warm-ups and a
  // 19 -> 17 inside the F/B-axis one, each needing the warm-up fed to
  // roughly 9M nodes). So the budget feeds cap-12 warm-ups in three
  // frames first; the identity frame also keeps its three proven
  // early-hitting cap-14 dives (hits at 0.6M-2.2M nodes). Everything
  // else from the round-4 plan was cut to pay for the extra frames.
  runFrame(cube, inverse, null, [
    ['cube', 12, 0.24, ORDER_STD],
    ['inv', 12, 0.14, ORDER_STD],
    ['cube', 14, 0.05, ORDER_REV],
  ]);
  const rcZ = fromFacelets(ROT_Z.apply(facelets));
  if (rcZ !== null && pool.left > 0) {
    runFrame(rcZ, invertCube(rcZ), ROT_Z, [
      ['cube', 12, 0.17, ORDER_STD],
      ['inv', 12, 0.15, ORDER_STD],
    ]);
  }
  const rcX = fromFacelets(ROT_X.apply(facelets));
  if (rcX !== null && pool.left > 0) {
    runFrame(rcX, invertCube(rcX), ROT_X, [
      ['cube', 12, 0.13, ORDER_STD],
      ['inv', 13, 0.10, ORDER_STD],
      ['cube', 14, 0.03, ORDER_REV],
    ]);
  }
  // Round-6 second act: a Z-frame inverse cap-13 pass. Offline probes
  // found a practice 16 at 8.0M nodes into this tree (the round-5 plan
  // never ran an inverse cap-13 in the Z frame at all). It must sit
  // behind the X frame: on the position that needs it, the X frame's
  // own inverse cap-13 tree is a 100M+ bonfire and would eat the pool
  // first, so that pass is cut back to a 0.10 lottery slice above. The
  // price is known and accepted: the X-frame inverse cap-13 also holds
  // a practice 18 at 14.9M nodes, which the 0.10 slice cannot reach --
  // the two finds cannot coexist in one uniform plan, and the 16 is
  // worth roughly three times the 18.
  if (rcZ !== null && pool.left > 0) {
    runFrame(rcZ, invertCube(rcZ), ROT_Z, [
      ['inv', 13, 0.17, ORDER_STD],
    ]);
  }
  // Round-6 reorder: the identity frame's two inverse cap-14 dives run
  // only now, after the rotation frames. Both are proven producers (one
  // practice position's 19 sits in the reversed dive, another's 17 in
  // the ORDERS[2] dive), but in the round-5 order they sat in front of
  // the X frame and the budget they consumed there is exactly what the
  // X frame's inverse cap-13 pass needed to reach the 18 it holds at
  // 14.9M nodes. Moved here they still receive their full allotments:
  // on the positions that need them, every earlier pass together leaves
  // several million nodes in the pool.
  runFrame(cube, inverse, null, [
    ['inv', 14, 0.03, ORDER_REV],
    ['inv', 14, 0.03, ORDERS[2]],
  ]);
  // Whatever is left funds one last standard-order cap-14 pass on the
  // identity frame.
  runFrame(cube, inverse, null, [['cube', 14, 1.0, ORDER_STD]]);
  return gBest;
}
