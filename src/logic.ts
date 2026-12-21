// Pure game rules. No database or network here, so everything is unit-tested.

export const CATEGORIES = ["gk", "sports", "science", "maths", "india", "geography"] as const;
export type Category = (typeof CATEGORIES)[number];

export const RULES = {
  questionsPerSet: 5,
  maxPlayersPerSet: 10,
  questionMs: 12_000, // time limit per question
  graceMs: 1_500, // network grace on top of the limit
  revealMs: 1_800, // how long the reveal shows before the next question
  introMs: 3_000, // "You vs Bihar" intro before question 1
  abandonMs: 180_000, // a slot nobody finished is freed after this
  fastMs: 400, // answers faster than this look scripted
  fastFlagLimit: 3, // games with this many fast answers don't count for the state
  minStartGapMs: 8_000, // one game start per device every 8 seconds
  openerRate: 0.1, // about 1 in 10 games opens a fresh set
  candidateSets: 40, // open sets read per challenger lookup
  minGamesToRank: 100, // a state shows on the leaderboard after this many games
  retireMinShown: 50, // a question is judged only after this many answers
  retireHigh: 0.95, // retire if more than 95% get it right
  retireLow: 0.4, // retire if fewer than 40% get it right
  stateLockDays: 30,
} as const;

export interface PlayRecord {
  answers: number[]; // original option index, -1 for no answer
  times: number[]; // ms per question
}

export interface Tally {
  correct: number;
  correctMs: number; // total time on correct answers
}

export function tally(rec: PlayRecord, keys: number[]): Tally {
  let correct = 0;
  let correctMs = 0;
  for (let i = 0; i < keys.length; i++) {
    if (rec.answers[i] !== undefined && rec.answers[i] === keys[i]) {
      correct++;
      correctMs += rec.times[i] ?? RULES.questionMs;
    }
  }
  return { correct, correctMs };
}

export type Outcome = "win" | "loss" | "draw";

/** Duel winner: more correct answers wins; on a tie, less time spent on the correct ones wins. */
export function duelOutcome(me: PlayRecord, opp: PlayRecord, keys: number[]): Outcome {
  const a = tally(me, keys);
  const b = tally(opp, keys);
  if (a.correct !== b.correct) return a.correct > b.correct ? "win" : "loss";
  if (a.correct === 0) return "draw";
  if (Math.abs(a.correctMs - b.correctMs) < 50) return "draw";
  return a.correctMs < b.correctMs ? "win" : "loss";
}

export function invert(o: Outcome): Outcome {
  return o === "win" ? "loss" : o === "loss" ? "win" : "draw";
}

/** Time taken for an answer, measured on the server clock. -1 choice means no answer. */
export function judgeAnswer(
  choice: number,
  servedAt: number,
  now: number,
): { choice: number; ms: number; fast: boolean } {
  const elapsed = now - servedAt;
  if (choice < 0 || elapsed > RULES.questionMs + RULES.graceMs) {
    return { choice: -1, ms: RULES.questionMs, fast: false };
  }
  const ms = Math.max(0, Math.min(RULES.questionMs, elapsed));
  return { choice, ms, fast: ms < RULES.fastMs };
}

/**
 * When the next question opens. If the opponent's recorded answer comes later than mine,
 * the player waits on "Waiting for Bihar…" until that moment, then sees the reveal.
 */
export function nextOpenAt(now: number, myMs: number, oppMs: number | null): number {
  const wait = oppMs === null ? 0 : Math.max(0, oppMs - myMs);
  return now + wait + RULES.revealMs;
}

export interface SetCandidate {
  id: string;
  states: string[]; // states that took a slot
  devices: string[];
  ips: string[];
  nEntries: number;
}

/**
 * Order open sets for a challenger. Sets this device already played are dropped.
 * Sets with no player from the challenger's state come first, then sets without
 * the same IP hash (soft check only, Indian carriers share IPs). Ties are shuffled so
 * players starting at the same moment don't all race for the same set.
 */
export function rankCandidates(
  sets: SetCandidate[],
  me: { state: string; device: string; ip: string },
  rand: () => number = Math.random,
): SetCandidate[] {
  // one player per state on a set, so nobody replays questions their state already played,
  // even from a second browser or phone; a device never gets a set it touched either
  const usable = sets.filter(
    (s) => !s.devices.includes(me.device) && !s.states.includes(me.state) && s.nEntries < RULES.maxPlayersPerSet,
  );
  const scored = usable.map((s) => {
    let score = 0;
    if (s.ips.includes(me.ip)) score += 1;
    return { s, score, r: rand() };
  });
  scored.sort((x, y) => x.score - y.score || x.r - y.r);
  return scored.map((x) => x.s);
}

