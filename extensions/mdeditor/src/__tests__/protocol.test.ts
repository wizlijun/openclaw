import { describe, it, expect } from "vitest";
import { encodeFrame, decodeFrameLine, type Frame } from "../protocol.js";
import { LineSplitter } from "../protocol.js";

describe("protocol", () => {
  it("round-trips a frame through encode and decode", () => {
    const frame: Frame = { v: 1, type: "user.message", session: "s1", text: "hello" };
    const line = encodeFrame(frame);
    expect(line.endsWith("\n")).toBe(true);
    const decoded = decodeFrameLine(line.trimEnd());
    expect(decoded).toEqual(frame);
  });

  it("rejects malformed JSON", () => {
    expect(() => decodeFrameLine("not json")).toThrow(/parse/i);
  });

  it("rejects frames missing v", () => {
    expect(() => decodeFrameLine('{"type":"hello"}')).toThrow(/version/i);
  });
});

describe("LineSplitter", () => {
  it("emits complete lines as they arrive", () => {
    const splitter = new LineSplitter();
    const lines: string[] = [];
    splitter.push("foo\nbar\nb", (l) => lines.push(l));
    expect(lines).toEqual(["foo", "bar"]);
    splitter.push("az\n", (l) => lines.push(l));
    expect(lines).toEqual(["foo", "bar", "baz"]);
  });

  it("ignores empty lines", () => {
    const splitter = new LineSplitter();
    const lines: string[] = [];
    splitter.push("\n\nfoo\n\n", (l) => lines.push(l));
    expect(lines).toEqual(["foo"]);
  });
});
