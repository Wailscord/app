import { Component, type ErrorInfo, type ReactNode } from "react";

interface BoundaryProps {
  ext: string;
  children: ReactNode;
  fallback?: ReactNode;
  onError?: () => void;
}

export class ExtensionBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[extensions] ${this.props.ext} crashed while rendering`, error, info.componentStack);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? this.props.fallback ?? null : this.props.children;
  }
}
