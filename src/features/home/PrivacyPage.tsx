import { ArrowLeft, ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { TopBar } from '../../components/TopBar'
import { BRAND } from '../../lib/brand'

/**
 * Aviso de privacidad para estudiantes: qué datos guarda la plataforma, para qué, quién los ve y
 * cómo pedirlos o corregirlos. Lenguaje simple, sin letra chica.
 */
export function PrivacyPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 dark:bg-slate-950">
      <TopBar />
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <Link to="/aula" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-[#1F3864] hover:underline dark:text-sky-300">
          <ArrowLeft className="size-4" /> Volver a Mi aula
        </Link>
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
          <div className="flex items-center gap-3">
            <ShieldCheck className="size-7 text-[#1F3864] dark:text-sky-300" aria-hidden />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Tus datos en {BRAND.appName}</h1>
          </div>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {BRAND.appName} es la plataforma de calificaciones de las asignaturas del Ing. Jimmy Luis Laruta Villarreal en la Universidad
            Amazónica de Pando. Aquí te contamos, en simple, qué guarda sobre ti.
          </p>

          <Item title="Qué datos se guardan">
            Tu RU, nombres y apellidos, carrera y, si los tiene la lista oficial o tú los dejaste: CI, correo y celular. Además, tus notas, tu
            asistencia, tus licencias, tus respuestas en evaluaciones y actividades, y los comentarios del docente.
          </Item>
          <Item title="Para qué">
            Solo para calificarte, llevar tu asistencia, avisarte de tareas, notas y licencias, y mejorar las clases. No se venden ni se
            comparten con empresas, y no se usan para publicidad.
          </Item>
          <Item title="Quién los ve">
            Solo tu docente. Tú ves tus propias notas y tu asistencia en <b>Mi aula</b>. Tus compañeros no ven tus notas: en los juegos en vivo
            solo aparece el apodo o nombre que se muestra en el podio.
          </Item>
          <Item title="Cómo se protegen">
            Para entrar a Mi aula se piden tu RU y los últimos 3 dígitos de tu CI. Si alguien se equivoca 5 veces seguidas, tu acceso se pausa
            15 minutos y el docente lo ve. Las notas cerradas (acta emitida) ya no se pueden cambiar sin dejar registrado el motivo, y cada
            cambio de nota queda registrado con fecha y hora.
          </Item>
          <Item title="Cuánto tiempo">
            Mientras dure la asignatura y el tiempo que la universidad exige conservar las notas. Las respuestas de los juegos se pueden borrar
            cuando ya no hacen falta.
          </Item>
          <Item title="Tus derechos">
            Puedes pedir a tu docente una copia de todos tus datos, que corrija algo que esté mal o que borre lo que no sea necesario para tu
            nota. Pídeselo en clase o por correo.
          </Item>
          <p className="mt-6 border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Última actualización: diciembre de 2026.
          </p>
        </div>
      </main>
    </div>
  )
}

function Item({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
      <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{children}</p>
    </section>
  )
}
