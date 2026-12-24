import { pinyin } from 'pinyin-pro';

export interface CSPartySearchOption {
  label: string;
  value: string;
  searchText: string;
}

export interface CSPartyLike {
  code: string;
  name: string;
}

function normalizeSearchText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

/** 客户下拉选项：支持名称/编码、全拼与拼音首字母检索。 */
export function buildCSPartySearchOption(party: CSPartyLike): CSPartySearchOption {
  const name = party.name || party.code;
  const syllables = pinyin(name, { toneType: 'none', type: 'array' });
  const fullPinyin = syllables.join('');
  const initials = syllables.map((syllable) => syllable[0] ?? '').join('');
  const code = (party.code ?? '').trim();
  const showCode = code.length > 0 && code.length <= 20 && !code.startsWith('T-P-');
  const label = showCode ? `${name}（${code}）` : name;
  return {
    label,
    value: party.code,
    searchText: normalizeSearchText(`${label} ${name} ${party.code} ${fullPinyin} ${initials}`),
  };
}

export function filterCSPartyOption(inputValue: string, option?: unknown): boolean {
  const keyword = normalizeSearchText(inputValue);
  if (!keyword) return true;
  const searchText = (option as { searchText?: string } | undefined)?.searchText ?? '';
  return searchText.includes(keyword);
}

export const ALL_PARTY_OPTION: CSPartySearchOption = {
  label: '全部公司',
  value: 'ALL',
  searchText: normalizeSearchText('全部公司 ALL'),
};
