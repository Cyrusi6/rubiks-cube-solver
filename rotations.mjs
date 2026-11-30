// Whole-cube rotations as facelet permutations + colour relabelling, derived
// from the 3D coordinates of each facelet (position, normal). T(s) maps the
// cube to the same physical cube seen from a rotated frame; it is a group
// automorphism sending move (face, kind) to (faceMap[face], kind), so a
// solution of the rotated cube maps back move by move. Searching several
// frames multiplies the phase-1 decomposition lotteries: the two-phase
// split depends on which axis is up, and a position that only decomposes
// long on one axis often decomposes short on another.
const NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]]; // U R F D L B
function faceletPN(idx) {
  const face = (idx / 9) | 0, w = idx % 9, row = (w / 3) | 0, col = w % 3;
  let p;
  switch (face) {
    case 0: p = [col - 1, 1, row - 1]; break;
    case 3: p = [col - 1, -1, 1 - row]; break;
    case 2: p = [col - 1, 1 - row, 1]; break;
    case 5: p = [1 - col, 1 - row, -1]; break;
    case 1: p = [1, 1 - row, 1 - col]; break;
    default: p = [-1, 1 - row, col - 1]; break;
  }
  return [p, NORMALS[face]];
}
const PKEY = (p, n) => p.join(',') + '|' + n.join(',');
const FINDEX = new Map();
for (let i = 0; i < 54; i++) { const [p, n] = faceletPN(i); FINDEX.set(PKEY(p, n), i); }
function makeRotation(M) {
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const [p, n] = faceletPN(i);
    perm[i] = FINDEX.get(PKEY(M(p), M(n)));
  }
  const faceMap = NORMALS.map((n) => {
    const m = M(n);
    return NORMALS.findIndex((q) => q[0] === m[0] && q[1] === m[1] && q[2] === m[2]);
  });
  const invFace = new Array(6);
  faceMap.forEach((f, g) => { invFace[f] = g; });
  const FACES = 'URFDLB';
  return {
    apply(str) {
      const moved = new Array(54);
      for (let i = 0; i < 54; i++) moved[perm[i]] = str[i];
      return moved.map((ch) => FACES[faceMap[FACES.indexOf(ch)]]).join('');
    },
    mapMove: (m) => faceMap[(m / 3) | 0] * 3 + (m % 3),
    unmapMove: (m) => invFace[(m / 3) | 0] * 3 + (m % 3),
  };
}
export const ROT_Z = makeRotation(([x, y, z]) => [-y, x, z]); // R/L axis becomes U/D
export const ROT_X = makeRotation(([x, y, z]) => [x, -z, y]); // F/B axis becomes U/D
export const ROT_Y = makeRotation(([x, y, z]) => [z, y, -x]); // same axis, equator turned
