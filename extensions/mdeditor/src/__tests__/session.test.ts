import { describe, it, expect } from "vitest";
import { SessionPool } from "../session.js";

describe("SessionPool", () => {
  it("starts empty", () => {
    const pool = new SessionPool();
    expect(pool.list()).toEqual([]);
  });

  it("creates a session with auto-generated id + title", () => {
    const pool = new SessionPool();
    const s = pool.create("greetings");
    expect(s.id).toMatch(/^s-[0-9a-f]{12}$/);
    expect(s.title).toBe("greetings");
    expect(pool.list()).toHaveLength(1);
  });

  it("appends + retrieves messages by id", () => {
    const pool = new SessionPool();
    const s = pool.create();
    pool.append(s.id, { id: "m1", role: "user", text: "hi" });
    pool.append(s.id, { id: "m2", role: "agent", text: "hello" });
    expect(pool.messages(s.id)).toHaveLength(2);
    expect(pool.messagesAfter(s.id, "m1")).toEqual([{ id: "m2", role: "agent", text: "hello" }]);
  });

  it("returns empty for unknown session replay", () => {
    const pool = new SessionPool();
    expect(pool.messages("nonexistent")).toEqual([]);
  });

  it("returns empty for messagesAfter with unknown afterMsgId", () => {
    const pool = new SessionPool();
    const s = pool.create();
    pool.append(s.id, { id: "m1", role: "user", text: "hi" });
    expect(pool.messagesAfter(s.id, "nonexistent-id")).toEqual([]);
  });
});
