import { migrate } from "../server/db.js";
await migrate();
console.log("drevo migrations OK");
