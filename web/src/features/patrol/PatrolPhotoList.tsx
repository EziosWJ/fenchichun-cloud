import { useEffect, useState } from 'react';
import { Image, Space } from 'antd';
import { getAssetBlob } from '../../lib/api/client';
import { fileDownloadUrl } from './api';

interface PatrolPhotoListProps {
  fileIds: number[];
  size?: number;
}

function AuthPatrolImage({ fileId, size }: { fileId: number; size: number }) {
  const [src, setSrc] = useState<string>('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    void getAssetBlob(fileDownloadUrl(fileId))
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [fileId]);

  if (!src) {
    return (
      <div
        style={{
          width: size,
          height: size,
          borderRadius: 6,
          background: '#f5f5f5',
        }}
      />
    );
  }

  return (
    <Image
      width={size}
      height={size}
      style={{ objectFit: 'cover', borderRadius: 6 }}
      src={src}
    />
  );
}

export function PatrolPhotoList({ fileIds, size = 40 }: PatrolPhotoListProps) {
  if (!fileIds || fileIds.length === 0) {
    return <span>—</span>;
  }
  return (
    <Image.PreviewGroup>
      <Space size={4}>
        {fileIds.map((id) => (
          <AuthPatrolImage key={id} fileId={id} size={size} />
        ))}
      </Space>
    </Image.PreviewGroup>
  );
}
