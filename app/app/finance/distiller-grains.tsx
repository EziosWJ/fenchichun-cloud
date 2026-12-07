import React from 'react';
import { DISTILLER_GRAINS_CONFIG } from '@/features/material-stats/configs';
import { MaterialStatsScreen } from '@/features/material-stats/MaterialStatsScreen';

export default function DistillerGrainsScreen() {
  return <MaterialStatsScreen config={DISTILLER_GRAINS_CONFIG} />;
}
