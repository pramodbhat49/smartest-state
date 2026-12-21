// Maths questions made by code, so every answer is computed, never guessed.
// Usage: node scripts/gen-maths.mjs <count> <out.jsonl> [seed]
// Each question is short enough to solve in your head inside 12 seconds.
import { writeFileSync } from "node:fs";

const [, , countArg = "3400", out = "questions/maths.jsonl", seedArg = "2026"] = process.argv;
let s = Number(seedArg) >>> 0;
const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 4294967296);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pickOne = (arr) => arr[Math.floor(rnd() * arr.length)];

function distractors(ans, spread = [1, 2, 10], fmt = String) {
  const set = new Set([ans]);
  const cands = [];
  for (const d of spread) cands.push(ans + d, ans - d);
  cands.push(ans * 2, Math.round(ans / 2), ans + 5, ans - 5, ans + 3, ans - 3, ans + 20, ans - 20);
  const outArr = [];
  for (const c of cands.sort(() => rnd() - 0.5)) {
    if (outArr.length === 3) break;
    if (Number.isFinite(c) && c >= 0 && !set.has(c)) {
      set.add(c);
      outArr.push(c);
    }
  }
  let k = 4;
  while (outArr.length < 3) {
    const c = ans + k++;
    if (!set.has(c)) (set.add(c), outArr.push(c));
  }
  return outArr.map(fmt);
}

function mk(q, ans, wrong, d = 2, fmt = String) {
  const opts = [fmt(ans), ...wrong];
  // shuffle and record the right one
  const order = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const o = order.map((i) => opts[i]);
  return { cat: "maths", q, o, a: order.indexOf(0), d, src: "code" };
}

const tenfold = (ans, k) => { const c = [...new Set([ans / 10, ans * 10, ans + ans / k / 2, ans - ans / k / 2, ans / 100])].filter((x) => x !== ans && x > 0 && Number.isInteger(x)); return c.slice(0, 3).map(String); };
const romanOf = (n) => {
  const t = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let r = "";
  for (const [v, sym] of t) while (n >= v) (r += sym), (n -= v);
  return r;
};
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const isPrime = (n) => {
  if (n < 2) return false;
  for (let i = 2; i * i <= n; i++) if (n % i === 0) return false;
  return true;
};

