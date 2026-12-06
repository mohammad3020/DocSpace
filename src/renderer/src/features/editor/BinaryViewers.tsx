import { useEffect, useMemo, useState } from 'react'

interface PathProps {
  path: string
  name: string
}

function toFileUrl(path: string): string {
  if (path.startsWith('docspace://') || path.startsWith('file://')) return path
  return `docspace://${encodeURIComponent(path)}`
}

export function ImageViewer({ path, name }: PathProps): JSX.Element {
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-6">
      <img
        src={toFileUrl(path)}
        alt={name}
        className="max-h-full max-w-full rounded-control shadow-panel"
      />
    </div>
  )
}

export function PdfViewer({ path, name }: PathProps): JSX.Element {
  return (
    <div className="flex h-full flex-col" dir="auto">
      <div className="border-b border-border-subtle px-3 py-2 text-xs text-fg-muted" dir="auto">
        PDF viewer · {name}
      </div>
      {/* PDF embeds its own glyph directions; chrome uses auto BiDi for the title. */}
      <iframe title={name} src={toFileUrl(path)} className="h-full w-full border-0" />
    </div>
  )
}

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (
        id: string,
        config: Record<string, unknown>
      ) => { destroyEditor?: () => void }
    }
  }
}

export function OfficeEditor({
  path,
  name,
  kind
}: PathProps & { kind: 'docx' | 'xlsx' }): JSX.Element {
  const serverUrl = import.meta.env.VITE_ONLYOFFICE_URL
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'missing'>('idle')

  const documentType = kind === 'xlsx' ? 'cell' : 'word'
  const editorId = useMemo(() => `onlyoffice-${kind}`, [kind])

  useEffect(() => {
    if (!serverUrl) {
      setStatus('missing')
      return
    }
    setStatus('loading')
    const scriptId = 'onlyoffice-api-script'
    const existing = document.getElementById(scriptId) as HTMLScriptElement | null

    const mount = (): void => {
      if (!window.DocsAPI) {
        setStatus('missing')
        return
      }
      const host = document.getElementById(editorId)
      if (!host) return
      host.innerHTML = ''
      // Document Server requires reachable document.url callback; local desktop bridge TBD.
      // This mounts the editor shell when a server URL is configured for spike/integration.
      new window.DocsAPI.DocEditor(editorId, {
        documentType,
        document: {
          fileType: kind,
          key: btoa(path).slice(0, 20),
          title: name,
          url: toFileUrl(path)
        },
        editorConfig: {
          mode: 'edit',
          lang: 'en',
          customization: {
            autosave: true
          }
        },
        width: '100%',
        height: '100%'
      })
      setStatus('ready')
    }

    if (window.DocsAPI) {
      mount()
      return
    }

    const script = existing ?? document.createElement('script')
    script.id = scriptId
    script.src = `${serverUrl.replace(/\/$/, '')}/web-apps/apps/api/documents/api.js`
    script.onload = () => mount()
    script.onerror = () => setStatus('missing')
    if (!existing) document.body.appendChild(script)
  }, [serverUrl, path, name, kind, documentType, editorId])

  if (!serverUrl || status === 'missing') {
    return (
      <div className="flex h-full flex-col gap-3 p-6" dir="auto">
        <div>
          <h2 className="text-lg font-semibold">{name}</h2>
          <p className="mt-1 text-sm text-fg-secondary">
            Real DOCX/XLSX editing is provided by ONLYOFFICE Document Server.
          </p>
        </div>
        <div className="rounded-control border border-border-subtle bg-subtle p-4 text-sm">
          <div className="mb-2 font-medium">Setup</div>
          <ol className="list-decimal space-y-1 pl-5 text-fg-secondary">
            <li>Run ONLYOFFICE Document Server locally or remotely.</li>
            <li>
              Set <code>VITE_ONLYOFFICE_URL</code> (for example <code>http://localhost:8080</code>).
            </li>
            <li>Restart DocSpace to load the editor API.</li>
          </ol>
          <p className="mt-3 break-all text-fg-muted">{path}</p>
          <p className="mt-3 text-xs text-fg-muted">See docs/spikes/onlyoffice.md</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border-subtle px-3 py-2 text-xs text-fg-muted">
        ONLYOFFICE · {kind.toUpperCase()} · {status}
      </div>
      <div id={editorId} className="min-h-0 flex-1" />
    </div>
  )
}
