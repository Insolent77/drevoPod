import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import sharp from "sharp";
import { start } from "../scripts/runtime.js";
test("Private archive, migrations, roles and invitations", async (t) => {
  const app = await start(true);
  t.after(() => app.stop());
  const { migrate } = await import("../server/db.js");
  await app
    .db()
    .query(
      "create table public.demo_comments(body text);insert into public.demo_comments values('keep');create role anonymous;create role authenticated",
    );
  await migrate();
  assert.deepEqual(
    (await app.db().query("select body from public.demo_comments")).rows,
    [{ body: "keep" }],
  );
  for (const name of ["anonymous", "authenticated"])
    assert.equal(
      (
        await app
          .db()
          .query("select has_schema_privilege($1,'drevo','USAGE') can", [name])
      ).rows[0].can,
      false,
    );
  const url = app.url + "/api/archive";
  function browser() {
    let cookie = "";
    return async (op, args = {}, code = 200, origin = app.url) => {
      const image = op === "image";
      const res = await fetch(
        url + (image ? "?id=" + args.id + "&small=" + (args.small || 0) : ""),
        {
          method: image ? "GET" : "POST",
          headers: {
            origin,
            "content-type": "application/json",
            "x-drevo": "1",
            cookie,
          },
          body: image ? undefined : JSON.stringify({ op, ...args }),
        },
      );
      assert.equal(res.status, code, op);
      assert.match(res.headers.get("cache-control"), /no-store/);
      if (res.headers.has("set-cookie")) {
        const c = res.headers.getSetCookie().at(-1);
        assert.match(c, /HttpOnly/);
        cookie = c.split(";")[0];
      }
      if (image && res.ok) {
        assert.equal(res.headers.get("content-type"), "image/webp");
        return Buffer.from(await res.arrayBuffer());
      }
      return res.json();
    };
  }
  const anon = browser(),
    admin = browser(),
    guest = browser();
  for (let action of ["catalog", "stats", "feed", "image", "invite", "photo"])
    await anon(action, {}, 401);
  await admin("adminLogin", {
    password: app.password,
    email: "admin@example.test",
  });
  await admin("stats", {}, 403, "https://other.invalid");
  const password = randomBytes(3).toString("hex");
  await admin("familyPassword", { password: "12345" }, 400);
  await admin("invite", { label: "Test guest" }, 409);
  await admin("familyPassword", { password });
  assert.equal((await admin("familyStatus")).configured, true);
  const invite = await admin("invite", { label: "Test guest" });
  const { token } = invite;
  const copy = async (id) => (await admin("copyInvite", { id })).token;
  await anon("copyInvite", { id: invite.id }, 401);
  assert.equal(await copy(invite.id), token);
  assert.equal(JSON.stringify(await admin("stats")).includes(token), false);
  await guest(
    "login",
    { invite: invite.id, password, name: "Guest Demo" },
    401,
  );
  const pending = await guest("open", { token });
  assert.equal(pending.invite, invite.id);
  await guest("catalog", {}, 401);
  await guest(
    "login",
    { name: "Guest Demo", password: "incorrect", ...pending },
    401,
  );
  const who = await guest("login", {
    name: "Guest Demo",
    password,
    ...pending,
    role: "admin",
  });
  assert.equal(who.role, "guest");
  for (let action of [
    "familyPassword",
    "familyStatus",
    "stats",
    "copyInvite",
    "invite",
    "rotate",
    "revoke",
    "moderate",
    "person",
    "tie",
    "untie",
    "dropPhoto",
    "dropPerson",
    "photo",
  ])
    await guest(action, {}, 403);
  const [stored] = (await app.db().query("select * from drevo.invitations"))
    .rows;
  assert.ok(
    !JSON.stringify(stored).includes(token) &&
      !JSON.stringify(stored).includes(password),
  );
  for (const name of ["Test A", "Test B", "Test C"])
    await admin("person", { name, bio: "" });
  const [a, b, c] = (await guest("catalog")).people.map((x) => x.id);
  await admin("tie", { a, b, kind: "parent" });
  await admin("tie", { a: b, b: c, kind: "parent" });
  await admin("tie", { a: c, b: a, kind: "parent" }, 400);
  const image = (
    await sharp({
      create: { width: 720, height: 80, channels: 3, background: "#345352" },
    })
      .jpeg()
      .toBuffer()
  ).toString("base64");
  const meta = {
    title: "Test",
    story: "",
    place: "",
    tags: "archive, demo",
    people: [a, b],
  };
  const { id } = await admin("photo", { ...meta, image });
  const other = await admin("photo", { ...meta, image });
  await admin("photo", {
    ...meta,
    id,
    title: "Updated",
    year: 1993,
    people: [c],
  });
  const edited = (await guest("catalog")).photos.find((p) => p.id === id);
  assert.deepEqual(edited.people, [c]);
  assert.equal(edited.title, "Updated");
  for (const small of [1, 0]) {
    await anon("image", { id, small }, 401);
    assert.ok((await guest("image", { id, small })).length);
  }
  const body = "<b>Example</b>";
  await guest("post", { photo: id, body });
  await guest("post", { photo: id, body }, 429);
  const [entry] = await admin("feed");
  assert.equal(entry.name, who.name);
  assert.equal(entry.body, body);
  assert.equal(entry.photo_id, id);
  assert.deepEqual(await admin("feed", { photo: other.id }), []);
  const [stat] = await admin("stats");
  assert.equal(stat.opens, "1");
  assert.equal(stat.comments, "1");
  assert.equal(stat.visits, "1");
  assert.equal(await copy(invite.id), token);
  assert.deepEqual((await admin("stats"))[0], stat);
  await guest("catalog");
  await admin("moderate", { id: entry.id });
  assert.deepEqual(await guest("feed"), []);
  const rotated = await admin("rotate", { id: invite.id });
  await guest("catalog", {}, 401);
  await anon("open", { token }, 410);
  assert.notEqual(rotated.token, token);
  assert.equal(await copy(invite.id), rotated.token);
  const again = await guest("open", { token: rotated.token });
  await guest("login", { ...again, password, name: "Guest Demo" });
  const second = await admin("invite", { label: "Second guest" });
  const secondPending = await anon("open", { token: second.token });
  await anon("login", { ...again, password, name: "Another Guest" }, 401);
  await anon("login", { ...secondPending, password, name: "Another Guest" });
  await admin("revoke", { id: invite.id });
  await admin("copyInvite", { id: invite.id }, 410);
  await guest("image", { id }, 401);
  await guest("catalog", {}, 401);
  await guest("open", { token: rotated.token }, 410);
  await anon("catalog");
  const updated = randomBytes(18).toString("hex");
  await admin("familyPassword", { password: updated });
  await anon("catalog", {}, 401);
  const next = await anon("open", { token: second.token });
  await anon("login", { ...next, password, name: "Another Guest" }, 401);
  const same = await anon("login", {
    ...next,
    password: updated,
    name: "Different Name",
  });
  assert.equal(same.name, "Another Guest");
  // A legacy invitation has only the hash of its original random token.
  const legacy = randomBytes(32).toString("base64url");
  const [oldLink] = (
    await app
      .db()
      .query(
        "insert into drevo.invitations(label,token_hash) values ('Legacy', $1) returning id",
        [createHash("sha256").update(legacy).digest("hex")],
      )
  ).rows;
  const visit = async (token) => {
    const client = browser();
    const { invite } = await client("open", { token });
    assert.equal(invite, oldLink.id);
    const account = await client("login", {
      invite,
      password: updated,
      name: "Old Guest",
    });
    return { client, account };
  };
  const first = await visit(legacy);
  const alias = await copy(oldLink.id);
  assert.equal(alias, await copy(oldLink.id));
  assert.equal((await visit(alias)).account.id, first.account.id);
  assert.equal((await visit(legacy)).account.id, first.account.id);
  await first.client("catalog");
  const replacement = await admin("rotate", { id: oldLink.id });
  assert.equal(await copy(oldLink.id), replacement.token);
  await first.client("catalog", {}, 401);
  await guest("open", { token: legacy }, 410);
  await guest("open", { token: alias }, 410);
  await app
    .db()
    .query(
      "update drevo.invitations set issued=now()-interval '2 hours',expires=now()-interval '1 hour' where id=$1",
      [oldLink.id],
    );
  await admin("copyInvite", { id: oldLink.id }, 410);
  await admin("dropPhoto", { id });
  await admin("image", { id }, 404);
  await admin("logout");
  await admin("stats", {}, 401);
  // Switch only the isolated test DB to the production sign-up path.
  process.env.DREVO_ENV = "production";
  t.after(() => {
    process.env.DREVO_ENV = "local";
  });
  const realFetch = globalThis.fetch;
  let created = 0,
    registered;
  process.env.DREVO_ADMIN_PEPPER = randomBytes(32).toString("base64url");
  t.after(() => {
    delete process.env.DREVO_ADMIN_PEPPER;
  });
  t.mock.method(globalThis, "fetch", async (address, options) => {
    if (!String(address).startsWith("https://"))
      return realFetch(address, options);
    const { email, password } = JSON.parse(options.body);
    if (password.length < 8) return Response.json({}, { status: 400 });
    if (address.endsWith("/sign-up/email")) {
      if (email === "old@example.test")
        return Response.json(
          { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" },
          { status: 422 },
        );
      if (email === "used@example.test")
        return Response.json({ user: { id: "fake", email }, token: null });
      registered = password;
      created++;
    } else if (
      email === "old@example.test" &&
      password !== "existing-test-password"
    ) {
      return Response.json(
        { code: "INVALID_EMAIL_OR_PASSWORD" },
        { status: 401 },
      );
    } else if (email === "owner@example.test" && registered !== password) {
      return Response.json({}, { status: 401 });
    }
    return Response.json({
      user: {
        id: email === "owner@example.test" ? "new-owner" : "stranger",
        email,
      },
      token: "mock",
    });
  });
  const setup = browser(),
    secret = randomBytes(32).toString("base64url");
  const input = {
    secret,
    email: "owner@example.test",
    password: randomBytes(3).toString("hex"),
  };
  await setup("createOwner", input, 410);
  await app
    .db()
    .query(
      "insert into drevo.admin_access(setup_digest,expires) values ($1,now()-interval '1 minute')",
      [createHash("sha256").update(secret).digest("hex")],
    );
  await setup("setupStatus", { secret }, 410);
  await app
    .db()
    .query("update drevo.admin_access set expires=now()+interval '1 hour'");
  await setup("setupStatus", { secret });
  await setup("createOwner", { ...input, password: "12345" }, 401);
  await setup(
    "createOwner",
    { ...input, secret: randomBytes(32).toString("base64url") },
    410,
  );
  await setup("createOwner", { ...input, email: "used@example.test" }, 409);
  const old = {
    ...input,
    email: "old@example.test",
    password: "existing-test-password",
  };
  await setup("createOwner", { ...old, password: "wrong-password" }, 409);
  await setup(
    "createOwner",
    { ...old, existing: true, password: "wrong-password" },
    401,
  );
  await setup("setupStatus", { secret });
  assert.equal(created, 0);
  assert.equal((await setup("createOwner", input)).role, "admin");
  await setup("stats");
  await anon("createOwner", input, 410);
  await anon("setupStatus", { secret }, 410);
  assert.equal(created, 1);
  assert.equal(registered.length, 43);
  await setup("logout");
  await setup("adminLogin", { ...input, email: "stranger@example.test" }, 401);
  await setup("adminLogin", { ...input, password: "wrong!" }, 401);
  await setup("adminLogin", input);
  await setup("stats");
  assert.equal(
    (await app.db().query("select setup_digest from drevo.admin_access"))
      .rows[0].setup_digest,
    null,
  );
  for (const existing of [true, false]) {
    // Reissue only inside the disposable local cluster to exercise both paths.
    await app
      .db()
      .query(
        "update drevo.admin_access set neon_id=null,claimed_at=null,setup_digest=$1",
        [createHash("sha256").update(secret).digest("hex")],
      );
    assert.equal(
      (await setup("createOwner", { ...old, existing })).role,
      "admin",
    );
    await setup("stats");
    await anon("createOwner", old, 410);
    await setup("logout");
    await setup("adminLogin", old);
    await setup("stats");
  }
  assert.equal(created, 1);
});
