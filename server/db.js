import pg from "pg";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
export const local = !process.env.VERCEL && process.env.DREVO_LOCAL === "1";
export const schema =
  process.env.DREVO_ENV === "preview" && !local ? "drevo_preview" : "drevo";
export const privateSQL = (sql) =>
  schema === "drevo" ? sql : sql.replace(/\bdrevo\b/g, schema);
let pool;
export function connected() {
  return (
    Boolean(process.env.DREVO_DATABASE_URL) &&
    (!process.env.VERCEL || process.env.DREVO_ENV === process.env.VERCEL_ENV)
  );
}
export function db() {
  if (!connected()) throw Error("Missing DREVO_DATABASE_URL or DREVO_ENV");
  if (!pool) {
    const url = new URL(process.env.DREVO_DATABASE_URL);
    if (
      !local &&
      !/^ep-orange-lake-bgtcy90z(-pooler)?\.c-9\.eu-central-1\.aws\.neon\.tech$/.test(
        url.hostname,
      )
    )
      throw Error("Check project host");
    if (!local && url.pathname != "/neondb") throw Error("Check database");
    if (local && !["127.0.0.1", "localhost"].includes(url.hostname))
      throw Error("Local test requires loopback");
    for (const k of ["sslmode", "ssl", "sslcert", "sslkey", "sslrootcert"])
      url.searchParams.delete(k);
    pool = new pg.Pool({
      connectionString: url.href,
      ssl: local ? false : { rejectUnauthorized: true },
      max: 4,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 7000,
      allowExitOnIdle: true,
    });
    pool.on("error", () => console.error("PostgreSQL connection interrupted"));
  }
  return pool;
}
export async function transaction(fn) {
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL search_path TO pg_catalog, " + schema);
    const value = await fn(
      async (s, a) => (await c.query(privateSQL(s), a)).rows,
    );
    await c.query("COMMIT");
    return value;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
export async function migrate() {
  const files = [
    "001_archive.sql",
    "002_family_access.sql",
    "003_admin_access.sql",
    "004_invitation_copy.sql",
  ];
  const scripts = await Promise.all(
    files.map((f) =>
      readFile(new URL("../migrations/" + f, import.meta.url), "utf8"),
    ),
  );
  await transaction(async (q) => {
    await q("select pg_advisory_xact_lock(hashtext('drevopod.migrate'))");
    await q("CREATE SCHEMA IF NOT EXISTS drevo");
    await q("REVOKE ALL ON SCHEMA drevo FROM PUBLIC");
    await q("SET LOCAL search_path TO drevo");
    await q(
      "CREATE TABLE IF NOT EXISTS versions(version int primary key,checksum text not null,applied_at timestamptz default now())",
    );
    for (const [index, sql] of scripts.entries()) {
      const version = index + 1,
        checksum = createHash("sha256")
          .update(sql.replaceAll("\r", ""))
          .digest("hex");
      const [v] = await q("select checksum from versions where version=$1", [
        version,
      ]);
      if (v && v.checksum !== checksum)
        throw Error("Applied migration was changed: " + files[index]);
      if (!v) {
        await q(sql);
        await q("insert into versions values($1,$2)", [version, checksum]);
      }
    }
    for (let r of await q(
      "select rolname from pg_roles where rolname in ('anonymous','authenticated','anon')",
    )) {
      const name = '"' + r.rolname + '"';
      await q("REVOKE ALL ON SCHEMA drevo FROM " + name);
      await q("REVOKE ALL ON ALL TABLES IN SCHEMA drevo FROM " + name);
      await q("REVOKE ALL ON ALL SEQUENCES IN SCHEMA drevo FROM " + name);
    }
  });
}
