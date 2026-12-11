import React, { useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Camera, Check, RefreshCw, Truck, X } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text, cn } from '@/components/ui';
import { BottomSheetModal, StatusBadge } from '@/components/shared';
import {
  PROVINCE_ABBRS,
  formatPlateDisplay,
  isProvinceChar,
  normalizePlate,
  validatePlate,
} from './plate';
import type { PlateCandidate, PlateSource } from './types';
import { formatFullTime } from './utils';

export interface PlateSelectorSheetProps {
  visible: boolean;
  currentPlate: string;
  candidates: PlateCandidate[];
  candidatesAvailable: boolean;
  candidatesMessage?: string;
  recentPlates: string[];
  defaultPlate?: string;
  refreshing?: boolean;
  inPlaceRefreshMode?: boolean;
  onRefreshCandidates: () => void;
  onSelectPlate: (plate: string, source: PlateSource) => void;
  onClose: () => void;
}

export function PlateSelectorSheet({
  visible,
  currentPlate,
  candidates,
  candidatesAvailable,
  candidatesMessage,
  recentPlates,
  defaultPlate,
  refreshing = false,
  inPlaceRefreshMode = false,
  onRefreshCandidates,
  onSelectPlate,
  onClose,
}: PlateSelectorSheetProps) {
  const colors = useThemeColors();
  const initialNormalized = normalizePlate(currentPlate);
  const initialProvince =
    initialNormalized && isProvinceChar(initialNormalized.slice(0, 1))
      ? initialNormalized.slice(0, 1)
      : '晋';
  const initialRest =
    initialNormalized && isProvinceChar(initialNormalized.slice(0, 1))
      ? initialNormalized.slice(1)
      : initialNormalized;

  const [province, setProvince] = useState(initialProvince);
  const [rest, setRest] = useState(initialRest);

  const commonPlates = useMemo(() => {
    const candidateSet = new Set(candidates.map((item) => normalizePlate(item.plate)));
    const list: string[] = [];
    const seen = new Set<string>();
    for (const raw of [defaultPlate, ...recentPlates]) {
      const normalized = normalizePlate(raw);
      if (!normalized || candidateSet.has(normalized) || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      list.push(normalized);
    }
    return list;
  }, [candidates, defaultPlate, recentPlates]);

  const manualRaw = `${province}${rest}`;
  const validation = useMemo(() => validatePlate(manualRaw), [manualRaw]);
  const normalizedCurrent = normalizePlate(currentPlate);

  const handleConfirmManual = () => {
    if (!validation.valid) return;
    onSelectPlate(validation.plate, 'manual');
    onClose();
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="选择或输入车牌"
      subtitle={
        inPlaceRefreshMode
          ? '修改后将直接刷新首磅码，不会释放当前称重台占用'
          : '优先点选地磅刚识别的车牌，也可以手动输入'
      }
      onClose={onClose}
      footer={
        <Button
          size="lg"
          label={
            validation.valid
              ? `确认使用 ${formatPlateDisplay(validation.plate)}`
              : '请先输入完整车牌号'
          }
          disabled={!validation.valid}
          onPress={handleConfirmManual}
        />
      }
    >
      <View className="gap-5 pb-2">
        {/* 区块 1：地磅刚刚识别 */}
        <View className="gap-2.5">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <Camera size={18} color={colors.brandText} />
              <Text variant="title-sm" className="font-semibold">
                地磅刚刚识别
              </Text>
            </View>
            <Pressable
              onPress={onRefreshCandidates}
              disabled={refreshing}
              hitSlop={8}
              className="min-h-[40px] flex-row items-center gap-1.5 rounded-xl border border-border bg-surface px-3 active:bg-surface-secondary"
            >
              <RefreshCw size={15} color={colors.brandText} />
              <Text variant="body-sm" tone="brand" className="font-medium">
                {refreshing ? '识别中…' : '重新识别'}
              </Text>
            </Pressable>
          </View>

          {candidates.length > 0 ? (
            <View className="gap-2.5">
              {candidates.map((item) => {
                const normalized = normalizePlate(item.plate);
                const selected = normalized === normalizedCurrent;
                const latestEvent = item.sourceEvents?.[item.sourceEvents.length - 1];
                const cameraName = latestEvent?.cameraName || '地磅抓拍';
                const timeText = formatFullTime(
                  latestEvent?.recognizedAt || item.lastReceivedAt,
                );
                return (
                  <Pressable
                    key={item.id || normalized}
                    onPress={() => {
                      onSelectPlate(normalized, 'scale');
                      onClose();
                    }}
                    className={cn(
                      'flex-row items-center justify-between gap-3 rounded-2xl border px-4 py-3.5',
                      selected
                        ? 'border-brand-border bg-brand-subtle'
                        : 'border-border bg-surface active:bg-surface-secondary',
                    )}
                  >
                    <View className="flex-1 gap-1">
                      <View className="flex-row items-center gap-2">
                        <Text variant="title-lg" tabular className="font-bold">
                          {formatPlateDisplay(normalized)}
                        </Text>
                        <StatusBadge label="地磅识别" tone="brand" />
                      </View>
                      <Text variant="caption" tone="secondary">
                        {cameraName}
                        {timeText ? ` · ${timeText}` : ''}
                      </Text>
                    </View>
                    {selected ? (
                      <Check size={22} color={colors.brandText} />
                    ) : (
                      <Text variant="body-strong" tone="brand">
                        使用
                      </Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View className="rounded-xl border border-border bg-surface-secondary px-4 py-3">
              <Text variant="body-sm" tone="secondary">
                {candidatesAvailable
                  ? '暂无地磅新识别车牌，请在下方选择常用车牌或手动输入'
                  : candidatesMessage || '地磅车牌识别暂未连接，请点选常用车牌或手动输入'}
              </Text>
            </View>
          )}
        </View>

        {/* 区块 2：常用车牌 */}
        {commonPlates.length > 0 ? (
          <>
            <Separator />
            <View className="gap-2.5">
              <View className="flex-row items-center gap-2">
                <Truck size={18} color={colors.foregroundSecondary} />
                <Text variant="title-sm" className="font-semibold">
                  常用车牌
                </Text>
              </View>
              <View className="flex-row flex-wrap gap-2.5">
                {commonPlates.map((plate) => {
                  const selected = plate === normalizedCurrent;
                  const source: PlateSource =
                    plate === normalizePlate(defaultPlate) ? 'default' : 'history';
                  return (
                    <Pressable
                      key={plate}
                      onPress={() => {
                        onSelectPlate(plate, source);
                        onClose();
                      }}
                      className={cn(
                        'min-h-[48px] flex-row items-center gap-2 rounded-xl border px-4 py-2.5',
                        selected
                          ? 'border-brand-border bg-brand-subtle'
                          : 'border-border bg-surface active:bg-surface-secondary',
                      )}
                    >
                      <Text variant="body-strong" tabular>
                        {formatPlateDisplay(plate)}
                      </Text>
                      {selected ? <Check size={16} color={colors.brandText} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </>
        ) : null}

        <Separator />

        {/* 区块 3：手动输入车牌（省份简称点选 + 字母数字输入） */}
        <View className="gap-3">
          <Text variant="title-sm" className="font-semibold">
            手动输入车牌
          </Text>

          <View className="flex-row items-center gap-2 rounded-2xl border border-border-strong bg-surface px-3.5 py-2.5">
            <View className="min-h-[44px] min-w-[48px] items-center justify-center rounded-xl bg-brand-subtle px-3">
              <Text variant="title" className="font-bold text-brand-text">
                {province}
              </Text>
            </View>
            <TextInput
              value={rest}
              onChangeText={(value) => {
                const cleaned = normalizePlate(value);
                if (cleaned && isProvinceChar(cleaned.slice(0, 1))) {
                  setProvince(cleaned.slice(0, 1));
                  setRest(cleaned.slice(1, 8));
                  return;
                }
                setRest(cleaned.slice(0, 7));
              }}
              placeholder="输入字母和数字（如 A88888）"
              placeholderTextColor={colors.foregroundTertiary}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={8}
              style={{
                flex: 1,
                fontSize: 20,
                fontWeight: '700',
                color: colors.foreground,
                paddingVertical: 6,
              }}
            />
            {rest.length > 0 ? (
              <Pressable
                onPress={() => setRest('')}
                hitSlop={8}
                accessibilityLabel="清空车牌输入"
                className="min-h-[36px] min-w-[36px] items-center justify-center rounded-lg active:bg-surface-secondary"
              >
                <X size={18} color={colors.foregroundSecondary} />
              </Pressable>
            ) : null}
          </View>

          {rest.length > 0 && !validation.valid ? (
            <Text variant="body-sm" tone="danger">
              {validation.message}
            </Text>
          ) : (
            <Text variant="caption" tone="secondary">
              先点下方省份简称，再输入后面的字母和数字即可
            </Text>
          )}

          <View className="flex-row flex-wrap gap-2">
            {PROVINCE_ABBRS.map((abbr) => {
              const active = abbr === province;
              return (
                <Pressable
                  key={abbr}
                  onPress={() => setProvince(abbr)}
                  className={cn(
                    'min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-2.5',
                    active
                      ? 'border-brand-border bg-brand-subtle'
                      : 'border-border bg-surface active:bg-surface-secondary',
                  )}
                >
                  <Text
                    variant="body-strong"
                    tone={active ? 'brand' : 'default'}
                  >
                    {abbr}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </BottomSheetModal>
  );
}
