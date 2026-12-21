// End-to-end smoke test against a running Worker (local `npx wrangler dev` or your live site).
// Usage: node scripts/smoke.mjs [base-url]
// Plays an opener game for Karnataka, then a challenger game for Tamil Nadu on the same
// questions, checks both see the duel, and prints the leaderboard.
const BASE = process.argv[2] ?? "http://localhost:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function call(p, path, body) {
  const r = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", "x-device": p.device, "x-session": p.session ?? "" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(`${path} ${r.status} ${JSON.stringify(data)}`), { data, status: r.status });
  return data;
}

async function player(state) {
  const p = { device: hex(16), state };
  const h = await call(p, "/api/hello", { state, turnstile: "XXXX.DUMMY.TOKEN.XXXX", device: p.device });
  p.session = h.session;
  return p;
}

async function play(p, label) {
  let g;
  for (let i = 0; i < 20; i++) {
    g = await call(p, "/api/start", {});
    if (g.role === "challenger" || label === "opener") break;
    // we wanted a challenger but got a fresh set (1 in 10 games opens one); try again shortly
    await sleep(8200);
  }
  console.log(`${label}: ${p.state} is ${g.role}${g.opponent ? " vs " + g.opponent : ""}`);
  await sleep(g.opensIn);
  let res;
  let token = g.token;
  for (let step = 0; step < 5; step++) {
    const q = await call(p, `/api/question?t=${encodeURIComponent(token)}`);
    console.log(`  Q${step + 1} [${q.cat}] ${q.q}  (${q.options.join(" / ")})${q.oppMs != null ? `  opp answered at ${q.oppMs} ms` : ""}`);
    await sleep(900);
    res = await call(p, "/api/answer", { t: token, step, choice: Math.floor(Math.random() * 4) });
    token = res.token; // each answer returns the next sealed token
    console.log(`     picked ${q.options[res.yourPick] ?? "-"}, right answer ${q.options[res.correctPick]}${res.correct ? " ✓" : " ✗"}${res.oppPick != null ? `, opponent ${q.options[res.oppPick] ?? "-"}` : ""}`);
    if (res.nextIn) await sleep(res.nextIn);
  }
  console.log(`  final:`, JSON.stringify(res.final));
  return { ...g, token };
}

const ka = await player("KA");
const opener = await play(ka, "opener");
console.log("opener result now:", JSON.stringify(await call(ka, `/api/result?t=${encodeURIComponent(opener.token)}`)));
const tn = await player("TN");
await play(tn, "challenger");
console.log("opener result after a challenger:", JSON.stringify(await call(ka, `/api/result?t=${encodeURIComponent(opener.token)}`)));
console.log("leaderboard:", JSON.stringify(await call(ka, "/api/leaderboard")).slice(0, 300));
