import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CascaderOption,
  filterCascaderOptions,
  filterSelectOptions,
  findCascaderPath,
  formatCascaderDisplay,
  getCascaderLevelOptions,
  type SelectOption,
} from '@/components/shared/selectUtils';
import {
  dismissToast,
  subscribeToasts,
  toast,
  type ToastItem,
} from '@/components/feedback/toastStore';

describe('selectUtils', () => {
  const selectOptions: SelectOption<number>[] = [
    {
      value: 1,
      label: '晋中丰源粮行',
      subtitle: '编码 SUP-001',
      badge: '常用',
      keywords: ['jinzhong', 'fengyuan'],
    },
    {
      value: 2,
      label: '汾阳恒昌农副',
      subtitle: '编码 SUP-002',
      keywords: ['fenyang'],
    },
    {
      value: 3,
      label: '原粮采购运费',
      subtitle: 'EXP-FREIGHT',
      badge: '需合同',
    },
  ];

  it('filters SelectOption by label, subtitle, badge and keywords case-insensitively', () => {
    expect(filterSelectOptions(selectOptions, '')).toHaveLength(3);
    expect(filterSelectOptions(selectOptions, '   ')).toHaveLength(3);
    expect(filterSelectOptions(selectOptions, '丰源').map((o) => o.value)).toEqual([1]);
    expect(filterSelectOptions(selectOptions, 'sup-002').map((o) => o.value)).toEqual([2]);
    expect(filterSelectOptions(selectOptions, '需合同').map((o) => o.value)).toEqual([3]);
    expect(filterSelectOptions(selectOptions, 'JINZHONG').map((o) => o.value)).toEqual([1]);
  });

  const cascaderOptions: CascaderOption<number>[] = [
    {
      value: 10,
      label: '晋中丰源粮行',
      children: [
        { value: 101, label: 'HT-2026-001 · 高粱采购合同', subtitle: '总额 ¥500000' },
        { value: 102, label: 'HT-2026-002 · 小麦补充协议', subtitle: '总额 ¥120000' },
      ],
    },
    {
      value: 20,
      label: '文水牧原养殖场',
    },
  ];

  it('resolves cascader paths and level options accurately', () => {
    const path = findCascaderPath(cascaderOptions, [10, 102]);
    expect(path.map((n) => n.label)).toEqual([
      '晋中丰源粮行',
      'HT-2026-002 · 小麦补充协议',
    ]);
    expect(formatCascaderDisplay(path)).toBe(
      '晋中丰源粮行 / HT-2026-002 · 小麦补充协议',
    );
    expect(formatCascaderDisplay(path, ' > ')).toBe(
      '晋中丰源粮行 > HT-2026-002 · 小麦补充协议',
    );

    expect(findCascaderPath(cascaderOptions, [10, 999]).map((n) => n.value)).toEqual([10]);
    expect(getCascaderLevelOptions(cascaderOptions, [], 0)).toHaveLength(2);
    expect(getCascaderLevelOptions(cascaderOptions, [10], 1).map((n) => n.value)).toEqual([
      101,
      102,
    ]);
    expect(getCascaderLevelOptions(cascaderOptions, [20], 1)).toEqual([]);
  });

  it('filters current cascader level options', () => {
    const level1 = getCascaderLevelOptions(cascaderOptions, [10], 1);
    expect(filterCascaderOptions(level1, '小麦').map((n) => n.value)).toEqual([102]);
    expect(filterCascaderOptions(level1, '500000').map((n) => n.value)).toEqual([101]);
  });
});

describe('toastStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    dismissToast();
  });

  afterEach(() => {
    dismissToast();
    vi.useRealTimers();
  });

  it('notifies subscribers, auto-dismisses after duration, and supports manual dismiss', () => {
    let latest: ToastItem[] = [];
    const unsubscribe = subscribeToasts((items) => {
      latest = items;
    });

    const id1 = toast.success('已保存', '草稿已写入本机', 2000);
    expect(latest).toHaveLength(1);
    expect(latest[0]?.tone).toBe('success');
    expect(latest[0]?.title).toBe('已保存');

    const id2 = toast.error('提交失败', '网络超时', 3000);
    expect(latest.map((i) => i.id)).toEqual([id1, id2]);

    // 超过 2 条时保留最新 2 条
    const id3 = toast.warning('余额不足');
    expect(latest.map((i) => i.id)).toEqual([id2, id3]);

    vi.advanceTimersByTime(2600);
    // id3 默认 duration 2600ms 已过期，id2 (3000ms) 仍在
    expect(latest.map((i) => i.id)).toEqual([id2]);

    dismissToast(id2);
    expect(latest).toHaveLength(0);

    unsubscribe();
  });
});