export interface EntryLite {
  id: string;
  state: string;
  status: string;
  role: string;
  opp_id: string | null;
  finished_at: number | null;
}

/**
 * Pick the opponent on a set: a finished game from another state. Games nobody has
 * challenged yet come first, so an opener waiting for a challenger gets one quickly.
 */
export function chooseOpponent(
  entries: EntryLite[],
  myState: string,
  rand: () => number = Math.random,
): EntryLite | null {
  const challenged = new Map<string, number>();
  for (const e of entries) {
    if (e.opp_id && e.status !== "abandoned") {
      challenged.set(e.opp_id, (challenged.get(e.opp_id) ?? 0) + 1);
    }
  }
  const pool = entries.filter((e) => e.status === "done" && e.state !== myState);
  if (pool.length === 0) return null;
  const scored = pool.map((e) => ({ e, n: challenged.get(e.id) ?? 0, r: rand() }));
  scored.sort((a, b) => a.n - b.n || a.r - b.r);
  return scored[0].e;
}

export function shouldOpen(rand: () => number = Math.random): boolean {
  return rand() < RULES.openerRate;
}

/** Pick 5 different categories out of 6, in random order. */
export function pickCategories(rand: () => number = Math.random): Category[] {
  const cats = [...CATEGORIES];
  shuffle(cats, rand);
  return cats.slice(0, RULES.questionsPerSet);
}

export function shuffle<T>(arr: T[], rand: () => number = Math.random): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** perm[p] is the original option shown at display position p. */
export function randomPerm(n = 4, rand: () => number = Math.random): number[] {
  return shuffle(
    Array.from({ length: n }, (_, i) => i),
    rand,
  );
}

export function toOriginal(perm: number[], displayPos: number): number {
  if (displayPos < 0 || displayPos >= perm.length) return -1;
  return perm[displayPos];
}

export function toDisplay(perm: number[], original: number): number {
  if (original < 0) return -1;
  return perm.indexOf(original);
}

/** Retire rule: once a question has 50+ answers, retire it above 95% or below 40% correct. */
export function retireVerdict(shown: number, correct: number): "keep" | "retired_high" | "retired_low" {
  if (shown < RULES.retireMinShown) return "keep";
  const rate = correct / shown;
  if (rate > RULES.retireHigh) return "retired_high";
  if (rate < RULES.retireLow) return "retired_low";
  return "keep";
}

export interface StateStat {
  state: string;
  games: number;
  answers: number;
  correct: number;
  duels: number;
  duel_wins: number;
  duel_draws: number;
}

export interface BoardRow {
  state: string;
  pct: number; // share of correct answers, 0-100, one decimal
  games: number;
  duelPct: number | null; // duel win share (draws count half), 0-100
  rank: number | null;
}

/**
 * Leaderboard: states ranked by share of correct answers, like Smartest Country.
 * A state is ranked once it has 100 games; below that it shows as "not ranked yet".
 */
export function buildBoard(stats: StateStat[]): { ranked: BoardRow[]; unranked: BoardRow[] } {
  const rows: BoardRow[] = stats.map((s) => ({
    state: s.state,
    pct: s.answers > 0 ? Math.round((1000 * s.correct) / s.answers) / 10 : 0,
    games: s.games,
    duelPct: s.duels > 0 ? Math.round((1000 * (s.duel_wins + 0.5 * s.duel_draws)) / s.duels) / 10 : null,
    rank: null,
  }));
  const ranked = rows
    .filter((r) => r.games >= RULES.minGamesToRank)
    .sort((a, b) => b.pct - a.pct || b.games - a.games);
  let last = -1;
  ranked.forEach((r, i) => {
    // equal percentages share a rank
    r.rank = i > 0 && r.pct === ranked[i - 1].pct ? last : i + 1;
    last = r.rank;
  });
  const unranked = rows
    .filter((r) => r.games < RULES.minGamesToRank)
    .sort((a, b) => b.games - a.games);
  return { ranked, unranked };
}

/** One duel line for the share post, in the Smartest Country style. */
export function shareLine(
  me: { name: string; sq: string },
  opp: { name: string; sq: string },
  myScore: number,
  oppScore: number,
  outcome: Outcome,
): string {
  const verb = outcome === "win" ? "beat" : outcome === "loss" ? "lost to" : "tied with";
  return `${me.sq} ${me.name} ${verb} ${opp.sq} ${opp.name} ${myScore}–${oppScore} at general knowledge. Which state in India is smartest?`;
}
