import { useEffect, useRef, type ReactElement } from 'react'
import { nextLabel } from '../lib/format'
import { openInVlc, type VlcSheetData } from '../lib/launch'
import { nav } from '../lib/nav'
import { phoneStore, usePhone } from '../lib/store'
import { safeVlcUrl } from '../lib/vlc'
import { Button, ButtonLink } from './Button'
import { Sheet } from './Sheet'

/** Après un rechargement, le lien n'est plus là : la feuille se referme. */
export function VlcSheet(): ReactElement | null {
  const data = usePhone((s) => s.vlc)
  useEffect(() => {
    if (!data) nav.back()
  }, [data])
  return data && <Ready data={data} />
}

/** La vidéo est prête pour VLC : l'ouvrir, passer à la suite, ou copier son adresse. */
function Ready({
  data: { title, url, streamUrl, local, next }
}: {
  data: VlcSheetData
}): ReactElement {
  const address = useRef<HTMLInputElement>(null)
  const link = safeVlcUrl(url)

  const copy = async (): Promise<void> => {
    const copied = await copyText(address.current!)
    phoneStore.set({
      toast: copied ? 'Adresse copiée.' : 'Garde le doigt sur l’adresse pour la copier.'
    })
  }

  return (
    <Sheet name="vlc" title="Ouvrir dans VLC">
      <div className="flex flex-col gap-2 px-5 pt-1">
        <p className="line-clamp-2 font-semibold wrap-anywhere">{title}</p>
        <p className="mb-2 text-[13px] text-gray-400">
          {local
            ? 'Fichier de ton PC : la TV peut lire autre chose en même temps.'
            : 'La vidéo passe par ton PC et utilise la connexion IPTV.'}
        </p>
        {link && (
          <ButtonLink href={link} className="min-h-[54px]!">
            Ouvrir dans VLC
          </ButtonLink>
        )}
        {next && (
          <Button tone="secondary" onClick={() => void openInVlc(next)}>
            <span className="line-clamp-2 wrap-anywhere">{nextLabel(next.title)}</span>
          </Button>
        )}
        <Button tone="secondary" onClick={() => void copy()}>
          Copier l’adresse de la vidéo
        </Button>
        <p className="mt-3 text-[13px] text-gray-300">
          Il faut l’app gratuite VLC. Si elle ne s’ouvre pas, copie l’adresse, puis dans VLC choisis
          Réseau et « Ouvrir un flux réseau ».
        </p>
        <input
          ref={address}
          readOnly
          value={streamUrl}
          aria-label="Adresse de la vidéo"
          className="h-12 w-full min-w-0 rounded-xl bg-surface-sunken px-3 text-base text-gray-300"
        />
      </div>
    </Sheet>
  )
}

/** Le PC est joint en http : le presse-papiers du navigateur y est souvent absent. */
async function copyText(field: HTMLInputElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(field.value)
    return true
  } catch {
    field.focus({ preventScroll: true })
    field.setSelectionRange(0, field.value.length)
    try {
      return document.execCommand('copy')
    } catch {
      return false
    }
  }
}
