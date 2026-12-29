import { createHmac } from 'node:crypto';
import { getHandoffVerificationStatus, HANDOFF_VERIFICATION_LABELS } from '../verification-status.js';
import type {
  ClarificationCardPayload,
  GateCardPayload,
  HandoffCardPayload,
  Message,
  Requirement,
} from '../types.js';

export interface ChannelAdapter {
  readonly channelName: 'feishu';
  isConnected(): boolean;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  projectMessage(requirement: Requirement, message: Message, actorName?: string): Promise<void>;
}

export interface MinimalWebSocket {
  binaryType?: string;
  readyState: number;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (ev: { data?: unknown }) => void
  ): void;
}

export interface FeishuBridgeConfig {
  webhookUrl?: string;
  signSecret?: string;
  appId?: string;
  appSecret?: string;
  apiBaseUrl?: string;
  timeoutMs?: number;
  /** `'websocket'` establishes an outbound WSS connection to Feishu with zero public IP required (`M3`). */
  connectionMode?: 'webhook' | 'websocket';
  onInboundPayload?: (payload: Record<string, unknown>) => Promise<unknown>;
  wsFactory?: (url: string) => MinimalWebSocket;
  reconnectDelayMs?: number;
}

export type ParsedFeishuInboundEvent =
  | { kind: 'url_verification'; challenge: string }
  | {
      kind: 'resolve_gate';
      requirementId: string;
      messageId: string;
      decision: 'approved' | 'rejected';
      feedback?: string;
    }
  | {
      kind: 'im_message';
      externalMsgId: string;
      chatId: string;
      chatType: 'p2p' | 'group';
      senderOpenId: string;
      text: string;
    }
  | { kind: 'ignored' };

export function parseFeishuInboundEvent(body: Record<string, unknown>): ParsedFeishuInboundEvent {
  if (body.type === 'url_verification') {
    return { kind: 'url_verification', challenge: String(body.challenge ?? '') };
  }

  const headerObj = (body.header as Record<string, unknown> | undefined) ?? {};
  const eventType = String(headerObj.event_type ?? body.type ?? '');

  const eventBody = (body.event as Record<string, unknown> | undefined) ?? body;
  const actionObj =
    (body.action as Record<string, unknown> | undefined) ??
    (eventBody.action as Record<string, unknown> | undefined) ??
    {};
  const actionValue = (actionObj.value as Record<string, unknown> | undefined) ?? {};
  if (actionValue.action === 'resolve_gate' || eventType === 'card.action.trigger') {
    if (actionValue.action === 'resolve_gate' && actionValue.requirementId) {
      return {
        kind: 'resolve_gate',
        requirementId: String(actionValue.requirementId),
        messageId: String(actionValue.messageId ?? ''),
        decision: actionValue.decision === 'rejected' ? 'rejected' : 'approved',
        feedback: actionValue.feedback ? String(actionValue.feedback) : undefined,
      };
    }
  }

  if (eventType === 'im.message.receive_v1') {
    const msgObj = (eventBody.message as Record<string, unknown> | undefined) ?? {};
    const senderObj = (eventBody.sender as Record<string, unknown> | undefined) ?? {};
    const senderIdObj = (senderObj.sender_id as Record<string, unknown> | undefined) ?? {};
    const externalMsgId = msgObj.message_id ? String(msgObj.message_id) : '';
    const chatId = msgObj.chat_id ? String(msgObj.chat_id) : '';
    const rawChatType = String(msgObj.chat_type ?? 'group').toLowerCase();
    const chatType: 'p2p' | 'group' = rawChatType === 'p2p' ? 'p2p' : 'group';
    const senderOpenId = senderIdObj.open_id ? String(senderIdObj.open_id) : '';
    let text = '';
    if (typeof msgObj.content === 'string') {
      try {
        const parsed = JSON.parse(msgObj.content) as { text?: string };
        text = String(parsed.text ?? '').trim();
      } catch {
        text = msgObj.content.trim();
      }
    }
    // Strip Feishu @_user_1 mention placeholders left in group text
    text = text.replace(/@_user_\d+\s*/g, '').trim();
    if (!chatId || !text) return { kind: 'ignored' };
    return {
      kind: 'im_message',
      externalMsgId,
      chatId,
      chatType,
      senderOpenId,
      text,
    };
  }

  return { kind: 'ignored' };
}

