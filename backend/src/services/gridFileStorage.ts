import mongoose from "mongoose";
import crypto from "crypto";
import { Readable } from "stream";

// Shared file storage in MongoDB GridFS. Needs no extra accounts or
// credentials: it uses the MongoDB connection the app already has.
export interface StoredFileUploadResult {
  fileId: string;
  size: number;
}

function getBucket(bucketName: string): InstanceType<typeof mongoose.mongo.GridFSBucket> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database connection is not ready.");
  return new mongoose.mongo.GridFSBucket(db, { bucketName });
}

export function uploadFile(
  bucketName: string,
  buffer: Buffer,
  filename: string,
  contentType: string,
  metadata: Record<string, any>
): Promise<StoredFileUploadResult> {
  return new Promise((resolve, reject) => {
    const bucket = getBucket(bucketName);
    // This driver version's GridFS file document has no dedicated
    // contentType field (that's the older GridFS spec) — it lives inside
    // `metadata` instead, read back the same way when serving the file.
    const uploadStream = bucket.openUploadStream(filename, { metadata: { ...metadata, contentType } });
    uploadStream.on("error", reject);
    uploadStream.on("finish", () => resolve({ fileId: uploadStream.id.toString(), size: uploadStream.length }));
    Readable.from(buffer).pipe(uploadStream);
  });
}

export async function getFileInfo(bucketName: string, fileId: string) {
  const bucket = getBucket(bucketName);
  const docs = await bucket.find({ _id: new mongoose.Types.ObjectId(fileId) }).toArray();
  return docs[0] || null;
}

export function openFileDownloadStream(bucketName: string, fileId: string) {
  return getBucket(bucketName).openDownloadStream(new mongoose.Types.ObjectId(fileId));
}

export async function deleteFile(bucketName: string, fileId: string): Promise<void> {
  await getBucket(bucketName).delete(new mongoose.Types.ObjectId(fileId));
}

// Signed access tokens — a plain <img src> or <a href> can't carry an
// Authorization header the way the rest of this app's fetch calls do (see
// wireHub.ts's identical reasoning for the WebSocket handshake), and a live
// Clerk session token is too short-lived to embed in a URL that gets
// persisted on a record for the long term anyway. This is a self-issued,
// non-expiring signature instead — same "unguessable link" security
// posture as any public delivery URL.
// The signing key is derived (HMAC, purpose+bucket-scoped) from
// CLERK_SECRET_KEY rather than a new dedicated secret, so this needs zero
// new env vars, and a signature minted for one bucket can't be replayed
// against another.
function signingKey(bucketName: string): Buffer {
  const base = process.env.CLERK_SECRET_KEY || "";
  return crypto.createHmac("sha256", `starox-file-access:${bucketName}`).update(base).digest();
}

export function signFileId(bucketName: string, fileId: string): string {
  return crypto.createHmac("sha256", signingKey(bucketName)).update(fileId).digest("hex");
}

export function verifyFileSignature(bucketName: string, fileId: string, signature: string | undefined): boolean {
  if (!signature) return false;
  const expected = signFileId(bucketName, fileId);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
