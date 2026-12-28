import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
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
        const c = res.headers.get("set-cookie");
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
  const password = randomBytes(22).toString("hex");
  const invite = await admin("invite", { label: "Test guest", password });
  const { token } = invite;
  await anon("open", { token });
  await guest(
    "login",
    { name: "Guest Demo", password: "incorrect", token },
    401,
  );
  const who = await guest("login", {
    name: "Guest Demo",
    password,
    token,
    role: "admin",
  });
  assert.equal(who.role, "guest");
  for (let action of [
    "stats",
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
  await admin("moderate", { id: entry.id });
  assert.deepEqual(await guest("feed"), []);
  const rotated = await admin("rotate", { id: invite.id });
  await guest("catalog", {}, 401);
  await anon("open", { token }, 410);
  await guest("login", { token: rotated.token, password, name: "Guest Demo" });
  await admin("revoke", { id: invite.id });
  await guest("image", { id }, 401);
  await guest("catalog", {}, 401);
  await guest(
    "login",
    { token: rotated.token, name: "Guest Demo", password },
    401,
  );
  await admin("dropPhoto", { id });
  await admin("image", { id }, 404);
  await admin("logout");
  await admin("stats", {}, 401);
});
