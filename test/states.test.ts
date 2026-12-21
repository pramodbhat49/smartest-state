import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { STATES } from "../src/states";

describe("state colours", () => {
  it("every state and UT has its own colour", () => {
    expect(STATES).toHaveLength(36);
    expect(new Set(STATES.map((s) => s.color)).size).toBe(36);
  });
  it("the site's list matches the server's", () => {
    const raw = /const RAW = '([^']+)'/.exec(readFileSync("public/app.js", "utf8"))![1];
    const site = raw.split(",").map((x) => x.split("|"));
    expect(site.map(([c, , col]) => `${c}#${col}`)).toEqual(STATES.map((s) => `${s.code}${s.color}`));
  });
});
