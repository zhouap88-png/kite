import type { Message, Requirement } from '../types.js';

export interface ChannelAdapter {
  readonly channelName: 'feishu';
  isConnected(): boolean;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  projectMessage(requirement: Requirement, message: Message): Promise<void>;
}

/**
 * Determines whether a desktop message should be projected to external IM (Feishu).
 * Noise-reduction rule: never spam external IM with raw tool_trace logs.
 */
export function shouldProjectToExternalIm(message: Message): boolean {
  if (!message.syncToIm) return false;
  if (message.sourceChannel !== 'desktop') return false;
  if (message.msgType === 'tool_trace') return false;
  return true;
}

/**
 * v0.2 Feishu WebSocket Long-Connection adapter scaffold.
 * Ready to drop in `@larksuiteoapi/node-sdk` WSClient without public webhook servers.
 */
export class FeishuChannelBridge implements ChannelAdapter {
  readonly channelName = 'feishu' as const;
  private connected = false;

  isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async projectMessage(requirement: Requirement, message: Message): Promise<void> {
    if (!this.connected || !requirement.feishuChatId) return;
    if (!shouldProjectToExternalIm(message)) return;
    // v0.2: dispatch Feishu interactive card / text message via WSClient & REST API
  }
}
