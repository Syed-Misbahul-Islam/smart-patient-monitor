import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertOctagon, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/primitives";

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Dashboard caught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[50vh] flex-col items-center justify-center p-6 text-center">
          <div className="size-12 rounded-2xl bg-rose-500/10 p-3 text-rose-500">
            <AlertOctagon className="size-full" />
          </div>
          <h2 className="mt-4 text-[20px] font-bold text-ink">
            {this.props.fallbackTitle ?? "Something went wrong loading this view"}
          </h2>
          <p className="mt-2 max-w-md text-[13px] text-ink-3">
            {this.state.error?.message ?? "An unexpected client-side error occurred."}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="mt-5 gap-2"
          >
            <RefreshCw className="size-4" /> Try reloading section
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

