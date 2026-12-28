import { boot } from "./postgres.js";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import fs from "node:fs/promises";
export async function start(test = false) {
  const pg = await boot(test);
  const { migrate, db } = await import("../server/db.js");
  const { default: handler, makeHash } = await import("../api/archive.js");
  const password = randomBytes(16).toString("base64url");
  process.env.DREVO_LOCAL_HASH = await makeHash(password);
  const port = test ? 4179 : 4180,
    url = "http://127.0.0.1:" + port;
  process.env.DREVO_ORIGIN = url;
  await migrate();
  if (!test) await (await import("./demo.js")).seed();
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, url).pathname;
      if (path === "/api/archive") {
        if (req.method === "POST") {
          let body = "",
            n = 0;
          req.setEncoding("utf8");
          for await (const chunk of req) {
            n += chunk.length;
            if (n > 4300000) throw Error();
            body += chunk;
          }
          req.body = JSON.parse(body);
        }
        return await handler(req, res);
      }
      const type = {
        "/": "text/html",
        "/app.js": "text/javascript",
        "/style.css": "text/css",
        "/mark.svg": "image/svg+xml",
        "/oak.webp": "image/webp",
        "/riverside.webp": "image/webp",
      }[path];
      if (!type) {
        res.writeHead(404);
        res.end();
        return;
      }
      const file = await fs.readFile(
        path === "/" ? "index.html" : path.slice(1),
      );
      res.setHeader("content-type", type + "; charset=utf-8");
      res.end(file);
    } catch {
      res.writeHead(400);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url,
    password,
    db,
    stop: async () => {
      server.close();
      await db().end();
      await pg.stop();
    },
  };
}
