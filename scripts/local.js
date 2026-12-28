import { start } from "./runtime.js";
import fs from "node:fs/promises";
const app = await start();
await fs.writeFile(
  ".local/login.txt",
  app.url + "\nadmin@example.test\n" + app.password + "\n",
  { mode: 0o600 },
);
console.log(app.url, "Локальные данные входа сохранены в .local/login.txt");
process.on("SIGINT", async () => {
  await app.stop();
  await fs.unlink(".local/login.txt").catch(() => {});
  process.exit(0);
});
