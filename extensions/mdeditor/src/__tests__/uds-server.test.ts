import { mkdtempSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
// src/__tests__/uds-server.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { wrapForWire } from "../auth.js";
import { UdsServer } from "../uds-server.js";

describe("UdsServer", () => {
  let dir: string;
  let sockPath: string;
  let server: UdsServer | null = null;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mdeditor-uds-"));
    sockPath = join(dir, "test.sock");
  });

  afterEach(async () => {
    if (server) await server.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("starts, accepts a client, dispatches a frame", async () => {
    const token = "t".repeat(64);
    const received: unknown[] = [];

    server = new UdsServer({
      socketPath: sockPath,
      accessToken: token,
      onFrame: (f) => received.push(f),
      onClientConnect: () => {},
      onClientDisconnect: () => {},
    });
    await server.start();

    const client = connect(sockPath);
    await new Promise<void>((res) => client.once("connect", () => res()));
    client.write(wrapForWire({ v: 1, type: "hello", token }, token) + "\n");

    await new Promise((r) => setTimeout(r, 50));
    expect(received).toHaveLength(1);
    expect((received[0] as { type: string }).type).toBe("hello");

    client.end();
  });

  it("rejects a second concurrent client", async () => {
    const token = "t".repeat(64);
    server = new UdsServer({
      socketPath: sockPath,
      accessToken: token,
      onFrame: () => {},
      onClientConnect: () => {},
      onClientDisconnect: () => {},
    });
    await server.start();

    const c1 = connect(sockPath);
    await new Promise<void>((res) => c1.once("connect", () => res()));

    const c2 = connect(sockPath);
    const closed = await new Promise<boolean>((res) => {
      c2.once("close", () => res(true));
      c2.once("connect", () => {
        setTimeout(() => res(false), 100);
      });
    });
    expect(closed).toBe(true);

    c1.end();
  });

  it("drops a frame with bad mac without crashing", async () => {
    const token = "t".repeat(64);
    let receivedCount = 0;
    server = new UdsServer({
      socketPath: sockPath,
      accessToken: token,
      onFrame: () => {
        receivedCount++;
      },
      onClientConnect: () => {},
      onClientDisconnect: () => {},
    });
    await server.start();

    const client = connect(sockPath);
    await new Promise<void>((res) => client.once("connect", () => res()));
    client.write('{"v":1,"type":"hello","mac":"0000"}\n');
    await new Promise((r) => setTimeout(r, 50));
    expect(receivedCount).toBe(0);

    client.end();
  });
});
