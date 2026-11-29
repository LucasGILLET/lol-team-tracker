import { Component, type ReactNode } from "react";

/** Évite la page blanche : en cas d'erreur d'affichage, montre un message et un bouton pour recharger. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="auth">
        <div className="auth-card">
          <h1>Oups, un affichage a planté</h1>
          <p className="mut">Recharge la page. Si ça se reproduit, signale-le avec ce message :</p>
          <p className="err small">{this.state.error.message}</p>
          <button className="pri wide" onClick={() => location.reload()}>Recharger</button>
        </div>
      </div>
    );
  }
}
