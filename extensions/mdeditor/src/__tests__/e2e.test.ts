import { mkdtempSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
// src/__tests__/e2e.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { wrapForWire, unwrapFromWire } from "../auth.js";
import { startChannel } from "../channel.js";
import { LineSplitter } from "../protocol.js";
import { ensureServer, stopServer, sendToHost, setHostFrameHandler } from "../runtime.js";

describe("e2e: host hello → session.new → user.message → server can broadcast", () => {
  let dir: string;
  const token = "e".repeat(64);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mdeditor-e2e-"));
  });

  afterEach(async () => {
    await stopServer();
    rmSync(dir, { recursive: true, force: true });
  });

  it("handles a complete chat round-trip", async () => {
    const sockPath = join(dir, "test.sock");
    await ensureServer({
      socketPath: sockPath,
      accessToken: token,
      maxClients: 1 as const,
    });
    await startChannel();

    const client = connect(sockPath);
    await new Promise<void>((res) => client.once("connect", () => res()));

    const splitter = new LineSplitter();
    const inbound: unknown[] = [];
    client.setEncoding("utf8");
    client.on("data", (c: string) => {
      splitter.push(c, (line) => {
        inbound.push(unwrapFromWire(line, token));
      });
    });

    // host -> plugin: session.new
    client.write(wrapForWire({ v: 1, type: "session.new", title: "test" }, token) + "\n");
    await new Promise((r) => setTimeout(r, 80));
    expect(inbound).toHaveLength(1);
    const listFrame = inbound[0] as { type: string; sessions: unknown[]; focus: string };
    expect(listFrame.type).toBe("session.list.result");
    expect(listFrame.sessions).toHaveLength(1);
    const sid = listFrame.focus;

    // host -> plugin: user.message
    client.write(
      wrapForWire({ v: 1, type: "user.message", session: sid, text: "hi" }, token) + "\n",
    );
    await new Promise((r) => setTimeout(r, 50));

    // simulate an agent reply by calling sendToHost directly (in real OpenClaw,
    // the runtime would do this when agent emits delta/end).
    sendToHost({ v: 1, type: "agent.message.delta", session: sid, msg_id: "m1", text: "hello " });
    sendToHost({
      v: 1,
      type: "agent.message.end",
      session: sid,
      msg_id: "m1",
      text: "hello back",
      stop_reason: "end_turn",
    });
    await new Promise((r) => setTimeout(r, 50));

    const types = inbound.map((f: any) => f.type);
    expect(types).toContain("agent.message.delta");
    expect(types).toContain("agent.message.end");

    client.end();
  });
});
