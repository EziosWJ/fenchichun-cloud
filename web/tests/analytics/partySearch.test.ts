import { describe, expect, it } from 'vitest';
import {
  ALL_PARTY_OPTION,
  buildCSPartySearchOption,
  filterCSPartyOption,
} from '../../src/features/customer-settlement/partySearch';

describe('customer-settlement party search', () => {
  it('matches customer name, code, full pinyin and pinyin initials', () => {
    const cheng = buildCSPartySearchOption({
      code: 'T-P-e7a4f65d08300179bd06f4be19bf3641',
      name: '成五儿',
    });
    expect(cheng.label).toContain('成五儿');
    expect(filterCSPartyOption('成五', cheng)).toBe(true);
    expect(filterCSPartyOption('cwe', cheng)).toBe(true);
    expect(filterCSPartyOption('CWE', cheng)).toBe(true);
    expect(filterCSPartyOption('chengwu', cheng)).toBe(true);
    expect(filterCSPartyOption('e7a4f65', cheng)).toBe(true);
    expect(filterCSPartyOption('zs', cheng)).toBe(false);

    const zhang = buildCSPartySearchOption({ code: 'C-P-0031', name: '张帅' });
    expect(filterCSPartyOption('zs', zhang)).toBe(true);
    expect(filterCSPartyOption('zhang', zhang)).toBe(true);
    expect(filterCSPartyOption('   ', zhang)).toBe(true);
    expect(filterCSPartyOption('all', ALL_PARTY_OPTION)).toBe(true);
  });
});
