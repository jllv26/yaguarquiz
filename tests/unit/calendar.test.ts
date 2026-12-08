import { describe, expect, it } from 'vitest'
import { buildIcs, googleCalendarUrl } from '../../src/lib/calendar'

describe('calendario', () => {
  it('arma el enlace de Google Calendar para una entrega', () => {
    const u = new URL(googleCalendarUrl({ id: 'd', title: 'Entrega: Ensayo', start: '2026-12-10T03:59:00Z', kind: 'due' }))
    expect(u.searchParams.get('dates')).toBe('20261210T032900Z/20261210T035900Z')
    expect(u.searchParams.get('text')).toBe('Entrega: Ensayo')
  })
  it('arma un .ics con eventos de todo el día y con hora, y escapa el texto', () => {
    const ics = buildIcs(
      [
        { id: 't1', title: 'Primer parcial', start: '2026-08-01', end: '2026-09-15', allDay: true, kind: 'term' },
        { id: 'd1', title: 'Entrega: Mapa, conceptual; v2', start: '2026-12-10T03:59:00Z', kind: 'due', description: 'Línea 1\nLínea 2' },
      ],
      'ICOM261 A',
    )
    expect(ics).toContain('DTSTART;VALUE=DATE:20260801')
    expect(ics).toContain('DTEND;VALUE=DATE:20260916')
    expect(ics).toContain('SUMMARY:Entrega: Mapa\\, conceptual\\; v2')
    expect(ics).toContain('DESCRIPTION:Línea 1\\nLínea 2')
    expect(ics).toContain('TRIGGER:-P1D')
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
  })
})
