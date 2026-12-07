import React from 'react';
import { WOOD_CHIPS_CONFIG } from '@/features/material-stats/configs';
import { MaterialStatsScreen } from '@/features/material-stats/MaterialStatsScreen';

export default function WoodChipsScreen() {
  return <MaterialStatsScreen config={WOOD_CHIPS_CONFIG} />;
}
