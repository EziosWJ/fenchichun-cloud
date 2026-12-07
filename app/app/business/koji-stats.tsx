import React from 'react';
import { KOJI_CONFIG } from '@/features/material-stats/configs';
import { MaterialStatsScreen } from '@/features/material-stats/MaterialStatsScreen';

export default function KojiStatsScreen() {
  return <MaterialStatsScreen config={KOJI_CONFIG} />;
}
