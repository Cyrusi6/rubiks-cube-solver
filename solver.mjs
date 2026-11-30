// Two-phase solver (Kociemba's algorithm). Phase 1 brings the cube into the
// subgroup G1 (all orientations solved, the four slice edges in the slice);
// phase 2 solves inside G1 with the ten moves that keep it there.
//
// The search is a depth-first enumeration of phase-1 prefixes up to a depth
// cap. At every prefix that lands in G1, phase 2 is attempted with whatever
// total length would still beat the incumbent solution, so the bound
// tightens as better solutions are found instead of restarting the search
// per bound. Failed phase-2 attempts are memoised per endpoint, so the same
// endpoint never pays for the same failing depth twice.
//
// Solving runs in stages: a complete pass with phase-1 cap 12 on the cube
// and its inverse (fast, always yields a solution), then improvement passes
// with caps 13 and 14 that start from the incumbent and are pruned hard by
// it. All budgets are visited-node counts, never wall time, so the same
// input always produces the same output, byte for byte.
import {
  applyMoves, cornerPermCoord, edgePermCoord, flipCoord, fromFacelets,
  invertCube, invertMoveSequence, isSolved, sliceCoord, slicePermCoord, twistCoord,
} from './cube.mjs';
import { PHASE2_MOVES, initTables } from './tables.mjs';

let T = null;

function faceOf(m) { return (m / 3) | 0; }

// Consecutive moves on one face merge into one move, and opposite faces
// commute, so a shortest solution never repeats a face at once and uses each
// opposite pair in one canonical order (higher face first).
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
  return a > b ? a : b;
}

function h2(cperm, eperm, slicePerm) {
  const a = T.cpermSlicePrun[cperm * 24 + slicePerm];
  const b = T.epermSlicePrun[eperm * 24 + slicePerm];
  return a > b ? a : b;
}

// Depth-limited phase 2 from a G1 cube's coordinates. On success seq2 holds
// the phase-2 moves and true is returned.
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

// One enumeration pass over `cube` with the given phase-1 cap, starting from
// `incumbent` (a move array or null). Returns the best solution found.
function searchCube(cube, budget, maxPhase1, incumbent) {
  let best = incumbent;
  let bestLen = incumbent ? incumbent.length : 25;
  const failedPhase2 = new Map(); // endpoint key -> largest depth proven too small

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
      if (rest !== null && depth + rest.length < bestLen) {
        best = seq.concat(rest);
        bestLen = best.length;
      }
      return; // extending past a G1 endpoint only lengthens phase 1
    }
    if (depth >= maxPhase1) return;
    const h = h1(twist, flip, slice);
    if (depth + h > maxPhase1) return; // cannot reach G1 within the cap
    if (depth + h >= bestLen) return; // cannot beat the incumbent any more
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

// Solve one facelet string. nodeBudget bounds the total search work across
// all passes and both orientations, so the run stays deterministic.
export function solveCube(facelets, nodeBudget = 40000000) {
  if (!T) T = initTables();
  const cube = fromFacelets(facelets);
  if (cube === null) return null;
  if (isSolved(cube)) return [];
  const inverse = invertCube(cube);
  const shared = { left: nodeBudget, dead: false };

  const pass = (start, allowance, cap, incumbent) => {
    if (shared.left <= 0) return incumbent;
    const sub = { left: Math.min(allowance, shared.left), dead: false };
    const found = searchCube(start, sub, cap, incumbent);
    shared.left -= Math.min(allowance, shared.left) - Math.max(0, sub.left);
    return found ?? incumbent;
  };

  // Stage 1: complete cap-12 passes on both orientations.
  let best = null;
  best = pass(cube, 8000000, 12, best);
  const invBest = pass(inverse, 8000000, 12, null);
  if (invBest) {
    const sol = invertMoveSequence(invBest);
    if (!best || sol.length < best.length) best = sol;
  }
  // Stage 2: improvement passes with deeper phase-1 caps, pruned by the
  // incumbent. Work on whichever orientation the incumbent came from is
  // pointless to duplicate, so alternate orientations with fresh incumbents
  // expressed in that orientation's frame.
  let bestInv = invBest;
  const stages = [[cube, 13, () => best, (s) => { best = s; }],
                  [inverse, 13, () => bestInv, (s) => { bestInv = s; }],
                  [cube, 14, () => best, (s) => { best = s; }],
                  [inverse, 14, () => bestInv, (s) => { bestInv = s; }]];
  for (const [start, cap, get, set] of stages) {
    if (shared.left <= 0) break;
    const allowance = Math.floor(shared.left / 2);
    const before = get();
    const after = pass(start, Math.max(allowance, shared.left), cap, before);
    if (after && after !== before) set(after);
  }
  if (bestInv) {
    const sol = invertMoveSequence(bestInv);
    if (!best || sol.length < best.length) best = sol;
  }
  return best;
}
