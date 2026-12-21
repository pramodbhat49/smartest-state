// Joins the blind second-check answers with the answer key.
// Usage: node scripts/merge-crosscheck.mjs <bank-checked.jsonl> <xcheck dir> <bank.jsonl out> <held.jsonl out>
// A question goes live only when the blind checker picked the same answer and flagged nothing.
// Code-made maths questions that weren't sampled go live as "computed".
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [, , bankFile, dir, liveOut, heldOut] = process.argv;
const L = "ABCD";
const seen = new Map();
for (const f of readdirSync(dir).filter((f) => /^out-\d+\.txt$/.test(f))) {
  for (const line of readFileSync(join(dir, f), "utf8").split("\n")) {
    const [id, letter, flag] = line.split("\t");
    if (id && letter) seen.set(Number(id), { letter: letter.trim().toUpperCase(), flag: (flag ?? "").trim().toUpperCase() });
  }
}
const live = [], held = [];
let agreed = 0, computed = 0, missing = 0;
for (const line of readFileSync(bankFile, "utf8").split("\n").filter(Boolean)) {
  const r = JSON.parse(line);
  const out = { id: r.id, cat: r.cat, q: r.q, o: r.o, a: r.a, d: r.d };
  const s = seen.get(r.id);
  if (!s) {
    if (r.cat === "maths") { live.push({ ...out, checked: "computed" }); computed++; }
    else { held.push({ ...out, held_because: "not cross-checked" }); missing++; }
    continue;
  }
  const why = [];
  if (s.letter !== L[r.a]) why.push(`second check picked ${s.letter}) ${r.o[L.indexOf(s.letter)] ?? "?"}`);
  if (s.flag !== "OK") why.push(`flagged ${s.flag}`);
  if (why.length) held.push({ ...out, held_because: why.join("; ") });
  else { live.push({ ...out, checked: "blind-agreed" }); agreed++; }
}
writeFileSync(liveOut, live.map((r) => JSON.stringify(r)).join("\n") + "\n");
writeFileSync(heldOut, held.map((r) => JSON.stringify(r)).join("\n") + "\n");
const per = {};
for (const r of live) per[r.cat] = (per[r.cat] ?? 0) + 1;
console.log(JSON.stringify({ live: live.length, blindAgreed: agreed, computedMaths: computed, held: held.length, notChecked: missing, perCategory: per }, null, 2));
