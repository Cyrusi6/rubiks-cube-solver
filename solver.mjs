// Two-phase solver (Kociemba). Phase 1 brings the cube into the subgroup
// G1 (orientations solved, slice edges in the slice); phase 2 solves inside
// G1. The search enumerates phase-1 prefixes depth-first up to a cap; at
// every G1 endpoint phase 2 runs with whatever length still beats the
// incumbent, and failed phase-2 attempts are memoised per endpoint.
//
// Two layers of diversification sit on top of the base plan:
//  - both orientations (the cube and its inverse) with cross-pollinated
//    incumbents, in staged passes with phase-1 caps 12, 13, 14;
//  - once the base plan's budget share is spent, extra passes that relabel
//    the cube's colours by a whole-cube rotation (U->R->D->L about the F/B
//    axis, U->F->D->B about the R/L axis), retargeting the two-phase split
//    at a different axis, which finds decompositions the base axis misses.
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

function searchCube(cube, budget, maxPhase1, incumbent) {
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
    for (let m = 0; m < 18; m++) {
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

// Face permutations for the two extra axes, over face indices U,R,F,D,L,B.
const PERMS = [
  [1, 3, 2, 4, 0, 5], // about the F/B axis: U->R->D->L
  [2, 1, 3, 5, 4, 0], // about the R/L axis: U->F->D->B
];
const FACE_CHARS = 'URFDLB';

function relabel(facelets, perm) {
  const map = {};
  for (let f = 0; f < 6; f++) map[FACE_CHARS[f]] = FACE_CHARS[perm[f]];
  return facelets.replace(/[URFDLB]/g, (ch) => map[ch]);
}

function mapMoves(seq, perm) {
  return seq.map((m) => perm[faceOf(m)] * 3 + (m % 3));
}

function invertPerm(perm) {
  const inv = new Array(6);
  for (let f = 0; f < 6; f++) inv[perm[f]] = f;
  return inv;
}

// The base two-frame plan runs on at most this many nodes; anything beyond
// it funds the extra-axis passes.
const BASE_BUDGET = 40000000;

export function solveCube(facelets, nodeBudget = 40000000) {
  if (!T) T = initTables();
  const cube = fromFacelets(facelets);
  if (cube === null) return null;
  if (isSolved(cube)) return [];
  const inverse = invertCube(cube);
  const shared = { left: nodeBudget, dead: false };

  const pass = (start, allowance, cap, incumbent) => {
    if (shared.left <= 0 || allowance <= 0) return incumbent;
    const sub = { left: Math.min(allowance, shared.left), dead: false };
    const found = searchCube(start, sub, cap, incumbent);
    shared.left -= Math.min(allowance, shared.left) - Math.max(0, sub.left);
    return found ?? incumbent;
  };

  // --- Base plan (the v2 schedule, budgeted against BASE_BUDGET) ---
  let best = null;
  let bestInv = null;
  const baseBudget = Math.min(nodeBudget, BASE_BUDGET);
  // Round-2 schedule (measured against the staged v4 plan): the cap-12
  // passes on both frames exist to establish a strong incumbent cheaply;
  // everything after that funds ONE long cap-13 pass on the cube frame.
  // The v4 staging (cap-13/14 split four ways, then extra-axis passes)
  // spread the same nodes so thin that no pass after cap-13 ever improved
  // a solution, while the single long cap-13 pass cracks positions the
  // staged plan leaves at 20 moves. Later passes and the extra-axis stage
  // below stay in place but normally see no budget, exactly as in v4.
  const plan = [
    [cube, 12, 0.08], [inverse, 12, 0.08],
    [cube, 13, 0.84],
    [cube, 14, 0.0], [inverse, 14, 0.0],
    [inverse, 13, 0.0],
  ];
  const frames = new Map([[cube, [() => best, (s) => { best = s; }]],
                          [inverse, [() => bestInv, (s) => { bestInv = s; }]]]);
  let reserved = baseBudget;
  for (const [start, cap, share] of plan) {
    reserved -= Math.floor(baseBudget * share);
    if (shared.left <= 0) break;
    const allowance = Math.min(shared.left, Math.floor(baseBudget * share) + Math.max(0, Math.min(shared.left, baseBudget) - reserved));
    const [get, set] = frames.get(start);
    const other = start === cube ? bestInv : best;
    let before = get();
    if (other) {
      const crossed = invertMoveSequence(other);
      if (!before || crossed.length < before.length) before = crossed;
    }
    const after = pass(start, Math.max(allowance, 0), cap, before);
    if (after && (!get() || after.length < get().length)) set(after);
  }
  if (bestInv) {
    const sol = invertMoveSequence(bestInv);
    if (!best || sol.length < best.length) best = sol;
  }

  // --- Extra-axis passes on whatever budget remains ---
  if (shared.left > 0 && best) {
    const axisFrames = [];
    for (const perm of PERMS) {
      const c = fromFacelets(relabel(facelets, perm));
      axisFrames.push([c, perm, false]);
      axisFrames.push([invertCube(c), perm, true]);
    }
    const toFrame = (perm, inv) => {
      const mapped = mapMoves(best, perm);
      return inv ? invertMoveSequence(mapped) : mapped;
    };
    const axisPass = (fi, cap, allowance) => {
      if (shared.left <= 0 || allowance <= 0) return;
      const [c, perm, inv] = axisFrames[fi];
      const found = pass(c, allowance, cap, toFrame(perm, inv));
      if (!found) return;
      const unmapped = inv ? invertMoveSequence(found) : found;
      const back = mergeSeq(mapMoves(unmapped, invertPerm(perm)));
      if (back.length < best.length) best = back;
    };
    // Cap 13 on all four axis frames, then cap 14 splitting the rest.
    const n = axisFrames.length;
    for (let i = 0; i < n && shared.left > 0; i++) {
      axisPass(i, 13, Math.floor(nodeBudget * 0.03));
    }
    for (let i = 0; i < n && shared.left > 0; i++) {
      axisPass(i, 14, Math.floor(shared.left / (n - i)));
    }
  }
  return best;
}
