// A small stand-in for Cloudflare D1 and KV on top of Node's built-in SQLite,
// so the engine's real SQL runs in tests.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

class Stmt {
  constructor(
    private db: DatabaseSync,
    public sql: string,
    public args: unknown[] = [],
  ) {}
  bind(...args: unknown[]) {
    return new Stmt(this.db, this.sql, args.map((a) => (a === undefined ? null : a)));
  }
  private isRead() {
    return /^\s*(SELECT|WITH)/i.test(this.sql);
  }
  async first<T>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...(this.args as never[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (col ? row[col] : { ...row }) as T;
  }
  async all<T>() {
    return this.exec<T>();
  }
  async run() {
    return this.exec();
  }
  exec<T>() {
    const st = this.db.prepare(this.sql);
    if (this.isRead()) {
      const rows = st.all(...(this.args as never[])).map((r) => ({ ...(r as object) })) as T[];
      return { results: rows, success: true, meta: { changes: 0 } };
    }
    const info = st.run(...(this.args as never[]));
    return { results: [] as T[], success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  }
}

export class D1Shim {
  db: DatabaseSync;
  constructor() {
    this.db = new DatabaseSync(":memory:");
    for (const f of ["0001_init.sql", "0002_state_h2h.sql"]) {
      this.db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), "utf8"));
    }
  }
  prepare(sql: string) {
    return new Stmt(this.db, sql);
  }
  async batch(stmts: Stmt[]) {
    this.db.exec("BEGIN");
    try {
      const out = stmts.map((s) => s.exec());
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}

export class KVShim {
  m = new Map<string, string>();
  async get(k: string) {
    return this.m.get(k) ?? null;
  }
  async put(k: string, v: string) {
    this.m.set(k, v);
  }
}

/** Seeded random numbers, so tests are repeatable. */
export function seeded(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** In-memory stand-in for the Cache API guard. */
export function memGuard() {
  const m = new Map<string, number>();
  let clock = () => Date.now();
  return {
    setClock(f: () => number) {
      clock = f;
    },
    async seen(k: string) {
      const exp = m.get(k);
      return exp !== undefined && exp > clock();
    },
    async mark(k: string, ttl: number) {
      m.set(k, clock() + ttl * 1000);
    },
    clear() {
      m.clear();
    },
  };
}
