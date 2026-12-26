/** Ouvrir une vidéo du PC dans l'app VLC. */
import type { MediaLinkResponse } from '@shared/types/phoneApi'

export type Device = 'ios' | 'android' | 'other'

export function currentDevice(): Device {
  const { userAgent = '', platform, maxTouchPoints } = navigator
  // Un iPad se présente comme un Mac, mais lui a un écran tactile.
  if (/iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)) {
    return 'ios'
  }
  return /Android/i.test(userAgent) ? 'android' : 'other'
}

/** Ouverte depuis l'écran d'accueil : VLC ne saurait pas y revenir. */
export function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    globalThis.matchMedia?.('(display-mode: standalone)').matches === true
  )
}

const starts = (url: unknown, schemes: string[]): url is string =>
  typeof url === 'string' && schemes.some((scheme) => url.startsWith(scheme))

const HTTP = ['http://', 'https://']

/** L'adresse si elle peut être ouverte, sinon `null`. */
export function safeVlcUrl(url: unknown): string | null {
  return starts(url, ['vlc-x-callback://', 'intent://', ...HTTP]) ? url : null
}

/** Le lien à ouvrir sur cet appareil ; à défaut, l'adresse de la vidéo. */
export function pickVlcLink(
  link: Pick<MediaLinkResponse, 'streamUrl' | 'vlcIosUrl' | 'vlcAndroidUrl'>,
  device: Device
): string | null {
  if (device === 'ios' && starts(link.vlcIosUrl, ['vlc-x-callback://'])) return link.vlcIosUrl
  if (device === 'android' && starts(link.vlcAndroidUrl, ['intent://'])) return link.vlcAndroidUrl
  return starts(link.streamUrl, HTTP) ? link.streamUrl : null
}
