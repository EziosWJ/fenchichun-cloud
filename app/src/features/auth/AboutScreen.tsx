import React from 'react';
import { useRouter } from 'expo-router';
import { Info } from 'lucide-react-native';
import { PageHeader, ScreenScaffold, SectionCard } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { AboutUpdateSection } from '@/features/updates/AboutUpdateSection';

export default function AboutScreen() {
  const router = useRouter();
  return (
    <ScreenScaffold
      scroll
      maxWidth="form"
      contentClassName="gap-3 pt-3"
      header={<PageHeader variant="sticky" bordered title="关于" onBack={() => safeBack(router)} />}
    >
      <SectionCard title="版本信息" icon={Info}>
        <AboutUpdateSection />
      </SectionCard>
    </ScreenScaffold>
  );
}
