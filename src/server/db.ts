
import { PGlite } from "@electric-sql/pglite";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { settings } from "./access";

type Driver = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
  exec: (sql: string) => Promise<unknown>;
};
type Db = Driver & { transaction: <T>(operation: (driver: Driver) => Promise<T>) => Promise<T>; close: () => Promise<void> };
const transaction = new AsyncLocalStorage<Driver>();

export async function openDb(): Promise<Db> {
  const { databaseURL, publicWorkspace, connected } = settings();
  if (publicWorkspace) throw new Error("The public workspace does not access the coordination database.");
  if (databaseURL) {
    const pool = new Pool({
      connectionString: databaseURL, max: connected ? 4 : 10, connectionTimeoutMillis: 5000, statement_timeout: 10_000,
      options: connected ? "-c search_path=raktsetu_connected" : undefined,
    });
    pool.on("error", () => console.error(JSON.stringify({ event: "postgres_pool_error" })));
    try {
      const { rows } = await pool.query<{ server_encoding: string }>("show server_encoding");
      if (rows[0]?.server_encoding !== "UTF8") {
        console.error(JSON.stringify({ event: "postgres_requires_utf8" }));
        throw new Error("The RaktSetu database must use UTF8.");
      }
      if (connected) {
        const { rows } = await pool.query<{ search_path: string }>("show search_path");
        if (rows[0]?.search_path !== "raktsetu_connected") {
          throw new Error("The account workspace requires a direct PostgreSQL connection that honors the isolated schema.");
        }
      }
    } catch (error) {
      await pool.end();
      throw error;
    }
    return {
      query: (sql, params) => pool.query(sql, params),
      exec: (sql) => pool.query(sql),
      async transaction(operation) {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const result = await operation({ query: (sql, params) => client.query(sql, params), exec: (sql) => client.query(sql) });
          await client.query("commit");
          return result;
        } catch (error) {
          await client.query("rollback");
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }
  const dir = process.env.RAKTSETU_DATA_DIR || (connected ? ".raktsetu-connected" : ".raktsetu");
  if (dir !== "memory://") await mkdir(dir, { recursive: true, mode: 0o700 });
  const pg = await PGlite.create(dir === "memory://" ? undefined : path.resolve(/* turbopackIgnore: true */ dir));
  if (connected) await pg.exec("set search_path to raktsetu_connected");
  return {
    query: (sql, params) => pg.query(sql, params),
    exec: (sql) => pg.exec(sql),
    transaction: (operation) => pg.transaction((tx) => operation(tx)),
    close: () => pg.close(),
  };
}

async function migrate(db: Db) {
  const folder = path.join(process.cwd(), "db");
  const files = (await readdir(folder)).filter((file) => /^\d+_.+\.sql$/.test(file)).sort();
  if (files.length === 0) throw new Error("RaktSetu schema migrations are missing.");
  await db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(623541555)");
    if (settings().connected) await tx.exec("create schema if not exists raktsetu_connected");
    await tx.exec("create table if not exists migrations (name text primary key, applied_at timestamptz default now())");
    for (const name of files) {
      if ((await tx.query("select 1 from migrations where name=$1", [name])).rows.length) continue;
      await tx.exec(await readFile(path.join(folder, name), "utf8"));
      await tx.query("insert into migrations(name) values($1)", [name]);
    }
  });
}

const globalDb = globalThis as typeof globalThis & { raktsetuDb?: Promise<Db> };

export function database() {
  globalDb.raktsetuDb ??= (async () => {
    const db = await openDb();
    try {
      await migrate(db);
      return db;
    } catch (error) {
      await db.close();
      throw error;
    }
  })().catch((error: unknown) => {
    delete globalDb.raktsetuDb;
    throw error;
  });
  return globalDb.raktsetuDb;
}

export async function query<T>(sql: string, params = [] as unknown[]) {
  const driver = transaction.getStore() ?? await database();
  return (await driver.query(sql, params)).rows as T[];
}

export async function atomic<T>(operation: () => Promise<T>) {
  if (transaction.getStore()) return operation();
  return (await database()).transaction((driver) => transaction.run(driver, operation));
}
