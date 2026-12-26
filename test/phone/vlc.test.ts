import { describe, expect, it } from 'vitest'
import { pickVlcLink, safeVlcUrl } from '@phone/lib/vlc'

const link = {
  streamUrl: 'http://192.0.2.1:8765/media/jeton/film.mkv',
  vlcIosUrl: 'vlc-x-callback://x-callback-url/stream?url=x',
  vlcAndroidUrl: 'intent://x#Intent;end'
}

describe('lien VLC', () => {
  it('suit le téléphone', () => {
    expect(pickVlcLink(link, 'ios')).toBe(link.vlcIosUrl)
    expect(pickVlcLink(link, 'android')).toBe(link.vlcAndroidUrl)
    expect(pickVlcLink(link, 'other')).toBe(link.streamUrl)
  })

  it('n’accepte que les adresses attendues', () => {
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,x',
      'file:///x',
      ' javascript:x',
      '',
      null
    ]) {
      expect(safeVlcUrl(url)).toBeNull()
    }
    for (const url of Object.values(link)) expect(safeVlcUrl(url)).toBe(url)
    expect(safeVlcUrl('https://x/')).toBe('https://x/')
  })

  it('se rabat sur l’adresse du PC, ou sur rien', () => {
    expect(pickVlcLink({ ...link, vlcIosUrl: 'javascript:alert(1)' }, 'ios')).toBe(link.streamUrl)
    expect(pickVlcLink({ ...link, vlcIosUrl: link.vlcAndroidUrl }, 'ios')).toBe(link.streamUrl)
    expect(pickVlcLink({ ...link, streamUrl: 'ftp://x' }, 'other')).toBeNull()
  })
})
