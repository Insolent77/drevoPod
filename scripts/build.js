import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
for (const f of [
  "app.js",
  "style.css",
  "mark.svg",
  "oak.webp",
  "riverside.webp",
])
  await copyFile(f, "dist/" + f);

const title = process.env.DREVO_PUBLIC_TITLE?.trim();
const home = await readFile("index.html", "utf8");
if (title && !/^[\p{L} -]{1,32}$/u.test(title))
  throw Error("Invalid DREVO_PUBLIC_TITLE");
await writeFile(
  "dist/index.html",
  title ? home.replace("<h1>Наша семья</h1>", "<h1>" + title + "</h1>") : home,
);

if (process.env.VERCEL_ENV === "preview") {
  const { cp } = await import("node:fs/promises");
  await cp("review", "dist/review", { recursive: true });
}
