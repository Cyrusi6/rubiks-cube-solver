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
  const inverse = invertCube(cube);
  const shared = { left: nodeBudget, dead: false };

  // Incumbents are kept per frame: `best` solves the cube, `bestInv`
  // solves its inverse; each pass first crosses the other frame's best
  // over so no improvement is ever lost between frames.
  let best = null;
  let bestInv = null;

  const pass = (start, cap, allotment, order) => {
    if (shared.left <= 0 || allotment <= 0) return;
    const isInv = start === inverse;
    let inc = isInv ? bestInv : best;
    const other = isInv ? best : bestInv;
    if (other) {
      const crossed = invertMoveSequence(other);
      if (!inc || crossed.length < inc.length) inc = crossed;
    }
    const sub = { left: Math.min(allotment, shared.left), dead: false };
    const startLeft = sub.left;
    const found = searchCube(start, sub, cap, inc, order);
    shared.left -= startLeft - Math.max(0, sub.left);
    const cur = isInv ? bestInv : best;
    if (found && (!cur || found.length < cur.length)) {
      if (isInv) bestInv = found; else best = found;
    }
  };

  const B = nodeBudget;
  // Round-4 plan (probed on the practice set; see makefun-work.md):
  // the cap-12 trees are where most final lengths actually come from --
  // the inverse warm-up alone produced five of the ten round-3 lengths,
  // one position's 17-move solution sits 7.0M nodes into the inverse
  // cap-12 tree (a 4.4M warm-up dies just short of it), and another's
  // 18 sits ~12M into the cube cap-12 tree. So both warm-ups are fed
  // enough to (nearly) exhaust their trees; whatever they leave returns
  // to the pool for the dives. The round-3 cap-13 pass burned 41% of
  // the budget with zero production on the practice set, so it is cut
  // to a small insurance slice. The proven early-hitting dives keep
  // enough room to land: cube REV (a 15-move jackpot at 2.2M nodes),
  // inverse REV (a 19 at 0.6M), inverse ORDERS[2] (a 17 at 1.2M).
  pass(cube, 12, Math.floor(B * 0.34), ORDER_STD);
  pass(inverse, 12, Math.floor(B * 0.26), ORDER_STD);
  pass(cube, 14, Math.floor(B * 0.08), ORDER_REV);
  pass(cube, 13, Math.floor(B * 0.06), ORDER_STD);
  const dives = [
    [inverse, ORDER_REV, 0.05], [inverse, ORDERS[2], 0.05],
    [cube, ORDERS[2], 0.04], [cube, ORDERS[4], 0.04], [cube, ORDERS[3], 0.04],
  ];
  for (const [frame, order, share] of dives) {
    if (shared.left <= 0) break;
    pass(frame, 14, Math.floor(B * share), order);
  }
  // Whatever is left funds one last standard-order cap-14 pass.
  pass(cube, 14, shared.left, ORDER_STD);

  if (bestInv) {
    const sol = invertMoveSequence(bestInv);
    if (!best || sol.length < best.length) best = sol;
  }
  return best;
}
