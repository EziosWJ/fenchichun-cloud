// Each server frame contains one JSON line. Never use the payload as message data.
export function messageFrames(refresh: (type: string) => void) {
  let carry = '';
  return (chunk: string) => {
    const frames = (carry + chunk).split(/\r?\n\r?\n/);
    carry = frames.pop() ?? '';
    if (carry.length > 4096) throw new Error('消息事件过长');
    for (const frame of frames) {
      const line = frame.split(/\r?\n/).find((v) => v.startsWith('data:'));
      if (!line) continue;
      const { type } = JSON.parse(line.slice(5));
      if (['ready', 'announcement', 'notification', 'read', 'settlement'].includes(type)) refresh(type);
    }
  };
}
