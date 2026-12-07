import React from 'react';
import {
  BarChart3,
  Building2,
  ClipboardCheck,
  FlaskConical,
  Layers,
  QrCode,
  ReceiptText,
  Scale,
  ShieldCheck,
  Truck,
  Wallet,
  Wheat,
} from 'lucide-react-native';
import type { AppModuleDefinition } from '@/features/workspace/modules';

const ICON_MAP = {
  Wallet,
  ReceiptText,
  BarChart3,
  Truck,
  ShieldCheck,
  ClipboardCheck,
  QrCode,
  Scale,
  Building2,
  Layers,
  Wheat,
  FlaskConical,
} as const;

export function ModuleIcon({
  name,
  size = 20,
  color,
}: {
  name: AppModuleDefinition['iconName'];
  size?: number;
  color: string;
}) {
  const Icon = ICON_MAP[name];
  return <Icon size={size} color={color} />;
}