// --- Zero-dependency Feishu pbbp2 Protobuf Wire Codec (for official WSS Long Connection) ---

export interface FeishuWsFrame {
  seqId: bigint;
  logId: bigint;
  service: number;
  method: number; // 0 = control (ping/pong), 1 = data (event/card)
  headers: Record<string, string>;
  payload: Uint8Array;
}

function readVarint(buf: Uint8Array, offset: number): [bigint, number] {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++];
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return [result, pos];
    shift += 7n;
    if (shift > 63n) throw new Error('Malformed pbbp2 varint');
  }
  throw new Error('Truncated pbbp2 varint');
}

function writeVarint(out: number[], value: bigint): void {
  let v = value < 0n ? BigInt.asUintN(64, value) : value;
  while (v >= 0x80n) {
    out.push(Number(v & 0x7fn) | 0x80);
    v >>= 7n;
  }
  out.push(Number(v));
}

function writeBytesField(out: number[], fieldNo: number, bytes: Uint8Array): void {
  writeVarint(out, BigInt((fieldNo << 3) | 2));
  writeVarint(out, BigInt(bytes.length));
  for (let i = 0; i < bytes.length; i++) out.push(bytes[i]);
}

export function decodeFeishuWsFrame(buf: Uint8Array): FeishuWsFrame {
  const frame: FeishuWsFrame = {
    seqId: 0n,
    logId: 0n,
    service: 0,
    method: 0,
    headers: {},
    payload: new Uint8Array(0),
  };
  const decoder = new TextDecoder();
  let pos = 0;
  while (pos < buf.length) {
    const [tag, nextPos] = readVarint(buf, pos);
    pos = nextPos;
    const fieldNo = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    if (wireType === 0) {
      const [val, p2] = readVarint(buf, pos);
      pos = p2;
      if (fieldNo === 1) frame.seqId = val;
      else if (fieldNo === 2) frame.logId = val;
      else if (fieldNo === 3) frame.service = Number(val);
      else if (fieldNo === 4) frame.method = Number(val);
    } else if (wireType === 2) {
      const [lenBig, p2] = readVarint(buf, pos);
      const len = Number(lenBig);
      const end = p2 + len;
      const sub = buf.subarray(p2, end);
      pos = end;
      if (fieldNo === 5) {
        let hp = 0;
        let hk = '';
        let hv = '';
        while (hp < sub.length) {
          const [htag, hp2] = readVarint(sub, hp);
          const hf = Number(htag >> 3n);
          const hw = Number(htag & 7n);
          if (hw === 2) {
            const [hlenBig, hp3] = readVarint(sub, hp2);
            const hlen = Number(hlenBig);
            const str = decoder.decode(sub.subarray(hp3, hp3 + hlen));
            hp = hp3 + hlen;
            if (hf === 1) hk = str;
            else if (hf === 2) hv = str;
          } else if (hw === 0) {
            const [, hp3] = readVarint(sub, hp2);
            hp = hp3;
          } else {
            break;
          }
        }
        if (hk) frame.headers[hk] = hv;
      } else if (fieldNo === 8) {
        frame.payload = sub;
      }
    } else if (wireType === 5) {
      pos += 4;
    } else if (wireType === 1) {
      pos += 8;
    } else {
      break;
    }
  }
  return frame;
}

export function encodeFeishuWsFrame(frame: FeishuWsFrame): Uint8Array {
  const out: number[] = [];
  const encoder = new TextEncoder();
  writeVarint(out, BigInt((1 << 3) | 0));
  writeVarint(out, frame.seqId);
  writeVarint(out, BigInt((2 << 3) | 0));
  writeVarint(out, frame.logId);
  writeVarint(out, BigInt((3 << 3) | 0));
  writeVarint(out, BigInt(frame.service));
  writeVarint(out, BigInt((4 << 3) | 0));
  writeVarint(out, BigInt(frame.method));
  for (const [k, v] of Object.entries(frame.headers)) {
    const sub: number[] = [];
    writeBytesField(sub, 1, encoder.encode(k));
    writeBytesField(sub, 2, encoder.encode(v));
    writeBytesField(out, 5, Uint8Array.from(sub));
  }
  if (frame.payload.length > 0) {
    writeBytesField(out, 8, frame.payload);
  }
  return Uint8Array.from(out);
}

