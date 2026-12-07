import React from 'react';
import { OTHER_MATERIALS_CONFIG } from '@/features/material-stats/configs';
import { MaterialStatsScreen } from '@/features/material-stats/MaterialStatsScreen';

export default function OtherMaterialsScreen() {
  return <MaterialStatsScreen config={OTHER_MATERIALS_CONFIG} />;
}
