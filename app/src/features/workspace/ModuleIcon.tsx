import React from 'react';
import { View } from 'react-native';
import {
  BadgeCheck,
  ChartColumn,
  ChartPie,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  FlaskConical,
  Layers,
  Package,
  QrCode,
  ReceiptText,
  Scale,
  ShieldCheck,
  Tag,
  Truck,
  Wallet,
  Wheat,
} from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import type { AppModuleDefinition } from './modules';

const icons = {
  BadgeCheck,
  ChartColumn,
  ChartPie,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  FlaskConical,
  Layers,
  Package,
  QrCode,
  ReceiptText,
  Scale,
  ShieldCheck,
  Tag,
  Truck,
  Wallet,
  Wheat,
};

export function ModuleIcon({ module: mod }: { module: AppModuleDefinition }) {
  const colors = useThemeColors();
  const Icon = icons[mod.iconName];
  const color = {
    finance: colors.moduleFinance,
    'grain-intake': colors.moduleSite,
    business: colors.moduleSettlement,
    stats: colors.moduleStats,
  }[mod.domain];
  return (
    <View
      className="h-11 w-11 items-center justify-center rounded-xl"
      style={{ backgroundColor: color + '1f' }}
    >
      <Icon size={24} color={color} />
    </View>
  );
}
