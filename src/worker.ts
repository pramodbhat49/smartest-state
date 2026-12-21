// Cloudflare Worker: the game API under /api/*, static site from /public for everything else.

import {
  type Env,
  GameError,
  adminQuestions,
  adminReports,
  adminSponsors,
  adminReviewSet,
  adminReviewFlags,
  sponsorClick,
  adminSetQuestionStatus,
  answer,
  getQuestion,
  getResult,
  headToHead,
  leaderboard,
  randomId,
  reportQuestion,
  runCron,
  setPlayerState,
  playerInfo,
  shortHash,
  startGame,
} from "./engine";
import { isState } from "./states";
import { detectState } from "./geo";
import defaultSponsors from "./sponsors.json";

const SESSION_HOURS = 12;

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(sig).slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
}

async function verifyTurnstile(env: Env, token: string | undefined, ip: string): Promise<boolean> {
  if (!env.TURNSTILE_SECRET) return true; // local dev without Turnstile
  if (!token) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const data = (await r.json()) as { success: boolean };
  return data.success === true;
}

/** The device id lives in a cookie (main check) with a localStorage copy sent as a header. */
function deviceId(req: Request): string | null {
  const c = cookies(req).sq_d;
  const h = req.headers.get("x-device");
  const v = c || h;
  return v && /^[a-f0-9]{16,64}$/.test(v) ? v : null;
}

async function sessionOk(req: Request, env: Env, device: string): Promise<boolean> {
  const v = cookies(req).sq_v ?? req.headers.get("x-session") ?? "";
  const [exp, sig] = v.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return sig === (await hmac(env.SECRET, `${device}|${exp}`));
}

async function paused(env: Env): Promise<boolean> {
  return (await env.KV.get("paused")) === "1";
}

// Sponsors. Ten slots: ResultsIQ (the house brand) always holds one, and up to 9 paid brands take
// the rest. Games rotate only among filled slots, so early sponsors get a bigger share (ResultsIQ
// plus 1 brand: half each; plus 9 brands: a tenth each).
// Each brand supplies a logo and a tagline. Entries that break these limits are skipped, so one bad
// entry can't break the sponsor slot.
export const SPONSOR_LIMITS = { slots: 10, brands: 9, name: 30, tagline: 60, line: 90, details: 120, link: 300, logo: 300 };

export interface Sponsor {
  name: string;
  logo: string;
  tagline: string;
  line: string;
  short: string;
  details: string; // optional longer line for the result-screen card
  link: string;
}

export interface SponsorConfig {
  list: Sponsor[]; // what rotates: ResultsIQ plus the signed brands
  brands: number; // signed brands (not counting ResultsIQ)
  open: number; // slots still open (9 - brands)
  email: string | null; // contact for brands, null until set
}

function okUrl(u: unknown, max: number, allowPath: boolean): u is string {
  if (typeof u !== "string" || !u || u.length > max) return false;
  if (allowPath && /^\/sponsors\/[a-z0-9._-]+\.(svg|png|webp|jpg|jpeg)$/i.test(u)) return true;
  try {
    return new URL(u).protocol === "https:";
  } catch {
    return false;
  }
}

function cleanOne(x: unknown): Sponsor | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim() : "";
  const tagline = typeof o.tagline === "string" ? o.tagline.trim() : "";
  if (!name || name.length > SPONSOR_LIMITS.name || name.includes("|")) return null;
  if (!tagline || tagline.length > SPONSOR_LIMITS.tagline) return null;
  if (!okUrl(o.logo, SPONSOR_LIMITS.logo, true)) return null;
  if (!okUrl(o.link, SPONSOR_LIMITS.link, false)) return null;
  const line = typeof o.line === "string" && o.line.length <= SPONSOR_LIMITS.line ? o.line : `This game is sponsored by ${name}`;
  const details = typeof o.details === "string" && o.details.trim().length <= SPONSOR_LIMITS.details ? o.details.trim() : "";
  return { name, logo: o.logo as string, tagline, line, short: `This game is sponsored by ${name}`, details, link: o.link as string };
}

export function cleanSponsors(list: unknown): Sponsor[] {
  if (!Array.isArray(list)) return [];
  const out: Sponsor[] = [];
  for (const x of list) {
    const s = cleanOne(x);
    if (s && !out.some((o) => o.name === s.name)) out.push(s);
    if (out.length === SPONSOR_LIMITS.brands) break;
  }
  return out;
}

export function sponsorConfig(raw: unknown): SponsorConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const house = cleanOne(o.house);
  const brands = cleanSponsors(o.brands).filter((b) => b.name !== house?.name);
  const email = typeof o.contactEmail === "string" && /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(o.contactEmail) ? o.contactEmail : null;
  return {
    list: [...(house ? [house] : []), ...brands],
    brands: brands.length,
    open: SPONSOR_LIMITS.slots - (house ? 1 : 0) - brands.length,
    email,
  };
}

