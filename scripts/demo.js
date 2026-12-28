import { transaction, local } from "../server/db.js";
import { encode, saveImage } from "../server/storage.js";
import fs from "node:fs/promises";
import sharp from "sharp";
const sources = [
  "1470770841072-f978cf4d019e",
  "1441974231531-c6227db76b6e",
  "1470071459604-3b5ec3a7fe05",
  "1500530855697-b586d89ba3ee",
  "1470770903676-69b98201ea1c",
  "1472214103451-9374bd1c798e",
  "1500534623283-312aade485b7",
  "1470252649378-9c29740c9fa8",
  "1518837695005-2083093ee35b",
  "1501854140801-50d01698950b",
  "1447752875215-b2761acb3c5d",
  "1519681393784-d120267933ba",
  "1448375240586-882707db888b",
  "1473116763249-2faaef81ccda",
  "1473448912268-2022ce9509d8",
  "1464822759023-fed622ff2c3b",
];
const titles = [
  "Лодочная станция",
  "Тропинка в лесу",
  "По дороге на перевал",
  "Красный каньон",
  "Дом на воде",
  "Зелёная долина",
  "Вечерний свет",
  "До рассвета",
  "Солёный ветер",
  "Летние холмы",
  "Мост через реку",
  "Ночное небо",
  "Лес после дождя",
  "Берег в сентябре",
  "У тихой реки",
  "Горная гряда",
];
export async function seed() {
  if (!local && process.env.DREVO_SEED !== "synthetic-preview")
    throw Error("Explicit demo opt-in required");
  if (
    await transaction(
      async (q) =>
        (await q("select 1 from people union all select 1 from photos limit 1"))
          .length,
    )
  )
    return;
  const images = [];
  for (const [i, s] of sources.entries()) {
    let buf;
    try {
      buf = await fs.readFile(".local/" + s + ".jpg");
    } catch {
      const r = await fetch(
        "https://images.unsplash.com/photo-" + s + "?w=1100&q=80&fm=jpg",
      );
      if (!r.ok) throw Error("Image unavailable");
      buf = Buffer.from(await r.arrayBuffer());
    }
    const b = await sharp(buf)
      .resize(800, [620, 1020, 760, 930, 540, 830, 670][i % 7], {
        fit: "cover",
      })
      .jpeg()
      .toBuffer();
    images.push(await encode(b.toString("base64")));
  }
  await transaction(async (q) => {
    await q("lock table people,photos in share row exclusive mode");
    if (
      (await q("select 1 from people union all select 1 from photos limit 1"))
        .length
    )
      return;
    const people = [];
    for (const [name, born, bio] of [
      ["Вера", 1932, "Увлекалась фотографией."],
      ["Лев", 1930, "Любил путешествовать."],
      ["Ольга", 1958, "Собирала семейные альбомы."],
      ["Михаил", 1957, "Часто бывал в горах."],
      ["Алексей", 1961, "Записывал истории старшего поколения."],
      ["Ирина", 1984, "Оцифровывает плёнки."],
      ["Антон", 1988, "Любит пешие походы."],
    ]) {
      const [p] = await q(
        "insert into people(name,born,bio) values($1,$2,$3) returning id",
        [
          name +
            " Пример" +
            (["Вера", "Ольга", "Ирина"].includes(name) ? "ова" : "ов"),
          born,
          "Вымышленный персонаж. " + bio,
        ],
      );
      people.push(p.id);
    }
    for (let [a, b, k] of [
      [0, 1, 1],
      [2, 3, 1],
      [0, 2],
      [1, 2],
      [0, 4],
      [1, 4],
      [2, 5],
      [3, 5],
      [2, 6],
      [3, 6],
    ]) {
      let pair = [people[a], people[b]];
      if (k) pair.sort();
      await q("insert into ties values ($1,$2,$3)", [
        ...pair,
        k ? "partner" : "parent",
      ]);
    }
    const [demo] = await q(
      "insert into invitations(label,token_hash,password_hash,revoked) values ('Пример · закрыто',gen_random_uuid()::text,'disabled',now()) returning id",
    );
    const [m] = await q(
      "insert into members(name,role,invite) values ('Ирина Примерова','guest',$1) returning id",
      [demo.id],
    );
    for (let i = images.length - 1; i >= 0; i--) {
      const place = [
        "Озеро",
        "Лесной край",
        "Горная долина",
        "Каньон",
        "Озеро",
        "Горная долина",
        "Перевал",
        "Озеро",
        "Побережье",
        "Горная долина",
        "Лесной край",
        "Перевал",
        "Лесной край",
        "Побережье",
        "Лесной край",
        "Перевал",
      ][i];
      const id = await saveImage(
        q,
        [
          titles[i],
          "Демонстрационная запись из альбома путешествий. Дата, место и участники условны. Пейзаж с Unsplash.",
          place,
          1974 + i * 2,
          null,
          ["путешествия", i % 2 ? "лето" : "осень", place.toLowerCase()],
        ],
        images[i],
      );
      await q(
        "update photos set created=now()-make_interval(days=>$2) where id=$1",
        [id, i],
      );
      for (let j of [i % 7, (i + 2) % 7])
        await q("insert into photo_people values($1,$2)", [id, people[j]]);
      if (i % 3 === 0)
        await q(
          "insert into comments(photo_id,author,body,created) values($1,$2,$3,now()-make_interval(hours=>$4))",
          [
            id,
            m.id,
            [
              "Помню эту пристань. А у кого остался весь альбом?",
              "Кажется, мы ехали туда на рассвете.",
              "Нашла похожий снимок на другой плёнке.",
              "Хочется вернуться сюда летом.",
              "Даже запах хвои вспомнился.",
              "Эта фотография открывала наш альбом.",
            ][i / 3],
            i + 1,
          ],
        );
    }
  });
}