export interface FeishuInteractiveCard {
  config: { wide_screen_mode: boolean };
  header: {
    template: 'blue' | 'orange' | 'green' | 'wathet' | 'red';
    title: { tag: 'plain_text'; content: string };
  };
  elements: Array<Record<string, unknown>>;
}

/**
 * Determines whether a desktop message should be projected to external IM (Feishu).
 * Noise-reduction & loop-prevention rule: never spam external IM with raw tool_trace logs
 * or echo messages that originated from Feishu itself.
 */
export function shouldProjectToExternalIm(message: Message): boolean {
  if (!message.syncToIm) return false;
  if (message.sourceChannel !== 'desktop') return false;
  if (message.msgType === 'tool_trace') return false;
  return true;
}

/**
 * Computes official Feishu Custom Bot HMAC-SHA256 webhook signature:
 * base64(HmacSHA256(key = `${timestamp}\n${secret}`, data = ""))
 */
export function computeFeishuWebhookSign(
  timestampSec: string | number,
  secret: string
): string {
  const stringToSign = `${timestampSec}\n${secret}`;
  return createHmac('sha256', stringToSign).update('').digest('base64');
}

export function buildFeishuInteractiveCard(
  requirement: Requirement,
  message: Message,
  actorName = 'Kite'
): FeishuInteractiveCard {
  if (message.msgType === 'gate_card' && message.payload) {
    const gate = message.payload as GateCardPayload;
    const elements: Array<Record<string, unknown>> = [
      {
        tag: 'div',
        text: {
          tag: 'lark_md',
          content: `**${gate.gateTitle}**\n${gate.description || ''}`,
        },
      },
    ];
    if (gate.decision === 'pending') {
      elements.push({
        tag: 'action',
        actions: [
          {
            tag: 'button',
            text: { tag: 'plain_text', content: '批准放行' },
            type: 'primary',
            value: {
              action: 'resolve_gate',
              requirementId: requirement.id,
              messageId: message.id,
              decision: 'approved',
            },
          },
          {
            tag: 'button',
            text: { tag: 'plain_text', content: '打回修改' },
            type: 'danger',
            value: {
              action: 'resolve_gate',
              requirementId: requirement.id,
              messageId: message.id,
              decision: 'rejected',
            },
          },
        ],
      });
    }
    return {
      config: { wide_screen_mode: true },
      header: {
        template: 'orange',
        title: {
          tag: 'plain_text',
          content: `[门控待拍板] ${requirement.id} · ${requirement.title}`,
        },
      },
      elements,
    };
  }

  if (message.msgType === 'clarification_card' && message.payload) {
    const clar = message.payload as ClarificationCardPayload;
    const qLines = (clar.questions ?? []).map(
      (q, i) => `${i + 1}. **${q.question}**${q.options?.length ? `\n   选项：${q.options.join(' / ')}` : ''}`
    );
    return {
      config: { wide_screen_mode: true },
      header: {
        template: 'blue',
        title: {
          tag: 'plain_text',
          content: `[需求澄清] ${requirement.id} · ${clar.title || requirement.title}`,
        },
      },
      elements: [
        {
          tag: 'div',
          text: {
            tag: 'lark_md',
            content: `${qLines.join('\n')}\n\n*直接在本群回复文本即可回流至 Kite*`,
          },
        },
      ],
    };
  }

  if (message.msgType === 'handoff_card' && message.payload) {
    const handoff = message.payload as HandoffCardPayload;
    const status = getHandoffVerificationStatus(handoff);
    const attested = status
      ? `\n\n**${HANDOFF_VERIFICATION_LABELS[status]}**（\`.kite/verify.json\`${status === 'passed' ? ' exit 0' : ''}）`
      : '';
    return {
      config: { wide_screen_mode: true },
      header: {
        template: status === 'passed' ? 'green' : status === 'failed' ? 'red' : status === 'invalid_config' ? 'orange' : 'blue',
        title: {
          tag: 'plain_text',
          content: `[阶段交棒] ${requirement.id} · ${handoff.fromStage} → ${handoff.toStage}`,
        },
      },
      elements: [
        {
          tag: 'div',
          text: {
            tag: 'lark_md',
            content: `${handoff.summary}${attested}`,
          },
        },
      ],
    };
  }

  return {
    config: { wide_screen_mode: true },
    header: {
      template: 'wathet',
      title: {
        tag: 'plain_text',
        content: `[${requirement.id}] ${requirement.title}`,
      },
    },
    elements: [
      {
        tag: 'div',
        text: {
          tag: 'lark_md',
          content: `**${actorName}**：${message.content}`,
        },
      },
    ],
  };
}

