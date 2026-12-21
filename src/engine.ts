// Game engine on D1, built to write as little as possible.
//
// Every game is a 1-vs-1 against a real player from another state:
//  - Challenger (about 9 in 10): plays an open set against a finished game from another state;
//    the opponent's recorded answer times play on the same clock.
//  - Opener (about 1 in 10): plays a fresh set, then waits for a real challenger.
//
// Writes per game: one to take a slot on a set (or create the set), one to save the finished game
// on the set. Between those, the game's progress lives in a sealed token (see seal.ts). Per-state
// and per-question totals are added up by the stats job and written once a minute.

import {
  RULES,
  type Category,
  type EntryLite,
  type Outcome,
  type StateStat,
  buildBoard,
  chooseOpponent,
  duelOutcome,
  judgeAnswer,
  nextOpenAt,
  pickCategories,
  randomPerm,
  rankCandidates,
  retireVerdict,
  shouldOpen,
  tally,
  toDisplay,
  toOriginal,
} from "./logic";
import { seal, unseal } from "./seal";
import { STATES } from "./states";

/** Short-lived marks (answer already given, recent game start). Cloudflare's Cache API in production. */
export interface Guard {
  seen(key: string): Promise<boolean>;
  mark(key: string, ttlSec: number): Promise<void>;
}

export interface Env {
  DB: D1Database;
  KV: KVNamespace;
  ASSETS?: Fetcher;
  SECRET: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  ADMIN_TOKEN?: string;
  SITE_NAME?: string;
  SITE_URL?: string; // e.g. https://smarteststate.in, used in share links
  TIP_URL?: string; // Topmate, Buy Me a Coffee or any https page; empty hides the tip link
  TIP_LABEL?: string;
  DEV_REGION?: string; // local testing of location detection only
  SHOW_PLAYING_NOW?: string; // "1" shows "N playing now" above the ranking
  guard?: Guard; // tests inject one; the Worker uses the Cache API
}

export class GameError extends Error {
  constructor(
    public code: string,
    public status = 400,
    message?: string,
  ) {
    super(message ?? code);
  }
}

type Rand = () => number;

/** One game on a set, stored inside the set's entries JSON. */
export interface Entry {
  e: string; // entry id
  s: string; // state code
  d: string; // short device hash
  i: string; // short IP hash
  r: "o" | "c"; // opener or challenger
  t0: number; // started at
  st: "p" | "d"; // playing or done
  o?: string; // challenger: opponent entry id
  os?: string; // challenger: opponent state
  a?: number[]; // answers (original option index, -1 none)
  t?: number[]; // ms per question
  c?: number; // correct count
  x?: Outcome; // challenger result
  f?: number; // finished at
  ff?: number; // answers faster than 0.4 s
  sp?: string; // sponsor shown with this game
}

/** What the sealed token carries between answers. */
interface Game {
  s: string; // set id
  e: string; // entry id
  r: "o" | "c";
  st: string; // state
  k: number; // current step (5 = finished)
  at: number; // when the current question opens / opened
  q: number[]; // question ids
  p: number[][]; // option orders
  y: number[]; // answer key (original indexes)
  a: number[];
  t: number[];
  f: number; // fast answers so far
  o: { s: string; e: string; a: number[]; t: number[] } | null;
  sp?: string; // sponsor shown with this game
}

interface SetRow {
  id: string;
  qids: string;
  perms: string;
  status: string;
  n_done: number;
  entries: string;
  version: number;
  updated_at: number;
}

export function randomId(bytes = 9): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function shortHash(secret: string, value: string): Promise<string> {
  const data = new TextEncoder().encode(`${secret}|${value}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest).slice(0, 5), (x) => x.toString(16).padStart(2, "0")).join("");
}

// ---------- guard (Cache API: free, per data centre, best effort) ----------

const cacheGuard: Guard = {
  async seen(key) {
    const c = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
    if (!c) return false;
    return !!(await c.match(`https://guard.internal/${key}`));
  },
  async mark(key, ttlSec) {
    const c = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
    if (!c) return;
    await c.put(`https://guard.internal/${key}`, new Response("1", { headers: { "cache-control": `max-age=${ttlSec}` } }));
  },
};
const guardOf = (env: Env) => env.guard ?? cacheGuard;

// ---------- helpers ----------

const live = (en: Entry, now: number) => en.st === "d" || now - en.t0 < RULES.abandonMs;

function lite(en: Entry, now: number): EntryLite {
  return {
    id: en.e,
    state: en.s,
    status: en.st === "d" ? "done" : now - en.t0 < RULES.abandonMs ? "playing" : "abandoned",
    role: en.r === "o" ? "opener" : "challenger",
    opp_id: en.o ?? null,
    finished_at: en.f ?? null,
  };
}

let catCache: { at: number; counts: Record<string, number> } | null = null;

