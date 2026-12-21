// Guess a player's Indian state from Cloudflare's location data for the request (request.cf).
// Cloudflare gives country, region (a name) and regionCode (ISO 3166-2 subdivision code).
// Codes and names have changed over the years (Orissa → Odisha, IN-TS → IN-TG), so both are matched.
//
// IP location is only a guess, often wrong on mobile data where carriers route traffic through a
// gateway in another state. The player sees the guess and can change it before the first game.

import { STATES } from "./states";

const BY_NAME = new Map<string, string>();
for (const s of STATES) BY_NAME.set(norm(s.name), s.code);
const NAME_ALIASES: Record<string, string> = {
  orissa: "OD",
  uttaranchal: "UK",
  pondicherry: "PY",
  "national capital territory of delhi": "DL",
  "nct of delhi": "DL",
  "new delhi": "DL",
  "andaman and nicobar": "AN",
  "andaman and nicobar island": "AN",
  "dadra and nagar haveli": "DH",
  "daman and diu": "DH",
  "jammu & kashmir": "JK",
  "andaman & nicobar islands": "AN",
};

// ISO 3166-2:IN codes (old and new) to this game's state codes
const ISO: Record<string, string> = {
  AP: "AP", AR: "AR", AS: "AS", BR: "BR", CT: "CG", CG: "CG", GA: "GA", GJ: "GJ", HR: "HR", HP: "HP",
  JH: "JH", KA: "KA", KL: "KL", MP: "MP", MH: "MH", MN: "MN", ML: "ML", MZ: "MZ", NL: "NL",
  OR: "OD", OD: "OD", PB: "PB", RJ: "RJ", SK: "SK", TN: "TN", TG: "TG", TS: "TG", TR: "TR",
  UP: "UP", UT: "UK", UL: "UK", UK: "UK", WB: "WB", AN: "AN", CH: "CH", DH: "DH", DN: "DH", DD: "DH",
  DL: "DL", JK: "JK", LA: "LA", LD: "LD", PY: "PY",
};

function norm(s: string): string {
  return s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
}

export interface CfLike {
  country?: string | null;
  region?: string | null;
  regionCode?: string | null;
}

/** The state code for this request, or null when it isn't India or the region is unknown. */
export function detectState(cf: CfLike | undefined | null): string | null {
  if (!cf || String(cf.country ?? "").toUpperCase() !== "IN") return null;
  const name = cf.region ? norm(String(cf.region)) : "";
  if (name) {
    const byName = BY_NAME.get(name) ?? NAME_ALIASES[name];
    if (byName) return byName;
  }
  const code = String(cf.regionCode ?? "").toUpperCase().replace(/^IN-/, "");
  return ISO[code] ?? null;
}
