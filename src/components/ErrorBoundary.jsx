import React from "react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || "Unexpected runtime error in the ARGOS console.",
    };
  }

  componentDidCatch(error, info) {
    console.error("[ARGOS ErrorBoundary]", error, info?.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleRecover = () => {
    this.setState({ hasError: false, message: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="argos-error-boundary" role="alert">
          <div className="argos-error-card">
            <span className="argos-error-kicker">ARGOS v2.0 · SAFE RECOVERY</span>
            <h1>Console view interrupted</h1>
            <p>
              A rendering error occurred in the active panel. Your saved routes,
              station datasets, and backend telemetry remain intact.
            </p>
            <div className="argos-error-detail">{this.state.message}</div>
            <div className="argos-error-actions">
              <button
                type="button"
                className="argos-error-btn-primary"
                onClick={this.handleRecover}
              >
                Return to Console
              </button>
              <button
                type="button"
                className="argos-error-btn-secondary"
                onClick={this.handleReload}
              >
                Reload Workspace
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