export async function categoryCounts(env: Env, now: number): Promise<Record<string, number>> {
  if (catCache && now - catCache.at < 600_000) return catCache.counts;
  const row = await env.DB.prepare("SELECT v FROM meta WHERE k = 'cat_counts'").first<{ v: string }>();
  const counts = row ? (JSON.parse(row.v) as Record<string, number>) : {};
  catCache = { at: now, counts };
  return counts;
}

export function resetCaches() {
  catCache = null;
}

async function pickQuestions(env: Env, now: number, rand: Rand): Promise<number[]> {
  const counts = await categoryCounts(env, now);
  const cats = pickCategories(rand).filter((c) => (counts[c] ?? 0) > 0);
  const all = Object.keys(counts).filter((c) => counts[c] > 0) as Category[];
  while (cats.length < RULES.questionsPerSet && all.length > 0) cats.push(all[Math.floor(rand() * all.length)]);
  if (cats.length < RULES.questionsPerSet) throw new GameError("no_questions", 503);
  const ids: number[] = [];
  for (let attempt = 0; attempt < 4 && ids.length < RULES.questionsPerSet; attempt++) {
    const need = cats.slice(ids.length);
    const res = await env.DB.batch<{ id: number }>(
      need.map((c) =>
        env.DB.prepare(
          "SELECT id FROM questions WHERE cat = ? AND cidx >= ? AND status = 'live' ORDER BY cidx LIMIT 1",
        ).bind(c, Math.floor(rand() * counts[c])),
      ),
    );
    for (const r of res) {
      const id = r.results[0]?.id;
      if (id !== undefined && !ids.includes(id)) ids.push(id);
      else break;
    }
  }
  if (ids.length < RULES.questionsPerSet) throw new GameError("no_questions", 503);
  return ids;
}

async function answerKeys(env: Env, ids: number[]): Promise<number[]> {
  const res = await env.DB.prepare(`SELECT id, a FROM questions WHERE id IN (${ids.map(() => "?").join(",")})`)
    .bind(...ids)
    .all<{ id: number; a: number }>();
  const m = new Map(res.results.map((r) => [r.id, r.a]));
  return ids.map((id) => m.get(id) ?? -1);
}

// ---------- state lock ----------

/**
 * A player's state can be changed freely until their first game; from the first game it stays
 * for 30 days (locked_until 0 means "not played yet").
 */
export async function setPlayerState(env: Env, device: string, state: string, now: number) {
  const row = await env.DB.prepare("SELECT state, locked_until FROM players WHERE device = ?")
    .bind(device)
    .first<{ state: string; locked_until: number }>();
  if (row && row.state === state) return { state, lockedUntil: row.locked_until, changed: false };
  if (row && row.locked_until > now) return { state: row.state, lockedUntil: row.locked_until, changed: false };
  await env.DB.prepare(
    "INSERT INTO players (device, state, locked_until) VALUES (?, ?, 0) ON CONFLICT(device) DO UPDATE SET state = excluded.state, locked_until = 0",
  )
    .bind(device, state)
    .run();
  return { state, lockedUntil: 0, changed: true };
}

export async function playerInfo(env: Env, device: string) {
  return env.DB.prepare("SELECT state, locked_until FROM players WHERE device = ?")
    .bind(device)
    .first<{ state: string; locked_until: number }>();
}

// ---------- start ----------

export interface StartResult {
  entryId: string;
  token: string;
  role: "opener" | "challenger";
  opponent: string | null;
  opensIn: number;
}

export async function startGame(
  env: Env,
  p: { device: string; ip: string; sponsor?: string },
  now = Date.now(),
  rand: Rand = Math.random,
): Promise<StartResult> {
  const row = await playerInfo(env, p.device);
  if (!row) throw new GameError("pick_state");
  const state = row.state;
  const g = guardOf(env);
  if (await g.seen(`start/${p.device}`)) throw new GameError("too_fast", 429);
  await g.mark(`start/${p.device}`, Math.ceil(RULES.minStartGapMs / 1000));
  // the first game fixes the state for 30 days (one write per device)
  if (!row.locked_until) {
    await env.DB.prepare("UPDATE players SET locked_until = ? WHERE device = ?")
      .bind(now + RULES.stateLockDays * 86_400_000, p.device)
      .run();
  }

  if (!shouldOpen(rand)) {
    const r = await tryChallenge(env, { ...p, state }, now, rand);
    if (r) return r;
  }
  return openSet(env, { ...p, state }, now, rand);
}

