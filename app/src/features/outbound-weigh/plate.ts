export const PROVINCE_ABBRS = [
  '晋',
  '陕',
  '冀',
  '豫',
  '蒙',
  '京',
  '津',
  '鲁',
  '苏',
  '浙',
  '皖',
  '沪',
  '渝',
  '川',
  '鄂',
  '湘',
  '赣',
  '粤',
  '桂',
  '甘',
  '宁',
  '青',
  '新',
  '藏',
  '辽',
  '吉',
  '黑',
  '闽',
  '贵',
  '云',
  '琼',
] as const;

const PROVINCE_SET = new Set<string>(PROVINCE_ABBRS);

const STANDARD_OR_NEW_ENERGY_PLATE =
  /^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z](?:[A-HJ-NP-Z0-9]{4}[A-HJ-NP-Z0-9挂学警港澳]|[DF][A-HJ-NP-Z0-9]{5}|[A-HJ-NP-Z0-9]{5}[DF])$/;

export type PlateSource = 'scale' | 'history' | 'default' | 'manual' | 'locked';

export function normalizePlate(raw?: string | null): string {
  if (!raw) return '';
  return raw.replace(/[\s·•-]/g, '').toUpperCase();
}

export function formatPlateDisplay(raw?: string | null): string {
  const plate = normalizePlate(raw);
  if (plate.length < 3) return plate;
  return `${plate.slice(0, 2)}·${plate.slice(2)}`;
}

export function validatePlate(raw?: string | null): {
  valid: boolean;
  plate: string;
  message?: string;
} {
  const plate = normalizePlate(raw);
  if (!plate) {
    return { valid: false, plate: '', message: '请先选择或输入车牌号' };
  }
  if (!PROVINCE_SET.has(plate.slice(0, 1))) {
    return { valid: false, plate, message: '首位请先点选省份简称' };
  }
  if (!STANDARD_OR_NEW_ENERGY_PLATE.test(plate)) {
    return {
      valid: false,
      plate,
      message: '请输入正确的 7 位或 8 位车牌号（如 晋A88888）',
    };
  }
  return { valid: true, plate };
}

export function isProvinceChar(char: string): boolean {
  return PROVINCE_SET.has(char);
}

export interface PickInitialPlateParams {
  manualPlate: string;
  manualSource: PlateSource;
  scaleCandidatePlates: string[];
  defaultPlate?: string;
  recentPlates?: string[];
}

export function pickInitialPlate(params: PickInitialPlateParams): {
  plate: string;
  source: PlateSource;
} {
  const manual = normalizePlate(params.manualPlate);
  if (manual) {
    return { plate: manual, source: params.manualSource };
  }
  const firstScale = normalizePlate(params.scaleCandidatePlates[0]);
  if (firstScale) {
    return { plate: firstScale, source: 'scale' };
  }
  const fallbackDefault = normalizePlate(params.defaultPlate);
  if (fallbackDefault) {
    return { plate: fallbackDefault, source: 'default' };
  }
  const firstRecent = normalizePlate(params.recentPlates?.[0]);
  if (firstRecent) {
    return { plate: firstRecent, source: 'history' };
  }
  return { plate: '', source: 'manual' };
}
