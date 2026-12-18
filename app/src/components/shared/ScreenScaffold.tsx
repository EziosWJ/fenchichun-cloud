import React, { useEffect, useState } from 'react';
import {
  Keyboard,
  Platform,
  RefreshControl,
  ScrollView,
  View,
  type ScrollViewInstance,
  type ScrollViewProps,
  type ViewProps,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useTheme, useThemeColors } from '@/design-system';
import { cn } from '@/components/ui';
import { PageContainer, type PageMaxWidth } from './PageContainer';

function ScaffoldStatusBar({ branded }: { branded: boolean }) {
  const isFocused = useIsFocused();
  const { isDark } = useTheme();
  if (!isFocused) return null;
  return <StatusBar style={branded || isDark ? 'light' : 'dark'} />;
}

export interface ScreenScaffoldProps extends ViewProps {
  branded?: boolean;
  scroll?: boolean;
  /** 固定在滚动区上方的顶栏（PageHeader variant="sticky"） */
  header?: React.ReactNode;
  /** 紧贴顶栏下方的吸顶工具条（如深蓝毛玻璃 SearchBar + FilterBar） */
  stickySubHeader?: React.ReactNode;
  /** 右下角悬浮操作按钮（FloatingActionButton），独立于滚动正文 */
  floatingAction?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: Edge[];
  maxWidth?: PageMaxWidth;
  banner?: React.ReactNode;
  footer?: React.ReactNode;
  /** bar(默认): 传统贴底白栏；dock: 透明悬浮底岛（适配 FloatingActionDock，无全宽白墙） */
  footerStyle?: 'bar' | 'dock';
  /** 默认 true：软键盘弹起时自动隐藏底栏与悬浮按钮，避免挤压小屏输入视野 */
  hideFooterOnKeyboard?: boolean;
  /** 默认 true：按当前聚焦页与 branded 状态同步状态栏深浅字色 */
  manageStatusBar?: boolean;
  contentClassName?: string;
  scrollRef?: React.Ref<ScrollViewInstance>;
  keyboardDismissMode?: ScrollViewProps['keyboardDismissMode'];
}

export function ScreenScaffold({
  children,
  branded = false,
  scroll = false,
  header,
  stickySubHeader,
  floatingAction,
  refreshing = false,
  onRefresh,
  edges = ['top'],
  maxWidth = 'content',
  banner,
  footer,
  footerStyle = 'bar',
  hideFooterOnKeyboard = true,
  manageStatusBar = true,
  className,
  contentClassName,
  scrollRef,
  keyboardDismissMode,
  ...rest
}: ScreenScaffoldProps) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const hasFixedTopChrome = Boolean(header || stickySubHeader);
  const showFooter = Boolean(footer) && !(hideFooterOnKeyboard && keyboardVisible);
  const showFloatingAction = Boolean(floatingAction) && !keyboardVisible;
  const isDockFooter = footerStyle === 'dock';

  return (
    <SafeAreaView
      edges={edges}
      className={cn('flex-1 bg-background', className)}
      style={branded ? { backgroundColor: colors.heroStart } : undefined}
      {...rest}
    >
      {manageStatusBar ? <ScaffoldStatusBar branded={branded} /> : null}
      {header ? (
        <View
          className={branded ? undefined : 'bg-background'}
          style={branded ? { backgroundColor: colors.heroStart } : undefined}
        >
          <PageContainer maxWidth={maxWidth}>{header}</PageContainer>
        </View>
      ) : null}

      {stickySubHeader ? (
        <View
          className={branded ? 'pt-1' : 'bg-background pb-2.5 pt-1'}
          style={branded ? { backgroundColor: colors.heroStart } : undefined}
        >
          <PageContainer maxWidth={maxWidth}>{stickySubHeader}</PageContainer>
        </View>
      ) : null}

      <View className="relative flex-1 bg-background">
        {scroll ? (
          <ScrollView
            ref={scrollRef}
            className="flex-1 bg-background"
            contentContainerClassName={cn(
              'flex-grow',
              floatingAction || (isDockFooter && Boolean(footer)) ? 'pb-28' : 'pb-8',
              !branded && !hasFixedTopChrome && 'pt-4',
              !branded && hasFixedTopChrome && 'pt-1',
            )}
            keyboardDismissMode={keyboardDismissMode}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={colors.brand}
                  colors={[colors.brand]}
                />
              ) : undefined
            }
          >
            <PageContainer maxWidth={maxWidth} className={cn('flex-1', contentClassName)}>
              {banner}
              {children}
            </PageContainer>
          </ScrollView>
        ) : (
          <PageContainer
            maxWidth={maxWidth}
            className={cn('flex-1', !hasFixedTopChrome && 'py-4', contentClassName)}
          >
            {banner}
            {children}
          </PageContainer>
        )}

        {showFloatingAction ? (
          <View
            pointerEvents="box-none"
            className="absolute inset-x-0 bottom-0"
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          >
            <PageContainer maxWidth={maxWidth} pointerEvents="box-none" className="items-end">
              {floatingAction}
            </PageContainer>
          </View>
        ) : null}

        {showFooter && isDockFooter ? (
          <View
            pointerEvents="box-none"
            className="absolute inset-x-0 bottom-0"
            style={{ paddingBottom: Math.max(insets.bottom, 14) }}
          >
            <PageContainer maxWidth={maxWidth} pointerEvents="box-none">
              {footer}
            </PageContainer>
          </View>
        ) : null}
      </View>

      {showFooter && !isDockFooter ? (
        <View
          className="border-t border-border/70 bg-surface pt-3"
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
        >
          <PageContainer maxWidth={maxWidth}>{footer}</PageContainer>
        </View>
      ) : null}
    </SafeAreaView>
  );
}
