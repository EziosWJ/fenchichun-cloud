import React from 'react';
import { View } from 'react-native';
import { MAX_REMARK_LENGTH } from './customer';
import { Input, Text } from '@/components/ui';
import { EditableProofGallery } from './ProofGallery';
import { SettlementBreakdown } from './SettlementBreakdown';
import type { Ticket } from './types';

export interface PaymentFormProps {
  rows: Ticket[];
  proofs: string[];
  remark: string;
  onProofsChange: (next: string[]) => void;
  onRemarkChange: (next: string) => void;
  disabled: boolean;
  submitting?: boolean;
  oversizeError?: boolean;
}

export function PaymentForm({
  rows,
  proofs,
  remark,
  onProofsChange,
  onRemarkChange,
  disabled,
  submitting = false,
  oversizeError = false,
}: PaymentFormProps) {
  const formLocked = disabled || submitting;
  const remarkLength = Array.from(remark.trim()).length;
  const remarkTooLong = remarkLength > MAX_REMARK_LENGTH;

  return (
    <View className="gap-3">
      <SettlementBreakdown rows={rows} showTotalHeader flat />

      <View className="border-y border-border bg-surface px-4 py-4">
        <EditableProofGallery
          proofs={proofs}
          onChange={onProofsChange}
          disabled={formLocked}
        />
      </View>

      <View className="border-y border-border bg-surface px-4 py-4">
        <Input
          editable={!formLocked}
          label="备注（选填）"
          placeholder="选填，不超过 200 字"
          maxLength={MAX_REMARK_LENGTH}
          multiline
          value={remark}
          onChangeText={onRemarkChange}
          error={remarkTooLong ? `备注不能超过 ${MAX_REMARK_LENGTH} 字` : undefined}
          helperText={!remarkTooLong ? `${remarkLength} / ${MAX_REMARK_LENGTH}` : undefined}
        />
      </View>

      {oversizeError ? (
        <View className="border-y border-danger-border bg-danger-subtle px-4 py-3">
          <Text variant="body-sm" tone="danger">
            凭证请求超过 80 MiB，请更换较小的图片
          </Text>
        </View>
      ) : null}
    </View>
  );
}
