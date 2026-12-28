import { mkdir, copyFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
for (const f of ["index.html", "app.js", "style.css", "mark.svg"])
  await copyFile(f, "dist/" + f);

if (process.env.VERCEL_ENV === "preview") {
  const { cp } = await import("node:fs/promises");
  await cp("review", "dist/review", { recursive: true });
}