async function tryChallenge(
  env: Env,
  p: { device: string; ip: string; state: string; sponsor?: string },
  now: number,
  rand: Rand,
): Promise<StartResult | null> {
  const res = await env.DB.prepare(
    "SELECT id, qids, perms, status, n_done, entries, version, updated_at FROM sets WHERE status = 'open' AND ready = 1 ORDER BY updated_at ASC LIMIT ?",
  )
    .bind(RULES.candidateSets)
    .all<SetRow>();
  const sets = new Map<string, { row: SetRow; entries: Entry[] }>();
  for (const r of res.results) sets.set(r.id, { row: r, entries: JSON.parse(r.entries) as Entry[] });

  const ranked = rankCandidates(
    [...sets.values()].map(({ row, entries }) => {
      const lv = entries.filter((en) => live(en, now));
      return {
        id: row.id,
        states: entries.map((en) => en.s), // any game on the set, abandoned too: its state saw the questions
        devices: entries.map((en) => en.d), // a device never gets a set it touched, even abandoned
        ips: lv.map((en) => en.i),
        nEntries: lv.length,
      };
    }),
    p,
    rand,
  );

  for (const cand of ranked.slice(0, 6)) {
    const { row, entries } = sets.get(cand.id)!;
    const opp = chooseOpponent(entries.map((en) => lite(en, now)), p.state, rand);
    if (!opp) continue;
    const oppEntry = entries.find((en) => en.e === opp.id)!;
    const entryId = randomId();
    const mine: Entry = { e: entryId, s: p.state, d: p.device, i: p.ip, r: "c", t0: now, st: "p", o: oppEntry.e, os: oppEntry.s, ...(p.sponsor ? { sp: p.sponsor } : {}) };
    // take the slot: guarded on the version read, so two players can't take the last one
    const upd = await env.DB.prepare("UPDATE sets SET entries = ?, version = version + 1 WHERE id = ? AND version = ? AND status = 'open'")
      .bind(JSON.stringify([...entries, mine]), row.id, row.version)
      .run();
    if (!upd.meta.changes) continue;
    const qids = JSON.parse(row.qids) as number[];
    const game: Game = {
      s: row.id, e: entryId, r: "c", st: p.state, k: 0, at: now + RULES.introMs, ...(p.sponsor ? { sp: p.sponsor } : {}),
      q: qids, p: JSON.parse(row.perms), y: await answerKeys(env, qids), a: [], t: [], f: 0,
      o: { s: oppEntry.s, e: oppEntry.e, a: oppEntry.a ?? [], t: oppEntry.t ?? [] },
    };
    return { entryId, token: await seal(env.SECRET, game), role: "challenger", opponent: oppEntry.s, opensIn: RULES.introMs };
  }
  return null;
}

async function openSet(env: Env, p: { device: string; ip: string; state: string; sponsor?: string }, now: number, rand: Rand): Promise<StartResult> {
  const qids = await pickQuestions(env, now, rand);
  const perms = qids.map(() => randomPerm(4, rand));
  const setId = randomId();
  const entryId = randomId();
  const mine: Entry = { e: entryId, s: p.state, d: p.device, i: p.ip, r: "o", t0: now, st: "p", ...(p.sponsor ? { sp: p.sponsor } : {}) };
  await env.DB.prepare(
    "INSERT INTO sets (id, qids, perms, status, ready, n_done, entries, version, created_at, updated_at) VALUES (?, ?, ?, 'open', 0, 0, ?, 0, ?, ?)",
  )
    .bind(setId, JSON.stringify(qids), JSON.stringify(perms), JSON.stringify([mine]), now, now)
    .run();
  const game: Game = {
    s: setId, e: entryId, r: "o", st: p.state, k: 0, at: now + RULES.introMs, ...(p.sponsor ? { sp: p.sponsor } : {}),
    q: qids, p: perms, y: await answerKeys(env, qids), a: [], t: [], f: 0, o: null,
  };
  return { entryId, token: await seal(env.SECRET, game), role: "opener", opponent: null, opensIn: RULES.introMs };
}

// ---------- play ----------

async function open(env: Env, token: string): Promise<Game> {
  const g = await unseal<Game>(env.SECRET, token);
  if (!g || !g.s || !Array.isArray(g.q)) throw new GameError("not_found", 404);
  return g;
}

export interface QuestionView {
  step: number;
  total: number;
  cat: string;
  q: string;
  options: string[];
  msLeft: number;
  oppMs: number | null;
}

export async function getQuestion(env: Env, token: string, now = Date.now()): Promise<QuestionView> {
  const g = await open(env, token);
  if (g.k >= RULES.questionsPerSet) throw new GameError("finished");
  if (now < g.at - 300) throw new GameError("not_yet", 425);
  const q = await env.DB.prepare("SELECT id, cat, q, o FROM questions WHERE id = ?")
    .bind(g.q[g.k])
    .first<{ id: number; cat: string; q: string; o: string }>();
  if (!q) throw new GameError("not_found", 404);
  const opts = JSON.parse(q.o) as string[];
  return {
    step: g.k,
    total: RULES.questionsPerSet,
    cat: q.cat,
    q: q.q,
    options: g.p[g.k].map((i) => opts[i]),
    msLeft: Math.max(0, RULES.questionMs - Math.max(0, now - g.at)),
    oppMs: g.o ? (g.o.t[g.k] ?? RULES.questionMs) : null,
  };
}

