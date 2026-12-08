import { ArrowRight, BookOpen, Loader2, LogOut, MessagesSquare } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { portalMyCourses, readPortalLogin, savePortalLogin, type MyCourse } from '../../lib/api/portal'
import { InstallAppButton } from './InstallApp'

const ERR: Record<string, string> = {
  ru: 'Ese RU no está inscrito en ninguna materia. Revísalo o consulta a tu docente.',
  ci: 'Los 3 dígitos del CI no coinciden. Revísalos.',
  locked: 'Demasiados intentos con el CI equivocado. Espera 15 minutos o pide a tu docente que te desbloquee.',
}

/**
 * «Mi UAP»: el estudiante entra una sola vez con su RU (y los 3 dígitos de su CI) y ve todas sus
 * materias con lo pendiente en cada una. También puede entrar con el código de un aula.
 */
export function MiUap() {
  const navigate = useNavigate()
  const saved = readPortalLogin()
  const [ru, setRu] = useState(saved?.ru ?? '')
  const [ci, setCi] = useState(saved?.ci ?? '')
  const [step, setStep] = useState<'ru' | 'ci' | 'list' | 'loading'>(saved ? 'loading' : 'ru')
  const [name, setName] = useState('')
  const [courses, setCourses] = useState<MyCourse[]>([])
  const [error, setError] = useState('')
  const [code, setCode] = useState('')

  const load = useCallback(async (r: string, k: string) => {
    setError('')
    setStep('loading')
    try {
      const res = await portalMyCourses(r, k)
      if (!res.ok) {
        setError(ERR[res.error] ?? 'No se pudo entrar.')
        if (res.error === 'ru') savePortalLogin(null)
        return setStep(res.error === 'ru' ? 'ru' : 'ci')
      }
      setName(res.name)
      if (res.step === 'ci') return setStep('ci')
      setCourses(res.courses)
      setStep('list')
      // con una sola materia, entra directo
      if (res.courses.length === 1 && !readPortalLogin()) {
        savePortalLogin({ code: res.courses[0].code, ru: r, ci: k })
        navigate(`/aula/${res.courses[0].code}`)
      } else savePortalLogin({ code: readPortalLogin()?.code ?? res.courses[0]?.code ?? '', ru: r, ci: k })
    } catch {
      setError('Sin conexión a internet. Revisa el wifi e intenta de nuevo.')
      setStep('ru')
    }
  }, [navigate])

  useEffect(() => {
    if (saved) void load(saved.ru, saved.ci)
    // solo al abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function open(c: MyCourse) {
    savePortalLogin({ code: c.code, ru, ci })
    navigate(`/aula/${c.code}`)
  }
  function logout() {
    savePortalLogin(null)
    setRu('')
    setCi('')
    setCourses([])
    setStep('ru')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void load(ru.trim(), step === 'ci' ? ci.trim() : '')
  }

  if (step === 'loading') return <Loader2 className="mt-24 size-10 animate-spin text-uap-green" aria-label="Cargando" />

  if (step === 'list')
    return (
      <div className="mt-4 flex w-full flex-col gap-4">
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-ink-soft">Mi UAP</p>
            <h1 className="font-display text-3xl font-black">Hola, {name}</h1>
            <p className="text-sm text-ink-soft">
              RU {ru} · {courses.length} {courses.length === 1 ? 'materia' : 'materias'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <InstallAppButton />
            <Button variant="secondary" size="sm" onClick={logout}>
              <LogOut className="size-4" /> No soy yo
            </Button>
          </div>
        </Card>
        <ul className="grid gap-3 sm:grid-cols-2">
          {courses.map((c) => {
            const pend = c.tasks + c.activities
            return (
              <li key={c.code}>
                <button onClick={() => open(c)} className="glass flex w-full flex-col gap-2 rounded-3xl p-4 text-left transition hover:-translate-y-0.5 hover:shadow-lg">
                  <span className="flex items-start gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl text-white" style={{ background: c.color ?? '#1F3864' }}>
                      <BookOpen className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold uppercase tracking-wider text-ink-soft">
                        {c.subject} · {c.parallel} {c.period && `· ${c.period}`}
                      </span>
                      <span className="block font-display text-lg font-black leading-snug">{c.name}</span>
                    </span>
                    <ArrowRight className="size-5 shrink-0 text-ink-soft" />
                  </span>
                  <span className="flex flex-wrap gap-2 text-xs font-bold">
                    {pend > 0 ? (
                      <span className="rounded-full bg-uap-gold/25 px-2.5 py-1 text-[#7a5e12]">{pend} por hacer</span>
                    ) : (
                      <span className="rounded-full bg-uap-green/12 px-2.5 py-1 text-uap-green">Al día 🎉</span>
                    )}
                    {c.messages > 0 && (
                      <span className="flex items-center gap-1 rounded-full bg-uap-blue/10 px-2.5 py-1 text-uap-blue">
                        <MessagesSquare className="size-3.5" /> {c.messages} {c.messages === 1 ? 'respuesta' : 'respuestas'} del docente
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    )

  return (
    <Card className="mt-6 w-full max-w-md">
      <p className="text-center text-xs font-bold uppercase tracking-wider text-ink-soft">Mi UAP</p>
      <h1 className="mb-1 text-center font-display text-2xl font-black leading-tight">{step === 'ci' ? `¡Hola, ${name}!` : 'Entra a todas tus materias'}</h1>
      <p className="mb-5 text-center text-sm text-ink-soft">
        {step === 'ci' ? 'Para confirmar que eres tú: los 3 últimos dígitos de tu CI.' : 'Escribe tu RU. No necesitas contraseña.'}
      </p>
      <form onSubmit={submit} className="flex flex-col gap-3">
        {step === 'ru' ? (
          <Input label="Tu RU" value={ru} onChange={(e) => setRu(e.target.value.replace(/\s/g, ''))} autoFocus inputMode="numeric" autoComplete="off" placeholder="Ej. 39302" />
        ) : (
          <Input
            label="Últimos 3 dígitos de tu CI"
            value={ci}
            onChange={(e) => setCi(e.target.value.replace(/\D/g, '').slice(0, 3))}
            autoFocus
            inputMode="numeric"
            autoComplete="off"
            placeholder="•••"
            className="text-center font-display text-2xl tracking-[0.5em]"
          />
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-uap-red/10 px-3 py-2 text-sm font-semibold text-uap-red">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" block disabled={step === 'ru' ? !ru : ci.length < 3}>
          Entrar <ArrowRight className="size-5" />
        </Button>
      </form>
      <form
        className="mt-5 flex items-end gap-2 border-t border-line pt-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (code.trim()) navigate(`/aula/${code.trim().toUpperCase()}`)
        }}
      >
        <Input label="¿Tienes el código de un aula?" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoComplete="off" placeholder="ICOM261" />
        <Button type="submit" variant="secondary" disabled={!code.trim()}>
          Ir
        </Button>
      </form>
      <p className="mt-4 text-center text-xs text-ink-soft">
        ¿Juego en vivo en clase? <Link to="/" className="font-bold text-uap-blue underline">Entra con el PIN del proyector</Link>
      </p>
    </Card>
  )
}
