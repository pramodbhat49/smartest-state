import { describe, expect, it } from "vitest";
import { detectState } from "../src/geo";

describe("detectState", () => {
  it("maps Cloudflare region names", () => {
    expect(detectState({ country: "IN", region: "Karnataka" })).toBe("KA");
    expect(detectState({ country: "IN", region: "National Capital Territory of Delhi" })).toBe("DL");
    expect(detectState({ country: "IN", region: "Orissa" })).toBe("OD");
    expect(detectState({ country: "IN", region: "Jammu and Kashmir" })).toBe("JK");
    expect(detectState({ country: "IN", region: "Andaman and Nicobar Islands" })).toBe("AN");
  });
  it("falls back to ISO region codes, old and new", () => {
    expect(detectState({ country: "IN", region: "", regionCode: "TS" })).toBe("TG");
    expect(detectState({ country: "IN", regionCode: "CT" })).toBe("CG");
    expect(detectState({ country: "IN", regionCode: "UT" })).toBe("UK");
    expect(detectState({ country: "IN", regionCode: "DN" })).toBe("DH");
    expect(detectState({ country: "IN", regionCode: "IN-OR" })).toBe("OD");
  });
  it("returns null outside India or when unknown", () => {
    expect(detectState({ country: "US", region: "California", regionCode: "CA" })).toBeNull();
    expect(detectState({ country: "IN" })).toBeNull();
    expect(detectState(undefined)).toBeNull();
  });
});
