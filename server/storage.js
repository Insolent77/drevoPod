import sharp from "sharp";
import { randomUUID } from "node:crypto";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { local } from "./db.js";
let client;
function s3() {
  const e = process.env;
  if (
    !e.DREVO_S3_ENDPOINT?.startsWith("https://") ||
    !e.DREVO_BUCKET ||
    !e.DREVO_KEY ||
    !e.DREVO_SECRET
  )
    throw Error("Storage configuration");
  return (client ??= new S3Client({
    endpoint: e.DREVO_S3_ENDPOINT,
    region: "eu-central-1",
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: e.DREVO_KEY, secretAccessKey: e.DREVO_SECRET },
  }));
}
function object(key) {
  return { Bucket: process.env.DREVO_BUCKET, Key: "drevo/" + key + ".webp" };
}
export async function encode(data) {
  if (typeof data !== "string" || data.length > 3900000) return;
  try {
    const bytes = Buffer.from(data, "base64");
    const img = sharp(bytes, { limitInputPixels: 40000000, failOn: "warning" });
    const m = await img.metadata();
    if (!["jpeg", "png", "webp"].includes(m.format) || m.pages > 1) return;
    const {
      data: original,
      info: { width, height },
    } = await img
      .rotate()
      .resize({
        width: 2560,
        height: 2560,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 86 })
      .toBuffer({ resolveWithObject: true });
    if (original.length > 3600000) return;
    const preview = await sharp(original)
      .resize({
        width: 540,
        height: 720,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 79 })
      .toBuffer();
    return { width, height, original, preview, key: randomUUID() };
  } catch {
    return;
  }
}
export async function saveImage(q, p, img) {
  const { width, height, key, preview, original } = img;
  const storage = process.env.DREVO_BUCKET ? "s3" : "pg";
  if (storage === "pg" && !local && process.env.DREVO_STORAGE !== "pg")
    throw Error("Configure storage");
  const [row] = await q(
    "insert into photos(title,story,place,year,taken,tags,width,height,object_key,storage) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id",
    [...p, width, height, key, storage],
  );
  await q("insert into objects values($1,$2,$3)", [
    key,
    preview,
    storage === "pg" ? original : null,
  ]);
  if (storage === "s3")
    await s3().send(
      new PutObjectCommand({
        ...object(key),
        Body: original,
        ContentType: "image/webp",
      }),
    );
  return row.id;
}
export async function readImage(q, id, small) {
  const [row] = await q(
    "select object_key,storage,case when $2 then preview else original end as data from photos join objects using(object_key) where id=$1",
    [id, small],
  );
  if (!row) return;
  if (row.data) return row.data;
  const r = await s3().send(new GetObjectCommand(object(row.object_key)));
  return Buffer.from(await r.Body.transformToByteArray());
}
export async function removeObject(key) {
  await s3().send(new DeleteObjectCommand(object(key)));
}
