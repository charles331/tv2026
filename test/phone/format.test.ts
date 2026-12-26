import { describe, expect, it } from 'vitest'
import { fmtSlot, nextLabel } from '@phone/lib/format'

describe('bouton de l’épisode suivant', () => {
  it('met le numéro devant le nom, qui peut être coupé', () => {
    expect(nextLabel('Les Hauts Plateaux S01E02')).toBe('Suivant : S01E02 · Les Hauts Plateaux')
    expect(nextLabel('Les Hauts Plateaux S01E02 - La crue')).toBe(
      'Suivant : S01E02 · Les Hauts Plateaux · La crue'
    )
    expect(nextLabel('S01E02')).toBe('Suivant : S01E02')
  })

  it('garde tel quel un titre sans numéro', () => {
    expect(nextLabel('La crue')).toBe('Suivant : La crue')
  })
})

describe('créneau d’un programme', () => {
  const at = (day: number, h: number, m = 0): number =>
    new Date(2026, 11, day, h, m).getTime() / 1000
  const now = at(24, 22)

  it('nomme le jour, à l’heure du téléphone', () => {
    expect(fmtSlot(at(24, 21, 10), at(24, 22, 50), now)).toBe('Aujourd’hui, 21:10 – 22:50')
    expect(fmtSlot(at(25, 9), at(25, 10), now)).toBe('Demain, 09:00 – 10:00')
    expect(fmtSlot(at(28, 20), at(28, 21), now)).toBe('lun. 28 déc., 20:00 – 21:00')
  })

  it('passe minuit', () => {
    expect(fmtSlot(at(24, 23, 30), at(25, 1, 15), now)).toBe('Aujourd’hui, 23:30 – 01:15')
    expect(fmtSlot(at(23, 23, 30), at(24, 1), at(24, 0, 10))).toBe('Hier, 23:30 – 01:00')
  })
})
