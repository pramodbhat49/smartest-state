import { describe, expect, it } from "vitest";
import {
  RULES,
  buildBoard,
  chooseOpponent,
  duelOutcome,
  judgeAnswer,
  nextOpenAt,
  pickCategories,
  randomPerm,
  rankCandidates,
  retireVerdict,
  shareLine,
  toDisplay,
  toOriginal,
  type EntryLite,
} from "../src/logic";
import { STATES } from "../src/states";
import { seeded } from "./d1-shim";

const keys = [0, 1, 2, 3, 0];

describe("duel outcome", () => {
  it("more correct answers wins", () => {
    const me = { answers: [0, 1, 2, 3, 1], times: [5000, 5000, 5000, 5000, 5000] }; // 4 right
    const opp = { answers: [0, 1, 2, 0, 1], times: [1000, 1000, 1000, 1000, 1000] }; // 3 right, faster
    expect(duelOutcome(me, opp, keys)).toBe("win");
    expect(duelOutcome(opp, me, keys)).toBe("loss");
  });
  it("a tie on correct answers goes to the faster player on the correct ones", () => {
    const me = { answers: [0, 1, 2, -1, -1], times: [2000, 2000, 2000, 12000, 12000] };
    const opp = { answers: [0, 1, 2, 1, 1], times: [3000, 3000, 3000, 1000, 1000] };
    expect(duelOutcome(me, opp, keys)).toBe("win");
  });
  it("zero each, or equal time, is a draw", () => {
    const none = { answers: [-1, -1, -1, -1, -1], times: [12000, 12000, 12000, 12000, 12000] };
    expect(duelOutcome(none, none, keys)).toBe("draw");
    const a = { answers: [0, 1, 2, 3, 0], times: [1000, 1000, 1000, 1000, 1000] };
    expect(duelOutcome(a, { ...a }, keys)).toBe("draw");
  });
});

describe("answer timing on the server clock", () => {
  it("records the time taken and flags scripted speed", () => {
    expect(judgeAnswer(2, 1000, 4500)).toEqual({ choice: 2, ms: 3500, fast: false });
    expect(judgeAnswer(1, 1000, 1200).fast).toBe(true);
  });
  it("an answer after 12 s plus grace counts as no answer", () => {
    expect(judgeAnswer(1, 0, RULES.questionMs + RULES.graceMs + 1)).toEqual({ choice: -1, ms: 12000, fast: false });
    expect(judgeAnswer(1, 0, RULES.questionMs + 500).ms).toBe(12000);
  });
  it("waits for a slower opponent before the reveal, never for a faster one", () => {
    expect(nextOpenAt(0, 2000, 7000)).toBe(5000 + RULES.revealMs);
    expect(nextOpenAt(0, 7000, 2000)).toBe(RULES.revealMs);
    expect(nextOpenAt(0, 3000, null)).toBe(RULES.revealMs);
  });
});

describe("set picking for challengers", () => {
  const me = { state: "KA", device: "d1", ip: "i1" };
  const sets = [
    { id: "a", states: ["KA", "TN"], devices: ["x"], ips: [], nEntries: 2 },
    { id: "b", states: ["BR"], devices: ["y"], ips: ["i1"], nEntries: 1 },
    { id: "c", states: ["UP"], devices: ["d1"], ips: [], nEntries: 1 },
    { id: "d", states: ["MH"], devices: ["z"], ips: [], nEntries: 1 },
    { id: "e", states: ["GJ"], devices: [], ips: [], nEntries: 10 },
  ];
  it("never gives a device a set it already played, or a full set", () => {
    const ids = rankCandidates(sets, me, seeded()).map((s) => s.id);
    expect(ids).not.toContain("c");
    expect(ids).not.toContain("e");
  });
  it("never gives a set that already has the player's state, and prefers a different IP", () => {
    expect(rankCandidates(sets, me, seeded()).map((s) => s.id)).toEqual(["d", "b"]);
  });
});

