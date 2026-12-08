import { describe, expect, it } from 'vitest'
import { parseScoreMatrix } from '../../src/lib/scoreImport'

const students = [
  { id: 'a', code: '220145' },
  { id: 'b', code: '220146' },
  { id: 'c', code: '220147' },
]

describe('importar notas desde Excel', () => {
  it('usa los encabezados RU y Nota aunque haya otras columnas', () => {
    const r = parseScoreMatrix(
      [
        ['Práctica 1'],
        ['N°', 'RU', 'Apellidos y nombres', 'Nota'],
        [1, 220145, 'Pérez, Ana', 8.5],
        [2, '220146', 'Rojas, Luis', '7,25'],
        [3, '220147', 'Vaca, Eva', ''],
        [4, '999999', 'Otro', 6],
        [5, '220145', 'repetido', 3],
      ],
      students,
      10,
    )
    expect(r.rows).toEqual([
      { student_id: 'a', points: 8.5 },
      { student_id: 'b', points: 7.25 },
    ])
    expect(r.unknown).toEqual(['999999'])
    expect(r.empty).toBe(1)
  })
  it('sin encabezados reconoce la columna de RU y la de nota', () => {
    const r = parseScoreMatrix([['220145', 'Ana', 9], ['220146', 'Luis', 12]], students, 10)
    expect(r.rows).toEqual([{ student_id: 'a', points: 9 }])
    expect(r.invalid).toEqual([{ code: '220146', value: '12' }])
  })
})
