import { describe, it, expect } from "vitest";
import {
  signFrame,
  verifyFrame,
  generateAccessToken,
  wrapForWire,
  unwrapFromWire,
} from "../auth.js";

describe("auth", () => {
  const token = "test-token-32-bytes-of-entropy-x";

  it("signs and verifies a frame body", () => {
    const body = '{"v":1,"type":"user.message","text":"hi"}';
    const mac = signFrame(body, token);
    expect(verifyFrame(body, mac, token)).toBe(true);
  });

  it("rejects tampered body", () => {
    const body = '{"v":1,"type":"user.message","text":"hi"}';
    const mac = signFrame(body, token);
    expect(verifyFrame(body + "x", mac, token)).toBe(false);
  });

  it("rejects wrong token", () => {
    const body = '{"v":1,"type":"user.message","text":"hi"}';
    const mac = signFrame(body, token);
    expect(verifyFrame(body, mac, "other-token")).toBe(false);
  });

  it("generates a 64-char hex access token", () => {
    const t = generateAccessToken();
    expect(t).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("wire envelope", () => {
  const token = "x".repeat(64);
  it("wraps a payload with mac and unwraps verifying", () => {
    const wrapped = wrapForWire({ v: 1, type: "hello", token: "..." }, token);
    expect(typeof wrapped).toBe("string");
    expect(JSON.parse(wrapped).mac).toMatch(/^[0-9a-f]{64}$/);
    const verified = unwrapFromWire(wrapped, token);
    expect(verified.type).toBe("hello");
  });

  it("rejects unwrap when mac wrong", () => {
    const wrapped = wrapForWire({ v: 1, type: "hello" }, token);
    const obj = JSON.parse(wrapped);
    obj.mac = "0".repeat(64);
    expect(() => unwrapFromWire(JSON.stringify(obj), token)).toThrow(/mac/i);
  });
});
