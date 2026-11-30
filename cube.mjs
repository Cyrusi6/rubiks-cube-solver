// Cubie model of the 3x3x3 cube, written for this solver.
// Corners are numbered URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB (0..7) and edges
// UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR (0..11). A cube is four arrays:
// cp[i] is the corner cubie sitting at corner position i, co[i] its twist (0..2,
// how far the cubie's U/D face sits from the position's U/D face, counted in
// clockwise thirds); ep[i], eo[i] the same for edges (flip 0..1).
// The facelet string is Kociemba's: faces U, R, F, D, L, B, nine facelets each.

export const FACES = 'URFDLB';

// The six clockwise quarter turns as cubie permutations (Kociemba's move cubes).
const MOVE_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const MOVE_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const MOVE_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const MOVE_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// The 18 moves: index = face * 3 + (0 clockwise, 1 half, 2 counter-clockwise).
export const MOVES = [];
for (let face = 0; face < 6; face++) {
  const once = { cp: MOVE_CP[face], co: MOVE_CO[face], ep: MOVE_EP[face], eo: MOVE_EO[face] };
  const twice = multiplyCubie(once, once);
  const thrice = multiplyCubie(twice, once);
  MOVES.push(once, twice, thrice);
}

export function identityCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// a after b: the cube you get by turning b's move on a solved cube first, then a's.
// Convention: multiplyCubie(c, MOVES[m]) applies move m to cube c.
export function multiplyCubie(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

export function applyMove(cube, moveIndex) {
  return multiplyCubie(cube, MOVES[moveIndex]);
}

export function applyMoves(cube, moveIndices) {
  let c = cube;
  for (const m of moveIndices) c = multiplyCubie(c, MOVES[m]);
  return c;
}

export function invertCube(cube) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) cp[cube.cp[i]] = i;
  for (let i = 0; i < 8; i++) co[i] = (3 - cube.co[cp[i]]) % 3;
  for (let i = 0; i < 12; i++) ep[cube.ep[i]] = i;
  for (let i = 0; i < 12; i++) eo[i] = cube.eo[ep[i]];
  return { cp, co, ep, eo };
}

export function isSolved(cube) {
  for (let i = 0; i < 8; i++) if (cube.cp[i] !== i || cube.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (cube.ep[i] !== i || cube.eo[i] !== 0) return false;
  return true;
}

// Facelet tables: for each corner position, the three facelet indices of the
// position, the first on the U or D face; CORNER_COLORS[i] is cubie i's colours
// in the same order (its U/D colour first). Edges likewise (U/D colour first for
// the eight U/D edges, F/B colour first for the four slice edges).
const U = 0, R = 9, F = 18, D = 27, L = 36, B = 45;
const CORNER_FACELET = [
  [U + 8, R + 0, F + 2], [U + 6, F + 0, L + 2], [U + 0, L + 0, B + 2], [U + 2, B + 0, R + 2],
  [D + 2, F + 8, R + 6], [D + 0, L + 8, F + 6], [D + 6, B + 8, L + 6], [D + 8, R + 8, B + 6],
];
const CORNER_COLORS = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B'],
];
const EDGE_FACELET = [
  [U + 5, R + 1], [U + 7, F + 1], [U + 3, L + 1], [U + 1, B + 1],
  [D + 5, R + 7], [D + 1, F + 7], [D + 3, L + 7], [D + 7, B + 7],
  [F + 5, R + 3], [F + 3, L + 5], [B + 5, L + 3], [B + 3, R + 5],
];
const EDGE_COLORS = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'],
  ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'],
  ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
];

export function fromFacelets(str) {
  if (typeof str !== 'string' || str.length !== 54) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELET[i].map((f) => str[f]);
    let found = false;
    for (let j = 0; j < 8 && !found; j++) {
      for (let shift = 0; shift < 3; shift++) {
        if (CORNER_COLORS[j][0] === cols[(0 + shift) % 3] &&
            CORNER_COLORS[j][1] === cols[(1 + shift) % 3] &&
            CORNER_COLORS[j][2] === cols[(2 + shift) % 3]) {
          // cols[k] is the colour on the position's k-th facelet; cubie j's own
          // k-th colour sits there when the cubie is twisted by (3 - shift) % 3:
          // the position's U/D facelet (k = 0) shows cubie colour index shift.
          cp[i] = j; co[i] = shift; found = true; break;
        }
      }
    }
    if (!found) return null;
  }
  for (let i = 0; i < 12; i++) {
    const cols = EDGE_FACELET[i].map((f) => str[f]);
    let found = false;
    for (let j = 0; j < 12 && !found; j++) {
      for (let shift = 0; shift < 2; shift++) {
        if (EDGE_COLORS[j][0] === cols[(0 + shift) % 2] &&
            EDGE_COLORS[j][1] === cols[(1 + shift) % 2]) {
          ep[i] = j; eo[i] = shift; found = true; break;
        }
      }
    }
    if (!found) return null;
  }
  return { cp, co, ep, eo };
}

