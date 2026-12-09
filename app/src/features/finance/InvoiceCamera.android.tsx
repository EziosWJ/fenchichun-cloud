import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { Button, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import type { InvoiceCameraProps } from './InvoiceCamera';

export function InvoiceCamera({ onRead, onClose }: InvoiceCameraProps) {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [appState, setAppState] = useState(AppState.currentState);
  const [requesting, setRequesting] = useState(false);
  const [permissionError, setPermissionError] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [invalidCode, setInvalidCode] = useState(false);
  const asked = useRef(false);
  const accepted = useRef(false);
  const lastCode = useRef<string | undefined>(undefined);

  const askPermission = useCallback(async () => {
    asked.current = true;
    setRequesting(true);
    setPermissionError(false);
    try {
      await requestPermission();
    } catch {
      setPermissionError(true);
    } finally {
      setRequesting(false);
    }
  }, [requestPermission]);

  useEffect(() => {
    if (permission?.status === 'undetermined' && appState === 'active' && !asked.current) {
      void askPermission();
    }
  }, [appState, askPermission, permission?.status]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
      if (nextState === 'active') {
        void getPermission().catch(() => setPermissionError(true));
      }
    });
    return () => subscription.remove();
  }, [getPermission]);

  const handleRead = ({ data }: BarcodeScanningResult) => {
    if (accepted.current || lastCode.current === data || AppState.currentState !== 'active') return;
    lastCode.current = data;
    accepted.current = onRead(data);
    if (!accepted.current) setInvalidCode(true);
  };

  const permissionAction = () => {
    if (permission?.canAskAgain === false) {
      void Linking.openSettings().catch(() => setPermissionError(true));
    } else {
      void askPermission();
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
        <ScreenScaffold edges={['top', 'bottom', 'left', 'right']} maxWidth="form">
          <PageHeader title="摄像头扫码" subtitle="将发票上的二维码对准取景区域" />
          {permission?.granted && !cameraError ? (
            <View className="min-h-0 flex-1 overflow-hidden rounded-xl bg-surface-secondary">
              {appState === 'active' ? (
                <CameraView
                  facing="back"
                  style={StyleSheet.absoluteFill}
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={handleRead}
                  onMountError={() => setCameraError(true)}
                />
              ) : null}
            </View>
          ) : (
            <View className="flex-1 justify-center gap-3">
              <Text accessibilityLiveRegion="polite">
                {cameraError
                  ? '相机无法启动，请重试或返回手动录入。'
                  : permissionError
                    ? '无法获取相机权限，请重试或返回手动录入。'
                    : !permission || requesting
                      ? '正在检查相机权限'
                      : '请允许访问相机以扫描发票。你也可以返回手动录入。'}
              </Text>
              {cameraError ? (
                <Button variant="outline" onPress={() => setCameraError(false)}>重试相机</Button>
              ) : permission || permissionError ? (
                <Button variant="outline" loading={requesting} onPress={permissionAction}>
                  {permission?.canAskAgain === false ? '打开系统设置' : '授权相机'}
                </Button>
              ) : null}
            </View>
          )}
          <View className="gap-2 pt-4">
            {invalidCode && !cameraError && permission?.granted ? (
              <Text accessibilityLiveRegion="polite" tone="secondary">
                未识别为支持的发票二维码，请对准票面上的发票二维码继续扫描。
              </Text>
            ) : null}
            <Button variant="outline" onPress={onClose}>返回录票</Button>
          </View>
        </ScreenScaffold>
      </SafeAreaProvider>
    </Modal>
  );
}
