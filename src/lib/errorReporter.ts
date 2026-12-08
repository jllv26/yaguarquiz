import { supabase } from './supabase'

/**
 * Envía a la base los errores que ve el navegador (estudiantes o docente), para enterarse de fallas
 * sin que nadie tenga que avisar. No envía datos personales: solo el mensaje, la pantalla y el navegador.
 * Como máximo 10 por visita y nunca el mismo mensaje dos veces.
 */
const sent = new Set<string>()
let count = 0

function clean(text: string) {
  // por si un mensaje trae un RU, un CI o un correo
  return text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '«correo»').replace(/\b\d{5,}\b/g, '«n»').slice(0, 3000)
}

export function reportError(message: string, detail?: string) {
  if (!import.meta.env.PROD) return
  const key = message.slice(0, 200)
  if (!message || sent.has(key) || count >= 10) return
  sent.add(key)
  count++
  const path = window.location.hash.replace(/^#/, '').split('?')[0].replace(/[0-9a-f-]{20,}/gi, ':id') || '/'
  void supabase
    .rpc('log_client_error', { p: { path, message: clean(message), detail: detail ? clean(detail) : null, agent: navigator.userAgent } })
    .then(() => null, () => null)
}

export function installErrorReporter() {
  window.addEventListener('error', (e) => {
    // errores de recursos (imágenes, scripts) no traen mensaje útil
    if (!e.message) return
    reportError(e.message, e.error instanceof Error ? e.error.stack : `${e.filename}:${e.lineno}`)
  })
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason
    const msg = r instanceof Error ? r.message : String(r)
    // sin internet no es una falla de la app
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg)) return
    reportError(msg, r instanceof Error ? r.stack : undefined)
  })
}
