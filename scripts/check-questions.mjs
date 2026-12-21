// Automated checks on the question bank.
// Usage: node scripts/check-questions.mjs <in.jsonl> [out-passed.jsonl] [out-rejected.jsonl]
//
// Rejects: bad format, wrong category, question over 90 characters, an option over 24,
// options that aren't 4 distinct non-empty strings, "all/none of the above", time-sensitive
// wording ("current", "latest", "as of"...), exact duplicates and near-duplicates.
// Prints the balance across the six categories.
import { readFileSync, writeFileSync } from "node:fs";

const [, , inFile, passFile, rejFile] = process.argv;
if (!inFile) {
  console.error("usage: node scripts/check-questions.mjs <in.jsonl> [passed.jsonl] [rejected.jsonl]");
  process.exit(1);
}

export const LIMITS = { q: 90, option: 24 };
const CATS = ["gk", "sports", "science", "maths", "india", "geography"];
const TIME_WORDS = /\b(current(ly)?|latest|recent(ly)?|as of|this year|last year|nowadays|at present|presently|so far|to date|incumbent|reigning|newest|most recent)\b/i;
// The correct answer must never be an Indian state or union territory (fairness rule).
const STATE_NAMES = new Set(["andhra pradesh","arunachal pradesh","assam","bihar","chhattisgarh","goa","gujarat","haryana","himachal pradesh","jharkhand","karnataka","kerala","madhya pradesh","maharashtra","manipur","meghalaya","mizoram","nagaland","odisha","orissa","punjab","rajasthan","sikkim","tamil nadu","telangana","tripura","uttar pradesh","uttarakhand","west bengal","andaman and nicobar islands","andaman & nicobar","chandigarh","delhi","jammu and kashmir","jammu & kashmir","ladakh","lakshadweep","puducherry","pondicherry","dadra and nagar haveli","daman and diu"]);
const BANNED_OPTS = /^(all|none|both) of (the )?(above|these)$/i;

const norm = (t) =>
  t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\b(the|a|an|of|in|is|which|what|who|was|are|for|to|by|on)\b/g, " ").replace(/\s+/g, " ").trim();
const tokens = (t) => new Set(norm(t).split(" ").filter(Boolean));
const jaccard = (a, b) => {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter || 1);
};

const lines = readFileSync(inFile, "utf8").split("\n").filter((l) => l.trim());
const passed = [];
const rejected = [];
const byAnswer = new Map(); // normalized correct answer -> [{tok, q}]
const exact = new Set();

for (const [n, line] of lines.entries()) {
  let r;
  const reject = (why) => rejected.push({ line: n + 1, why, row: r ?? line });
  try {
    r = JSON.parse(line);
  } catch {
    reject("bad json");
    continue;
  }
  if (!CATS.includes(r.cat)) { reject("category"); continue; }
  if (typeof r.q !== "string" || !r.q.trim()) { reject("empty question"); continue; }
  r.q = r.q.trim().replace(/\s+/g, " ");
  if (r.q.length > LIMITS.q) { reject(`question over ${LIMITS.q} chars`); continue; }
  if (!Array.isArray(r.o) || r.o.length !== 4) { reject("needs 4 options"); continue; }
  r.o = r.o.map((o) => String(o).trim().replace(/\s+/g, " "));
  if (r.o.some((o) => !o)) { reject("empty option"); continue; }
  if (r.o.some((o) => o.length > LIMITS.option)) { reject(`option over ${LIMITS.option} chars`); continue; }
  if (new Set(r.o.map((o) => o.toLowerCase())).size !== 4) { reject("duplicate options"); continue; }
  if (r.o.some((o) => BANNED_OPTS.test(o))) { reject("all/none of the above"); continue; }
  if (!Number.isInteger(r.a) || r.a < 0 || r.a > 3) { reject("answer index"); continue; }
  if (STATE_NAMES.has(r.o[r.a].toLowerCase())) { reject("answer is an Indian state or UT"); continue; }
  if (r.cat !== "maths" && TIME_WORDS.test(r.q)) { reject("time-sensitive wording"); continue; }
  const ans = norm(r.o[r.a]);
  const key = `${norm(r.q)}|${ans}`;
  if (exact.has(key)) { reject("duplicate"); continue; }
  const tok = tokens(r.q);
  const group = byAnswer.get(ans) ?? [];
  // near-duplicate: same correct answer and mostly the same words
  if (r.cat !== "maths" && group.some((g) => jaccard(g, tok) >= 0.7)) { reject("near-duplicate"); continue; }
  exact.add(key);
  group.push(tok);
  byAnswer.set(ans, group);
  if (![1, 2, 3].includes(r.d)) r.d = 2;
  passed.push({ cat: r.cat, q: r.q, o: r.o, a: r.a, d: r.d });
}

const counts = Object.fromEntries(CATS.map((c) => [c, passed.filter((p) => p.cat === c).length]));
const reasons = {};
for (const r of rejected) reasons[r.why] = (reasons[r.why] ?? 0) + 1;
const answerPos = [0, 1, 2, 3].map((i) => passed.filter((p) => p.a === i).length);

console.log(JSON.stringify({ input: lines.length, passed: passed.length, rejected: rejected.length, reasons, perCategory: counts, answerPosition: answerPos }, null, 2));
if (passFile) writeFileSync(passFile, passed.map((p) => JSON.stringify(p)).join("\n") + "\n");
if (rejFile) writeFileSync(rejFile, rejected.map((p) => JSON.stringify(p)).join("\n") + "\n");