/**
 * Production Feishu Channel Bridge supporting both:
 * 1) Custom Group Bot Webhook URL (`webhookUrl` + optional `signSecret`)
 * 2) Feishu Enterprise App OpenAPI (`appId` + `appSecret` + `requirement.feishuChatId`)
 */
export class FeishuChannelBridge implements ChannelAdapter {
  readonly channelName = 'feishu' as const;
  private connected = false;
  private config: FeishuBridgeConfig;
  private cachedToken: { token: string; expiresAt: number } | null = null;
  private ws: MinimalWebSocket | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private serviceId = 0;

  constructor(config: FeishuBridgeConfig = {}) {
    this.config = config;
  }

  configure(next: FeishuBridgeConfig): void {
    const credentialsChanged =
      next.appId !== this.config.appId ||
      next.appSecret !== this.config.appSecret ||
      next.apiBaseUrl !== this.config.apiBaseUrl ||
      next.connectionMode !== this.config.connectionMode;
    this.config = { ...this.config, ...next };
    if (credentialsChanged) {
      this.cachedToken = null;
      if (this.connected && this.ws) {
        void this.disconnect().then(() => this.connect()).catch(() => {});
      }
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  isWebSocketActive(): boolean {
    return this.ws !== null && this.ws.readyState === 1;
  }

  async connect(): Promise<void> {
    this.connected = true;
    if (
      this.config.connectionMode === 'websocket' &&
      this.config.appId?.trim() &&
      this.config.appSecret?.trim()
    ) {
      await this.openLongConnection();
    }
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.cachedToken = null;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close(1000, 'client disconnect');
      } catch {
        // ignore close errors
      }
    }
  }

