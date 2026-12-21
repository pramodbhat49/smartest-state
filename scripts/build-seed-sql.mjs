// Turns questions/bank.jsonl into SQL files for D1.
// Usage: node scripts/build-seed-sql.mjs questions/bank.jsonl seed
// Writes seed/questions-01.sql ... (2,000 questions each) and seed/meta.sql (category sizes).
//
// Re-running is safe: questions keep their id, and an existing row keeps its play stats and
// status (a retired question stays retired). To add questions later, append them to
// bank.jsonl with new ids and run this again: cidx is assigned in file order per category.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const [, , inFile = "questions/bank.jsonl", outDir = "seed"] = process.argv;
const rows = readFileSync(inFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const sql = (s) => `'${String(s).replace(/'/g, "''")}'`;

const cidx = {};
const values = rows.map((r) => {
  const i = (cidx[r.cat] = (cidx[r.cat] ?? -1) + 1);
  return `(${Number(r.id)}, ${sql(r.cat)}, ${i}, ${sql(r.q)}, ${sql(JSON.stringify(r.o))}, ${Number(r.a)}, ${Number(r.d) || 2})`;
});
const counts = Object.fromEntries(Object.entries(cidx).map(([k, v]) => [k, v + 1]));

mkdirSync(outDir, { recursive: true });
const perFile = 2000;
const perStmt = 100;
let files = 0;
for (let f = 0; f * perFile < values.length; f++) {
  const chunk = values.slice(f * perFile, (f + 1) * perFile);
  const stmts = [];
  for (let s = 0; s < chunk.length; s += perStmt) {
    stmts.push(
      `INSERT INTO questions (id, cat, cidx, q, o, a, d) VALUES\n${chunk.slice(s, s + perStmt).join(",\n")}\n` +
        `ON CONFLICT(id) DO UPDATE SET cat = excluded.cat, cidx = excluded.cidx, q = excluded.q, o = excluded.o, a = excluded.a, d = excluded.d;`,
    );
  }
  writeFileSync(`${outDir}/questions-${String(f + 1).padStart(2, "0")}.sql`, stmts.join("\n") + "\n");
  files++;
}
writeFileSync(
  `${outDir}/meta.sql`,
  `INSERT INTO meta (k, v) VALUES ('cat_counts', ${sql(JSON.stringify(counts))}) ON CONFLICT(k) DO UPDATE SET v = excluded.v;\n`,
);
// questions taken out with scripts/remove-questions.mjs stay in the bank (so cidx doesn't shift)
const removed = rows.filter((r) => r.removed).map((r) => Number(r.id));
writeFileSync(
  `${outDir}/removed.sql`,
  removed.length ? `UPDATE questions SET status = 'removed' WHERE id IN (${removed.join(", ")});\n` : "-- nothing removed\n",
);
console.log(`${rows.length} questions in ${files} files under ${outDir}/`, counts);