// Pitched a little harder (Dec 2026 feedback): mostly two-step mental maths that a sharp adult can
// still do in 12 seconds. Roughly 15% easy, 50% medium, 35% hard.
const T = [
  // arithmetic
  () => { const a = int(134, 689), b = int(147, 689); return mk(`What is ${a} + ${b}?`, a + b, distractors(a + b, [10, 100, 1]), 2); },
  () => { const a = int(402, 950), b = int(158, a - 40); return mk(`What is ${a} − ${b}?`, a - b, distractors(a - b, [10, 100, 1]), 2); },
  () => { const a = int(23, 98), b = int(3, 9); return mk(`What is ${a} × ${b}?`, a * b, distractors(a * b, [b, 10, a]), 2); },
  () => { const a = int(12, 25), b = int(12, 19); return mk(`What is ${a} × ${b}?`, a * b, distractors(a * b, [a, b, 10]), 3); },
  () => { const b = int(6, 16), q = int(12, 45); return mk(`What is ${b * q} ÷ ${b}?`, q, distractors(q, [1, 2, 10]), 2); },
  () => { const a = int(2, 9), b = int(3, 9), c = int(2, 9), d = pickOne([2, 4, 5]); const e = d * int(2, 9); const v = a + b * c - e / d; return mk(`What is ${a} + ${b} × ${c} − ${e} ÷ ${d}?`, v, distractors(v, [b, d, 10]), 3); },
  () => { const x = pickOne([0.2, 0.25, 0.4, 0.5, 0.75, 1.5, 2.5]), y = pickOne([12, 16, 24, 36, 40, 48, 64, 80]); const v = Math.round(x * y * 100) / 100; if (!Number.isInteger(v)) return null; return mk(`What is ${x} × ${y}?`, v, distractors(v, [y / 4, 2, 10]).map(String), 2); },
  // powers and roots
  () => { const n = int(13, 32); return mk(`What is ${n} squared?`, n * n, distractors(n * n, [n, 2 * n - 1, 10]), 3); },
  () => { const n = int(4, 12); return mk(`What is ${n} cubed?`, n ** 3, distractors(n ** 3, [n * n, 10, n]), 3); },
  () => { const n = int(13, 35); return mk(`What is the square root of ${n * n}?`, n, distractors(n, [1, 2, 3]), 2); },
  () => { const a = pickOne([2, 3, 4, 5]), b = a === 2 ? int(6, 10) : a === 3 ? int(4, 6) : int(3, 4); return mk(`What is ${a} to the power ${b}?`, a ** b, distractors(a ** b, [a, a ** (b - 1), 1]), 3); },
  // percentages, fractions, ratios
  () => { const p = pickOne([12, 15, 35, 45, 65, 85, 120, 150]); const base = pickOne([40, 60, 80, 120, 160, 180, 240, 320, 360, 480]); const v = (p * base) / 100; if (!Number.isInteger(v)) return null; return mk(`What is ${p}% of ${base}?`, v, distractors(v, [base / 20, 10, 2]), 2); },
  () => { const whole = pickOne([40, 50, 80, 120, 160, 200, 250, 400]), p = pickOne([5, 12, 15, 20, 30, 35, 45, 60, 75]); const part = (whole * p) / 100; if (!Number.isInteger(part)) return null; return mk(`${part} is what percent of ${whole}?`, p, distractors(p, [5, 10, 2]).map((x) => `${x}%`), 3, (x) => `${x}%`); },
  () => { const pr = pickOne([240, 320, 480, 560, 640, 800, 1200]), p = pickOne([10, 15, 20, 25, 30, 40]); const v = pr + (pr * p) / 100; if (!Number.isInteger(v)) return null; return mk(`₹${pr} goes up by ${p}%. New price?`, v, distractors(v, [pr / 10, 20, 2]).map((x) => `₹${x}`), 2, (x) => `₹${x}`); },
  () => { const pr = pickOne([200, 400, 500, 600, 800, 1000, 1500]), p = pickOne([10, 15, 20, 25, 30, 40]); const v = pr - (pr * p) / 100; if (!Number.isInteger(v)) return null; return mk(`${p}% off ₹${pr}. Sale price?`, v, distractors(v, [pr / 10, 20, 50]).map((x) => `₹${x}`), 2, (x) => `₹${x}`); },
  () => { const f = pickOne([[3, 8], [5, 6], [2, 3], [3, 4], [4, 5], [5, 8], [7, 12], [2, 9]]); const base = f[1] * int(4, 15); const v = (base * f[0]) / f[1]; return mk(`What is ${f[0]}/${f[1]} of ${base}?`, v, distractors(v, [f[1], base / f[1], 2]), 3); },
  () => { const r = pickOne([[1, 2], [2, 3], [3, 5], [1, 4], [2, 5], [3, 4], [4, 5]]); const k = int(20, 120); const tot = (r[0] + r[1]) * k; return mk(`Split ₹${tot} in the ratio ${r[0]}:${r[1]}. Bigger share?`, r[1] * k, distractors(r[1] * k, [k, 10, r[0] * k - r[1] * k]).map((x) => `₹${x}`), 3, (x) => `₹${x}`); },
  () => { const cp = pickOne([240, 400, 500, 640, 800, 1200]), p = pickOne([10, 15, 20, 25, 40]); const sp = cp + (cp * p) / 100; if (!Number.isInteger(sp)) return null; return mk(`Bought for ₹${cp}, sold for ₹${sp}. Profit %?`, p, distractors(p, [5, 10, 2]).map((x) => `${x}%`), 3, (x) => `${x}%`); },
  () => { const P = pickOne([1000, 2000, 4000, 5000, 8000]), R = pickOne([5, 6, 8, 10, 12]), Tn = pickOne([2, 3, 4]); const si = (P * R * Tn) / 100; return mk(`Simple interest on ₹${P} at ${R}% for ${Tn} yr?`, si, distractors(si, [P / 100, 10, (P * R) / 100]).map((x) => `₹${x}`), 3, (x) => `₹${x}`); },
  () => { const P = pickOne([1000, 2000, 5000, 10000]); const ci = (P * 121) / 100 - P; return mk(`Compound interest on ₹${P} at 10% for 2 yr?`, ci, distractors(ci, [P / 100, P / 10, P / 50]).map((x) => `₹${x}`), 3, (x) => `₹${x}`); },
  // equations and sequences
  () => { const k = int(3, 9), x = int(3, 15), b = int(4, 30); return mk(`If ${k}x − ${b} = ${k * x - b}, what is x?`, x, distractors(x, [1, 2, 3]), 3); },
  () => { const k = int(3, 9), x = int(2, 14), b = int(5, 40); return mk(`If ${k}x + ${b} = ${k * x + b}, what is x?`, x, distractors(x, [1, 2, 3]), 2); },
  () => { const d = pickOne([2, 3, 4, 5]), x = d * int(2, 12), b = int(2, 12); return mk(`If x/${d} + ${b} = ${x / d + b}, what is x?`, x, distractors(x, [d, 1, 2]), 3); },
  () => { const a = int(1, 9), b = int(2, 12); const seq = [a, b]; while (seq.length < 6) seq.push(seq.at(-1) + seq.at(-2)); const v = seq[5]; return mk(`Next number: ${seq.slice(0, 5).join(", ")}, ?`, v, distractors(v, [1, 2, seq[4] - seq[3]]), 3); },
  () => { const st = int(1, 5), r = pickOne([2, 3]); const seq = [0, 1, 2, 3].map((i) => st * r ** i); const v = st * r ** 4; return mk(`Next number: ${seq.join(", ")}, ?`, v, distractors(v, [st * r ** 3, r, st]), 2); },
  () => { const st = int(2, 9); const seq = [0, 1, 2, 3].map((i) => (st + i) ** 2); const v = (st + 4) ** 2; return mk(`Next number: ${seq.join(", ")}, ?`, v, distractors(v, [st + 4, 2, 1]), 2); },
  () => { const st = int(2, 20), k = int(2, 6); const seq = [st]; for (let i = 1; i < 5; i++) seq.push(seq[i - 1] + k * i); const v = seq[4] + k * 5; return mk(`Next number: ${seq.join(", ")}, ?`, v, distractors(v, [k, 1, 2]), 3); },
  () => { const nums = [int(12, 60), int(12, 60), int(12, 60)]; const t = 4 * int(20, 55) - nums.reduce((x, y) => x + y, 0); if (t <= 0 || t > 99) return null; nums.push(t); const avg = nums.reduce((x, y) => x + y, 0) / 4; return mk(`Average of ${nums.join(", ")}?`, avg, distractors(avg, [1, 2, 5]), 3); },
  // speed, time, units
  () => { const v = pickOne([36, 54, 72, 90, 108, 144]); return mk(`${v} km/h is how many metres per second?`, (v * 5) / 18, distractors((v * 5) / 18, [5, 2, 10]).map((x) => `${x} m/s`), 3, (x) => `${x} m/s`); },
  () => { const v = pickOne([40, 45, 50, 60, 72, 80, 90]), t = pickOne([1.5, 2.5, 3.5, 4]); const dist = v * t; if (!Number.isInteger(dist)) return null; return mk(`At ${v} km/h, how far do you go in ${t} hours?`, dist, distractors(dist, [v, 10, v / 2]).map((x) => `${x} km`), 2, (x) => `${x} km`); },
  () => { const v = pickOne([45, 60, 75, 80, 90, 120]), t = pickOne([2, 3, 4, 5]); return mk(`A train covers ${v * t} km in ${t} hours. Its speed?`, v, distractors(v, [5, 10, 15]).map((x) => `${x} km/h`), 2, (x) => `${x} km/h`); },
  () => { const h = int(2, 9), m = pickOne([15, 20, 30, 45]); const v = h * 60 + m; return mk(`How many minutes are in ${h} h ${m} min?`, v, distractors(v, [60, 10, 15]), 1); },
  () => { const d = int(2, 6); return mk(`How many seconds are in ${d} hours?`, d * 3600, distractors(d * 3600, [600, 360, 3600]), 2); },
  // geometry
  () => { const n = pickOne([5, 6, 8, 9, 10, 12]); const v = (180 * (n - 2)) / n; return mk(`Each interior angle of a regular ${n}-sided polygon?`, v, distractors(v, [10, 20, 30]).map((x) => `${x}°`), 3, (x) => `${x}°`); },
  () => { const a = int(25, 85), b = int(25, 85); const c = 180 - a - b; if (c <= 10) return null; return mk(`A triangle has angles ${a}° and ${b}°. The third?`, c, distractors(c, [10, 5, 1]).map((x) => `${x}°`), 1, (x) => `${x}°`); },
  () => { const r = pickOne([7, 14, 21, 28, 35]); const v = (22 / 7) * r * r; return mk(`Area of a circle of radius ${r} cm (π = 22/7)?`, v, distractors(v, [r * 2, 22, 44]).map((x) => `${x} sq cm`), 3, (x) => `${x} sq cm`); },
  () => { const r = pickOne([7, 14, 21, 28, 35, 42]); const v = 2 * (22 / 7) * r; return mk(`Circumference of a circle of radius ${r} cm (π = 22/7)?`, v, distractors(v, [r, 22, 11]).map((x) => `${x} cm`), 3, (x) => `${x} cm`); },
  () => { const b = int(4, 20) * 2, h = int(5, 18); return mk(`Area of a triangle, base ${b} cm, height ${h} cm?`, (b * h) / 2, distractors((b * h) / 2, [b, h, (b * h) / 2]).map((x) => `${x} sq cm`), 2, (x) => `${x} sq cm`); },
  () => { const t = pickOne([[3, 0, 90], [4, 0, 120], [5, 0, 150], [2, 0, 60], [3, 30, 75], [6, 30, 15], [9, 30, 105], [2, 30, 105], [1, 30, 135], [4, 30, 45]]); return mk(`Smaller angle between clock hands at ${t[0]}:${String(t[1]).padStart(2, "0")}?`, t[2], distractors(t[2], [15, 30, 5]).map((x) => `${x}°`), 3, (x) => `${x}°`); },
  () => { const a = int(3, 12), b = int(3, 12), c = int(3, 12); if (a === b) return null; return mk(`Volume of a ${a} × ${b} × ${c} cm box?`, a * b * c, distractors(a * b * c, [a * b, 10, c]).map((x) => `${x} cu cm`), 3, (x) => `${x} cu cm`); },
  // number sense
  () => { const a = int(4, 20), b = int(4, 20); if (a === b) return null; const l = (a * b) / gcd(a, b); return mk(`LCM of ${a} and ${b}?`, l, distractors(l, [a, b, 1]), 2); },
  () => { const g = int(3, 18), x = int(2, 9), y = int(2, 9); if (gcd(x, y) !== 1 || x === y) return null; return mk(`HCF of ${g * x} and ${g * y}?`, g, distractors(g, [1, 2, g]), 2); },
  () => {
    const p = pickOne([53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131]);
    const wrong = new Set();
    while (wrong.size < 3) { const c = int(Math.max(4, p - 12), p + 12); if (!isPrime(c) && c !== p && c % 2 === 1 && c % 5 !== 0) wrong.add(c); }
    return mk("Which of these is a prime number?", p, [...wrong].map(String), 3);
  },
  () => { const n = int(40, 1999); return mk(`What number is ${romanOf(n)} in Roman numerals?`, n, distractors(n, [1, 10, 100]), 3); },
  () => { const k = int(13, 111) * 9; const wrong = new Set(); while (wrong.size < 3) { const c = k + int(-25, 25); if (c % 9 !== 0 && c > 0) wrong.add(c); } return mk("Which of these is divisible by 9?", k, [...wrong].map(String), 3); },
];;

const seen = new Set();
const outRows = [];
const target = Number(countArg);
let guard = 0;
while (outRows.length < target && guard++ < target * 200) {
  const q = pickOne(T)();
  if (!q) continue;
  const key = q.q;
  if (seen.has(key)) continue;
  if (new Set(q.o).size !== 4) continue;
  if (q.q.length > 90 || q.o.some((o) => o.length > 24)) continue;
  seen.add(key);
  outRows.push(q);
}
writeFileSync(out, outRows.map((r) => JSON.stringify(r)).join("\n") + "\n");
console.log(`wrote ${outRows.length} maths questions to ${out}`);
