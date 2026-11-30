import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react'
import {
  REMOTE_SERVER_DEFAULT_PORT,
  REMOTE_SERVER_MAX_PORT,
  REMOTE_SERVER_MIN_PORT,
  type AppSettings,
  type RemoteServerStatus
} from '@shared/index'
import { api, describeError, unwrap } from '../../lib/ipc'
import { Badge, Button, Field, FocusCheckbox, IconRefresh, TextInput } from '../../components/ui'

/**
 * Réglages → Application : « Télécommande sur téléphone » card.
 * Opt-in LAN server toggle, port configuration, offline QR code SVG, connected
 * clients indicator and one-click token rotation.
 */
export function PhoneRemoteCard({
  settings,
  onSettingsUpdated
}: {
  settings: AppSettings | null
  onSettingsUpdated: (next: AppSettings) => void
}): ReactElement {
  const [status, setStatus] = useState<RemoteServerStatus | null>(null)
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null)
  const [portText, setPortText] = useState(String(REMOTE_SERVER_DEFAULT_PORT))
  const [savingPort, setSavingPort] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (settings) setPortText(String(settings.remoteServerPort))
  }, [settings])

  useEffect(() => {
    void api()
      .remoteServer.status()
      .then((r) => {
        if (r.ok) setStatus(r.data)
      })
    return api().remoteServer.onStatus((next) => setStatus(next))
  }, [])

  const handleToggle = useCallback(
    async (enabled: boolean) => {
      setFeedback(null)
      setOptimisticEnabled(enabled)
      try {
        const next = unwrap(await api().settings.set({ remoteServerEnabled: enabled }))
        onSettingsUpdated(next)
      } catch (err) {
        setFeedback({ tone: 'error', text: describeError(err) })
      } finally {
        setOptimisticEnabled(null)
      }
    },
    [onSettingsUpdated]
  )

  const handleSavePort = useCallback(
    async (e: FormEvent) => {
      e.preventDefault()
      setFeedback(null)
      const parsed = Math.trunc(Number(portText))
      if (
        !Number.isFinite(parsed) ||
        parsed < REMOTE_SERVER_MIN_PORT ||
        parsed > REMOTE_SERVER_MAX_PORT
      ) {
        setFeedback({
          tone: 'error',
          text: `Choisissez un port entre ${REMOTE_SERVER_MIN_PORT} et ${REMOTE_SERVER_MAX_PORT}.`
        })
        return
      }
      setSavingPort(true)
      try {
        const next = unwrap(await api().settings.set({ remoteServerPort: parsed }))
        onSettingsUpdated(next)
        setPortText(String(next.remoteServerPort))
        setFeedback({ tone: 'ok', text: `Port ${next.remoteServerPort} enregistré.` })
      } catch (err) {
        setFeedback({ tone: 'error', text: describeError(err) })
      } finally {
        setSavingPort(false)
      }
    },
    [portText, onSettingsUpdated]
  )

  const handleRegenerate = useCallback(async () => {
    setRegenerating(true)
    setFeedback(null)
    try {
      const next = unwrap(await api().remoteServer.regenerateToken())
      setStatus(next)
      setFeedback({
        tone: 'ok',
        text: 'Nouveau QR code généré. Les téléphones précédents ont été déconnectés.'
      })
    } catch (err) {
      setFeedback({ tone: 'error', text: describeError(err) })
    } finally {
      setRegenerating(false)
    }
  }, [])

  const handleCopyPairUrl = useCallback(async () => {
    if (!status?.pairUrl) return
    try {
      await navigator.clipboard.writeText(status.pairUrl)
      setFeedback({ tone: 'ok', text: 'Lien d’appairage copié dans le presse-papiers.' })
    } catch {
      setFeedback({ tone: 'error', text: 'Impossible de copier le lien.' })
    }
  }, [status?.pairUrl])

  const enabled = optimisticEnabled ?? settings?.remoteServerEnabled ?? status?.enabled ?? false
  const qrDataUri = status?.qrSvg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(status.qrSvg)}`
    : null

  return (
    <section className="rounded-xl border border-white/10 bg-surface-raised p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-medium text-gray-100">Télécommande sur téléphone</h2>
        {status?.running ? (
          <Badge tone="success">
            Serveur actif · {status.connectedClients}{' '}
            {status.connectedClients > 1 ? 'téléphones connectés' : 'téléphone connecté'}
          </Badge>
        ) : enabled && status?.error ? (
          <Badge tone="danger">Erreur</Badge>
        ) : (
          <Badge tone="neutral">Désactivé</Badge>
        )}
      </div>

      <p className="mt-1 text-xs text-gray-500">
        Pilotez TV2026 et parcourez tout votre catalogue depuis un téléphone connecté au même Wi-Fi,
        sans installer d’application. L’accès est protégé par appairage QR code obligatoire.
      </p>

      <label className="mt-4 flex cursor-pointer items-start gap-3">
        <FocusCheckbox
          className="mt-0.5 h-4 w-4 accent-accent"
          checked={enabled}
          onChange={(e) => void handleToggle(e.target.checked)}
        />
        <span className="text-sm text-gray-200">
          Activer le serveur télécommande sur le réseau local
        </span>
      </label>

      {status?.error && (
        <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          {status.error}
        </div>
      )}

      <div className="mt-4 grid gap-5 sm:grid-cols-[1fr_auto] sm:items-start">
        <div className="space-y-4">
          <form className="flex flex-wrap items-end gap-2" onSubmit={handleSavePort}>
            <div className="w-32">
              <Field label="Port réseau" hint="Défaut : 8765">
                <TextInput
                  type="number"
                  inputMode="numeric"
                  min={REMOTE_SERVER_MIN_PORT}
                  max={REMOTE_SERVER_MAX_PORT}
                  value={portText}
                  onChange={(e) => setPortText(e.target.value)}
                />
              </Field>
            </div>
            <Button type="submit" variant="secondary" size="sm" loading={savingPort}>
              Appliquer le port
            </Button>
          </form>

          {status?.running && status.baseUrl && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-gray-400">Adresse locale</p>
              <code className="block truncate rounded-lg border border-white/10 bg-surface-sunken px-3 py-2 text-sm text-gray-200">
                {status.baseUrl}
              </code>
              {status.altUrls.length > 0 && (
                <p className="text-xs text-gray-500">
                  Autres adresses :{' '}
                  {status.altUrls.map((u, idx) => (
                    <span key={u}>
                      {idx > 0 ? ', ' : ''}
                      <code className="text-gray-400">{u}</code>
                    </span>
                  ))}
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={<IconRefresh size={14} />}
                  loading={regenerating}
                  onClick={() => void handleRegenerate()}
                >
                  Régénérer le QR code
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleCopyPairUrl()}
                >
                  Copier le lien d’appairage
                </Button>
              </div>
              <p className="text-[11px] text-gray-500">
                Régénérer le QR code déconnecte immédiatement les téléphones déjà appairés. Sous
                Windows, autorisez TV2026 sur le <strong>réseau privé</strong> si le pare-feu le
                demande.
              </p>
            </div>
          )}

          {feedback && (
            <p
              className={
                'text-sm ' + (feedback.tone === 'error' ? 'text-red-300' : 'text-emerald-300')
              }
            >
              {feedback.text}
            </p>
          )}
        </div>

        {status?.running && qrDataUri && (
          <div className="flex flex-col items-center gap-2">
            <div className="rounded-2xl bg-white p-3 shadow-lg">
              <img
                src={qrDataUri}
                alt="QR code d’appairage TV2026"
                className="h-44 w-44"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>
            <span className="max-w-44 text-center text-[11px] text-gray-400">
              Scannez avec votre téléphone (même Wi-Fi)
            </span>
          </div>
        )}
      </div>
    </section>
  )
}
