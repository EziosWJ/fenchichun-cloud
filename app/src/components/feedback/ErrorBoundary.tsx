import React from 'react';
import { View } from 'react-native';
import { Button, Text } from '@/components/ui';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  onError?: (error: Error, info: React.ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || '页面发生意外错误',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View className="flex-1 items-center justify-center bg-background px-6">
          <Text variant="title-sm" className="text-center">
            界面遇到异常
          </Text>
          <Text variant="body-sm" tone="secondary" className="mt-2 text-center">
            {this.state.errorMessage}
          </Text>
          <Button label="尝试恢复" onPress={this.handleReset} className="mt-5 w-40" />
        </View>
      );
    }

    return this.props.children;
  }
}
