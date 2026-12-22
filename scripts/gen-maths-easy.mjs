// Easier maths questions made by code (Dec 2026 batch: aim for about 5.5/10 difficulty).
// Mostly one-step mental maths a typical adult does in a few seconds. About 55% easy, 45% medium.
// Usage: node scripts/gen-maths-easy.mjs <count> <out.jsonl> [seed] [existing.jsonl]
// Questions whose text already appears in existing.jsonl are skipped.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const [, , countArg = "2500", out = "questions/b25/maths-easy.jsonl", seedArg = "1225", existing = "questions/bank.jsonl"] = process.argv;
let s = Number(seedArg) >>> 0;
const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 4294967296);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pickOne = (arr) => arr[Math.floor(rnd() * arr.length)];

function distractors(ans, spread = [1, 2, 10]) {
  const set = new Set([ans]);
  const cands = [];
  for (const d of spread) cands.push(ans + d, ans - d);
  cands.push(ans + 5, ans - 5, ans + 3, ans - 3, ans + 10, ans - 10);
  const outArr = [];
  for (const c of cands.sort(() => rnd() - 0.5)) {
    if (outArr.length === 3) break;
    if (Number.isFinite(c) && c >= 0 && !set.has(c)) (set.add(c), outArr.push(c));
  }
  let k = 4;
  while (outArr.length < 3) { const c = ans + k++; if (!set.has(c)) (set.add(c), outArr.push(c)); }
  return outArr;
}
function mk(q, ans, wrong, d, fmt = String) {
  const opts = [fmt(ans), ...wrong.map(fmt)];
  const order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return { cat: "maths", q, o: order.map((i) => opts[i]), a: order.indexOf(0), d, src: "code" };
}
const rs = (x) => `₹${x}`;

