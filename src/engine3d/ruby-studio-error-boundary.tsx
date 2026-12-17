'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface RubyStudioErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string | number | null;
  onError?: (error: Error, info: ErrorInfo) => void;
  fallback: ReactNode | ((error: Error, retry: () => void) => ReactNode);
}

interface RubyStudioErrorBoundaryState {
  error: Error | null;
}

/**
 * Isolates WebGL / Three.js / shader / GLB runtime failures strictly inside the Ruby Studio
 * stage so the Personal Garage and all user records remain 100% functional.
 */
export class RubyStudioErrorBoundary extends Component<
  RubyStudioErrorBoundaryProps,
  RubyStudioErrorBoundaryState
> {
  override state: RubyStudioErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RubyStudioErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  override componentDidUpdate(prevProps: RubyStudioErrorBoundaryProps): void {
    if (this.state.error !== null && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (error !== null) {
      if (typeof this.props.fallback === 'function') {
        return this.props.fallback(error, this.handleRetry);
      }
      return this.props.fallback;
    }
    return this.props.children;
  }
}
