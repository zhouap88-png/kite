import { createHmac } from 'node:crypto';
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

export interface FeishuBridgeConfig {
  webhookUrl?: string;
  signSecret?: string;
  appId?: string;
  appSecret?: string;
  apiBaseUrl?: string;
  timeoutMs?: number;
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
    const attested = handoff.harnessAttestation?.verifiedByHarness
      ? '\n\n✅ **宿主实测通过**（`.kite/verify.json` exit 0）'
      : '';
    return {
      config: { wide_screen_mode: true },
      header: {
        template: 'green',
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

  constructor(config: FeishuBridgeConfig = {}) {
    this.config = config;
  }

  configure(next: FeishuBridgeConfig): void {
    const credentialsChanged =
      next.appId !== this.config.appId ||
      next.appSecret !== this.config.appSecret ||
      next.apiBaseUrl !== this.config.apiBaseUrl;
    this.config = next;
    if (credentialsChanged) {
      this.cachedToken = null;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.cachedToken = null;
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
