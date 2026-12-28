import { migrate } from "../server/db.js";
await migrate();
console.log("drevo 002 OK");
