import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function signFrame(body: string, token: string): string {
  return createHmac("sha256", token).update(body, "utf8").digest("hex");
}

export function verifyFrame(body: string, mac: string, token: string): boolean {
  const expected = signFrame(body, token);
  if (expected.length !== mac.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(mac, "hex"));
  } catch {
    return false;
  }
}

export function generateAccessToken(): string {
  return randomBytes(32).toString("hex");
}

import type { Frame } from "./protocol.js";

export function wrapForWire(frame: Frame, token: string): string {
  // canonical: serialise without mac, sign, then re-serialise with mac
  const body = JSON.stringify(frame);
  const mac = signFrame(body, token);
  return JSON.stringify({ ...frame, mac });
}

export function unwrapFromWire(line: string, token: string): Frame {
  const obj = JSON.parse(line) as Record<string, unknown>;
  if (typeof obj.mac !== "string") throw new Error("missing mac");
  const { mac, ...rest } = obj;
  const body = JSON.stringify(rest);
  if (!verifyFrame(body, mac, token)) {
    throw new Error("mac verification failed");
  }
  if (rest.v !== 1) throw new Error("frame protocol version mismatch");
  if (typeof rest.type !== "string") throw new Error("frame missing type");
  return rest as Frame;
}