const T = [
  // easy (d=1)
  [3, () => { const a = int(12, 89), b = int(11, 89); return mk(`What is ${a} + ${b}?`, a + b, distractors(a + b, [1, 10, 2]), 1); }],
  [3, () => { const a = int(40, 99), b = int(11, a - 5); return mk(`What is ${a} − ${b}?`, a - b, distractors(a - b, [1, 10, 2]), 1); }],
  [4, () => { const a = int(3, 12), b = int(3, 12); return mk(`What is ${a} × ${b}?`, a * b, distractors(a * b, [a, b, 1]), 1); }],
  [3, () => { const b = int(3, 10), q = int(3, 12); return mk(`What is ${b * q} ÷ ${b}?`, q, distractors(q, [1, 2, 3]), 1); }],
  [2, () => { const n = pickOne([20, 30, 40, 60, 80, 120, 150, 200, 300, 500, 600, 800, 1000]); return mk(`What is half of ${n}?`, n / 2, distractors(n / 2, [10, 5, n / 4]), 1); }],
  [2, () => { const n = 4 * int(5, 50); return mk(`What is a quarter of ${n}?`, n / 4, distractors(n / 4, [1, 2, 5]), 1); }],
  [2, () => { const n = int(11, 250); return mk(`What is double ${n}?`, 2 * n, distractors(2 * n, [1, 2, 10]), 1); }],
  [3, () => { const p = pickOne([10, 50]), b = pickOne([40, 60, 80, 120, 200, 240, 300, 360, 400, 500, 640, 800, 1000]); const v = (p * b) / 100; return mk(`What is ${p}% of ${b}?`, v, distractors(v, [b / 20, 10, 2]).filter((x) => Number.isInteger(x)).length === 3 ? distractors(v, [b / 20, 10, 2]) : distractors(v, [1, 2, 10]), 1); }],
  [2, () => { const n = int(2, 15); return mk(`What is ${n} squared?`, n * n, distractors(n * n, [n, 1, 2 * n - 1]), 1); }],
  [2, () => { const n = int(2, 12); return mk(`What is the square root of ${n * n}?`, n, distractors(n, [1, 2, 3]), 1); }],
  [2, () => { const a = int(30, 89), b = int(30, 89); const c = 180 - a - b; if (c < 10) return null; if ((a + b) % 10 !== 0 && rnd() < 0.5) return null; return mk(`A triangle has angles ${a}° and ${b}°. The third?`, c, distractors(c, [10, 5, 1]), 1, (x) => `${x}°`); }],
  [2, () => { const st = int(1, 20), k = pickOne([2, 3, 4, 5, 10]); const seq = [0, 1, 2, 3].map((i) => st + k * i); return mk(`Next number: ${seq.join(", ")}, ?`, st + 4 * k, distractors(st + 4 * k, [1, k, 2]), 1); }],
  [2, () => { const h = int(1, 5), m = pickOne([10, 15, 20, 30, 40, 45]); return mk(`How many minutes are in ${h} h ${m} min?`, h * 60 + m, distractors(h * 60 + m, [60, 10, 15]), 1); }],
  [1, () => { const d = int(2, 9); return mk(`How many hours are in ${d} days?`, 24 * d, distractors(24 * d, [24, 12, 2]), 1); }],
  [1, () => { const w = int(2, 12); return mk(`How many days are in ${w} weeks?`, 7 * w, distractors(7 * w, [7, 1, 2]), 1); }],
  [2, () => { const k = pickOne([1.5, 2, 2.5, 3, 3.5, 4, 5, 7.5]); return mk(`How many metres are in ${k} km?`, k * 1000, distractors(k * 1000, [500, 100, 1000]), 1); }],
  [2, () => { const p = int(3, 40) * 5, n = int(2, 6); return mk(`${n} pens cost ₹${p} each. Total?`, p * n, distractors(p * n, [p, 10, 5]), 1, rs); }],
  [2, () => { const pay = pickOne([100, 200, 500]); const c = int(11, pay - 11); return mk(`You pay ₹${pay} for a ₹${c} item. Change?`, pay - c, distractors(pay - c, [10, 1, 5]), 1, rs); }],
  [2, () => { const a = int(2, 9) * 10, b = int(2, 9) * 10; return mk(`What is ${a} × ${b}?`, a * b, distractors(a * b, [100, 1000, 10 * a]), 1); }],
  [2, () => { const sd = int(3, 15); return mk(`Perimeter of a square with side ${sd} cm?`, 4 * sd, distractors(4 * sd, [sd, 2, 4]), 1, (x) => `${x} cm`); }],
  [2, () => { const a = int(3, 12), b = int(3, 12); if (a === b) return null; return mk(`Area of a ${a} cm × ${b} cm rectangle?`, a * b, distractors(a * b, [a + b, 2, 1]), 1, (x) => `${x} sq cm`); }],
  // medium (d=2)
  [3, () => { const a = int(120, 480), b = int(110, 480); return mk(`What is ${a} + ${b}?`, a + b, distractors(a + b, [10, 100, 1]), 2); }],
  [3, () => { const a = int(300, 900), b = int(110, a - 50); return mk(`What is ${a} − ${b}?`, a - b, distractors(a - b, [10, 100, 1]), 2); }],
  [3, () => { const a = int(13, 49), b = int(3, 6); return mk(`What is ${a} × ${b}?`, a * b, distractors(a * b, [b, 10, 1]), 2); }],
  [2, () => { const b = int(4, 12), q = int(13, 30); return mk(`What is ${b * q} ÷ ${b}?`, q, distractors(q, [1, 2, 10]), 2); }],
  [3, () => { const p = pickOne([20, 25, 30, 40, 75]), b = pickOne([40, 60, 80, 120, 160, 200, 240, 300, 400, 600, 800]); const v = (p * b) / 100; if (!Number.isInteger(v)) return null; return mk(`What is ${p}% of ${b}?`, v, distractors(v, [b / 10, 10, 5]).filter((x) => x > 0), 2); }],
  [2, () => { const pr = pickOne([200, 300, 400, 500, 600, 800, 1000, 1200, 2000]), p = pickOne([10, 20, 25, 50]); const v = pr - (pr * p) / 100; return mk(`${p}% off ₹${pr}. Sale price?`, v, distractors(v, [pr / 10, 50, 20]), 2, rs); }],
  [2, () => { const f = pickOne([[1, 3], [2, 3], [3, 4], [1, 5], [2, 5], [1, 4]]); const b = f[1] * int(3, 25); const v = (b * f[0]) / f[1]; return mk(`What is ${f[0]}/${f[1]} of ${b}?`, v, distractors(v, [f[1], b / f[1], 2]), 2); }],
  [2, () => { const k = int(2, 9), x = int(2, 12), b = int(1, 20); return mk(`If ${k}x + ${b} = ${k * x + b}, what is x?`, x, distractors(x, [1, 2, 3]), 2); }],
  [2, () => { const st = int(1, 6), r = 2; const seq = [0, 1, 2, 3].map((i) => st * r ** i); return mk(`Next number: ${seq.join(", ")}, ?`, st * 16, distractors(st * 16, [st * 8, st, 2]), 2); }],
  [2, () => { const v = pickOne([30, 40, 50, 60, 80, 100]), t = pickOne([2, 3, 4, 5]); return mk(`At ${v} km/h, how far do you go in ${t} hours?`, v * t, distractors(v * t, [v, 10, 20]), 2, (x) => `${x} km`); }],
  [2, () => { const v = pickOne([40, 50, 60, 80, 100]), t = pickOne([2, 3, 4]); return mk(`A bus covers ${v * t} km in ${t} hours. Its speed?`, v, distractors(v, [5, 10, 20]), 2, (x) => `${x} km/h`); }],
  [2, () => { const a = int(3, 12), b = int(3, 12); if (a === b) return null; return mk(`Perimeter of a ${a} cm × ${b} cm rectangle?`, 2 * (a + b), distractors(2 * (a + b), [a + b, 2, a * b - 2 * (a + b)]).filter((x) => x > 0), 2, (x) => `${x} cm`); }],
  [2, () => { const n = int(2, 5); return mk(`What is ${n} cubed?`, n ** 3, distractors(n ** 3, [n * n, 1, n]), 2); }],
  [2, () => { const nums = [int(10, 40), int(10, 40)]; const t = 3 * int(15, 35) - nums[0] - nums[1]; if (t <= 0) return null; nums.push(t); const avg = (nums[0] + nums[1] + nums[2]) / 3; return mk(`Average of ${nums.join(", ")}?`, avg, distractors(avg, [1, 2, 5]), 2); }],
  [2, () => { const a = pickOne([4, 6, 8, 9, 10, 12, 15]), b = pickOne([4, 6, 8, 9, 10, 12, 15]); if (a === b) return null; const g = (x, y) => (y ? g(y, x % y) : x); const l = (a * b) / g(a, b); return mk(`LCM of ${a} and ${b}?`, l, distractors(l, [a, b, 1]).filter((x) => x > 0), 2); }],
  [2, () => { const n = pickOne([5, 6, 8, 10]); return mk(`Sum of the interior angles of a ${n}-sided shape?`, 180 * (n - 2), distractors(180 * (n - 2), [180, 90, 360]), 2, (x) => `${x}°`); }],
  [2, () => { const pr = int(2, 9) * 50, kg = pickOne([1.5, 2.5, 0.5]); const v = pr * kg; if (!Number.isInteger(v)) return null; return mk(`Rice costs ₹${pr} a kg. Price of ${kg} kg?`, v, distractors(v, [pr / 2, pr, 25]), 2, rs); }],
  [1, () => { const n = pickOne([25, 50, 75]), x = pickOne([4, 8, 12]); return mk(`What is ${n} × ${x}?`, n * x, distractors(n * x, [n, 100, 25]), 2); }],
  [2, () => { const h1 = int(6, 11), m1 = pickOne([0, 15, 30, 45]), dur = pickOne([45, 75, 90, 105, 135, 150]); let t = h1 * 60 + m1 + dur; const hh = Math.floor(t / 60), mm = t % 60; const fmt = (h, m) => `${h > 12 ? h - 12 : h}:${String(m).padStart(2, "0")}`; const ans = fmt(hh, mm); const w = [fmt(hh, (mm + 15) % 60), fmt(hh + 1, mm), fmt(hh - 1 || 12, mm)]; if (new Set([ans, ...w]).size !== 4) return null; const o = [ans, ...w]; const order=[0,1,2,3]; for (let i=3;i>0;i--){const j=Math.floor(rnd()*(i+1));[order[i],order[j]]=[order[j],order[i]];} return { cat: "maths", q: `A film starts at ${fmt(h1, m1)} and runs ${dur} min. It ends at?`, o: order.map((i) => o[i]), a: order.indexOf(0), d: 2, src: "code" }; }],
];

const weights = T.flatMap(([w, f], i) => Array(w).fill(i));
const CAP = 180; // keep any one kind of question from crowding the set
const used = new Map();
const seen = new Set();
if (existsSync(existing)) for (const l of readFileSync(existing, "utf8").split("\n")) { if (!l.trim()) continue; try { seen.add(JSON.parse(l).q); } catch {} }
const rows = [];
const target = Number(countArg);
let guard = 0;
while (rows.length < target && guard++ < target * 400) {
  const ti = pickOne(weights);
  if ((used.get(ti) || 0) >= CAP) continue;
  const q = T[ti][1]();
  if (!q || seen.has(q.q)) continue;
  used.set(ti, (used.get(ti) || 0) + 1);
  if (new Set(q.o).size !== 4 || q.o.some((o) => /-|NaN|undefined/.test(o))) continue;
  if (q.q.length > 90 || q.o.some((o) => o.length > 24)) continue;
  seen.add(q.q);
  rows.push(q);
}
writeFileSync(out, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
const dc = rows.reduce((m, r) => ((m[r.d] = (m[r.d] || 0) + 1), m), {});
console.log(`wrote ${rows.length} maths questions to ${out}`, dc);
