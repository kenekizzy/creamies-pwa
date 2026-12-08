import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  resetKey: string;
  onReset: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Creamies screen error:', error, info);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="creamies-card rounded-2xl p-5 text-center space-y-3">
          <h2 className="text-sm font-extrabold text-rose-700">Something went wrong on this screen</h2>
          <p className="text-xs text-slate-600 break-words">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset();
            }}
            className="px-4 py-2 rounded-xl creamies-primary text-white text-xs font-bold cursor-pointer"
          >
            Back to Dashboard
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