describe("opponent choice", () => {
  const e = (id: string, state: string, status = "done", opp: string | null = null): EntryLite => ({
    id, state, status, role: "challenger", opp_id: opp, finished_at: 1,
  });
  it("never pairs two players from the same state", () => {
    expect(chooseOpponent([e("1", "KA"), e("2", "KA", "playing")], "KA")).toBeNull();
    expect(chooseOpponent([e("1", "KA"), e("2", "TN")], "KA")?.id).toBe("2");
  });
  it("only plays against finished games", () => {
    expect(chooseOpponent([e("1", "TN", "playing"), e("2", "BR", "abandoned")], "KA")).toBeNull();
  });
  it("picks a game nobody has challenged yet first", () => {
    const list = [e("1", "TN"), e("2", "BR", "done", "1"), e("3", "UP", "done", "1")];
    for (let i = 0; i < 20; i++) expect(chooseOpponent(list, "KA", seeded(i))?.id).not.toBe("1");
  });
});

describe("question order and options", () => {
  it("uses 5 different categories", () => {
    for (let i = 0; i < 50; i++) expect(new Set(pickCategories(seeded(i))).size).toBe(5);
  });
  it("maps display positions to original options and back", () => {
    const perm = randomPerm(4, seeded(3));
    for (let p = 0; p < 4; p++) expect(toDisplay(perm, toOriginal(perm, p))).toBe(p);
    expect(toOriginal(perm, 7)).toBe(-1);
    expect(toDisplay(perm, -1)).toBe(-1);
  });
});

describe("retire rule: above 95% or below 40% after 50 answers", () => {
  it("waits for 50 answers", () => {
    expect(retireVerdict(49, 49)).toBe("keep");
    expect(retireVerdict(49, 0)).toBe("keep");
  });
  it("retires too easy and too hard questions", () => {
    expect(retireVerdict(100, 96)).toBe("retired_high");
    expect(retireVerdict(100, 95)).toBe("keep");
    expect(retireVerdict(100, 40)).toBe("keep");
    expect(retireVerdict(100, 39)).toBe("retired_low");
  });
});

describe("leaderboard", () => {
  const s = (state: string, games: number, correct: number, duels = 0, wins = 0) => ({
    state, games, answers: games * 5, correct, duels, duel_wins: wins, duel_draws: 0,
  });
  it("ranks by share of correct answers and only shows states with 100+ games", () => {
    const b = buildBoard([s("KA", 120, 480), s("TN", 200, 820), s("BR", 99, 495), s("UP", 100, 400)]);
    expect(b.ranked.map((r) => [r.state, r.pct, r.rank])).toEqual([
      ["TN", 82, 1],
      ["KA", 80, 2],
      ["UP", 80, 2],
    ]);
    expect(b.unranked.map((r) => r.state)).toEqual(["BR"]);
    expect(b.ranked[0].games).toBe(200);
  });
  it("shows duel win share as a second figure", () => {
    const b = buildBoard([s("KA", 100, 400, 10, 7)]);
    expect(b.ranked[0].duelPct).toBe(70);
  });
});

describe("states and share line", () => {
  it("has 28 states and 8 union territories, each with a unique code and colour", () => {
    expect(STATES.filter((x) => !x.ut)).toHaveLength(28);
    expect(STATES.filter((x) => x.ut)).toHaveLength(8);
    expect(new Set(STATES.map((x) => x.code)).size).toBe(36);
    expect(new Set(STATES.map((x) => x.color)).size).toBe(36);
  });
  it("writes the share line", () => {
    expect(shareLine({ name: "Karnataka", sq: "🟥" }, { name: "Bihar", sq: "🟧" }, 4, 3, "win")).toBe(
      "🟥 Karnataka beat 🟧 Bihar 4–3 at general knowledge. Which state in India is smartest?",
    );
  });
});
