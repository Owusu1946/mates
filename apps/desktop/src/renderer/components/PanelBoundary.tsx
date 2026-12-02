import { Component, type ReactNode } from "react";
import { Button } from "./ui/Button.tsx";

/**
 * Keeps a panel's mistake in the panel: if something beside the chat throws while drawing, it says
 * so with Try again, and the rest of the app carries on instead of going blank.
 */
export class PanelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("panel_failed", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-ink-soft">This panel hit a problem.</p>
        <Button size="sm" variant="outline" onClick={() => this.setState({ failed: false })}>
          Try again
        </Button>
      </div>
    );
  }
}
