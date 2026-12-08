import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'

/** Evento del navegador para instalar la app (Chrome/Android). */
interface InstallEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallEvent | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallEvent
  })
}

const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent)

/**
 * «Instalar en mi celular»: en Android/Chrome abre el aviso de instalación; en iPhone explica
 * «Compartir → Agregar a inicio». No aparece si ya está instalada.
 */
export function InstallAppButton() {
  const [can, setCan] = useState(() => !!deferred)
  const [help, setHelp] = useState(false)
  useEffect(() => {
    const on = () => setCan(true)
    window.addEventListener('beforeinstallprompt', on)
    return () => window.removeEventListener('beforeinstallprompt', on)
  }, [])
  if (standalone() || (!can && !isIos())) return null
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={async () => {
          if (deferred) {
            await deferred.prompt()
            await deferred.userChoice.catch(() => null)
            deferred = null
            setCan(false)
          } else setHelp((h) => !h)
        }}
      >
        <Download className="size-4" /> Instalar en mi celular
      </Button>
      {help && (
        <p className="basis-full rounded-xl bg-uap-blue/8 px-3 py-2 text-sm">
          En iPhone: toca <b>Compartir</b> (el cuadrado con la flecha) y luego <b>Agregar a pantalla de inicio</b>.
        </p>
      )}
    </>
  )
}
