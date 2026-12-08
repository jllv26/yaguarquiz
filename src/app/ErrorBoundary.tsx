import { Component, type ReactNode } from 'react'
import { reportError } from '../lib/errorReporter'

/**
 * Si una pantalla falla, se muestra un aviso con «Volver a cargar» en lugar de una página en blanco,
 * y el error se registra para el administrador. Tras publicar una versión nueva, una pantalla
 * guardada en caché puede pedir un archivo que ya no existe: en ese caso se recarga sola una vez.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    const stale = /dynamically imported module|Importing a module script failed|ChunkLoadError/i.test(error.message)
    if (stale && !sessionStorage.getItem('yq-reloaded')) {
      sessionStorage.setItem('yq-reloaded', '1')
      window.location.reload()
      return
    }
    reportError(error.message, error.stack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="grid min-h-dvh place-items-center bg-white p-6 text-center dark:bg-slate-950">
        <div className="max-w-sm">
          <p className="text-lg font-semibold text-slate-900 dark:text-white">Algo salió mal en esta pantalla</p>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Ya quedó registrado para revisarlo. Tus datos guardados no se perdieron.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-lg bg-[#1F3864] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#16294A]"
          >
            Volver a cargar
          </button>
        </div>
      </div>
    )
  }
}
