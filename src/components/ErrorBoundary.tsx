import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('React ErrorBoundary caught:', error, info);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="h-screen bg-[#0a0a0c] text-white flex items-center justify-center p-6">
          <div className="max-w-lg w-full p-6 rounded-xl bg-[#18181b] border border-red-500/30 space-y-3">
            <h2 className="text-lg font-bold text-red-400">Đã xảy ra lỗi hiển thị</h2>
            <pre className="text-xs text-zinc-300 bg-black/50 p-3 rounded-lg overflow-auto max-h-48 whitespace-pre-wrap">
              {this.state.error.message}
            </pre>
            <button
              onClick={() => this.setState({ error: null })}
              className="px-4 py-2 rounded-full bg-[#ff4d8d] text-black text-xs font-bold cursor-pointer"
            >
              Thử tải lại giao diện
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