export interface AnswerView {
  token: string; // the next token; send it with the next call
  step: number;
  yourPick: number;
  correctPick: number;
  correct: boolean;
  ms: number;
  oppPick: number | null;
  oppMs: number | null;
  oppCorrect: boolean | null;
  you: number;
  opp: number | null;
  nextIn: number | null;
  final: FinalView | null;
}

export interface FinalView {
  role: "opener" | "challenger";
  you: number;
  opp: number | null;
  outcome: Outcome | null;
  oppState: string | null;
  questionIds: number[];
  youMs: number; // time on correct answers (the tiebreak)
  oppMs: number | null;
}

export async function answer(
  env: Env,
  token: string,
  step: number,
  displayChoice: number,
  now = Date.now(),
): Promise<AnswerView> {
  const g = await open(env, token);
  if (g.k !== step || g.k >= RULES.questionsPerSet) throw new GameError("wrong_step", 409);
  if (now < g.at - 300) throw new GameError("not_yet", 425);
  // one answer per question: a replayed token is refused
  const guard = guardOf(env);
  const mark = `ans/${g.e}/${step}`;
  if (await guard.seen(mark)) throw new GameError("wrong_step", 409);
  await guard.mark(mark, 600);

  const perm = g.p[step];
  const judged = judgeAnswer(displayChoice < 0 ? -1 : toOriginal(perm, displayChoice), g.at, now);
  const a = [...g.a, judged.choice];
  const t = [...g.t, judged.ms];
  const mine = tally({ answers: a, times: t }, g.y.slice(0, a.length));
  const oppMs = g.o ? (g.o.t[step] ?? RULES.questionMs) : null;
  const oppT = g.o ? tally({ answers: g.o.a, times: g.o.t }, g.y.slice(0, a.length)) : null;
  const last = step + 1 >= RULES.questionsPerSet;
  const opensAt = nextOpenAt(now, judged.ms, oppMs);
  const fast = g.f + (judged.fast ? 1 : 0);
  const outcome: Outcome | null = last && g.o ? duelOutcome({ answers: a, times: t }, { answers: g.o.a, times: g.o.t }, g.y) : null;

  const next: Game = { ...g, k: step + 1, at: last ? g.at : opensAt, a, t, f: fast };
  if (last) await saveFinished(env, g, { a, t, c: mine.correct, x: outcome ?? undefined, ff: fast }, now);

  const oppChoice = g.o ? (g.o.a[step] ?? -1) : null;
  return {
    token: await seal(env.SECRET, next),
    step,
    yourPick: toDisplay(perm, judged.choice),
    correctPick: toDisplay(perm, g.y[step]),
    correct: judged.choice === g.y[step],
    ms: judged.ms,
    oppPick: oppChoice === null ? null : toDisplay(perm, oppChoice),
    oppMs,
    oppCorrect: oppChoice === null ? null : oppChoice === g.y[step],
    you: mine.correct,
    opp: oppT ? oppT.correct : null,
    nextIn: last ? null : opensAt - now,
    final: last
      ? { role: g.r === "o" ? "opener" : "challenger", you: mine.correct, opp: oppT ? oppT.correct : null, outcome, oppState: g.o?.s ?? null, questionIds: g.q, youMs: mine.correctMs, oppMs: oppT ? oppT.correctMs : null }
      : null,
  };
}

/** The one write at the end of a game: the finished entry goes onto its set. */
async function saveFinished(
  env: Env,
  g: Game,
  done: { a: number[]; t: number[]; c: number; x?: Outcome; ff: number },
  now: number,
) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await env.DB.prepare("SELECT entries, version FROM sets WHERE id = ?").bind(g.s).first<{ entries: string; version: number }>();
    if (!row) return; // set already cleaned up; nothing to save
    const entries = JSON.parse(row.entries) as Entry[];
    const en = entries.find((x) => x.e === g.e);
    if (!en || en.st === "d") return;
    Object.assign(en, { st: "d", a: done.a, t: done.t, c: done.c, f: now, ff: done.ff }, done.x ? { x: done.x } : {});
    const nDone = entries.filter((x) => x.st === "d").length;
    const upd = await env.DB.prepare(
      "UPDATE sets SET entries = ?, n_done = ?, ready = 1, status = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?",
    )
      .bind(JSON.stringify(entries), nDone, nDone >= RULES.maxPlayersPerSet ? "full" : "open", now, g.s, row.version)
      .run();
    if (upd.meta.changes) return;
  }
  throw new GameError("busy", 503);
}

// ---------- opener waiting / pending results ----------

export interface ResultView {
  status: "playing" | "waiting" | "opponent_playing" | "resolved";
  you: number;
  oppState: string | null;
  opp: number | null;
  outcome: Outcome | null;
  challengers: number;
  beatYou: number;
  // time spent on correct answers, the tiebreak when both got the same number right
  youMs?: number;
  oppMs?: number;
}