// kept in memory for a minute, so a game start doesn't read KV
let spCache: { at: number; cfg: SponsorConfig } | null = null;
async function sponsors(env: Env): Promise<SponsorConfig> {
  if (spCache && Date.now() - spCache.at < 60_000) return spCache.cfg;
  spCache = { at: Date.now(), cfg: await loadSponsors(env) };
  return spCache.cfg;
}
async function loadSponsors(env: Env): Promise<SponsorConfig> {
  const raw = await env.KV.get("sponsors", { cacheTtl: 60 });
  if (raw) {
    try {
      const fromKv = sponsorConfig(JSON.parse(raw));
      if (fromKv.list.length) return fromKv;
    } catch {
      /* fall back to the bundled file */
    }
  }
  return sponsorConfig(defaultSponsors);
}

// round robin within this server instance, starting at a random place; with many instances the
// split still comes out even, and sponsor_stats has the exact counts
let turn = Math.floor(Math.random() * 1000);
function nextSponsor(cfg: SponsorConfig): Sponsor | null {
  if (!cfg.list.length) return null;
  return cfg.list[turn++ % cfg.list.length];
}

async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new GameError("bad_json");
  }
}

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.slice(4); // strip "/api"
  const ip = req.headers.get("cf-connecting-ip") ?? "0.0.0.0";

  if (path === "/config" && req.method === "GET") {
    return json(
      {
        siteName: env.SITE_NAME ?? "Smartest State",
        siteUrl: /^https:\/\/[a-z0-9.-]+$/i.test(env.SITE_URL ?? "") ? env.SITE_URL : null,
        tipUrl: /^https:\/\/\S+$/.test(env.TIP_URL ?? "") ? env.TIP_URL : null,
        tipLabel: (env.TIP_LABEL ?? "").slice(0, 40) || "Buy me a coffee",
        turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
        ...(await (async () => {
          const sp = await sponsors(env);
          return { sponsors: sp.list, sponsorSlotsOpen: sp.open, sponsorSlots: SPONSOR_LIMITS.slots, sponsorEmail: sp.email };
        })()),
        paused: await paused(env),
      },
      200,
      { "cache-control": "public, max-age=60" },
    );
  }

  if (path === "/leaderboard" && req.method === "GET") {
    // one database read a minute per data centre: the response is kept in Cloudflare's cache
    const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
    // the key changes every 30 s, so a copy that some data centre failed to expire can never be served
    const key = new Request(`${url.origin}/api/leaderboard?b=${Math.floor(Date.now() / 30_000)}`);
    // Cloudflare keeps it 30 s (one database read per 30 s per data centre); the browser keeps
    // nothing, so a refresh always shows the newest copy
    const toBrowser = (r: Response) => new Response(r.body, { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    const hit = cache ? await cache.match(key) : undefined;
    if (hit) return toBrowser(hit);
    const res = json(await leaderboard(env), 200, { "cache-control": "public, max-age=30" });
    if (cache) await cache.put(key, res.clone());
    return toBrowser(res);
  }

  // the state guessed from the request's location, and the one this device already has
  if (path === "/whereami" && req.method === "GET") {
    const cf = (req as unknown as { cf?: { country?: string; region?: string; regionCode?: string } }).cf;
    // DEV_REGION lets you test detection locally (for example "Karnataka"); leave it unset in production
    const local = /^(localhost|127\.0\.0\.1)$/.test(new URL(req.url).hostname);
    const detected = env.DEV_REGION && local ? detectState({ country: "IN", region: env.DEV_REGION }) : detectState(cf);
    const device = deviceId(req);
    const row = device ? await playerInfo(env, await shortHash(env.SECRET, device)) : null;
    return json({ detected, current: row?.state ?? null, lockedUntil: row?.locked_until ?? 0 });
  }

  // first call of a visit: pick or confirm the state, pass Turnstile, get a session cookie
  if (path === "/hello" && req.method === "POST") {
    const b = await body<{ state?: string; turnstile?: string; device?: string }>(req);
    let device = deviceId(req) ?? (b.device && /^[a-f0-9]{16,64}$/.test(b.device) ? b.device : null);
    if (!device) device = randomId(16);
    if (!isState(b.state)) throw new GameError("pick_state");
    if (!(await verifyTurnstile(env, b.turnstile, ip))) throw new GameError("turnstile", 403);
    const dh = await shortHash(env.SECRET, device);
    const st = await setPlayerState(env, dh, b.state, Date.now());
    const exp = Date.now() + SESSION_HOURS * 3_600_000;
    const session = `${exp}.${await hmac(env.SECRET, `${device}|${exp}`)}`;
    const secure = url.protocol === "https:" ? "; Secure" : "";
    const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    headers.append("set-cookie", `sq_d=${device}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`);
    headers.append("set-cookie", `sq_v=${session}; Path=/; Max-Age=${SESSION_HOURS * 3600}; HttpOnly; SameSite=Lax${secure}`);
    return new Response(JSON.stringify({ device, session, state: st.state, lockedUntil: st.lockedUntil }), { headers });
  }

  if (path === "/start" && req.method === "POST") {
    if (await paused(env)) throw new GameError("paused", 503);
    const device = deviceId(req);
    if (!device || !(await sessionOk(req, env, device))) throw new GameError("session", 401);
    const sp = nextSponsor(await sponsors(env));
    const r = await startGame(env, {
      device: await shortHash(env.SECRET, device),
      ip: await shortHash(env.SECRET, `ip:${ip}`),
      sponsor: sp?.name,
    });
    return json({ ...r, sponsor: sp?.name ?? null });
  }

  // a tap on Visit for the sponsor of a finished game (sent with sendBeacon, so text/plain is fine)
  if (path === "/click" && req.method === "POST") {
    const b = JSON.parse((await req.text()) || "{}") as { t?: string };
    return json(await sponsorClick(env, String(b.t ?? "")));
  }

  // t is the sealed game token from /start (and the newer one each /answer returns)
  if (path === "/question" && req.method === "GET") {
    return json(await getQuestion(env, url.searchParams.get("t") ?? ""));
  }

  if (path === "/answer" && req.method === "POST") {
    const b = await body<{ t: string; step: number; choice: number }>(req);
    const choice = Number.isInteger(b.choice) ? b.choice : -1;
    return json(await answer(env, String(b.t ?? ""), Number(b.step), choice));
  }

  // all-time record between the two states of a finished duel
  if (path === "/h2h" && req.method === "GET") {
    return json(await headToHead(env, url.searchParams.get("t") ?? ""));
  }

  if (path === "/result" && req.method === "GET") {
    return json(await getResult(env, url.searchParams.get("t") ?? ""));
  }

  // several pending opener results at once (after the player tapped Next match)
  if (path === "/pending" && req.method === "POST") {
    const b = await body<{ items: { e: string; t: string }[] }>(req);
    const items = (b.items ?? []).slice(0, 5);
    const out = await Promise.all(
      items.map(async (it) => {
        try {
          return { e: it.e, r: await getResult(env, it.t) };
        } catch {
          return { e: it.e, r: null };
        }
      }),
    );
    return json({ items: out });
  }

  if (path === "/report" && req.method === "POST") {
    const b = await body<{ id: number; reason: string }>(req);
    await reportQuestion(env, Number(b.id), String(b.reason ?? "wrong"));
    return json({ ok: true });
  }

  if (path.startsWith("/admin/")) {
    const auth = req.headers.get("authorization") ?? "";
    if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) throw new GameError("forbidden", 403);
    if (path === "/admin/questions") {
      return json(await adminQuestions(env, url.searchParams.get("status") ?? "retired_low"));
    }
    if (path === "/admin/reports") return json(await adminReports(env));
    // checking questions by hand (public/review.html)
    if (path === "/admin/flags") return json(await adminReviewFlags(env));
    if (path === "/admin/review") return json(await adminReviewSet(env, Number(url.searchParams.get("n") ?? 300)));
    if (path === "/admin/flag" && req.method === "POST") {
      const b = await body<{ id: number; reason: string }>(req);
      const reason = ["wrong_answer", "ambiguous", "outdated", "too_long", "other"].includes(b.reason) ? b.reason : "other";
      await reportQuestion(env, Number(b.id), `review:${reason}`);
      return json({ ok: true });
    }
    if (path === "/admin/sponsors") return json(await adminSponsors(env, Number(url.searchParams.get("days") ?? 90)));
    if (path === "/admin/question" && req.method === "POST") {
      const b = await body<{ id: number; status: string }>(req);
      await adminSetQuestionStatus(env, Number(b.id), b.status);
      return json({ ok: true });
    }
    if (path === "/admin/cron" && req.method === "POST") return json(await runCron(env));
  }

  return json({ error: "not_found" }, 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(req, env, url);
      } catch (err) {
        if (err instanceof GameError) return json({ error: err.code }, err.status);
        console.error(err);
        return json({ error: "server" }, 500);
      }
    }
    if (env.ASSETS) return env.ASSETS.fetch(req);
    return new Response("Not found", { status: 404 });
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runCron(env));
  },
} satisfies ExportedHandler<Env>;
