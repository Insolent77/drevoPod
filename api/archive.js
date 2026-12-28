import {
  randomBytes,
  createHash,
  createHmac,
  timingSafeEqual,
  scrypt,
} from "node:crypto";
import { promisify } from "node:util";
import { transaction, db, connected, local, privateSQL } from "../server/db.js";
import {
  encode,
  saveImage,
  readImage,
  removeObject,
} from "../server/storage.js";
const env = process.env,
  token = () => randomBytes(32).toString("base64url"),
  digest = (s) => createHash("sha256").update(s).digest("hex");
const derive = (pw, salt) =>
  promisify(scrypt)(pw, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 192 * 1024 * 1024,
  });
async function makeHash(pw) {
  const salt = token();
  return salt + ":" + (await derive(pw, salt)).toString("hex");
}
async function verify(pw, h) {
  const [salt, hash] = h.split(":");
  return timingSafeEqual(await derive(pw, salt), Buffer.from(hash, "hex"));
}
class Fault extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}
function need(ok, msg = "Проверьте заполненные поля", status = 400) {
  if (!ok) throw new Fault(status, msg);
}
function str(v, max = 140, min = 0) {
  need(
    typeof v === "string" && v.trim().length >= min && v.trim().length <= max,
  );
  return v.trim();
}
function uuid(v) {
  need(
    typeof v === "string" &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v),
  );
  return v;
}
function year(v) {
  if (v == null || v === "") return null;
  need(/^\d{1,4}$/.test(v) && +v >= 1 && +v <= new Date().getFullYear());
  return +v;
}
function serial(x) {
  need(typeof x === "string" && /^[1-9]\d{0,17}$/.test(x));
  return x;
}
const deny = "Проверьте приглашение и данные входа";
const direct = (sql, args) => db().query(privateSQL(sql), args);
async function limit(key, max, seconds = 900) {
  const {
    rows: [r],
  } = await direct(
    `INSERT INTO drevo.limits AS l VALUES ($1,1,now()+make_interval(secs=>$2))
 ON CONFLICT(key) DO UPDATE SET hits=case when l.until_at<=now() then 1 else l.hits+1 end,
 until_at=case when l.until_at<=now() then excluded.until_at else l.until_at end returning hits`,
    [digest(key), seconds],
  );
  need(r.hits <= max, "Слишком много попыток. Попробуйте позже.", 429);
}
const setupError = "Ссылка настройки недействительна или уже использована.";
const managedOwner = () => env.DREVO_ENV === "production";
// Managed Auth expects at least eight characters. Keep longer credentials compatible.
function adminCredential(email, password) {
  if (!managedOwner() || password.length >= 8) return password;
  const key = env.DREVO_ADMIN_PEPPER;
  need(key && key.length >= 43, "Вход временно недоступен", 503);
  return createHmac("sha256", key)
    .update(JSON.stringify(["drevo-admin-v1", email, password]))
    .digest("base64url");
}
async function authenticateAdmin(b, signup = false) {
  const email = str(b.email, 254, 3).toLowerCase();
  if (local && !managedOwner()) {
    need(
      email === "admin@example.test" &&
        (await verify(b.password, env.DREVO_LOCAL_HASH)),
      deny,
      401,
    );
    return "local-demo";
  }

  const url = new URL(
    env.DREVO_AUTH_URL ||
      "https://ep-orange-lake-bgtcy90z.neonauth.c-9.eu-central-1.aws.neon.tech/neondb/auth",
  );
  need(url.protocol === "https:" && url.host.endsWith(".neon.tech"));

  if (signup)
    need(
      !/^drevo-test-\d+@example\.com$/.test(email),
      "Для рабочего сайта укажите личную почту.",
      400,
    );
  const password = adminCredential(email, b.password);
  async function request(register) {
    const r = await fetch(
      url.href.replace(/\/$/, "") +
        (register ? "/sign-up/email" : "/sign-in/email"),
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(11000),
        headers: {
          "Content-Type": "application/json",
          Origin: env.DREVO_ORIGIN || "https://drevopod.vercel.app",
        },
        body: JSON.stringify({
          email,
          password,
          rememberMe: false,
          ...(register ? { name: "Администратор" } : {}),
        }),
      },
    );
    const info = await r.json().catch(() => ({}));
    need(r.status !== 429, "Слишком много попыток. Попробуйте позже.", 429);
    need(
      r.status < 500,
      "Сервис входа временно недоступен. Повторите попытку.",
      503,
    );
    return { ok: r.ok, info };
  }
  const register = signup && b.existing !== true;
  let { ok, info } = await request(register);
  // A prior signup can exist even if the archive transaction never committed.
  // Never claim an existing ID without a fresh, successful password sign-in.
  const duplicate =
    register &&
    !ok &&
    ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "USER_ALREADY_EXISTS"].includes(
      info.code,
    );
  if (duplicate) ({ ok, info } = await request(false));
  const authenticated =
    ok &&
    info.token &&
    info.user?.id &&
    info.user.email?.toLowerCase() === email;
  if (duplicate)
    need(
      authenticated,
      "Такая почта уже зарегистрирована. Введите прежний пароль от drevoPod или выберите другую почту.",
      409,
    );
  else if (register) {
    need(
      info.code !== "INVALID_EMAIL",
      "Проверьте адрес электронной почты.",
      400,
    );
    need(
      authenticated,
      "Регистрация не завершена. Если аккаунт уже создан, выберите «У меня есть аккаунт» и введите его пароль.",
      409,
    );
  } else need(authenticated, "Проверьте почту и пароль от drevoPod.", 401);
  return info.user.id;
}
function setPending(res, s, age) {
  res.setHeader(
    "Set-Cookie",
    `${local ? "drevo-link" : "__Host-drevo-link"}=${s}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${age}${local ? "" : "; Secure"}`,
  );
}
function cookie(res, s, age) {
  setPending(res, "", 0);
  res.setHeader("Set-Cookie", [
    res.getHeader("Set-Cookie"),
    `${local ? "drevo" : "__Host-drevo"}=${s}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${age}${local ? "" : "; Secure"}`,
  ]);
}
async function setup(q, secret, lock = false) {
  need(
    managedOwner() && typeof secret === "string" && /^[\w-]{43}$/.test(secret),
    setupError,
    410,
  );
  const [row] = await q(
    "select singleton from admin_access where setup_digest=$1 and expires > clock_timestamp() and neon_id is null" +
      (lock ? " for update" : ""),
    [digest(secret)],
  );
  need(row, setupError, 410);
}
async function ownerId(q) {
  if (local && !managedOwner()) return "local-demo";
  if (!managedOwner()) return env.DREVO_ADMIN_ID;
  return (await q("select neon_id from admin_access"))[0]?.neon_id;
}
async function login(b, res) {
  const signup = b.op === "createOwner",
    admin = signup || b.op === "adminLogin";
  need(
    typeof b.password === "string" &&
      b.password.length >= 6 &&
      b.password.length <= 200,
    deny,
    401,
  );
  let authId, invite, verifiedHash;
  if (admin) {
    if (signup) {
      need(
        b.password.length <= 128 &&
          [...b.password.trim()].length >= 6 &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(b.email, 254, 3)),
        "Проверьте почту и длину пароля",
      );
    } else {
      await limit("admin:" + str(b.email, 254, 3).toLowerCase(), 10);
      authId = await authenticateAdmin(b);
    }
  } else {
    need(typeof b.token === "string" && /^[\w-]{43}$/.test(b.token), deny, 401);

    const {
      rows: [row],
    } = await direct(
      "select i.id,f.password_hash from drevo.invitations i cross join drevo.family_access f where (i.token_hash=$1 or i.copy_hash=$1) and i.revoked is null and (i.expires is null or i.expires>now())",
      [digest(b.token)],
    );
    need(row && row.id === b.invite, deny, 401);
    await limit("invite:" + row.id, 12);
    need(await verify(b.password, row.password_hash), deny, 401);
    verifiedHash = row.password_hash;
    invite = row.id;
  }
  const secret = token(),
    age = admin ? 28800 : 604800;
  const who = await transaction(async (q) => {
    let u;
    if (admin) {
      if (signup) {
        await setup(q, b.secret, true);
        authId = await authenticateAdmin(b, true);
      } else
        need(
          authId && authId === (await ownerId(q)),
          "Проверьте почту и пароль администратора",
          401,
        );
      [u] = await q(
        `insert into members(name,role,neon_id) values('Администратор','admin',$1) on conflict(neon_id) do update set neon_id=excluded.neon_id returning id,role,name`,
        [authId],
      );
      if (signup) {
        const claimed = await q(
          "update admin_access set neon_id=$1,setup_digest=null,claimed_at=now() where setup_digest=$2 and neon_id is null returning singleton",
          [authId, digest(b.secret)],
        );
        need(claimed.length, setupError, 410);
      }
    } else {
      need(
        (
          await q(
            "select 1 from family_access where password_hash=$1 for share",
            [verifiedHash],
          )
        ).length,
        deny,
        401,
      );
      const name = str(b.name, 100, 3);
      need(/\S\s+\S/.test(name), "Укажите имя и фамилию");
      need(
        (
          await q(
            "select id from invitations where id=$1 and (token_hash=$2 or copy_hash=$2) and revoked is null and (expires is null or expires>now()) for update",
            [invite, digest(b.token)],
          )
        ).length,
        deny,
        401,
      );
      [u] = await q(
        `insert into members(name,role,invite) values($1,'guest',$2) on conflict(invite) do update set invite=excluded.invite returning id,role,name`,
        [name, invite],
      );
    }
    await q("delete from sessions where expires<=now()");
    await q("delete from limits where until_at<=now()");
    await q(
      "insert into sessions(digest,member,expires) values ($1,$2,now()+make_interval(secs=>$3))",
      [digest(secret), u.id, age],
    );
    await q("insert into visits(invite,member,action) values($1,$2,'login')", [
      invite,
      u.id,
    ]);
    return u;
  });
  cookie(res, secret, age);
  return who;
}
async function identity(q, key) {
  const [u] = await q(
    `select m.id,m.name,m.role,m.invite,m.neon_id from sessions s join members m on s.member=m.id left join invitations i on i.id=m.invite
 where s.digest=$1 and s.expires>now() and (m.role='admin' or (i.id is not null and i.revoked is null and (i.expires is null or i.expires>now())))`,
    [key],
  );
  need(
    u && (u.role !== "admin" || u.neon_id === (await ownerId(q))),
    "Требуется вход",
    401,
  );
  return u;
}
async function comments(q, b) {
  return q(
    `select c.id,c.body,c.photo_id,c.created,m.name,p.title from comments c join members m on m.id=c.author join photos p on p.id=c.photo_id
 where ($1::uuid is null or c.photo_id=$1) and ($2::bigint is null or c.id<$2)
 order by c.id desc limit $3`,
    [
      b.photo ? uuid(b.photo) : null,
      b.before ? serial(b.before) : null,
      b.photo ? 50 : 15,
    ],
  );
}
async function serve(q, u, b, key) {
  switch (b.op) {
    case "session":
      if (
        (
          await q(
            `update sessions set last_seen=now() where digest=$1 and last_seen<now()-interval '30 minutes' returning member`,
            [key],
          )
        ).length
      )
        await q(
          "insert into visits(invite,member,action) values($1,$2,'visit')",
          [u.invite, u.id],
        );
      return { name: u.name, role: u.role };
    case "catalog":
      return {
        people: await q(
          "select * from people order by born nulls last,name,id",
        ),
        ties: await q("select * from ties order by a,b"),
        photos: await q(
          `select id,title,story,place,year,taken::text,tags,width,height,created,ARRAY(select person_id from photo_people where photo_id=p.id) as people from photos p order by created desc,id`,
        ),
      };
    case "image": {
      const img = await readImage(q, uuid(b.id), b.small === "1");
      need(img, "Нет снимка", 404);
      return img;
    }
    case "feed":
      return comments(q, b);
    case "post": {
      const body = str(b.body, 1200, 1),
        id = uuid(b.photo);
      await q("select pg_advisory_xact_lock(hashtext($1))", [u.id]);
      need(
        !(
          await q(
            "select 1 from comments where author=$1 and created>now()-interval '2 seconds' limit 1",
            [u.id],
          )
        ).length,
        "Подождите немного перед отправкой",
        429,
      );
      await q("insert into comments(photo_id,author,body) values ($1,$2,$3)", [
        id,
        u.id,
        body,
      ]);
      await q(
        "insert into visits(member,invite,action) values($1,$2,'comment')",
        [u.id, u.invite],
      );
      return comments(q, { photo: id });
    }
  }
  need(u.role === "admin", "Доступ только администратору", 403);
  return manage(q, b);
}
// Legacy invitations retain the original token_hash. New ones use a random
// digest as a seed. Only the server can reproduce the corresponding URL.
function invitationToken(seed) {
  const key = env.DREVO_INVITE_KEY;
  need(key && key.length >= 43, "Ключ приглашений не настроен", 503);
  return createHmac("sha256", key)
    .update("drevo-invite-v1:" + seed)
    .digest("base64url");
}
async function manage(q, b) {
  switch (b.op) {
    case "familyStatus":
      return { configured: !!(await q("select 1 from family_access")).length };
    case "familyPassword": {
      need(
        typeof b.password === "string" &&
          b.password.length <= 200 &&
          [...b.password.trim()].length >= 6,
        "Пароль от 6 до 200 символов",
      );
      await q(
        "insert into family_access(password_hash) values($1) on conflict(singleton) do update set password_hash=excluded.password_hash,changed_at=now()",
        [await makeHash(b.password)],
      );
      await q(
        "delete from sessions using members where sessions.member=members.id and members.role='guest'",
      );
      break;
    }
    case "stats":
      return q(`select i.id,i.label,i.expires,i.revoked,i.issued,m.name,
 min(moment) filter(where action='open') as first_open,max(moment) filter(where action='open') as last_open,
 count(*) filter(where action='open') as opens,count(*) filter(where action in ('login','visit')) as visits,
 count(*) filter(where action='comment') as comments,max(moment) filter(where action<>'open') as active
 from invitations i left join members m on m.invite=i.id left join visits v on v.invite=i.id group by i.id,m.id order by i.issued desc`);
    case "copyInvite": {
      const [row] = await q(
        "select token_hash,copy_hash from invitations where id=$1 and revoked is null and (expires is null or expires>clock_timestamp()) for update",
        [uuid(b.id)],
      );
      need(row, "Приглашение недействительно или истекло", 410);
      const secret = invitationToken(row.token_hash);
      const hash = digest(secret);
      if (!row.copy_hash)
        await q("update invitations set copy_hash=$2 where id=$1", [
          b.id,
          hash,
        ]);
      else
        need(
          hash === row.copy_hash,
          "Не удалось восстановить ссылку. Проверьте ключ приглашений.",
          503,
        );
      return { token: secret };
    }
    case "invite": {
      const seed = digest(token()),
        secret = invitationToken(seed),
        label = str(b.label, 120, 2);
      need(
        (await q("select 1 from family_access")).length,
        "Сначала задайте семейный пароль",
        409,
      );
      const expires = b.expires ? new Date(b.expires) : null;
      need(!expires || expires.getTime() > Date.now(), "Укажите будущую дату");
      const [r] = await q(
        "insert into invitations(label,expires,token_hash,copy_hash) values($1,$2,$3,$4) returning id",
        [label, expires, seed, digest(secret)],
      );
      return { id: r.id, token: secret };
    }
    case "revoke":
      await q(
        "update invitations set revoked=coalesce(revoked,now()) where id=$1",
        [uuid(b.id)],
      );
      await q(
        "delete from sessions using members where sessions.member=members.id and members.invite=$1",
        [b.id],
      );
      break;
    case "rotate": {
      const seed = digest(token()),
        s = invitationToken(seed);
      need(
        (
          await q(
            "update invitations set token_hash=$2,copy_hash=$3 where id=$1 and revoked is null and (expires is null or expires>now()) returning id",
            [uuid(b.id), seed, digest(s)],
          )
        ).length,
        "Ссылка недействительна",
      );
      await q(
        "delete from sessions using members where sessions.member=members.id and members.invite=$1",
        [b.id],
      );
      return { token: s, id: b.id };
    }
    case "moderate":
      await q("delete from comments where id=$1", [serial(b.id)]);
      break;
    case "person": {
      const params = [
        str(b.name, 140, 1),
        year(b.born),
        year(b.died),
        str(b.bio, 5000),
        b.portrait ? uuid(b.portrait) : null,
      ];
      if (b.id)
        await q(
          "update people set name=$1,born=$2,died=$3,bio=$4,portrait=$5 where id=$6",
          [...params, uuid(b.id)],
        );
      else
        await q(
          "insert into people(name,born,died,bio,portrait) values($1,$2,$3,$4,$5)",
          params,
        );
      break;
    }
    case "dropPerson":
      await q("delete from people where id=$1", [uuid(b.id)]);
      break;
    case "tie":
    case "untie": {
      let a = uuid(b.a),
        c = uuid(b.b);
      need(["parent", "partner"].includes(b.kind) && a !== c);
      if (b.kind === "partner" && a > c) [a, c] = [c, a];
      if (b.op === "untie") {
        await q("delete from ties where a=$1 and b=$2 and kind=$3", [
          a,
          c,
          b.kind,
        ]);
        break;
      }
      await q("select pg_advisory_xact_lock(hashtext('drevo.ties'))");
      if (b.kind === "parent")
        need(
          !(
            await q(
              `with recursive children(id) as (select $1::uuid union select b from ties join children on a=id where kind='parent') select id from children where id=$2`,
              [c, a],
            )
          ).length,
          "Связь образует цикл",
        );
      await q("insert into ties values ($1,$2,$3)", [a, c, b.kind]);
      break;
    }
    case "photo": {
      const day = b.taken ? str(b.taken, 10) : null;
      need(!day || /^\d{4}-\d\d-\d\d$/.test(day));
      const p = [
        str(b.title, 160, 1),
        str(b.story, 5000),
        str(b.place),
        year(day ? day.slice(0, 4) : b.year),
        day,
        [
          ...new Set(
            str(b.tags, 900)
              .split(",")
              .map((s) => str(s, 40))
              .filter(Boolean),
          ),
        ],
      ];
      need(Array.isArray(b.people) && b.people.length <= 200);
      const ids = b.people.map(uuid);
      let id;
      if (b.id) {
        id = uuid(b.id);
        need(
          (
            await q(
              "update photos set title=$1,story=$2,place=$3,year=$4,taken=$5,tags=$6 where id=$7 returning id",
              [...p, id],
            )
          ).length,
          "Фотография удалена",
        );
        await q("delete from photo_people where photo_id=$1", [id]);
      } else {
        const img = await encode(b.image);
        need(img, "Выберите JPEG, PNG или WebP до 2,8 МБ и 40 Мп");
        id = await saveImage(q, p, img);
      }
      await q("insert into photo_people select $1,unnest($2::uuid[])", [
        id,
        ids,
      ]);
      return { id };
    }
    case "dropPhoto": {
      const [gone] = await q(
        "delete from photos where id=$1 returning object_key,storage",
        [uuid(b.id)],
      );
      if (gone?.storage === "s3") await removeObject(gone.object_key);
      break;
    }
    default:
      need(false, "Команда не найдена", 404);
  }
  return { ok: true };
}
async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const json = (data, status = 200) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(data));
  };
  try {
    const get = req.method === "GET";
    need(get || req.method === "POST", "Недопустимый метод", 405);
    if (!get) {
      const origin = (local ? "http" : "https") + "://" + req.headers.host;
      need(
        req.headers.origin === origin &&
          (!env.DREVO_ORIGIN || origin === env.DREVO_ORIGIN) &&
          req.headers["content-type"]?.split(";")[0] === "application/json" &&
          req.headers["x-drevo"] === "1",
        "Запрос отклонён",
        403,
      );
    }
    const url = new URL(req.url, "http://localhost");
    const b = get
      ? {
          op: "image",
          id: url.searchParams.get("id"),
          small: url.searchParams.get("small"),
        }
      : req.body;
    need(b && typeof b === "object" && typeof b.op === "string");
    if (b.op === "session" && !connected())
      return json(
        {
          error: "База архива ещё не подключена.",
          preview: env.VERCEL_ENV === "preview",
        },
        503,
      );
    need(
      connected(),
      "Закрытый архив пока не подключён к базе для этого окружения.",
      503,
    );
    const s = (req.headers.cookie || "").match(
      local
        ? /(?:^|; *)drevo=([\w-]{43})(?:;|$)/
        : /(?:^|; *)__Host-drevo=([\w-]{43})(?:;|$)/,
    )?.[1];
    const key = digest(s || "");
    const pending = (req.headers.cookie || "").match(
      local
        ? /(?:^|; *)drevo-link=([\w-]{43})(?:;|$)/
        : /(?:^|; *)__Host-drevo-link=([\w-]{43})(?:;|$)/,
    )?.[1];
    if (b.op === "logout") {
      cookie(res, "", 0);
      await direct("delete from drevo.sessions where digest=$1", [key]);
      return json({});
    }
    if (
      ["open", "login", "adminLogin", "setupStatus", "createOwner"].includes(
        b.op,
      )
    ) {
      const ip = local
        ? "local"
        : req.headers["x-vercel-forwarded-for"] ||
          req.headers["x-forwarded-for"] ||
          "-";
      await limit(b.op + ":" + ip, b.op === "open" ? 60 : 20);
      if (b.op === "setupStatus") {
        await transaction((q) => setup(q, b.secret));
        return json({ ready: true });
      }
      if (b.op === "open") {
        need(
          typeof b.token === "string" && /^[\w-]{43}$/.test(b.token),
          "Некорректное приглашение",
          410,
        );
        const r = await direct(
          `insert into drevo.visits(invite,action) select id,'open' from drevo.invitations where (token_hash=$1 or copy_hash=$1) and revoked is null and (expires is null or expires>now()) returning invite`,
          [digest(b.token)],
        );
        need(r.rowCount, "Приглашение недействительно или истекло", 410);
        setPending(res, b.token, 1800);
        return json({ invite: r.rows[0].invite });
      }
      if (b.op === "login")
        need(pending, "Откройте ссылку из приглашения ещё раз.", 401);
      return json(await login({ ...b, token: pending }, res));
    }
    need(s, "Требуется вход", 401);
    if (b.op === "post") await limit("comment:" + s, 12, 60);
    const result = await transaction(async (q) =>
      serve(q, await identity(q, key), b, key),
    );
    if (Buffer.isBuffer(result)) {
      res.setHeader("Content-Type", "image/webp");
      return res.end(result);
    }
    json(result);
  } catch (e) {
    if (e instanceof Fault) return json({ error: e.message }, e.status);
    if (/^2[23]/.test(e.code))
      return json(
        {
          error:
            "Проверьте даты, связи и наличие записи. Возможно, она уже существует.",
        },
        409,
      );
    return json(
      {
        error:
          "Сервис временно недоступен. Проверьте подключение и повторите попытку.",
      },
      503,
    );
  }
}

export { handler as default, makeHash };