export async function getResult(env: Env, token: string, now = Date.now()): Promise<ResultView> {
  const g = await open(env, token);
  const you = tally({ answers: g.a, times: g.t }, g.y.slice(0, g.a.length)).correct;
  if (g.k < RULES.questionsPerSet) return { status: "playing", you, oppState: null, opp: null, outcome: null, challengers: 0, beatYou: 0 };
  if (g.r === "c" && g.o) {
    const outcome = duelOutcome({ answers: g.a, times: g.t }, { answers: g.o.a, times: g.o.t }, g.y);
    const ot = tally({ answers: g.o.a, times: g.o.t }, g.y);
    const youMs = tally({ answers: g.a, times: g.t }, g.y).correctMs;
    return { status: "resolved", you, oppState: g.o.s, opp: ot.correct, outcome, challengers: 1, beatYou: outcome === "loss" ? 1 : 0, youMs, oppMs: ot.correctMs };
  }
  // opener: the challengers are games on this set that picked this one as their opponent
  const row = await env.DB.prepare("SELECT entries FROM sets WHERE id = ?").bind(g.s).first<{ entries: string }>();
  const entries = row ? (JSON.parse(row.entries) as Entry[]) : [];
  const mine = { answers: g.a, times: g.t };
  const done = entries.filter((x) => x.o === g.e && x.st === "d").sort((p, q) => (p.f ?? 0) - (q.f ?? 0));
  const playing = entries.filter((x) => x.o === g.e && x.st === "p" && now - x.t0 < RULES.abandonMs);
  if (done.length === 0) {
    if (playing.length) return { status: "opponent_playing", you, oppState: playing[0].s, opp: null, outcome: null, challengers: 0, beatYou: 0 };
    return { status: "waiting", you, oppState: null, opp: null, outcome: null, challengers: 0, beatYou: 0 };
  }
  const first = done[0];
  const outcome = duelOutcome(mine, { answers: first.a ?? [], times: first.t ?? [] }, g.y);
  const beatYou = done.filter((c) => duelOutcome({ answers: c.a ?? [], times: c.t ?? [] }, mine, g.y) === "win").length;
  const ft = tally({ answers: first.a ?? [], times: first.t ?? [] }, g.y);
  return { status: "resolved", you, oppState: first.s, opp: ft.correct, outcome, challengers: done.length, beatYou, youMs: tally(mine, g.y).correctMs, oppMs: ft.correctMs };
}

// ---------- state head-to-head ----------

export interface HeadToHead {
  me: string; // your state
  opp: string;
  wins: number; // your state's all-time wins over opp
  losses: number;
  draws: number;
  total: number;
}

/** The all-time record between your state and the state you just played, this duel included
 * (the stats job adds duels within about a minute, so a duel it hasn't counted yet is added here). */
export async function headToHead(env: Env, token: string, now = Date.now()): Promise<HeadToHead | null> {
  const g = await open(env, token);
  if (g.k < RULES.questionsPerSet) return null;
  const row = await env.DB.prepare("SELECT entries FROM sets WHERE id = ?").bind(g.s).first<{ entries: string }>();
  const entries = row ? (JSON.parse(row.entries) as Entry[]) : [];
  // the duel this player saw: a challenger's own game, or an opener's first finished challenger
  let duel: Entry | undefined;
  if (g.r === "c") duel = entries.find((x) => x.e === g.e && x.st === "d");
  else duel = entries.filter((x) => x.o === g.e && x.st === "d").sort((p, q) => (p.f ?? 0) - (q.f ?? 0))[0];
  const opp = g.r === "c" ? g.o?.s : duel?.s;
  if (!opp || opp === g.st) return null;
  const [a, b] = g.st < opp ? [g.st, opp] : [opp, g.st];
  let rec: { a_wins: number; b_wins: number; draws: number } | null;
  let cursor = 0;
  try {
    const [r1, r2] = await env.DB.batch([
      env.DB.prepare("SELECT a_wins, b_wins, draws FROM state_h2h WHERE a = ? AND b = ?").bind(a, b),
      env.DB.prepare("SELECT v FROM meta WHERE k = 'cursor'"),
    ]);
    rec = (r1.results[0] as { a_wins: number; b_wins: number; draws: number } | undefined) ?? null;
    cursor = Number((r2.results[0] as { v: string } | undefined)?.v ?? 0);
  } catch {
    return null; // table not there yet
  }
  const h: H2H = new Map([[`${a}|${b}`, { a, b, aw: rec?.a_wins ?? 0, bw: rec?.b_wins ?? 0, d: rec?.draws ?? 0 }]]);
  // add this duel if the stats job hasn't counted it yet (same rules as the job: no fast-flagged games)
  if (duel && duel.r === "c" && duel.x && duel.os && (duel.f ?? 0) > cursor && (duel.ff ?? 0) < RULES.fastFlagLimit) {
    addPair(h, duel.s, duel.os, duel.x);
  }
  const r = h.get(`${a}|${b}`)!;
  const mineA = g.st === a;
  const wins = mineA ? r.aw : r.bw;
  const losses = mineA ? r.bw : r.aw;
  return { me: g.st, opp, wins, losses, draws: r.d, total: wins + losses + r.d };
}

