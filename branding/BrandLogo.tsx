// 构建时复制到两个网站，使用目标端生成的配置。
import { useState, type CSSProperties } from 'react';
import { brand, logoAssets } from './brand';

type BrandLogoProps = {
  placement: keyof typeof brand.display;
  background: 'light' | 'dark';
  decorative?: boolean;
  fallbackClassName?: string;
};

export function BrandLogo({
  placement,
  background,
  decorative = false,
  fallbackClassName,
}: BrandLogoProps) {
  const { variant, size, tone } = brand.display[placement];
  const assetTone = tone === 'auto' ? background : tone === 'white' ? 'dark' : 'light';
  const file = logoAssets[variant][assetTone];

  return (
    <LogoImage
      key={file}
      src={file ? import.meta.env.BASE_URL + file : null}
      size={size}
      decorative={decorative}
      fallbackClassName={fallbackClassName}
    />
  );
}

function LogoImage({
  src,
  size,
  decorative,
  fallbackClassName,
}: {
  src: string | null;
  size: number;
  decorative: boolean;
  fallbackClassName?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = src !== null && !failed;

  return (
    <span
      className={showImage ? undefined : fallbackClassName}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : brand.brandName}
      style={{
        '--brand-logo-color': brand.primaryColor,
        display: 'inline-grid',
        placeItems: 'center',
        flexShrink: 0,
        width: size,
        height: size,
      } as CSSProperties}
    >
      {showImage ? (
        <img src={src} alt="" width={size} height={size} style={{ objectFit: 'contain' }} onError={() => setFailed(true)} />
      ) : brand.initial}
    </span>
  );
}
