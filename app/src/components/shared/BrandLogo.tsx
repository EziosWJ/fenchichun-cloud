import { useState } from 'react';
import { Image, View } from 'react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';
import { brand, logoAssets } from '@/generated/branding/brand';

type BrandLogoProps = {
  placement: keyof typeof brand.display;
  background: 'light' | 'dark';
  decorative?: boolean;
};

export function BrandLogo({ placement, background, decorative = false }: BrandLogoProps) {
  const { variant, size, tone } = brand.display[placement];
  const assetTone = tone === 'auto' ? background : tone === 'white' ? 'dark' : 'light';
  const source = logoAssets[variant][assetTone];

  return <LogoImage key={source} source={source} size={size} background={background} decorative={decorative} />;
}

function LogoImage({ source, size, background, decorative }: {
  source: number | null;
  size: number;
  background: BrandLogoProps['background'];
  decorative: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const colors = useThemeColors();

  return (
    <View
      accessible={!decorative}
      accessibilityRole="image"
      accessibilityLabel={decorative ? undefined : brand.brandName}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'yes'}
      className="shrink-0 items-center justify-center"
      // 品牌配置提供各位置的 dp 尺寸。
      style={{ width: size, height: size }}
    >
      {source !== null && !failed ? (
        <Image
          source={source}
          accessible={false}
          resizeMode="contain"
          style={{ width: size, height: size }}
          onError={() => setFailed(true)}
        />
      ) : (
        <View className="h-full w-full items-center justify-center rounded-2xl border border-brand-foreground/25 bg-brand-foreground/15">
          <Text
            variant="title-lg"
            className="font-bold"
            style={{ color: background === 'dark' ? colors.brandForeground : colors.brandText }}
          >
            {brand.initial}
          </Text>
        </View>
      )}
    </View>
  );
}
