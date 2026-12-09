const fs = require('fs');
const S = JSON.parse(fs.readFileSync('C:/Users/atari/AppData/Local/Temp/claude/66f44d1029541fe1/9e6cdc0e-ae34-4ec3-b85e-273feeb13145/scratchpad/calrow2.json', 'utf8'));
const NAMES = ['Muhammad Abdullah Rehman Siddiqui', 'Fatima Zahra Abdul Rehman', 'Ayesha Siddiqa Rehman', 'Hamza Bin Abdul Rehman', 'Zainab Fatima Noor Khan', 'Omar Farooq Ahmed', 'Ali Raza', 'Sara Khan'];
function solve(A, b) {
  const n = A[0].length; const M = Array.from({ length: n }, () => Array(n + 1).fill(0));
  for (let r = 0; r < A.length; r++) for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i][j] += A[r][i] * A[r][j]; M[i][n] += A[r][i] * b[r]; }
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const k = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c]; } }
  return M.map((row, i) => row[n] / row[i]);
}
const chipLines = (s) => Math.ceil((10 + NAMES.slice(0, s.k).reduce((n, nm) => n + (s.longName ? nm : nm.split(' ')[0]).length + 18, 0)) / 52);
const A = S.map((s) => [1, s.H, s.G, s.disc, s.adj, s.late, chipLines(s) - 1]);
const w = solve(A, S.map((s) => s.hgt));
const r = S.map((s, i) => s.hgt - A[i].reduce((n, v, j) => n + v * w[j], 0));
console.log('MODEL', JSON.stringify(w.map((x) => +x.toFixed(2))), 'max under', Math.max(...r).toFixed(1), 'max over', Math.min(...r).toFixed(1), 'h', Math.min(...S.map((s) => s.hgt)).toFixed(0), Math.max(...S.map((s) => s.hgt)).toFixed(0));
