import { beforeEach, describe, expect, it } from "vitest";
import { type Env, adminReviewFlags, adminReviewSet, adminSetQuestionStatus, answer, countPlaying, reportQuestion, sponsorClick, getQuestion, getResult, headToHead, resetCaches, runCron, setPlayerState, startGame } from "../src/engine";
import { RULES } from "../src/logic";
import { unseal } from "../src/seal";
import { D1Shim, KVShim, memGuard, seeded } from "./d1-shim";

const T0 = 1_800_000_000_000;
const CATS = ["gk", "sports", "science", "maths", "india", "geography"];

let fakeNow = T0;
type TEnv = Env & { DB: D1Shim; g: ReturnType<typeof memGuard> };

function makeEnv(perCat = 20): TEnv {
  resetCaches();
  const db = new D1Shim();
  let id = 1;
  const counts: Record<string, number> = {};
  for (const c of CATS) {
    for (let i = 0; i < perCat; i++) {
      db.db.prepare("INSERT INTO questions (id, cat, cidx, q, o, a) VALUES (?, ?, ?, ?, ?, ?)").run(
        id++, c, i, `${c} question ${i}?`, JSON.stringify(["A", "B", "C", "D"]), 0,
      );
    }
    counts[c] = perCat;
  }
  db.db.prepare("INSERT INTO meta (k, v) VALUES ('cat_counts', ?)").run(JSON.stringify(counts));
  const g = memGuard();
  g.setClock(() => fakeNow);
  return { DB: db as unknown as D1Database, KV: new KVShim() as unknown as KVNamespace, SECRET: "test", guard: g, g } as unknown as TEnv;
}

/** rand whose first value decides opener (<0.1) or challenger, then a seeded stream. */
const opener = (seed = 1) => { const r = seeded(seed); let first = true; return () => (first ? ((first = false), 0.01) : r()); };
const challenger = (seed = 1) => { const r = seeded(seed); let first = true; return () => (first ? ((first = false), 0.9) : r()); };

async function join(env: Env, state: string, n: number) {
  const device = `dev-${state}-${n}`;
  await setPlayerState(env, device, state, T0);
  return { device, ip: `ip-${state}-${n}` };
}

async function start(env: TEnv, p: { device: string; ip: string }, at: number, rand: () => number) {
  fakeNow = at;
  return startGame(env, p, at, rand);
}

interface G { s: string; e: string; k: number; at: number; p: number[][]; y: number[] }
const peek = async (env: Env, token: string) => (await unseal<G>(env.SECRET, token))!;

function setRow(env: TEnv, id: string) {
  return env.DB.db.prepare("SELECT * FROM sets WHERE id = ?").get(id) as Record<string, any>;
}

/** Plays all 5 questions. right[i] says whether to answer question i correctly. */
async function playAll(env: TEnv, r: { token: string }, right: boolean[], msEach = 2000) {
  let token = r.token;
  let last;
  for (let step = 0; step < 5; step++) {
    const g = await peek(env, token);
    fakeNow = g.at;
    const q = await getQuestion(env, token, g.at);
    expect(q.step).toBe(step);
    const correctDisplay = g.p[step].indexOf(g.y[step]);
    const choice = right[step] ? correctDisplay : (correctDisplay + 1) % 4;
    fakeNow = g.at + msEach;
    last = await answer(env, token, step, choice, g.at + msEach);
    token = last.token;
  }
  return { ...last!, finalToken: token };
}

let env: TEnv;
beforeEach(() => {
  env = makeEnv();
  fakeNow = T0;
});

