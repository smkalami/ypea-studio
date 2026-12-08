// A part of the app that failed while it was drawn shows `fallback` in its place, instead of a blank page (M5).
// Plain TypeScript, without JSX, so that its test runs under Node.

import { Component, type ReactNode } from "react";

interface Props {
  /** What shows in place of the children after an error, with the way to try them again. */
  fallback: (error: Error, reset: () => void) => ReactNode;
  children: ReactNode;
}

export class ErrorBoundary extends Component<Props, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  reset = () => this.setState({ error: undefined });

  render(): ReactNode {
    return this.state.error ? this.props.fallback(this.state.error, this.reset) : this.props.children;
  }
}
