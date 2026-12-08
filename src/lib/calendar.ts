/**
 * Calendario: fechas del curso para Google Calendar (enlace) o cualquier calendario (.ics).
 * Las horas se guardan en UTC; las fechas de todo el día (parciales, feriados) van como fecha sola.
 */
export interface CalItem {
  id: string
  title: string
  /** ISO con hora (entregas, exámenes) o 'AAAA-MM-DD' (todo el día) */
  start: string
  /** fin (ISO o fecha); si falta: 1 hora o 1 día */
  end?: string | null
  allDay?: boolean
  description?: string
  kind: 'due' | 'session' | 'term' | 'holiday' | 'event'
}

const pad = (n: number) => String(n).padStart(2, '0')
const utc = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`
const day = (s: string) => s.slice(0, 10).replaceAll('-', '')
const nextDay = (s: string) => {
  const d = new Date(`${s.slice(0, 10)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function range(it: CalItem): [string, string] {
  if (it.allDay) return [day(it.start), day(nextDay(it.end ?? it.start))]
  const s = new Date(it.start)
  // una entrega «vence» a una hora: se muestra como 30 minutos que terminan en ese momento
  const e = it.end ? new Date(it.end) : it.kind === 'due' ? s : new Date(s.getTime() + 3600e3)
  const from = it.kind === 'due' && !it.end ? new Date(s.getTime() - 1800e3) : s
  return [utc(from), utc(e)]
}

/** Enlace «Agregar a Google Calendar» de un evento. */
export function googleCalendarUrl(it: CalItem) {
  const [a, b] = range(it)
  const p = new URLSearchParams({ action: 'TEMPLATE', text: it.title, dates: `${a}/${b}`, details: it.description ?? '', ctz: 'America/La_Paz' })
  return `https://calendar.google.com/calendar/render?${p.toString()}`
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
/** Líneas de 75 caracteres como pide el formato iCalendar. */
const fold = (line: string) => line.match(/.{1,74}/gu)?.join('\r\n ') ?? line

/** Archivo .ics con varios eventos (sirve para Google Calendar, Outlook y el calendario del celular). */
export function buildIcs(items: CalItem[], name: string) {
  const now = utc(new Date())
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Yaguar UAP//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', fold(`X-WR-CALNAME:${esc(name)}`), 'X-WR-TIMEZONE:America/La_Paz']
  for (const it of items) {
    const [a, b] = range(it)
    lines.push('BEGIN:VEVENT', `UID:${it.id}@yaguar-uap`, `DTSTAMP:${now}`)
    if (it.allDay) lines.push(`DTSTART;VALUE=DATE:${a}`, `DTEND;VALUE=DATE:${b}`)
    else lines.push(`DTSTART:${a}`, `DTEND:${b}`)
    lines.push(fold(`SUMMARY:${esc(it.title)}`))
    if (it.description) lines.push(fold(`DESCRIPTION:${esc(it.description)}`))
    if (it.kind === 'due' || it.kind === 'session') lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Recordatorio', 'TRIGGER:-P1D', 'END:VALARM')
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n') + '\r\n'
}

export function downloadIcs(items: CalItem[], name: string, file: string) {
  const blob = new Blob([buildIcs(items, name)], { type: 'text/calendar;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${file.replace(/[\\/:*?"<>|]/g, '-')}.ics`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