export function toFacelets(cube) {
  const out = new Array(54).fill('');
  // Centres never move.
  for (let f = 0; f < 6; f++) out[f * 9 + 4] = FACES[f];
  for (let i = 0; i < 8; i++) {
    const cubie = cube.cp[i], twist = cube.co[i];
    for (let k = 0; k < 3; k++) {
      // Twist co means the cubie's U/D colour (its colour 0) shows on the
      // position's facelet number co, so facelet k shows colour (k - co) mod 3.
      out[CORNER_FACELET[i][k]] = CORNER_COLORS[cubie][(k - twist + 3) % 3];
    }
  }
  for (let i = 0; i < 12; i++) {
    const cubie = cube.ep[i], flip = cube.eo[i];
    for (let k = 0; k < 2; k++) {
      out[EDGE_FACELET[i][k]] = EDGE_COLORS[cubie][(k + flip) % 2];
    }
  }
  return out.join('');
}

// Coordinates -----------------------------------------------------------------

export function twistCoord(cube) {
  let c = 0;
  for (let i = 0; i < 7; i++) c = c * 3 + cube.co[i];
  return c;
}

export function flipCoord(cube) {
  let c = 0;
  for (let i = 0; i < 11; i++) c = c * 2 + cube.eo[i];
  return c;
}

const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 4; k++) {
    if (k === 0) BINOM[n][k] = 1;
    else if (n === 0) BINOM[n][k] = 0;
    else BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}

export function sliceCoord(cube) {
  // Positions counted from the end of the edge array, so the solved cube
  // (slice edges at positions 8..11) has coordinate 0, as phase 1 expects.
  const pos = [];
  for (let i = 0; i < 12; i++) if (cube.ep[i] >= 8) pos.push(11 - i);
  pos.sort((a, b) => a - b);
  return BINOM[pos[0]][1] + BINOM[pos[1]][2] + BINOM[pos[2]][3] + BINOM[pos[3]][4];
}

// A cube whose slice coordinate is the given one (slice edges in order at the
// chosen positions, the other edges in order elsewhere); orientations zero.
export function cubeFromSliceCoord(coord) {
  const mirrored = [];
  let rest = coord;
  let upper = 11;
  for (let k = 4; k >= 1; k--) {
    let p = upper;
    while (BINOM[p][k] > rest) p--;
    mirrored.push(p);
    rest -= BINOM[p][k];
    upper = p - 1;
  }
  const posSet = new Set(mirrored.map((q) => 11 - q));
  const ep = new Array(12);
  let sliceEdge = 8, otherEdge = 0;
  for (let i = 0; i < 12; i++) ep[i] = posSet.has(i) ? sliceEdge++ : otherEdge++;
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep, eo: new Array(12).fill(0) };
}

export function cubeFromTwistCoord(coord) {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = coord % 3; sum += co[i]; coord = (coord / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co, ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) };
}

export function cubeFromFlipCoord(coord) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = coord % 2; sum += eo[i]; coord = (coord / 2) | 0; }
  eo[11] = (2 - (sum % 2)) % 2;
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo };
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

export function permCoord(perm) {
  // Factorial rank of a permutation of 0..n-1 held in an array of length n.
  const n = perm.length;
  let coord = 0;
  for (let i = 0; i < n - 1; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (perm[j] < perm[i]) smaller++;
    coord += smaller * FACT[n - 1 - i];
  }
  return coord;
}

export function permFromCoord(coord, n) {
  const perm = [];
  const avail = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = Math.floor(coord / f);
    coord -= idx * f;
    perm.push(avail.splice(idx, 1)[0]);
  }
  return perm;
}

export function cornerPermCoord(cube) { return permCoord(cube.cp); }
export function edgePermCoord(cube) { return permCoord(cube.ep.slice(0, 8)); }
export function slicePermCoord(cube) { return permCoord(cube.ep.slice(8, 12).map((e) => e - 8)); }

export function cubeFromCornerPermCoord(coord) {
  const c = identityCube();
  c.cp = permFromCoord(coord, 8);
  return c;
}
export function cubeFromEdgePermCoord(coord) {
  const c = identityCube();
  const p = permFromCoord(coord, 8);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
  return c;
}
export function cubeFromSlicePermCoord(coord) {
  const c = identityCube();
  const p = permFromCoord(coord, 4);
  for (let i = 0; i < 4; i++) c.ep[8 + i] = p[i] + 8;
  return c;
}

// Move names and parsing ------------------------------------------------------

export function moveName(moveIndex) {
  const face = FACES[(moveIndex / 3) | 0];
  const kind = moveIndex % 3;
  return kind === 0 ? face : kind === 1 ? face + '2' : face + "'";
}

export function invertMoveSequence(seq) {
  const out = [];
  for (let i = seq.length - 1; i >= 0; i--) {
    const m = seq[i], kind = m % 3;
    out.push(kind === 1 ? m : m + (kind === 0 ? 2 : -2));
  }
  return out;
}
