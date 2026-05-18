// src/channel.ts
//
// Adapter notes (SDK delta vs. plan):
//   - ChannelConfigAdapter.resolveAccount(cfg: OpenClawConfig, accountId?) — first arg is full cfg
//   - ChannelConfigAdapter.listAccountIds(cfg: OpenClawConfig) — required field
//   - ChannelCapabilities uses chatTypes: Array<ChatType | "thread"> not boolean flags
//   - ChannelOutboundAdapter requires mandatory deliveryMode field
//   - ChannelStreamingAdapter has no deliverDelta — only optional blockStreamingCoalesceDefaults
//   - ChannelMessagingAdapter has no deliver method — it's purely a normalisation adapter
//   - Message delivery out to UDS is done from the gateway layer (Task 9), not here.
import type {
  ChannelPlugin,
  ChannelConfigAdapter,
  ChannelOutboundAdapter,
  ChannelStreamingAdapter,
  ChannelStatusAdapter,
  ChannelMessagingAdapter,
} from "openclaw/plugin-sdk";
import type { OpenClawConfig } from "openclaw/plugin-sdk";
import { MdeditorConfigSchema, type MdeditorConfig } from "./config-schema.js";
import type { Frame } from "./protocol.js";
import {
  ensureServer,
  stopServer,
  sendToHost,
  getSessionPool,
  setHostFrameHandler,
} from "./runtime.js";

interface ResolvedAccount {
  accountId: string;
  config: MdeditorConfig;
}

// ---------------------------------------------------------------------------
// ChannelConfigAdapter
// Reads mdeditor config from cfg.channels?.mdeditor?.accounts?.[accountId]
// (or top-level cfg.channels?.mdeditor for the default account).
// ---------------------------------------------------------------------------
const config: ChannelConfigAdapter<ResolvedAccount> = {
  listAccountIds: (_cfg: OpenClawConfig): string[] => ["default"],

  resolveAccount: (cfg: OpenClawConfig, accountId?: string | null): ResolvedAccount => {
    const id = accountId ?? "default";
    // Extension channels live under channels.<id>.accounts.<accountId> or channels.<id>.*
    const channels = (cfg as Record<string, unknown>).channels as
      | Record<string, unknown>
      | undefined;
    const channelSection = channels?.["mdeditor"] as Record<string, unknown> | undefined;
    const accountsSection = channelSection?.["accounts"] as Record<string, unknown> | undefined;
    const raw = (accountsSection?.[id] ?? channelSection ?? {}) as Record<string, unknown>;
    const parsed = MdeditorConfigSchema.parse(raw);
    return { accountId: id, config: parsed };
  },

  defaultAccountId: (_cfg: OpenClawConfig): string => "default",

  isConfigured: (_account: ResolvedAccount, _cfg: OpenClawConfig): boolean => true,
};

// ---------------------------------------------------------------------------
// ChannelMessagingAdapter — purely normalisation; no deliver method in SDK.
// ---------------------------------------------------------------------------
const messaging: ChannelMessagingAdapter = {
  normalizeTarget: (raw: string): string | undefined => {
    const trimmed = raw.trim();
    return trimmed || undefined;
  },
};

// ---------------------------------------------------------------------------
// ChannelStreamingAdapter — SDK only has blockStreamingCoalesceDefaults.
// deliverDelta for UDS is handled by sendToHost calls from the gateway (Task 9).
// ---------------------------------------------------------------------------
const streaming: ChannelStreamingAdapter = {
  // No deliverDelta in this SDK version; streaming output to M↓ host is done
  // via sendToHost() called from the gateway context in Task 9.
};

// ---------------------------------------------------------------------------
// ChannelOutboundAdapter — deliveryMode required; no real outbound for MVP.
// ---------------------------------------------------------------------------
const outbound: ChannelOutboundAdapter = {
  deliveryMode: "direct",
};

// ---------------------------------------------------------------------------
// ChannelStatusAdapter — minimal, no-op for MVP.
// ---------------------------------------------------------------------------
const status: ChannelStatusAdapter<ResolvedAccount> = {
  buildAccountSnapshot: ({ account }): { accountId: string; configured: boolean } => ({
    accountId: account.accountId,
    configured: true,
  }),
};

// ---------------------------------------------------------------------------
// ChannelPlugin export
// ---------------------------------------------------------------------------
export const mdeditorPlugin: ChannelPlugin<ResolvedAccount> = {
  id: "mdeditor",
  meta: {
    id: "mdeditor",
    label: "M↓ Chat",
    selectionLabel: "M↓ Chat (plugin)",
    docsPath: "/channels/mdeditor",
    docsLabel: "mdeditor",
    blurb: "Local M↓ desktop chat via UDS.",
    order: 90,
    quickstartAllowFrom: false,
  },
  capabilities: {
    chatTypes: ["direct"],
  },
  config,
  messaging,
  streaming,
  outbound,
  status,
};

// ---------------------------------------------------------------------------
// Wire the host-frame handler: messages FROM M↓ host arriving on UDS.
// ---------------------------------------------------------------------------
export async function startChannel(): Promise<void> {
  setHostFrameHandler((f) => onHostFrame(f));
}

function onHostFrame(f: Frame): void {
  switch (f.type) {
    case "user.message":
      {
        const sid = (f.session as string | undefined) ?? getOrCreateDefaultSession();
        const msgId = "m-" + Date.now().toString(36);
        getSessionPool().append(sid, {
          id: msgId,
          role: "user",
          text: (f.text as string | undefined) ?? "",
        });
        // Real call: getMdeditorRuntime().runtime.inboundUserMessage(...)
        // Deferred to Task 9 — consult ~/git/openclaw/src/plugin-sdk/index.ts for the live API.
        // The session pool path keeps the channel testable without the runtime.
      }
      break;

    case "session.list":
      sendToHost({
        v: 1,
        type: "session.list.result",
        sessions: getSessionPool().list(),
      });
      break;

    case "session.new":
      {
        const s = getSessionPool().create((f.title as string | undefined) ?? undefined);
        sendToHost({
          v: 1,
          type: "session.list.result",
          sessions: getSessionPool().list(),
          focus: s.id,
        });
      }
      break;

    case "session.replay":
      {
        const sid = f.id as string;
        const after = (f.after_msg_id as string | undefined) ?? "";
        const msgs = after
          ? getSessionPool().messagesAfter(sid, after)
          : getSessionPool().messages(sid);
        for (const m of msgs) {
          sendToHost({
            v: 1,
            type: m.role === "agent" ? "agent.message.end" : "user.message",
            session: sid,
            msg_id: m.id,
            text: m.text,
          });
        }
      }
      break;

    default:
      // Unknown frame: ignore.
      break;
  }
}

let cachedDefaultSession: string | null = null;
function getOrCreateDefaultSession(): string {
  if (cachedDefaultSession && getSessionPool().get(cachedDefaultSession)) {
    return cachedDefaultSession;
  }
  const s = getSessionPool().create("New chat");
  cachedDefaultSession = s.id;
  return s.id;
}

export { stopServer, ensureServer };
