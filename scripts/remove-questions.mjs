// Takes questions out of play.
// Usage:
//   node scripts/remove-questions.mjs flagged.json        (the file the review page downloads)
//   node scripts/remove-questions.mjs 123,456,789         (ids)
// It marks them "removed" in questions/bank.jsonl (they stay in the file so other questions keep
// their place), rebuilds seed/removed.sql, and prints the command that applies it to the live site.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const arg = process.argv[2];
if (!arg) {
  console.error("Give flagged.json or a comma-separated list of ids.");
  process.exit(1);
}
let ids;
if (existsSync(arg)) {
  const data = JSON.parse(readFileSync(arg, "utf8"));
  ids = (Array.isArray(data) ? data : []).map((x) => (typeof x === "object" ? Number(x.id) : Number(x)));
} else {
  ids = arg.split(",").map((x) => Number(x.trim()));
}
ids = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
if (!ids.length) {
  console.error("No question ids found.");
  process.exit(1);
}

const bankFile = "questions/bank.jsonl";
const rows = readFileSync(bankFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const want = new Set(ids);
let marked = 0;
for (const r of rows) {
  if (want.has(r.id) && !r.removed) {
    r.removed = new Date().toISOString().slice(0, 10);
    marked++;
  }
}
writeFileSync(bankFile, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

const removed = rows.filter((r) => r.removed).map((r) => r.id);
writeFileSync(
  "seed/removed.sql",
  removed.length ? `UPDATE questions SET status = 'removed', retired_at = ${Date.now()} WHERE id IN (${removed.join(", ")});\n` : "-- nothing removed\n",
);
const missing = ids.filter((id) => !rows.some((r) => r.id === id));
console.log(`Marked ${marked} question(s) removed (${removed.length} removed in all).`);
if (missing.length) console.log(`Not in the bank: ${missing.join(", ")}`);
console.log("Apply to the live site:");
console.log("  npx wrangler d1 execute smartest-state --remote --file seed/removed.sql");
