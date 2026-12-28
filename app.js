if (location.hostname === "insolent77.github.io")
  location.replace("./demo.html");
const $ = (s) => document.querySelector(s),
  main = $("main"),
  modal = $("dialog"),
  head = $("header");
const esc = (v) =>
  String(v ?? "").replace(
    /[<>"'&]/g,
    (k) =>
      ({ "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "&": "&amp;" })[
        k
      ],
  );
const logo =
  '<span class="brand"><img src="mark.svg" width="40" height="40" alt="">drevoPod</span>';
const date = (x) =>
  x
    ? new Date(x).toLocaleString("ru-RU", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
const image = (id, small = true) => `/api/archive?id=${id}&small=${+small}`;
const initial = (s) =>
  esc(
    s
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((x) => x[0])
      .join(""),
  );
const badge = (s) => `<span class="avatar">${initial(s)}</span>`;
const wait = '<p class="empty" role="status">Загружаем…</p>';
const empty = (msg) => `<p class="empty">${esc(msg)}</p>`;
const actionIcons = {
  copyInvite:
    '<rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M15 5V4.5A1.5 1.5 0 0 0 13.5 3h-9A1.5 1.5 0 0 0 3 4.5v9A1.5 1.5 0 0 0 4.5 15H5"/>',
  familyPassword: document.querySelector(".manager svg").innerHTML,
  rotate:
    '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19"/>',
  refresh:
    '<path d="M21 5v6h-6M3 19v-6h6M4 9a8 8 0 0 1 14-3l3 5M3 13l3 5a8 8 0 0 0 14-3"/>',
};
const btn = (a, t, id = "", cls = "soft") =>
  `<button type="button" class="${cls}" data-act="${a}" data-id="${esc(id)}">${actionIcons[a] ? `<svg class="act-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${actionIcons[a]}</svg>` : ""}${t}</button>`;
const field = (label, k, v = "", type = "text", opts = "") =>
  `<label>${label}<input type="${type}" name="${k}" value="${esc(v)}" ${opts}></label>`;
const area = (label, k, v = "") =>
  `<label>${label}<textarea maxlength="5000" rows="3" name="${k}">${esc(v)}</textarea></label>`;
const options = (all, id) =>
  all
    .map(
      (p) =>
        `<option value="${p.id}" ${id === p.id ? "selected" : ""}>${esc(p.name || p.title)}</option>`,
    )
    .join("");
let me,
  data,
  route = "",
  invitation = "",
  notice,
  timer,
  epoch = 0,
  layoutWatch,
  tab = "people",
  gallery = { q: "", person: "", from: "", to: "", sort: "new" },
  feed = [],
  thread = [],
  scrolls = new Map(),
  sequence = 0,
  treeView,
  adminLink = "",
  moreFeed = true;
const admin = () => me?.role === "admin",
  person = (id) => data.people.find((p) => p.id === id),
  photo = (id) => data.photos.find((p) => p.id === id);
function toast(s) {
  clearTimeout(notice);
  $("#toast").textContent = s;
  $("#toast").hidden = false;
  notice = setTimeout(() => ($("#toast").hidden = true), 3600);
}
async function api(op, args = {}) {
  const r = await fetch("/api/archive", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Drevo": "1" },
    body: JSON.stringify({ ...args, op }),
  });
  const v = await r
    .json()
    .catch(() => ({ error: "Сервер не ответил. Повторите попытку." }));
  if (!r.ok) {
    if (r.status === 401 && me) {
      lock();
      entry(false, "Сессия истекла или приглашение отозвано.");
    }
    throw Object.assign(Error(v.error), {
      status: r.status,
      preview: v.preview,
    });
  }
  return v;
}
function lock() {
  epoch++;
  clearTimeout(timer);
  layoutWatch?.disconnect();
  modal.close();
  modal.innerHTML = head.innerHTML = main.innerHTML = "";
  head.hidden = true;
  delete main.dataset.view;
  me = data = treeView = null;
  feed = [];
  thread = [];
  gallery = { q: "", person: "", from: "", to: "", sort: "new" };
  scrolls.clear();
  adminLink = invitation = "";
  tab = "people";
}
const welcome = main.querySelector(".welcome");
const bookplate = `<div class="bookplate"><span>Семейный архив</span> · ${esc(welcome.querySelector("h1").textContent)}</div>`;
function entry(isAdmin = false, msg = "") {
  document.title = "drevoPod · Семейный архив";
  if (!isAdmin && !invitation) {
    const landing = welcome.cloneNode(true);
    landing.querySelector(".error").textContent = msg;
    main.replaceChildren(landing);
    return;
  }
  main.innerHTML = `<div class="entry gateway"><div class="entry-top">${logo}</div>
    <section class="gate"><form id="login"></form></section></div>`;
  const label = isAdmin ? "Вход для администратора" : "Личное приглашение";
  const description = isAdmin
    ? "Используйте личный аккаунт администратора."
    : "Введите имя, фамилию и общий пароль семьи.";
  const inputs = isAdmin
    ? field(
        "Электронная почта",
        "email",
        "",
        "email",
        'required autocomplete="username"',
      )
    : field(
        "Имя и фамилия",
        "name",
        "",
        "text",
        'required maxlength="100" placeholder="Например, Анна Петрова" autocomplete="name"',
      );
  const fields =
    inputs +
    field(
      isAdmin ? "Пароль" : "Семейный пароль",
      "password",
      "",
      "password",
      'required minlength="6" maxlength="200" autocomplete="current-password"',
    );
  $("#login").innerHTML =
    `<small>ЗАКРЫТЫЙ АРХИВ</small><h2>${label}</h2><p>${description}</p>${fields}<p class="error" role="alert">${esc(msg)}</p><button class="primary">Войти в архив →</button>
 <p class="fine">Администратор видит время открытий приглашения и посещений, а также число комментариев.</p>
 ${invitation ? "" : btn("guest", "Назад", "", "link")}`;

  $("#login").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target,
      b = Object.fromEntries(new FormData(f)),
      submit = f.querySelector(".primary");
    submit.disabled = true;
    f.querySelector(".error").textContent = "";
    try {
      const response = await api(isAdmin ? "adminLogin" : "login", {
        email: b.email,
        invite: invitation,
        name: b.name,
        password: b.password,
      });
      if (!f.isConnected) return;
      me = response;
      invitation = "";
      await mount();
    } catch (err) {
      submit.disabled = false;
      f.querySelector(".error").textContent = err.message;
    }
  };
}
async function setupOwner() {
  const secret = location.hash.slice("#setup=".length),
    version = epoch;
  history.replaceState(null, "", location.pathname);
  main.innerHTML = wait;
  try {
    await api("setupStatus", { secret });
    if (version !== epoch) return;
  } catch (err) {
    if (version === epoch) entry(true, err.message);
    return;
  }
  entry(true);
  const f = $("#login");
  f.innerHTML =
    "<small>ПЕРВЫЙ ВХОД</small><h2>Настройка администратора</h2><p id=ownerHint>Укажите свою почту и придумайте пароль. Для почты, уже зарегистрированной в drevoPod, введите прежний пароль.</p><button id=ownerMode class=link type=button>У меня есть аккаунт</button>" +
    field(
      "Электронная почта",
      "email",
      "",
      "email",
      'required autocomplete="username" maxlength="254"',
    ) +
    field(
      "Пароль · от 6 символов",
      "password",
      "",
      "password",
      'required autocomplete="new-password" minlength="6" maxlength="128"',
    ) +
    field(
      "Повторите пароль",
      "repeat",
      "",
      "password",
      'required autocomplete="new-password" minlength="6" maxlength="128"',
    ) +
    '<p class="error" role="alert"></p><button class="primary">Настроить и войти →</button><p class="fine">Ссылка сработает один раз. При повторном входе выберите «Вход для администратора».</p>';
  let existing = false;
  const mode = f.querySelector("#ownerMode"),
    submit = f.querySelector(".primary");
  mode.onclick = () => {
    existing = !existing;
    mode.textContent = existing
      ? "Создать новый аккаунт"
      : "У меня есть аккаунт";
    f.querySelector("#ownerHint").textContent = existing
      ? "Введите почту и пароль, с которыми вы раньше входили в drevoPod. После проверки эта запись станет администратором."
      : "Укажите свою почту и придумайте пароль. Если почта уже зарегистрирована, понадобится прежний пароль.";
    const { repeat, password } = f.elements;
    repeat.disabled = existing;
    repeat.closest("label").hidden = existing;
    password.autocomplete = existing ? "current-password" : "new-password";
    password.value = repeat.value = "";
    f.querySelector(".error").textContent = "";
    password.focus();
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const { email, password, repeat } = Object.fromEntries(new FormData(f));
    const error = f.querySelector(".error"),
      button = submit;
    if ([...password.trim()].length < 6) {
      error.textContent =
        "Введите не менее 6 символов без учёта пробелов по краям";
      return;
    }
    if (!existing && password !== repeat) {
      error.textContent = "Пароли не совпадают";
      return;
    }
    error.textContent = "";
    mode.disabled = button.disabled = true;
    try {
      const account = await api("createOwner", {
        secret,
        email,
        password,
        existing,
      });
      if (!f.isConnected) return;
      f.reset();
      me = account;
      tab = "invites";
      history.replaceState(null, "", "#admin");
      await mount();
    } catch (err) {
      if (err.status === 410) return entry(true, err.message);
      error.textContent = err.message;
      mode.disabled = button.disabled = false;
    }
  };
}
async function boot() {
  if (location.hash.startsWith("#setup=")) return setupOwner();
  if (location.hash.startsWith("#invite=")) {
    const ticket = location.hash.slice(8),
      version = epoch;
    main.innerHTML = wait;
    try {
      const result = await api("open", { token: ticket });
      if (version !== epoch) return;
      invitation = result.invite;
      history.replaceState({ pending: invitation }, "", location.pathname);
      entry();
    } catch (e) {
      if (version !== epoch) return;
      if (e.status === 410) history.replaceState(null, "", location.pathname);
      entry(false, e.message);
    }
    return;
  }
  if (history.state?.pending && !location.hash) {
    invitation = history.state.pending;
    entry();
    return;
  }
  try {
    me = await api("session");
    await mount();
  } catch (e) {
    if (
      main.querySelector(".gateway") ||
      (e.status === 401 && welcome.isConnected)
    )
      return;
    entry(false, e.status === 401 ? "" : e.message);
    if (e.preview)
      $("#login").innerHTML =
        '<small>ТЕСТОВАЯ ВЕТКА</small><h2>Семейный архив</h2><p>База для этой версии ещё не подключена. Посмотрите, как выглядят страницы на тестовых данных.</p><a class="primary" href="/review/">Открыть обзор →</a>';
  }
}
const pages = {
  tree: "Древо",
  archive: "Фотоархив",
  feed: "Живая лента",
  admin: "Управление",
};
async function mount() {
  head.hidden = false;
  head.innerHTML = `<a href="#tree">${logo}</a><nav>${Object.entries(pages)
    .filter(([k]) => k !== "admin" || admin())
    .map(([k, t]) => `<a data-nav="${k}" href="#${k}">${t}</a>`)
    .join(
      "",
    )}</nav><div class="user" title="${esc(me.name)}">${badge(me.name)}${btn("exit", "Выйти", "", "link")}</div>`;
  history.replaceState({ key: ++sequence }, "");
  await render(true);
}
function jump(to, replace = false) {
  if (history.state) scrolls.set(history.state.key, scrollY);
  history[replace ? "replaceState" : "pushState"](
    { key: ++sequence, parent: !replace && to.startsWith("photo/") },
    "",
    "#" + to,
  );
  render();
}
history.scrollRestoration = "manual";
window.onpopstate = () => {
  if (me) render(false, true);
};
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (a && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    jump(a.hash.slice(1));
  }
});
async function render(refresh = false, back = false) {
  const v = ++epoch;
  modal.close();
  modal.innerHTML = "";
  layoutWatch?.disconnect();
  clearTimeout(timer);
  let [page, id] = location.hash.slice(1).split("/");
  if ((!pages[page] && page !== "photo") || (page === "admin" && !admin()))
    page = "tree";
  route = page;
  main.dataset.view = page;
  for (const a of head.querySelectorAll("nav a")) {
    const active = a.dataset.nav === (page === "photo" ? "archive" : page);
    a.classList.toggle("on", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  document.title = (pages[page] || "Фотоархив") + " · drevoPod";
  main.innerHTML = wait;
  window.scrollTo(0, 0);
  try {
    if (!data || refresh || (page === "photo" && !photo(id))) {
      const d = await api("catalog");
      if (v !== epoch) return;
      data = d;
    }
    if (page === "tree") tree();
    if (page === "archive") archive();
    if (page === "photo") await detail(id, v);
    if (page === "feed") await timeline(v);
    if (page === "admin") await management(v);
    if (v === epoch && back)
      requestAnimationFrame(() =>
        window.scrollTo(0, scrolls.get(history.state?.key) || 0),
      );
  } catch (err) {
    if (v === epoch)
      main.innerHTML =
        empty(err.message) + btn("refresh", "Повторить", "", "center soft");
  }
}
function dialog(title, html) {
  modal.className = "";
  modal.innerHTML = `<div class="row"><h2>${esc(title)}</h2>${btn("close", "×", "", "circle")}</div>${html}`;
  if (!modal.open) modal.showModal();
}
const years = (p) =>
  [p.born, p.died].filter(Boolean).join(" — ") || "Годы неизвестны";
function profile(id) {
  const p = person(id);
  const relations = data.ties
    .filter((t) => [t.a, t.b].includes(id))
    .map((t) => {
      let x = person(t.a === id ? t.b : t.a);
      return btn(
        "profile",
        `${t.kind === "partner" ? "Пара" : t.b === id ? "Родитель" : "Ребёнок"} · ${esc(x.name)}`,
        x.id,
      );
    });
  dialog(
    p.name,
    `${p.portrait ? `<img class="portrait" src="${image(p.portrait)}" alt="">` : ""}<p>${years(p)}</p><p class="prose">${esc(p.bio)}</p><div class="wrap">${relations.join("")}</div><hr><div class="wrap">${btn("byPerson", "Фотографии · " + data.photos.filter((x) => x.people.includes(id)).length, id, "primary")}${admin() ? btn("editPerson", "Изменить", id) : ""}</div>`,
  );
}
function tree() {
  main.innerHTML = `<div class="treepage"><div class="row caption"><div>${bookplate}<h1>Семейное древо</h1><p>${data.people.length} чел. · ${data.ties.length} связей</p></div><select id="findPerson" aria-label="Найти человека"><option value="">Найти человека</option>${options(data.people)}</select></div><div id="canvas"><div id="world"></div></div><div class="treebar">${btn("minus", "−")}${btn("fit", "100%")}${btn("plus", "+")}</div><span class="hint">Перемещайте древо и нажимайте на имена</span></div>`;
  const c = $("#canvas"),
    w = $("#world");
  if (!data.people.length) {
    treeView = null;
    w.innerHTML =
      empty("В древе пока нет записей.") +
      (admin() ? btn("editPerson", "Добавить человека", "", "primary") : "");
    return;
  }
  let depth = new Map(data.people.map((p) => [p.id, 0]));
  const parents = data.ties.filter((t) => t.kind === "parent");
  for (let i = 0; i < data.people.length; i++) {
    let changed = false;
    for (const { a, b } of parents)
      if (depth.get(b) <= depth.get(a)) {
        depth.set(b, depth.get(a) + 1);
        changed = true;
      }
    if (!changed) break;
  }
  for (const t of data.ties.filter((t) => t.kind === "partner")) {
    const h = Math.max(depth.get(t.a), depth.get(t.b));
    for (const id of [t.a, t.b])
      if (!parents.some((p) => p.a === id && depth.get(p.b) <= h))
        depth.set(id, h);
  }
  const rows = Array.from(
    { length: Math.max(...depth.values()) + 1 },
    () => [],
  );
  for (const p of data.people) rows[depth.get(p.id)].push(p);
  const W = Math.max(...rows.map((r) => r.length)) * 258,
    H = rows.length * 176 - 64,
    pos = {};
  let cards = "",
    paths = "";
  rows.forEach((row, n) => {
    const remaining = new Set(row.map((p) => p.id)),
      order = [];
    for (const p of row)
      if (remaining.delete(p.id)) {
        order.push(p);
        for (const t of data.ties.filter(
          (t) => t.kind === "partner" && (t.a === p.id || t.b === p.id),
        )) {
          let id = t.a === p.id ? t.b : t.a;
          if (remaining.delete(id)) order.push(person(id));
        }
      }
    order.forEach((p, i) => {
      const x = W / 2 + (i - (row.length - 1) / 2) * 258,
        y = n * 176 + 56;
      pos[p.id] = { x, y };
      cards += `<button class="node" data-act="profile" data-id="${p.id}" style="left:${x - 112}px;top:${y - 48}px">${p.portrait ? `<img src="${image(p.portrait)}" alt="">` : badge(p.name)}<span>${esc(p.name)}<small>${years(p)}</small></span></button>`;
    });
  });
  for (const t of data.ties) {
    let a = pos[t.a],
      b = pos[t.b];
    const mid = (b.y + a.y) / 2;
    if (t.kind === "partner") {
      let d =
        a.y === b.y && Math.abs(a.x - b.x) <= 258
          ? `M${a.x} ${a.y}H${b.x}`
          : `M${a.x} ${a.y - 47}V${a.y - 61}H${b.x}V${b.y - 47}`;
      paths += `<path d="${d}" stroke="#b58355" stroke-dasharray="4 3"/>`;
    } else
      paths += `<path d="M${a.x} ${a.y + 47}V${mid}H${b.x}V${b.y - 47}"/><circle cx="${b.x}" cy="${mid}" r="3" fill="#557463"/>`;
  }
  w.innerHTML =
    `<svg width="${W}" height="${H}" fill="none" stroke="#6e8672" stroke-width="1.9">${paths}</svg>` +
    cards;
  let z = 1,
    x,
    y,
    start = {},
    drag = false;
  const draw = () => {
    w.style.transform = `translate(${x}px,${y}px) scale(${z})`;
    $("[data-act=fit]").textContent = Math.round(z * 100) + "%";
  };
  const fit = () => {
    z = Math.min(1.13, (c.clientWidth - 24) / W, (c.clientHeight - 70) / H);
    x = (c.clientWidth - W * z) / 2;
    y = (c.clientHeight - H * z) / 2 - 12;
    draw();
  };
  const scale = (k, X = c.clientWidth / 2, Y = c.clientHeight / 2) => {
    const a = Math.max(0.08, Math.min(3, z * k));
    x = X - ((X - x) * a) / z;
    y = Y - ((Y - y) * a) / z;
    z = a;
    draw();
  };
  treeView = { fit, scale };
  fit();
  let width = c.clientWidth;
  layoutWatch = new ResizeObserver(() => {
    if (width === c.clientWidth) return;
    width = c.clientWidth;
    fit();
  });
  layoutWatch.observe(c);
  $("#findPerson").onchange = (e) => {
    let p = pos[e.target.value];
    if (!p) return fit();
    z = 1;
    x = c.clientWidth / 2 - p.x;
    y = c.clientHeight / 2 - p.y;
    draw();
  };
  c.onwheel = (e) => {
    e.preventDefault();
    const r = c.getBoundingClientRect();
    scale(Math.exp(-e.deltaY * 0.0017), e.clientX - r.left, e.clientY - r.top);
  };
  let pts = new Map();
  function point() {
    let [a, b] = [...pts.values()];
    return b
      ? {
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          d: Math.hypot(a.x - b.x, a.y - b.y),
        }
      : a;
  }
  c.onpointerdown = (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    start = point();
    drag = pts.size > 1;
    e.target.setPointerCapture(e.pointerId);
  };
  c.onpointermove = (e) => {
    if (!pts.has(e.pointerId)) return;
    let a = point();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    let b = point();
    if (Math.hypot(start.x - b.x, start.y - b.y) > 4) drag = true;
    if (drag) {
      if (a.d && b.d) {
        let r = c.getBoundingClientRect();
        scale(b.d / a.d, a.x - r.left, a.y - r.top);
      }
      x += b.x - a.x;
      y += b.y - a.y;
      draw();
    }
  };
  c.onpointerup = c.onpointercancel = (e) => pts.delete(e.pointerId);
  c.onclick = (e) => {
    if (drag && e.detail) e.stopPropagation();
  };
}
const norm = (s) => s.toLowerCase().replaceAll("ё", "е").trim();
const photoDate = (p) =>
  p.taken
    ? new Date(p.taken + "T12:00:00").toLocaleDateString("ru-RU", {
        dateStyle: "long",
      })
    : p.year || "Без даты";
function grid(items) {
  const box = $("#grid");
  layoutWatch?.disconnect();
  if (!box) return;
  if (!items.length) {
    box.innerHTML = empty(
      data.photos.length
        ? "Совпадений нет. Измените условия поиска."
        : "Фотографий пока нет.",
    );
    return;
  }
  let last = 0;
  const layout = () => {
    let n = Math.max(2, Math.min(6, Math.floor((box.clientWidth + 14) / 235)));
    if (last === n) return;
    last = n;
    const heights = Array(n).fill(0),
      cols = Array(n).fill("");
    for (const p of items) {
      const j = heights.indexOf(Math.min(...heights));
      cols[j] +=
        `<a href="#photo/${p.id}" class="pin"><img src="${image(p.id)}" width="${p.width}" height="${p.height}" loading="lazy" decoding="async" alt="${esc(p.title)}"><div><strong>${esc(p.title)}</strong><small>${esc([p.place, p.year].filter(Boolean).join(" · "))}</small></div></a>`;
      heights[j] += p.height / p.width + (60 * n) / box.clientWidth;
    }
    box.innerHTML = cols.map((h) => `<div>${h}</div>`).join("");
  };
  layout();
  layoutWatch = new ResizeObserver(layout);
  layoutWatch.observe(box);
}
function archive() {
  main.innerHTML = `<section class="page album">${bookplate}<div class="row"><h1>Фотоархив</h1>${admin() ? btn("editPhoto", "＋ Добавить", "", "primary") : ""}</div>
 <div class="filters"><input type="search" id="q" placeholder="Поиск по людям, местам и тегам" aria-label="Поиск" value="${esc(gallery.q)}">
 <select aria-label="Человек" id="person"><option value="">Все люди</option>${options(data.people, gallery.person)}</select>
 <span><input id="from" type="number" placeholder="Год от" aria-label="Год от" value="${esc(gallery.from)}"> — <input id="to" type="number" placeholder="До" aria-label="Год до" value="${esc(gallery.to)}"></span>
 <select id="sort" aria-label="Сортировка"><option value="new">По добавлению</option><option value="down">Сначала новые</option><option value="up">Сначала старые</option></select></div>
 <div class="row count"><small id="count"></small>${btn("reset", "Сбросить фильтры", "", "link")}</div><div id="grid"></div></section>`;
  $("#sort").value = gallery.sort;
  function update() {
    const tokens = norm(gallery.q).split(/\s+/);
    const all = data.photos.filter((p) => {
      if (gallery.person && !p.people.includes(gallery.person)) return false;
      if (
        (gallery.from && !(p.year >= +gallery.from)) ||
        (gallery.to && (!p.year || p.year > +gallery.to))
      )
        return false;
      const s = norm(
        [
          p.title,
          p.story,
          p.year,
          p.taken,
          p.place,
          ...p.tags,
          ...p.people.map((id) => person(id)?.name),
        ].join(" "),
      );
      return tokens.every((t) => s.includes(t));
    });
    if (gallery.sort !== "new")
      all.sort((a, b) =>
        !a.year
          ? 1
          : !b.year
            ? -1
            : (a.year - b.year ||
                String(a.taken).localeCompare(String(b.taken))) *
              (gallery.sort === "up" ? 1 : -1),
      );
    $("#count").textContent = `Снимков · ${all.length}`;
    grid(all);
  }
  $(".filters").oninput = (e) => {
    gallery[e.target.id] = e.target.value;
    update();
  };
  update();
}
function similar(p) {
  const score = (x) =>
    100000 * x.people.filter((id) => p.people.includes(id)).length +
    10000 * Number(!!p.place && norm(x.place) === norm(p.place)) +
    100 * Number((p.year && x.year && Math.abs(x.year - p.year) <= 5) || 0) +
    x.tags.filter((t) => p.tags.map(norm).includes(norm(t))).length;
  return data.photos
    .filter((x) => x.id !== p.id)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 30);
}
function comment(c, linked) {
  return `<article class="comment">${badge(c.name)}<div><b>${esc(c.name)}</b><small>${date(c.created)}</small><p class="prose">${esc(c.body)}</p>${linked ? `<a href="#photo/${c.photo_id}">${esc(c.title)} ↗</a>` : ""}${admin() ? btn("moderate", "Удалить", c.id, "link red") : ""}</div>${linked ? `<a href="#photo/${c.photo_id}"><img width="90" height="90" loading="lazy" src="${image(c.photo_id)}" alt="${esc(c.title)}"></a>` : ""}</article>`;
}
function drawThread() {
  $("#messages").innerHTML =
    thread.map((c) => comment(c, false)).join("") ||
    '<p class="muted">Первый комментарий может быть вашим.</p>';
  if (thread.length && thread.length % 50 === 0)
    $("#messages").insertAdjacentHTML(
      "beforeend",
      btn("older", "Показать ещё", thread[0].photo_id),
    );
}
async function detail(id, v) {
  const p = photo(id);
  if (!p) {
    main.innerHTML =
      empty("Снимок недоступен") +
      btn("refresh", "Обновить", "", "soft center");
    return;
  }
  main.innerHTML = `<section class="page"><div class="row back">${btn("back", "← Назад", "", "link")}<div class="wrap">${btn("share", "Скопировать ссылку")}${admin() ? btn("editPhoto", "Изменить", id) : ""}</div></div>
 <div class="detail"><button class="big" data-act="zoom" data-id="${id}" aria-label="Увеличить фотографию"><img src="${image(id, false)}" alt="${esc(p.title)}"><span>⤢</span></button>
 <div class="meta"><small>${esc([photoDate(p), p.place].filter(Boolean).join(" · "))}</small><h2>${esc(p.title)}</h2><p class="prose">${esc(p.story)}</p>
 <div class="wrap">${p.people.map((k) => btn("profile", esc(person(k)?.name), k)).join("")}</div>
 <div class="wrap">${p.tags.map((t) => btn("tag", "#" + esc(t), t, "link")).join("")}</div>
 <h3>Комментарии</h3><div id="messages">${wait}</div>
 <form id="post"><textarea rows="2" required maxlength="1200" aria-label="Комментарий" placeholder="Что вы помните об этом снимке?"></textarea><button class="primary">Отправить</button></form></div></div>
 <h2 class="others">Другие фотографии</h2><div id="grid"></div></section>`;
  const more = similar(p);
  if (more.length) grid(more);
  else $(".others").hidden = true;
  const f = $("#post");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const input = f.querySelector("textarea");
    f.querySelector("button").disabled = true;
    try {
      const result = await api("post", { photo: id, body: input.value });
      if (v !== epoch) return;
      thread = result;
      drawThread();
      input.value = "";
      $("#messages").scrollTop = 0;
      toast("Комментарий добавлен");
    } catch (err) {
      toast(err.message);
    } finally {
      f.querySelector("button").disabled = false;
    }
  };
  const r = await api("feed", { photo: id });
  if (v === epoch) {
    thread = r;
    drawThread();
  }
}
function drawFeed() {
  $("#stream").innerHTML =
    feed.map((c) => comment(c, true)).join("") ||
    empty("Пока нет комментариев.");
  $("#moreFeed").hidden = !moreFeed;
}
async function timeline(v) {
  main.innerHTML = `<section class="page narrow">${bookplate}<div class="row"><h1>Живая лента</h1>${btn("refresh", "Обновить")}</div><p class="live" id="live">Новые комментарии появляются автоматически</p><div id="stream">${wait}</div><div id="moreFeed" hidden>${btn("more", "Показать ещё", "", "center soft")}</div></section>`;
  const all = await api("feed");
  if (v !== epoch) return;
  feed = all;
  moreFeed = all.length === 15;
  drawFeed();
  timer = setTimeout(() => poll(v), 60000);
}
async function poll(v) {
  if (v !== epoch || route !== "feed" || document.hidden) return;
  try {
    const top = await api("feed");
    if (v !== epoch) return;
    if (
      top.map((x) => x.id).join() !=
      feed
        .slice(0, 15)
        .map((x) => x.id)
        .join()
    ) {
      feed = top;
      moreFeed = top.length === 15;
      drawFeed();
    }
    $("#live").textContent =
      "Обновлено в " + new Date().toLocaleTimeString("ru-RU");
  } catch {
    if (v === epoch)
      $("#live").textContent = "Связь прервалась. Повторим через минуту.";
  }
  if (v === epoch) timer = setTimeout(() => poll(v), 60000);
}
window.addEventListener("hashchange", () => {
  if (
    location.hash.startsWith("#invite=") ||
    location.hash.startsWith("#setup=")
  ) {
    lock();
    boot();
  }
});
document.addEventListener("visibilitychange", () => {
  if (!me) return;
  clearTimeout(timer);
  if (!document.hidden) {
    if (route === "feed") poll(epoch);
    else api("session").catch(() => {});
  }
});
const tabs = {
  people: "Люди",
  ties: "Связи",
  photos: "Фотографии",
  comments: "Комментарии",
  invites: "Приглашения",
};
async function management(v) {
  main.innerHTML = `<section class="page manage">${bookplate}<h1>Управление</h1><div class="wrap tabs">${Object.entries(
    tabs,
  )
    .map(([k, t]) => btn("tab", t, k, k === tab ? "primary" : "soft"))
    .join("")}</div><div id="desk">${wait}</div></section>`;
  let h = "";
  if (tab === "people")
    h =
      btn("editPerson", "＋ Добавить человека", "", "primary") +
      data.people
        .map(
          (p) =>
            `<div class="line">${badge(p.name)}<div>${esc(p.name)}<small>${years(p)}</small></div>${btn("editPerson", "Изменить", p.id)}</div>`,
        )
        .join("");
  if (tab === "ties")
    h =
      `<form id="tie" class="wrap"><select name="a" aria-label="Первый человек">${options(data.people)}</select><select name="kind"><option value="parent">родитель для</option><option value="partner">в паре с</option></select><select name="b" aria-label="Второй человек">${options(data.people)}</select><button class="primary">Связать</button></form>` +
      data.ties
        .map(
          (t, i) =>
            `<div class="line"><div>${esc(person(t.a).name)} ${t.kind === "partner" ? " ↔ " : " → ребёнок "}${esc(person(t.b).name)}</div>${btn("untie", "Разъединить", i, "soft red")}</div>`,
        )
        .join("");
  if (tab === "photos")
    h =
      btn("editPhoto", "＋ Добавить фотографию", "", "primary") +
      data.photos
        .map(
          (p) =>
            `<div class="line"><img width="70" height="60" loading="lazy" src="${image(p.id)}" alt=""><div><a href="#photo/${p.id}">${esc(p.title)}</a><small>${esc(photoDate(p))}</small></div>${btn("editPhoto", "Изменить", p.id)}</div>`,
        )
        .join("");
  if (tab === "comments") {
    const r = await api("feed");
    if (epoch !== v) return;
    feed = r;
    moreFeed = r.length === 15;
    h = `<div id="stream"></div><div id="moreFeed">${btn("more", "Показать ещё")}</div>`;
  }
  if (tab === "invites") {
    const [stats, access] = await Promise.all([
      api("stats"),
      api("familyStatus"),
    ]);
    h =
      '<div class="wrap invite-tools">' +
      (access.configured
        ? btn("newInvite", "＋ Пригласить", "", "primary") +
          btn("familyPassword", "Изменить семейный пароль", "", "outline")
        : btn("familyPassword", "Задать семейный пароль", "", "primary")) +
      "</div>" +
      (access.configured
        ? "<p>У всех гостей один семейный пароль. У каждого своя ссылка.</p>"
        : "<p>Задайте пароль один раз, затем создавайте ссылки для каждого гостя. Сообщите пароль отдельно.</p>") +
      `<div class="visits-info">Открытия ссылки и входы учитываются отдельно. <details><summary>Как считаются посещения</summary><p>Каждый вход считается посещением. Если гость вернётся спустя 30 минут без проверки сессии, мы учтём новый визит. Имя гость указывает при первом входе.</p></details></div>` +
      stats
        .map(
          (i) =>
            `<article class="invite"><div class="row"><h3>${esc(i.label)}</h3><small class="status${i.revoked || (i.expires && new Date(i.expires) < new Date()) ? " expired" : ""}">${i.revoked ? "Отозвана" : i.expires ? "До " + date(i.expires) : "Без срока"}</small></div><p>Имя при входе · ${esc(i.name || "Входов нет")}</p><dl>${Object.entries(
              {
                "Первое открытие": date(i.first_open),
                "Последнее открытие": date(i.last_open),
                Активность: date(i.active),
                Открытия: i.opens,
                Посещения: i.visits,
                Комментарии: i.comments,
              },
            )
              .map(([k, t]) => `<div><dt>${k}</dt><dd>${t}</dd></div>`)
              .join(
                "",
              )}</dl>${i.revoked || (i.expires && new Date(i.expires) < new Date()) ? "" : `<div class="wrap invite-actions">${btn("copyInvite", "Скопировать ссылку", i.id, "soft copy-invite")}${btn("rotate", "Перевыпустить ссылку", i.id)}${btn("revoke", "Отозвать", i.id, "soft red")}</div>`}</article>`,
        )
        .join("");
  }
  if (v !== epoch) return;
  if (tab === "people" && !data.people.length)
    h += empty("Добавьте первого человека, чтобы начать семейное древо.");
  if (tab === "photos" && !data.photos.length)
    h += empty("Здесь появятся снимки, которые вы добавите в фотоархив.");
  if (tab === "ties" && data.people.length < 2)
    h = empty(
      "Чтобы указать родство, добавьте двух человек на вкладке «Люди».",
    );
  $("#desk").innerHTML = h;
  if (tab === "comments") drawFeed();
  if ($("#tie"))
    $("#tie").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await change("tie", Object.fromEntries(new FormData(e.target)));
      } catch (err) {
        toast(err.message);
      }
    };
}
async function change(op, args) {
  const r = await api(op, args);
  modal.close();
  await render(true, true);
  return r;
}
const invitationUrl = (token) =>
  location.origin + location.pathname + "#invite=" + token;
