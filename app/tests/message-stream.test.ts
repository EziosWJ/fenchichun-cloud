import { expect, it } from 'vitest';
import { messageFrames } from '@/features/messages/stream';

it('断包、合包和重连只用消息事件触发重读，忽略心跳和事件附带的内容', () => {
  const events: string[] = [];
  const consume = messageFrames((t) => events.push(t));
  consume('data: {"type":"rea');
  consume('dy"}\n\ndata: {"type":"heartbeat"}\n\ndata: {"type":"settlement","id":4}\r\n');
  consume('\r\ndata: {"type":"read"}\n\ndata: {"type":"ready"}\n\n');
  expect(events).toEqual(['ready', 'settlement', 'read', 'ready']);
});
