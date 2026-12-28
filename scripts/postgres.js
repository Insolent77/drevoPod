import EmbeddedPostgres from "embedded-postgres";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
export async function boot(test = false) {
  if (process.env.VERCEL) throw Error("Local only");
  const dir = path.resolve(
      ".local",
      test ? "spec-" + randomBytes(5).toString("hex") : "development",
    ),
    databaseDir = path.join(dir, "pgdata");
  fs.mkdirSync(dir, { recursive: true });
  const key = path.join(dir, "dbkey");
  if (!fs.existsSync(key))
    fs.writeFileSync(key, randomBytes(32).toString("hex"), { mode: 0o600 });
  const inviteKey = path.join(dir, "invitekey");
  if (!fs.existsSync(inviteKey))
    fs.writeFileSync(inviteKey, randomBytes(32).toString("base64url"), {
      mode: 0o600,
    });
  process.env.DREVO_INVITE_KEY = fs.readFileSync(inviteKey, "utf8");
  const password = fs.readFileSync(key, "utf8"),
    port = test ? 56217 : 56218;
  Object.assign(process.env, {
    DREVO_LOCAL: "1",
    DREVO_ENV: "local",
    DREVO_DATABASE_URL:
      "postgres://postgres:" + password + "@127.0.0.1:" + port + "/postgres",
    DREVO_BUCKET: "",
  });
  const pg = new EmbeddedPostgres({
    databaseDir,
    port,
    user: "postgres",
    password,
    persistent: true,
    authMethod: "scram-sha-256",
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-h", "127.0.0.1"],
    onLog: (s) => {
      if (/FATAL|ERROR|could not|denied/i.test(s)) console.error(s);
    },
    onError: () => {},
  });
  if (!fs.existsSync(path.join(databaseDir, "PG_VERSION")))
    await pg.initialise();
  await pg.start();
  return pg;
}