  private async openLongConnection(): Promise<void> {
    if (!this.connected || this.ws) return;
    const base = (this.config.apiBaseUrl || 'https://open.feishu.cn').replace(/\/+$/, '');
    const res = await fetch(`${base}/callback/ws/endpoint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', locale: 'zh' },
      body: JSON.stringify({
        AppID: this.config.appId,
        AppSecret: this.config.appSecret,
      }),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 8000),
    });
    if (!res.ok) {
      throw new Error(`Feishu WS endpoint handshake failed with HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      code?: number;
      msg?: string;
      data?: {
        URL?: string;
        ClientConfig?: { PingInterval?: number; ReconnectInterval?: number };
      };
    };
    const wsUrl = data.data?.URL;
    if (!wsUrl) {
      throw new Error(`Feishu WS endpoint missing URL: ${data.msg ?? 'unknown'}`);
    }
    try {
      const parsedUrl = new URL(wsUrl);
      const sid = Number(parsedUrl.searchParams.get('service_id') ?? '0');
      if (Number.isFinite(sid)) this.serviceId = sid;
    } catch {
      this.serviceId = 0;
    }

    const factory =
      this.config.wsFactory ??
      ((url: string) => new (globalThis as unknown as { WebSocket: new (u: string) => MinimalWebSocket }).WebSocket(url));

    const sock = factory(wsUrl);
    sock.binaryType = 'arraybuffer';
    this.ws = sock;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      sock.addEventListener('open', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });
      sock.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          reject(new Error('Feishu WebSocket connection error'));
        }
      });
    });

    const pingSec = Math.max(15, data.data?.ClientConfig?.PingInterval ?? 90);
    this.pingTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== 1) return;
      try {
        this.ws.send(
          encodeFeishuWsFrame({
            seqId: 0n,
            logId: 0n,
            service: this.serviceId,
            method: 0,
            headers: { type: 'ping' },
            payload: new Uint8Array(0),
          })
        );
      } catch {
        // ignore transient send error
      }
    }, pingSec * 1000);
    this.pingTimer.unref?.();

    sock.addEventListener('message', (ev) => {
      void this.handleWsMessage(sock, ev.data).catch(() => {});
    });

    sock.addEventListener('close', () => {
      if (this.ws === sock) {
        this.ws = null;
      }
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.connected) {
        const delayMs = this.config.reconnectDelayMs ?? 3000;
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          if (this.connected) {
            void this.openLongConnection().catch(() => {});
          }
        }, delayMs);
        this.reconnectTimer.unref?.();
      }
    });
  }

  private async handleWsMessage(sock: MinimalWebSocket, rawData: unknown): Promise<void> {
    if (!this.config.onInboundPayload) return;
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();

    if (typeof rawData === 'string') {
      const parsed = JSON.parse(rawData) as Record<string, unknown>;
      const ackData = await this.config.onInboundPayload(parsed);
      if (sock.readyState === 1) {
        sock.send(JSON.stringify({ code: 200, data: ackData ?? {} }));
      }
      return;
    }

    const bytes =
      rawData instanceof Uint8Array
        ? rawData
        : rawData instanceof ArrayBuffer
          ? new Uint8Array(rawData)
          : Buffer.isBuffer(rawData)
            ? new Uint8Array(rawData)
            : null;
    if (!bytes) return;

    const frame = decodeFeishuWsFrame(bytes);
    if (frame.method !== 1 || frame.payload.length === 0) return;

    const startMs = Date.now();
    const jsonText = decoder.decode(frame.payload);
    const eventObj = JSON.parse(jsonText) as Record<string, unknown>;
    const result = await this.config.onInboundPayload(eventObj);

    if (sock.readyState === 1) {
      const respEnvelope = {
        code: 200,
        headers: {},
        data: result
          ? Buffer.from(JSON.stringify(result), 'utf-8').toString('base64')
          : undefined,
      };
      const ackFrame = encodeFeishuWsFrame({
        seqId: frame.seqId,
        logId: frame.logId,
        service: frame.service,
        method: frame.method,
        headers: {
          ...frame.headers,
          biz_rt: String(Math.max(1, Date.now() - startMs)),
        },
        payload: encoder.encode(JSON.stringify(respEnvelope)),
      });
      sock.send(ackFrame);
    }
  }

  private async getTenantAccessToken(): Promise<string> {
    if (this.cachedToken && this.cachedToken.expiresAt > Date.now()) {
      return this.cachedToken.token;
    }
    const base = (this.config.apiBaseUrl || 'https://open.feishu.cn').replace(/\/+$/, '');
    const res = await fetch(`${base}/open-apis/auth/v3/tenant_access_token/internal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        app_id: this.config.appId,
        app_secret: this.config.appSecret,
      }),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 8000),
    });
    if (!res.ok) {
      throw new Error(`Feishu auth failed with HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      code?: number;
      msg?: string;
      tenant_access_token?: string;
      expire?: number;
    };
    if (!data.tenant_access_token) {
      throw new Error(`Feishu auth missing tenant_access_token: ${data.msg ?? 'unknown'}`);
    }
    const ttlMs = Math.max(60_000, ((data.expire ?? 7200) - 120) * 1000);
    this.cachedToken = {
      token: data.tenant_access_token,
      expiresAt: Date.now() + ttlMs,
    };
    return data.tenant_access_token;
  }

  async projectMessage(
    requirement: Requirement,
    message: Message,
    actorName?: string
  ): Promise<void> {
    if (!this.connected) return;
    if (!shouldProjectToExternalIm(message)) return;

    const webhookUrl = this.config.webhookUrl?.trim();
    const hasOpenApi = Boolean(
      this.config.appId?.trim() && this.config.appSecret?.trim() && requirement.feishuChatId
    );
    if (!webhookUrl && !hasOpenApi) return;

    const card = buildFeishuInteractiveCard(requirement, message, actorName);
    const timeoutMs = this.config.timeoutMs ?? 8000;

    if (webhookUrl) {
      const timestamp = String(Math.floor(Date.now() / 1000));
      const payload: Record<string, unknown> = {
        msg_type: 'interactive',
        card,
      };
      if (this.config.signSecret?.trim()) {
        payload.timestamp = timestamp;
        payload.sign = computeFeishuWebhookSign(timestamp, this.config.signSecret.trim());
      }
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`Feishu webhook POST failed with HTTP ${res.status}`);
      }
      return;
    }

    const token = await this.getTenantAccessToken();
    const base = (this.config.apiBaseUrl || 'https://open.feishu.cn').replace(/\/+$/, '');
    const res = await fetch(`${base}/open-apis/im/v1/messages?receive_id_type=chat_id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        receive_id: requirement.feishuChatId,
        msg_type: 'interactive',
        content: JSON.stringify(card),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`Feishu OpenAPI message POST failed with HTTP ${res.status}`);
    }
  }
}