describe("opener and challenger", () => {
  it("first game opens a fresh set with 5 questions from 5 categories", async () => {
    const r = await start(env, await join(env, "KA", 1), T0, challenger());
    expect(r.role).toBe("opener");
    const g = await peek(env, r.token);
    const qids = JSON.parse(setRow(env, g.s).qids) as number[];
    expect(qids).toHaveLength(5);
    const cats = env.DB.db.prepare(`SELECT DISTINCT cat FROM questions WHERE id IN (${qids.join(",")})`).all();
    expect(cats).toHaveLength(5);
  });

  it("a challenger from another state plays the opener's recorded answers on the same clock", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, false, false], 6000);
    const c = await start(env, await join(env, "TN", 1), T0 + 60_000, challenger());
    expect(c.role).toBe("challenger");
    expect(c.opponent).toBe("KA");
    const g = await peek(env, c.token);
    const q = await getQuestion(env, c.token, g.at);
    expect(q.oppMs).toBe(6000); // "Karnataka has answered" shows at 6 s
    const right = g.p[0].indexOf(g.y[0]);
    const a = await answer(env, c.token, 0, right, g.at + 2000);
    expect(a.oppMs).toBe(6000);
    expect(a.oppCorrect).toBe(true);
    expect(a.nextIn).toBe(4000 + RULES.revealMs); // reveal waits for the opponent's answer
  });

  it("challenger gets an instant result; opener sees waiting, then the state playing, then the result", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    const of = await playAll(env, o, [true, true, false, false, false]);
    let r = await getResult(env, of.finalToken, T0 + 30_000);
    expect(r.status).toBe("waiting");
    expect(r.oppState).toBeNull();

    const c = await start(env, await join(env, "BR", 1), T0 + 40_000, challenger());
    r = await getResult(env, of.finalToken, T0 + 41_000);
    expect(r.status).toBe("opponent_playing");
    expect(r.oppState).toBe("BR");

    const fin = await playAll(env, c, [true, true, true, true, false]);
    expect(fin.final).toMatchObject({ outcome: "win", you: 4, opp: 2 });
    r = await getResult(env, of.finalToken, T0 + 120_000);
    expect(r).toMatchObject({ status: "resolved", oppState: "BR", outcome: "loss", you: 2, opp: 4, challengers: 1, beatYou: 1 });
    // the challenger's own result comes from its token
    expect(await getResult(env, fin.finalToken, T0 + 120_000)).toMatchObject({ status: "resolved", outcome: "win", oppState: "KA" });
  });

  it("several challengers: the first is the duel, plus how many beat you", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    const of = await playAll(env, o, [true, true, true, false, false]);
    const states = ["TN", "BR", "UP"];
    const scores = [[true, true, true, true, true], [false, false, false, false, false], [true, true, true, true, false]];
    for (let i = 0; i < 3; i++) {
      const c = await start(env, await join(env, states[i], 1), T0 + 60_000 + i * 1000, challenger(i + 5));
      await playAll(env, c, scores[i]);
    }
    const r = await getResult(env, of.finalToken, T0 + 600_000);
    expect(r.status).toBe("resolved");
    expect(r.challengers).toBeGreaterThanOrEqual(1);
    expect(r.beatYou).toBeLessThanOrEqual(r.challengers);
  });

  it("never pairs the same state: a second Karnataka player opens a new set instead", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    const r = await start(env, await join(env, "KA", 2), T0 + 60_000, challenger());
    expect(r.role).toBe("opener");
    expect((await peek(env, r.token)).s).not.toBe((await peek(env, o.token)).s);
  });

  it("a second browser from the same state never lands on a set its state already played", async () => {
    // KA opens, TN challenges; a KA player on a new device must not join that set to face TN
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    const c = await start(env, await join(env, "TN", 1), T0 + 60_000, challenger());
    await playAll(env, c, [true, false, true, false, true]);
    const k2 = await start(env, await join(env, "KA", 2), T0 + 120_000, challenger());
    expect(k2.role).toBe("opener");
    expect((await peek(env, k2.token)).s).not.toBe((await peek(env, o.token)).s);
  });

  it("a device never gets the same set twice", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    const tn = await join(env, "TN", 1);
    const c1 = await start(env, tn, T0 + 60_000, challenger());
    await playAll(env, c1, [true, false, true, false, true]);
    const c2 = await start(env, tn, T0 + 120_000, challenger());
    expect((await peek(env, c2.token)).s).not.toBe((await peek(env, c1.token)).s);
  });

  it("a set takes at most 10 players from 10 different states, then retires", async () => {
    const o = await start(env, await join(env, "KA", 0), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    const setId = (await peek(env, o.token)).s;
    const others = ["TN", "BR", "UP", "MH", "GJ", "RJ", "KL", "WB", "PB", "AS"];
    const sets: string[] = [];
    for (let i = 0; i < others.length; i++) {
      const c = await start(env, await join(env, others[i], 1), T0 + 60_000 + i * 100, challenger(i + 11));
      sets.push((await peek(env, c.token)).s);
      await playAll(env, c, [true, false, true, false, true]);
    }
    expect(sets.filter((s) => s === setId)).toHaveLength(9);
    const set = setRow(env, setId);
    expect(set.status).toBe("full");
    expect(set.n_done).toBe(10);
    expect(new Set((JSON.parse(set.entries) as { s: string }[]).map((e) => e.s)).size).toBe(10);
  });
});

