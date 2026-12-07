import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  /** The name of the area, shown in the message ("this screen", "the title sheet"). */
  area: string;
  children: ReactNode;
  /** Called by "Close" for overlays; screens only offer "Try again". */
  onClose?: () => void;
}

/**
 * Catches a rendering crash so one broken screen or sheet shows a message
 * instead of turning the whole window blank. Your library is not affected:
 * it lives in the database, not in the UI.
 */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[Cineverse] ${this.props.area} crashed:`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className={`crash glass ${this.props.onClose ? "floating" : ""}`} role="alert">
        <b>Something went wrong in {this.props.area}.</b>
        <p>
          Your library is safe. Try again, and if it keeps happening, restart Cineverse. The error was:{" "}
          <code>{error.message}</code>
        </p>
        <div className="crash-actions">
          {this.props.onClose && (
            <button
              className="btn glass"
              onClick={() => {
                this.setState({ error: null });
                this.props.onClose?.();
              }}
            >
              Close
            </button>
          )}
          <button className="btn accent" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
        </div>
      </div>
    );
  }
}