// ---------- sponsor clicks ----------

/** A Visit tap on the sponsor of a finished game; counted once per game, one row write. */
export async function sponsorClick(env: Env, token: string, now = Date.now()): Promise<{ counted: boolean }> {
  const g = await open(env, token);
  if (!g.sp || g.k < RULES.questionsPerSet) return { counted: false };
  const guard = guardOf(env);
  const key = `clk/${g.e}`;
  if (await guard.seen(key)) return { counted: false };
  await guard.mark(key, 86_400);
  await env.DB.prepare(
    "INSERT INTO sponsor_stats (day, sponsor, games, clicks) VALUES (?, ?, 0, 1) ON CONFLICT(day, sponsor) DO UPDATE SET clicks = clicks + 1",
  )
    .bind(istDay(now), g.sp)
    .run();
  return { counted: true };
}

// ---------- reports ----------

export async function reportQuestion(env: Env, questionId: number, reason: string, now = Date.now()) {
  await env.DB.prepare("INSERT INTO reports (question_id, reason, created_at) VALUES (?, ?, ?)")
    .bind(questionId, reason.slice(0, 200), now)
    .run();
}

// ---------- stats job (once a minute): totals, retire rule, leaderboard, cleanup ----------

const LAG_MS = 5_000; // games that finish in the last 5 s are counted next minute

type Totals = Map<string, StateStat>;

type H2H = Map<string, { a: string; b: string; aw: number; bw: number; d: number }>;
/** One duel into the pair's all-time record (a < b). win/loss/draw is from state s's side. */
function addPair(h: H2H, s: string, o: string, x: Outcome) {
  if (s === o) return;
  const [a, b] = s < o ? [s, o] : [o, s];
  const k = `${a}|${b}`;
  const r = h.get(k) ?? { a, b, aw: 0, bw: 0, d: 0 };
  if (x === "draw") r.d++;
  else if ((x === "win") === (s === a)) r.aw++;
  else r.bw++;
  h.set(k, r);
}

function addGame(st: Totals, en: Entry, h2h?: H2H) {
  const get = (code: string) => {
    let s = st.get(code);
    if (!s) st.set(code, (s = { state: code, games: 0, answers: 0, correct: 0, duels: 0, duel_wins: 0, duel_draws: 0 }));
    return s;
  };
  const s = get(en.s);
  s.games++;
  s.answers += RULES.questionsPerSet;
  s.correct += en.c ?? 0;
  if (en.r === "c" && en.x && en.os) {
    const o = get(en.os);
    s.duels++;
    o.duels++;
    if (h2h) addPair(h2h, en.s, en.os, en.x);
    if (en.x === "win") s.duel_wins++;
    else if (en.x === "loss") o.duel_wins++;
    else {
      s.duel_draws++;
      o.duel_draws++;
    }
  }
}

async function addQuestions(env: Env, qs: Map<number, { shown: number; correct: number }>, qids: number[], entries: Entry[]) {
  const keys = await answerKeys(env, qids);
  for (const en of entries) {
    if (en.st !== "d" || (en.ff ?? 0) >= RULES.fastFlagLimit) continue;
    qids.forEach((id, i) => {
      const q = qs.get(id) ?? { shown: 0, correct: 0 };
      q.shown++;
      if (en.a?.[i] === keys[i]) q.correct++;
      qs.set(id, q);
    });
  }
}

/** Date in India (UTC+5:30), for the daily sponsor counts. */
export function istDay(ms: number): string {
  return new Date(ms + 19_800_000).toISOString().slice(0, 10);
}

/** Games each sponsor was shown with, per day (India time), newest first. */
export async function adminSponsors(env: Env, days = 90) {
  const since = istDay(Date.now() - days * 86_400_000);
  const rows = await env.DB.prepare("SELECT day, sponsor, games, clicks FROM sponsor_stats WHERE day >= ? ORDER BY day DESC, sponsor")
    .bind(since)
    .all<{ day: string; sponsor: string; games: number; clicks: number }>();
  const totals: Record<string, { games: number; clicks: number }> = {};
  for (const r of rows.results) {
    const t = (totals[r.sponsor] ??= { games: 0, clicks: 0 });
    t.games += r.games;
    t.clicks += r.clicks;
  }
  return { since, totals, days: rows.results };
}