describe("fair play", () => {
  it("a replayed answer is refused, so nobody can answer twice after the reveal", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    const g = await peek(env, o.token);
    fakeNow = g.at + 1000;
    await answer(env, o.token, 0, 0, g.at + 1000);
    await expect(answer(env, o.token, 0, 1, g.at + 1500)).rejects.toThrow("wrong_step");
  });

  it("a token can't be edited or forged", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    const bad = o.token.slice(0, -4) + (o.token.endsWith("AAAA") ? "BBBB" : "AAAA");
    await expect(getQuestion(env, bad, T0 + 5000)).rejects.toThrow("not_found");
    await expect(getQuestion(env, "nope", T0 + 5000)).rejects.toThrow("not_found");
  });

  it("the question isn't served before it opens", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await expect(getQuestion(env, o.token, T0)).rejects.toThrow("not_yet");
  });

  it("an answer after the time limit counts as no answer", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    const g = await peek(env, o.token);
    const a = await answer(env, o.token, 0, g.p[0].indexOf(g.y[0]), g.at + 20_000);
    expect(a.correct).toBe(false);
    expect(a.yourPick).toBe(-1);
  });

  it("limits game starts to one per device every 8 seconds", async () => {
    const ka = await join(env, "KA", 1);
    await start(env, ka, T0, opener());
    await expect(start(env, ka, T0 + 3000, opener())).rejects.toThrow("too_fast");
    await expect(start(env, ka, T0 + 9000, opener())).resolves.toBeTruthy();
  });

  it("a state can change freely before the first game, then stays for 30 days", async () => {
    await setPlayerState(env, "d", "KA", T0);
    // detected state was wrong: change it before playing
    expect((await setPlayerState(env, "d", "TN", T0 + 1000)).state).toBe("TN");
    await start(env, { device: "d", ip: "ip-d" }, T0 + 2000, opener());
    expect((await setPlayerState(env, "d", "KA", T0 + 86_400_000)).state).toBe("TN");
    expect((await setPlayerState(env, "d", "KA", T0 + 31 * 86_400_000)).state).toBe("KA");
  });

  it("an abandoned slot stops counting after 3 minutes, so the set takes another player", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    const setId = (await peek(env, o.token)).s;
    // 8 challengers finish, 1 walks away mid-game
    const st = ["TN", "BR", "UP", "MH", "GJ", "RJ", "KL", "WB"];
    for (let i = 0; i < st.length; i++) {
      const c = await start(env, await join(env, st[i], 1), T0 + 60_000 + i, challenger(i + 30));
      await playAll(env, c, [true, true, false, false, true]);
    }
    await start(env, await join(env, "PB", 1), T0 + 70_000, challenger(50)); // never answers
    const late1 = await start(env, await join(env, "AS", 1), T0 + 80_000, challenger(51));
    expect((await peek(env, late1.token)).s).not.toBe(setId); // 10 slots taken (one still playing)
    const late2 = await start(env, await join(env, "OD", 1), T0 + 70_000 + RULES.abandonMs + 1, challenger(52));
    expect((await peek(env, late2.token)).s).toBe(setId); // the walked-away slot is free again
  });
});

