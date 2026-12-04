import { SCHEMA_SQL } from "./schema";

export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Database extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  exec(text: string): Promise<void>;
  driver: "pglite" | "postgres";
}

let instance: Database | null = null;
let booting: Promise<Database> | null = null;

async function createPostgres(url: string): Promise<Database> {
  const postgres = (await import("postgres")).default;
  const sql = postgres(url, {
    max: Number(process.env.DB_POOL_MAX ?? 5),
    idle_timeout: 20,
    connect_timeout: 15,
    prepare: false,
    ssl: url.includes("localhost") || url.includes("127.0.0.1") ? false : "require",
  });
  const direct: Queryable = {
    async query<T>(text: string, params: unknown[] = []) {
      return (await sql.unsafe(text, params as never[])) as unknown as T[];
    },
  };
  await sql.unsafe(SCHEMA_SQL).simple();
  return {
    driver: "postgres",
    query: direct.query,
    async exec(text: string) {
      await sql.unsafe(text).simple();
    },
    async tx<T>(fn: (q: Queryable) => Promise<T>) {
      return sql.begin(async (txSql) => {
        const scoped: Queryable = {
          async query<T>(text: string, params: unknown[] = []) {
            return (await txSql.unsafe(text, params as never[])) as unknown as T[];
          },
        };
        return fn(scoped);
      }) as Promise<T>;
    },
  };
}

async function createPglite(): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  const path = await import("node:path");
  const fs = await import("node:fs");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pg");
  fs.mkdirSync(dir, { recursive: true });
  const pg = new PGlite(dir);
  await pg.waitReady;
  const direct: Queryable = {
    async query<T>(text: string, params: unknown[] = []) {
      const res = await pg.query(text, params as never[]);
      return res.rows as T[];
    },
  };
  await pg.exec(SCHEMA_SQL);
  return {
    driver: "pglite",
    query: direct.query,
    async exec(text: string) {
      await pg.exec(text);
    },
    async tx<T>(fn: (q: Queryable) => Promise<T>) {
      return pg.transaction(async (tx) => {
        const scoped: Queryable = {
          async query<T>(text: string, params: unknown[] = []) {
            const res = await tx.query(text, params as never[]);
            return res.rows as T[];
          },
        };
        return fn(scoped);
      });
    },
  };
}

export async function getDb(): Promise<Database> {
  if (instance) return instance;
  if (!booting) {
    const url = process.env.DATABASE_URL;
    booting = (url ? createPostgres(url) : createPglite()).then((db) => {
      instance = db;
      return db;
    });
  }
  return booting;
}

export function num(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return Number(value);
}

export function iso(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

export function isoOrNull(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return iso(value);
}

export function strArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string" && value.startsWith("{")) {
    return value.slice(1, -1).split(",").filter(Boolean).map((s) => s.replace(/^"|"$/g, ""));
  }
  return [];
}

export function json<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}