export async function runCron(env: Env, now = Date.now()) {
  const cur = await env.DB.prepare("SELECT v FROM meta WHERE k = 'cursor'").first<{ v: string }>();
  const from = cur ? Number(cur.v) : 0;
  const to = now - LAG_MS;
  const totals: Totals = new Map();
  const qs = new Map<number, { shown: number; correct: number }>();
  const spons = new Map<string, number>(); // "day|sponsor" -> finished games
  const h2h: H2H = new Map(); // "A|B" -> duels between the two states this run

  // sets with a game finished since the last run (finished games move updated_at)
  const touched = await env.DB.batch<SetRow>(
    ["open", "full"].map((status) =>
      env.DB.prepare(
        "SELECT id, qids, perms, status, n_done, entries, version, updated_at FROM sets WHERE status = ? AND ready = 1 AND updated_at > ? ORDER BY updated_at LIMIT 5000",
      ).bind(status, from),
    ),
  );
  for (const r of touched.flatMap((x) => x.results)) {
    const entries = JSON.parse(r.entries) as Entry[];
    const done = entries.filter((en) => en.st === "d");
    for (const en of done) {
      if ((en.f ?? 0) > from && (en.f ?? 0) <= to && (en.ff ?? 0) < RULES.fastFlagLimit) addGame(totals, en, h2h);
      if (en.sp && (en.f ?? 0) > from && (en.f ?? 0) <= to) {
        const key = `${istDay(en.f!)}|${en.sp}`;
        spons.set(key, (spons.get(key) ?? 0) + 1);
      }
    }
    // question stats: once per set, when its 10th game finishes
    const lastFinish = Math.max(0, ...done.map((en) => en.f ?? 0));
    if (r.n_done >= RULES.maxPlayersPerSet && lastFinish > from && lastFinish <= to) {
      await addQuestions(env, qs, JSON.parse(r.qids), entries);
    }
  }

  // cleanup: full sets a day after their last game, any set after 3 days.
  // Sets that never got 10 games add their question stats here, just before they go.
  const old = await env.DB.batch<SetRow>([
    env.DB.prepare("SELECT id, qids, perms, status, n_done, entries, version, updated_at FROM sets WHERE status = 'full' AND ready = 1 AND updated_at < ? LIMIT 300").bind(now - 86_400_000),
    env.DB.prepare("SELECT id, qids, perms, status, n_done, entries, version, updated_at FROM sets WHERE status = 'open' AND ready IN (0, 1) AND updated_at < ? LIMIT 300").bind(now - 3 * 86_400_000),
  ]);
  const del: string[] = [];
  for (const r of old.flatMap((x) => x.results)) {
    if (r.status === "open") await addQuestions(env, qs, JSON.parse(r.qids), JSON.parse(r.entries));
    del.push(r.id);
  }

  const stmts: D1PreparedStatement[] = [];
  for (const s of totals.values()) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO state_stats (state, games, answers, correct, duels, duel_wins, duel_draws) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(state) DO UPDATE SET games = games + excluded.games, answers = answers + excluded.answers,
           correct = correct + excluded.correct, duels = duels + excluded.duels,
           duel_wins = duel_wins + excluded.duel_wins, duel_draws = duel_draws + excluded.duel_draws`,
      ).bind(s.state, s.games, s.answers, s.correct, s.duels, s.duel_wins, s.duel_draws),
    );
  }
  for (const [key, n] of spons) {
    const [day, sponsor] = key.split("|");
    stmts.push(
      env.DB.prepare(
        "INSERT INTO sponsor_stats (day, sponsor, games) VALUES (?, ?, ?) ON CONFLICT(day, sponsor) DO UPDATE SET games = games + excluded.games",
      ).bind(day, sponsor, n),
    );
  }
  for (const [id, q] of qs) {
    stmts.push(env.DB.prepare("UPDATE questions SET shown = shown + ?, correct = correct + ? WHERE id = ?").bind(q.shown, q.correct, id));
  }
  for (let i = 0; i < del.length; i += 90) {
    const chunk = del.slice(i, i + 90);
    stmts.push(env.DB.prepare(`DELETE FROM sets WHERE id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk));
  }
  stmts.push(env.DB.prepare("INSERT INTO meta (k, v) VALUES ('cursor', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(String(Math.max(from, to))));
  await env.DB.batch(stmts);

  // head-to-head rows, in their own batch so a missing table (migration 0002 not applied yet)
  // never stops the main stats; those duels are then simply not in the head-to-head
  if (h2h.size) {
    try {
      await env.DB.batch([...h2h.values()].map((r) =>
        env.DB.prepare(
          `INSERT INTO state_h2h (a, b, a_wins, b_wins, draws) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(a, b) DO UPDATE SET a_wins = a_wins + excluded.a_wins, b_wins = b_wins + excluded.b_wins, draws = draws + excluded.draws`,
        ).bind(r.a, r.b, r.aw, r.bw, r.d)));
    } catch (e) {
      console.log("state_h2h not written:", String(e));
    }
  }

  // retire rule on the questions touched this run
  const ids = [...qs.keys()];
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const res = await env.DB.prepare(`SELECT id, shown, correct FROM questions WHERE status = 'live' AND id IN (${chunk.map(() => "?").join(",")})`)
      .bind(...chunk)
      .all<{ id: number; shown: number; correct: number }>();
    const retire = res.results.map((q) => ({ id: q.id, v: retireVerdict(q.shown, q.correct) })).filter((x) => x.v !== "keep");
    if (retire.length) {
      await env.DB.batch(retire.map((x) => env.DB.prepare("UPDATE questions SET status = ?, retired_at = ? WHERE id = ? AND status = 'live'").bind(x.v, now, x.id)));
    }
  }

  // "playing now" (off unless SHOW_PLAYING_NOW is "1"): games started in the last 90 seconds and not
  // finished, read from the open sets. No extra writes per game; the board row is then rewritten
  // every minute instead of only when totals change.
  const playingNow = env.SHOW_PLAYING_NOW === "1" ? await countPlaying(env, now) : null;

  // leaderboard: rebuilt only when totals changed (one row write)
  const have = await env.DB.prepare("SELECT 1 AS x FROM meta WHERE k = 'leaderboard'").first();
  if (totals.size > 0 || !have || playingNow !== null) {
    const board = { ...(await computeLeaderboard(env)), playingNow, updatedAt: now };
    await env.DB.prepare("INSERT INTO meta (k, v) VALUES ('leaderboard', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(board)).run();
    return board;
  }
  return JSON.parse((await env.DB.prepare("SELECT v FROM meta WHERE k = 'leaderboard'").first<{ v: string }>())!.v);
}

export async function countPlaying(env: Env, now: number): Promise<number> {
  const res = await env.DB.prepare("SELECT entries FROM sets WHERE status = 'open' AND ready IN (0, 1)").all<{ entries: string }>();
  let n = 0;
  for (const r of res.results) {
    for (const en of JSON.parse(r.entries) as Entry[]) if (en.st === "p" && now - en.t0 < 90_000) n++;
  }
  return n;
}

export async function computeLeaderboard(env: Env) {
  const res = await env.DB.prepare("SELECT * FROM state_stats").all<StateStat>();
  const known = new Set(res.results.map((r) => r.state));
  const stats = [
    ...res.results,
    ...STATES.filter((s) => !known.has(s.code)).map((s) => ({ state: s.code, games: 0, answers: 0, correct: 0, duels: 0, duel_wins: 0, duel_draws: 0 })),
  ];
  const totals = res.results.reduce((t, r) => ({ games: t.games + r.games, answers: t.answers + r.answers }), { games: 0, answers: 0 });
  return { ...buildBoard(stats), totals, minGames: RULES.minGamesToRank };
}

export async function leaderboard(env: Env) {
  const row = await env.DB.prepare("SELECT v FROM meta WHERE k = 'leaderboard'").first<{ v: string }>();
  return row ? JSON.parse(row.v) : { ...(await computeLeaderboard(env)), updatedAt: Date.now() };
}

// ---------- admin ----------

export async function adminQuestions(env: Env, status: string, limit = 200) {
  const res = await env.DB.prepare("SELECT id, cat, q, o, a, shown, correct, status FROM questions WHERE status = ? ORDER BY retired_at DESC LIMIT ?")
    .bind(status, limit)
    .all();
  return res.results;
}

export async function adminReports(env: Env, limit = 200) {
  const res = await env.DB.prepare(
    `SELECT r.question_id, COUNT(*) AS n, q.q, q.o, q.a, q.status FROM reports r JOIN questions q ON q.id = r.question_id
     GROUP BY r.question_id ORDER BY n DESC LIMIT ?`,
  )
    .bind(limit)
    .all();
  return res.results;
}

/** Questions you flagged on the review page, newest first. */
export async function adminReviewFlags(env: Env) {
  const res = await env.DB.prepare(
    `SELECT r.question_id AS id, substr(r.reason, 8) AS reason, r.created_at AS at, q.cat, q.q, q.o, q.a, q.status
     FROM reports r JOIN questions q ON q.id = r.question_id WHERE r.reason LIKE 'review:%' ORDER BY r.created_at DESC LIMIT 2000`,
  ).all();
  return res.results;
}

/** A random mix of live questions, the same number from each category, for checking by hand. */
export async function adminReviewSet(env: Env, n = 300) {
  const cats = Object.keys(JSON.parse((await env.DB.prepare("SELECT v FROM meta WHERE k = 'cat_counts'").first<{ v: string }>())?.v ?? "{}"));
  const per = Math.max(1, Math.ceil(Math.min(Math.max(n, 6), 600) / Math.max(cats.length, 1)));
  const res = await env.DB.batch<{ id: number; cat: string; q: string; o: string; a: number }>(
    cats.map((c) => env.DB.prepare("SELECT id, cat, q, o, a FROM questions WHERE cat = ? AND status = 'live' ORDER BY RANDOM() LIMIT ?").bind(c, per)),
  );
  const all = res.flatMap((r) => r.results).map((r) => ({ id: r.id, cat: r.cat, q: r.q, o: JSON.parse(r.o) as string[], a: r.a }));
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, n);
}

export async function adminSetQuestionStatus(env: Env, id: number, status: string) {
  if (!["live", "retired_high", "retired_low", "draft", "removed"].includes(status)) throw new GameError("bad_status");
  await env.DB.prepare("UPDATE questions SET status = ?, retired_at = ? WHERE id = ?").bind(status, status === "live" ? null : Date.now(), id).run();
}