describe("database writes", () => {
  it("a game writes the database only at its start and its end", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    const c = await start(env, await join(env, "TN", 1), T0 + 60_000, challenger());
    const before = env.DB.db.prepare("SELECT total_changes() AS n").get() as { n: number };
    let token = c.token;
    for (let step = 0; step < 4; step++) {
      const g = await peek(env, token);
      fakeNow = g.at + 1000;
      await getQuestion(env, token, g.at);
      token = (await answer(env, token, step, 0, g.at + 1000)).token;
    }
    const mid = env.DB.db.prepare("SELECT total_changes() AS n").get() as { n: number };
    expect(mid.n - before.n).toBe(0); // answers 1 to 4: no writes
    const g = await peek(env, token);
    await answer(env, token, 4, 0, g.at + 1000);
    const after = env.DB.db.prepare("SELECT total_changes() AS n").get() as { n: number };
    expect(after.n - mid.n).toBe(1); // the finished game, saved on its set
  });
});

describe("stats job: totals once a minute, retire rule, leaderboard, cleanup", () => {
  it("adds finished games to state totals and duel wins, once", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, false, false]);
    const c = await start(env, await join(env, "TN", 1), T0 + 60_000, challenger());
    await playAll(env, c, [true, true, true, true, false]);
    const board = await runCron(env, T0 + 200_000);
    const st = env.DB.db.prepare("SELECT * FROM state_stats ORDER BY state").all() as any[];
    expect(st).toEqual([
      { state: "KA", games: 1, answers: 5, correct: 3, duels: 1, duel_wins: 0, duel_draws: 0 },
      { state: "TN", games: 1, answers: 5, correct: 4, duels: 1, duel_wins: 1, duel_draws: 0 },
    ]);
    expect(board.ranked).toHaveLength(0);
    expect(board.unranked.find((r: any) => r.state === "TN")?.games).toBe(1);
    await runCron(env, T0 + 260_000);
    expect((env.DB.db.prepare("SELECT games FROM state_stats WHERE state = 'KA'").get() as any).games).toBe(1);
  });

  it("keeps an all-time head-to-head per pair of states, this duel included before the job runs", async () => {
    // duel 1: TN beats KA
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    const od = await playAll(env, o, [true, true, true, false, false]);
    const c = await start(env, await join(env, "TN", 1), T0 + 60_000, challenger());
    const cd = await playAll(env, c, [true, true, true, true, false]);
    // before the stats job: both sides already see the duel they just played
    expect(await headToHead(env, cd.finalToken, T0 + 70_000)).toEqual({ me: "TN", opp: "KA", wins: 1, losses: 0, draws: 0, total: 1 });
    expect(await headToHead(env, od.finalToken, T0 + 70_000)).toEqual({ me: "KA", opp: "TN", wins: 0, losses: 1, draws: 0, total: 1 });
    await runCron(env, T0 + 200_000);
    await runCron(env, T0 + 260_000); // a second run doesn't count it again
    expect(env.DB.db.prepare("SELECT * FROM state_h2h").all()).toEqual([{ a: "KA", b: "TN", a_wins: 0, b_wins: 1, draws: 0 }]);
    // after the job: the same numbers, not doubled
    expect(await headToHead(env, cd.finalToken, T0 + 270_000)).toEqual({ me: "TN", opp: "KA", wins: 1, losses: 0, draws: 0, total: 1 });
    // a game still in play has no head-to-head yet
    const o2 = await start(env, await join(env, "KA", 2), T0 + 300_000, opener());
    expect(await headToHead(env, o2.token, T0 + 300_000)).toBeNull();
  });

  it("the stats still save when the head-to-head table is missing", async () => {
    env.DB.db.exec("DROP TABLE state_h2h");
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, false, false]);
    const c = await start(env, await join(env, "TN", 1), T0 + 60_000, challenger());
    const cd = await playAll(env, c, [true, true, true, true, false]);
    await runCron(env, T0 + 200_000);
    expect((env.DB.db.prepare("SELECT duels FROM state_stats WHERE state = 'TN'").get() as any).duels).toBe(1);
    expect(await headToHead(env, cd.finalToken, T0 + 210_000)).toBeNull();
  });

  it("counts games per sponsor per day, once", async () => {
    const o = await startGame(env, { ...(await join(env, "KA", 1)), sponsor: "Acme" }, (fakeNow = T0), opener());
    await playAll(env, o, [true, true, true, false, false]);
    const c = await startGame(env, { ...(await join(env, "TN", 1)), sponsor: "Bolt" }, (fakeNow = T0 + 60_000), challenger());
    await playAll(env, c, [true, true, true, true, false]);
    await runCron(env, T0 + 200_000);
    await runCron(env, T0 + 260_000);
    const rows = env.DB.db.prepare("SELECT sponsor, games FROM sponsor_stats ORDER BY sponsor").all() as any[];
    expect(rows).toEqual([{ sponsor: "Acme", games: 1 }, { sponsor: "Bolt", games: 1 }]);
  });

  it("the result shows both sides' time on correct answers, which breaks a tie", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, false, false], 3000);
    const c = await start(env, await join(env, "TN", 1), T0 + 60_000, challenger());
    const done = await playAll(env, c, [true, true, true, false, false], 2000);
    const r = await getResult(env, done.finalToken, T0 + 200_000);
    expect(r.outcome).toBe("win");
    expect(r.youMs).toBe(6000);
    expect(r.oppMs).toBe(9000);
  });

  it("counts a Visit tap once per finished game, and not before it finishes", async () => {
    const o = await startGame(env, { ...(await join(env, "KA", 1)), sponsor: "Acme" }, (fakeNow = T0), opener());
    expect((await sponsorClick(env, o.token, T0 + 1000)).counted).toBe(false);
    const done = await playAll(env, o, [true, true, true, false, false]);
    expect((await sponsorClick(env, done.finalToken, T0 + 90_000)).counted).toBe(true);
    expect((await sponsorClick(env, done.finalToken, T0 + 91_000)).counted).toBe(false);
    const row = env.DB.db.prepare("SELECT clicks FROM sponsor_stats WHERE sponsor = 'Acme'").get() as any;
    expect(row.clicks).toBe(1);
  });

  it("the review set mixes categories, skips removed questions, and flags can be listed", async () => {
    const set = await adminReviewSet(env, 12);
    expect(set).toHaveLength(12);
    expect(new Set(set.map((q) => q.cat)).size).toBeGreaterThanOrEqual(5);
    expect(set[0].o).toHaveLength(4);
    await adminSetQuestionStatus(env, set[0].id, "removed");
    const again = await adminReviewSet(env, 600);
    expect(again.some((q) => q.id === set[0].id)).toBe(false);
    await reportQuestion(env, set[1].id, "review:ambiguous");
    const flags = (await adminReviewFlags(env)) as any[];
    expect(flags[0]).toMatchObject({ id: set[1].id, reason: "ambiguous" });
  });

  it("playing now counts games started in the last 90 seconds and not finished", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    expect(await countPlaying(env, T0 + 30_000)).toBe(1);
    await playAll(env, o, [true, true, true, true, true]);
    expect(await countPlaying(env, T0 + 60_000)).toBe(0);
    await start(env, await join(env, "TN", 1), T0 + 70_000, challenger());
    expect(await countPlaying(env, T0 + 100_000)).toBe(1);
    expect(await countPlaying(env, T0 + 200_000)).toBe(0);
    env.SHOW_PLAYING_NOW = "1";
    expect((await runCron(env, T0 + 120_000)).playingNow).toBe(1);
  });

  it("a game that finishes after a run is counted in the next run", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    await runCron(env, T0 + 60_000);
    const c = await start(env, await join(env, "TN", 1), T0 + 70_000, challenger());
    await playAll(env, c, [true, true, true, true, false]);
    await runCron(env, T0 + 200_000);
    const st = env.DB.db.prepare("SELECT state, games FROM state_stats ORDER BY state").all() as any[];
    expect(st).toEqual([{ state: "KA", games: 1 }, { state: "TN", games: 1 }]);
  });

  it("question stats are written once per set, when its 10th game finishes", async () => {
    const o = await start(env, await join(env, "KA", 0), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    const qids = JSON.parse(setRow(env, (await peek(env, o.token)).s).qids) as number[];
    const others = ["TN", "BR", "UP", "MH", "GJ", "RJ", "KL", "WB", "PB"];
    for (let i = 0; i < others.length; i++) {
      const c = await start(env, await join(env, others[i], 1), T0 + 60_000 + i * 100, challenger(i + 11));
      await playAll(env, c, [true, false, true, false, true]);
    }
    await runCron(env, T0 + 600_000);
    const q = env.DB.db.prepare(`SELECT shown, correct FROM questions WHERE id = ${qids[0]}`).get() as any;
    expect(q).toEqual({ shown: 10, correct: 10 });
  });

  it("retires a question once 50+ answers put it above 95% or below 40%", async () => {
    // one set whose 10 finished games all touch questions 1-5
    const entries = Array.from({ length: 10 }, (_, i) => ({ e: `e${i}`, s: "KA", d: `d${i}`, i: "x", r: "o", t0: T0, st: "d", a: [0, 1, 0, 0, 0], t: [1, 1, 1, 1, 1], c: 4, f: T0 + 1000 }));
    env.DB.db.prepare("INSERT INTO sets (id, qids, perms, status, ready, n_done, entries, created_at, updated_at) VALUES ('s', '[1,2,3,4,5]', '[]', 'full', 1, 10, ?, ?, ?)").run(JSON.stringify(entries), T0, T0 + 1000);
    env.DB.db.prepare("UPDATE questions SET shown = 50, correct = 49 WHERE id = 1").run(); // +10 right → 59/60
    env.DB.db.prepare("UPDATE questions SET shown = 50, correct = 15 WHERE id = 2").run(); // +10 wrong → 15/60
    env.DB.db.prepare("UPDATE questions SET shown = 50, correct = 30 WHERE id = 3").run(); // +10 right → 40/60
    await runCron(env, T0 + 60_000);
    const st = env.DB.db.prepare("SELECT status FROM questions WHERE id <= 3 ORDER BY id").all() as any[];
    expect(st.map((x) => x.status)).toEqual(["retired_high", "retired_low", "live"]);
  });

  it("retired questions are not used in new sets", async () => {
    env.DB.db.prepare("UPDATE questions SET status = 'retired_low' WHERE cat = 'gk' AND cidx < 19").run();
    for (let i = 0; i < 15; i++) {
      const r = await start(env, await join(env, "KA", 100 + i), T0 + i * 10_000, opener(i));
      const ids = JSON.parse(setRow(env, (await peek(env, r.token)).s).qids) as number[];
      const statuses = env.DB.db.prepare(`SELECT status FROM questions WHERE id IN (${ids.join(",")})`).all() as any[];
      expect(statuses.every((s) => s.status === "live")).toBe(true);
    }
  });

  it("deletes old sets, adding question stats for sets that never filled", async () => {
    const o = await start(env, await join(env, "KA", 1), T0, opener());
    await playAll(env, o, [true, true, true, true, true]);
    const setId = (await peek(env, o.token)).s;
    const qids = JSON.parse(setRow(env, setId).qids) as number[];
    await runCron(env, T0 + 3 * 86_400_000 + 60_000);
    expect(setRow(env, setId)).toBeUndefined();
    expect((env.DB.db.prepare(`SELECT shown FROM questions WHERE id = ${qids[0]}`).get() as any).shown).toBe(1);
  });
});
