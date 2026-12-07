import { Component, type ErrorInfo, type ReactNode } from 'react'

/** Filet de sécurité : en cas d'erreur d'affichage, un message lisible plutôt qu'une page blanche. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erreur d\'affichage', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex min-h-screen items-center justify-center bg-casse p-6">
        <div className="max-w-lg rounded-lg border border-beige-400 bg-white p-6 text-nuit shadow">
          <h1 className="mb-2 font-serif text-2xl font-semibold">Un problème d'affichage est survenu</h1>
          <p className="mb-3 text-sm text-nuit/70">Vos données ne sont pas touchées. Rechargez la page ; si le message revient, faites une capture d'écran de cette fenêtre pour la transmettre.</p>
          <pre className="mb-4 max-h-40 overflow-auto rounded bg-casse p-2 text-xs">{this.state.error.message}</pre>
          <button className="rounded-md bg-nuit px-4 py-2 text-sm font-medium text-ivoire" onClick={() => window.location.reload()}>Recharger la page</button>
        </div>
      </div>
    )
  }
}