async function copyInvite(id, button) {
  button.disabled = true;
  const link = api("copyInvite", { id }).then(({ token }) => {
    if (!button.isConnected || !admin())
      throw Error("Откройте приглашение снова");
    return invitationUrl(token);
  });
  // Some mobile browsers require clipboard.write during the original tap.
  try {
    if (navigator.clipboard?.write && window.ClipboardItem) {
      const content = link.then(
        (url) => new Blob([url], { type: "text/plain" }),
      );
      content.catch(() => {}); // The browser may reject access before reading the blob.
      await navigator.clipboard.write([
        new ClipboardItem({ "text/plain": content }),
      ]);
    } else {
      const url = await link;
      await navigator.clipboard.writeText(url);
    }
    toast("Ссылка скопирована");
  } catch {
    const url = await link;
    if (button.isConnected && admin()) {
      showLink(url);
      $("#newLink").select();
      $("#linkInfo").textContent =
        "Браузер не разрешил автоматическое копирование. Нажмите «Скопировать ссылку» или скопируйте выделенный адрес вручную.";
    }
  }
}
function showLink(url) {
  adminLink = url;
  dialog(
    "Приглашение готово",
    `<p>Отправьте личную ссылку получателю. По ней сразу откроется форма входа. Семейный пароль сообщите отдельно.</p><input readonly id="newLink" aria-label="Ссылка на приглашение" value="${esc(adminLink)}"><div class="wrap">${navigator.share ? btn("sendInvite", "Поделиться", "", "primary") : ""}${btn("copy", "Скопировать ссылку", "", navigator.share ? "soft" : "primary")}</div><small id="linkInfo">Ссылку можно снова скопировать в разделе «Приглашения».</small>`,
  );
}
function edit(op, id) {
  const isPhoto = op === "photo",
    p = (isPhoto ? photo(id) : person(id)) || {};
  let body;
  if (op === "familyPassword")
    body =
      "<p>Общий пароль действует для всех личных ссылок. Смена пароля завершит сеансы гостей. Ваш вход администратора сохранится.</p>" +
      field(
        "Семейный пароль · от 6 символов",
        "password",
        "",
        "password",
        'required minlength="6" maxlength="200" autocomplete="new-password"',
      ) +
      field(
        "Повторите пароль",
        "repeat",
        "",
        "password",
        'required minlength="6" maxlength="200" autocomplete="new-password"',
      );
  else if (op === "invite")
    body =
      field(
        "Кому предназначено",
        "label",
        "",
        "text",
        'required minlength="2" maxlength="120"',
      ) +
      field("Действует до · необязательно", "expires", "", "datetime-local");
  else if (!isPhoto)
    body =
      field("ФИО", "name", p.name, "text", 'required maxlength="140"') +
      `<div class="pair">${field("Рождение", "born", p.born, "number")}${field("Год смерти", "died", p.died, "number")}</div><label>Портрет из архива<select name="portrait"><option value="">Инициалы</option>${options(data.photos, p.portrait)}</select></label>` +
      area("О человеке", "bio", p.bio);
  else
    body =
      (!id
        ? '<label>JPEG, PNG или WebP до 2,8 МБ<input type="file" name="file" accept="image/jpeg,image/png,image/webp" required></label>'
        : "") +
      field("Подпись", "title", p.title, "text", 'required maxlength="160"') +
      area("Описание", "story", p.story) +
      `<div class="pair">${field("Дата", "taken", p.taken, "date")}${field("Или только год", "year", p.year, "number")}</div>` +
      field("Место", "place", p.place) +
      field("Теги через запятую", "tags", p.tags?.join(", ")) +
      `<fieldset><legend>Люди</legend>${data.people.map((x) => `<label><input type="checkbox" name="people" value="${x.id}" ${p.people?.includes(x.id) ? "checked" : ""}> ${esc(x.name)}</label>`).join("")}</fieldset>`;
  dialog(
    op === "familyPassword"
      ? "Семейный пароль"
      : op === "invite"
        ? "Новое приглашение"
        : isPhoto
          ? "Фотография"
          : "Карточка человека",
    `<form id="editor">${body}<p class="error"></p><div class="row"><button class="primary">${op === "invite" ? "Создать ссылку" : "Сохранить"}</button>${id ? btn(isPhoto ? "dropPhoto" : "dropPerson", "Удалить", id, "link red") : ""}</div></form>`,
  );
  $("#editor").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target,
      submit = f.querySelector(".primary");
    submit.disabled = true;
    try {
      const fd = new FormData(f),
        args = { ...Object.fromEntries(fd), id };
      if (op === "familyPassword") {
        if ([...args.password.trim()].length < 6)
          throw Error(
            "Введите не менее 6 символов без учёта пробелов по краям",
          );
        if (args.password !== args.repeat) throw Error("Пароли не совпадают");
        delete args.repeat;
      }
      if (args.expires) args.expires = new Date(args.expires).toISOString();
      if (isPhoto) args.people = fd.getAll("people");
      if (args.file) {
        if (args.file.size > 2900000)
          throw Error("Максимальный размер файла 2,8 МБ");
        args.image = await new Promise((ok, fail) => {
          let r = new FileReader();
          r.onload = () => ok(r.result.split(",")[1]);
          r.onerror = fail;
          r.readAsDataURL(args.file);
        });
        delete args.file;
      }
      const result = await change(op, args);
      if (op === "invite") showLink(invitationUrl(result.token));
      if (op === "familyPassword") toast("Семейный пароль сохранён");
    } catch (err) {
      f.querySelector(".error").textContent = err.message;
    } finally {
      submit.disabled = false;
    }
  };
}
modal.addEventListener("close", () => {
  if (!modal.open) {
    modal.innerHTML = "";
    adminLink = "";
  }
});
modal.onclick = (e) => {
  if (e.target === modal && modal.classList.contains("viewer")) modal.close();
};
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const { act: a, id } = el.dataset;
  try {
    if (a === "guest" || a === "manager") {
      entry(a === "manager");
      main
        .querySelector(a === "manager" ? "input" : ".manager")
        ?.focus({ preventScroll: true });
    }
    if (a === "exit") {
      await api("logout");
      lock();
      history.replaceState(null, "", location.pathname);
      entry();
      return;
    }
    if (a === "refresh") return render(true);
    if (a === "close") modal.close();
    if (a === "profile") profile(id);
    if (a === "plus" || a === "minus")
      treeView?.scale(a === "plus" ? 1.25 : 0.8);
    if (a === "fit") treeView?.fit();
    if (["reset", "byPerson", "tag"].includes(a)) {
      gallery = {
        person: a === "byPerson" ? id : "",
        q: a === "tag" ? id : "",
        from: "",
        to: "",
        sort: "new",
      };
      jump("archive");
    }
    if (a === "back") history.state?.parent ? history.back() : jump("archive");
    if (a === "zoom") {
      modal.className = "viewer";
      modal.innerHTML = `${btn("close", "×", "", "circle")}<img src="${image(id, false)}" alt="Увеличенное фото">`;
      modal.showModal();
      modal.querySelector("img").onclick = (e) =>
        e.target.classList.toggle("actual");
    }
    if (a === "familyPassword") edit("familyPassword");
    if (a === "sendInvite") {
      try {
        await navigator.share({
          title: "Семейный архив",
          text: "Приглашаю в наш семейный архив",
          url: adminLink,
        });
      } catch (err) {
        if (err.name !== "AbortError")
          $("#linkInfo").textContent =
            "Не удалось поделиться. Скопируйте ссылку.";
      }
    }
    if (a === "share" || a === "copy") {
      const value = a === "copy" ? adminLink : location.href;
      try {
        await navigator.clipboard.writeText(value);
        if (a === "copy") $("#linkInfo").textContent = "Ссылка скопирована";
        else toast("Ссылка скопирована");
      } catch {
        if (a === "copy") $("#newLink").select();
        else prompt("Скопируйте ссылку", value);
      }
    }
    if (a === "more" || a === "older") {
      let list = a === "more" ? feed : thread,
        v = epoch;
      el.disabled = true;
      const r = await api("feed", { photo: id, before: list.at(-1)?.id });
      if (epoch !== v) return;
      list.push(...r);
      if (a === "more") {
        moreFeed = r.length === 15;
        drawFeed();
      } else {
        drawThread();
        if (!r.length) $("[data-act=older]")?.remove();
      }
    }
    if (a === "tab") {
      tab = id;
      render();
    }
    if (a === "editPerson") edit("person", id);
    if (a === "editPhoto") edit("photo", id);
    if (a === "newInvite") edit("invite");
    if (a === "copyInvite") await copyInvite(id, el);
    const warning = {
      moderate: "Удалить комментарий?",
      revoke: "Отозвать приглашение и закрыть все его сеансы?",
      rotate: "Старая ссылка и сеансы перестанут действовать. Продолжить?",
      dropPhoto: "Удалить снимок и все его комментарии?",
      dropPerson: "Удалить карточку и её связи?",
      untie: "Удалить эту связь?",
    };
    if (Object.hasOwn(warning, a) && confirm(warning[a])) {
      const result = await change(a, a === "untie" ? data.ties[+id] : { id });
      if (a === "rotate") showLink(invitationUrl(result.token));
      if (a === "dropPhoto" && route === "photo") jump("archive", true);
    }
  } catch (err) {
    toast(err.message);
  } finally {
    el.disabled = false;
  }
});
window.addEventListener("resize", () => {
  if (route === "tree") treeView?.fit();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
boot();
