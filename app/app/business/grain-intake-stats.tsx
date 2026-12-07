import React from 'react';
import { GRAIN_INTAKE_CONFIG } from '@/features/material-stats/configs';
import { MaterialStatsScreen } from '@/features/material-stats/MaterialStatsScreen';

export default function GrainIntakeStatsScreen() {
  return <MaterialStatsScreen config={GRAIN_INTAKE_CONFIG} />;
}
