import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { GripVertical, Plus, Search, Star, X } from 'lucide-react'
import clsx from 'clsx'
import type { ProviderConfig, ProviderModelInfo } from '@shared/types'
import { Button, Input, Modal } from '../../shared/ui'

function formatPerMillion(perToken: number): string {
  if (!Number.isFinite(perToken) || perToken <= 0) return 'Free'
  const perMillion = perToken * 1_000_000
  if (perMillion < 0.01) return `$${perMillion.toFixed(4)}`
  if (perMillion < 1) return `$${perMillion.toFixed(3)}`
  return `$${perMillion.toFixed(2)}`
}

function formatContext(tokens?: number): string | null {
  if (!tokens || tokens <= 0) return null
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M ctx`
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K ctx`
  return `${tokens} ctx`
}

function shortName(model: ProviderModelInfo): string {
  return model.name || model.id.split('/').pop() || model.id
}

/** Collapse spaces / dashes / punctuation so "gpt 4o", "gpt-4o", "gpt4o" match alike. */
function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/gi, '')
}

function searchTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06ff]+/i)
    .map((part) => part.trim())
    .filter(Boolean)
}

function modelMatchesQuery(model: ProviderModelInfo, query: string): boolean {
  const raw = query.trim().toLowerCase()
  if (!raw) return true

  const haystack = `${model.id} ${model.name}`.toLowerCase()
  if (haystack.includes(raw)) return true

  const normalizedHaystack = normalizeSearchText(haystack)
  const normalizedQuery = normalizeSearchText(raw)
  if (normalizedQuery && normalizedHaystack.includes(normalizedQuery)) return true

  const tokens = searchTokens(raw)
  if (tokens.length === 0) return true
  return tokens.every((token) => {
    const normalizedToken = normalizeSearchText(token)
    return (
      haystack.includes(token) ||
      (normalizedToken.length > 0 && normalizedHaystack.includes(normalizedToken))
    )
  })
}

export function ProviderModelsModal({
  provider,
  onClose,
  onSaved
}: {
  provider: ProviderConfig
  onClose: () => void
  onSaved: () => Promise<void> | void
}): JSX.Element {
  const { t } = useTranslation()
  const [models, setModels] = useState<ProviderModelInfo[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>(() => [...provider.enabledModels])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    void window.docspace
      .listProviderModels(provider.id)
      .then((list) => {
        if (cancelled) return
        setModels(list)
        setSelectedIds((prev) => {
          const known = new Set(list.map((m) => m.id))
          const kept = prev.filter((id) => known.has(id))
          if (kept.length > 0) return kept
          return provider.enabledModels.filter((id) => known.has(id))
        })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : t('modelsLoadFailed'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [provider.enabledModels, provider.id, t])

  const byId = useMemo(() => {
    const map = new Map<string, ProviderModelInfo>()
    for (const model of models) map.set(model.id, model)
    return map
  }, [models])

  const selectedModels = useMemo(
    () =>
      selectedIds.map((id) => byId.get(id) ?? { id, name: id }).filter(Boolean) as ProviderModelInfo[],
    [byId, selectedIds]
  )

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const filtered = useMemo(() => {
    if (!query.trim()) return models
    return models.filter((m) => modelMatchesQuery(m, query))
  }, [models, query])

  const addModel = (id: string): void => {
    setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }

  const removeModel = (id: string): void => {
    setSelectedIds((prev) => prev.filter((item) => item !== id))
  }

  const makeDefault = (id: string): void => {
    setSelectedIds((prev) => {
      if (!prev.includes(id) || prev[0] === id) return prev
      return [id, ...prev.filter((item) => item !== id)]
    })
  }

  const moveSelected = (fromId: string, toId: string): void => {
    if (fromId === toId) return
    setSelectedIds((prev) => {
      const from = prev.indexOf(fromId)
      const to = prev.indexOf(toId)
      if (from < 0 || to < 0) return prev
      const next = prev.slice()
      next.splice(from, 1)
      next.splice(to, 0, fromId)
      return next
    })
  }

  const onSave = async (): Promise<void> => {
    if (selectedIds.length === 0) {
      setError(t('selectAtLeastOneModel'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      await window.docspace.updateProvider(provider.id, {
        enabledModels: selectedIds,
        defaultModel: selectedIds[0]
      })
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('modelsSaveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={`${provider.name} · ${t('selectModels')}`} onClose={onClose} wide flush>
      <div className="provider-models">
        <div className="provider-models-split">
          <section className="provider-models-pane selected-pane">
            <div className="provider-models-pane-head">
              <div>
                <h3>{t('selectedModels')}</h3>
                <p>{t('selectedModelsHint')}</p>
              </div>
              <span className="provider-models-meta">
                {t('modelsSelectedCount', { count: selectedIds.length })}
              </span>
            </div>

            <div className="provider-models-selected scrollbar-thin">
              {selectedModels.length === 0 ? (
                <p className="provider-models-empty">{t('selectedModelsEmpty')}</p>
              ) : (
                selectedModels.map((model, index) => {
                  const isDefault = index === 0
                  const prompt = model.pricing ? formatPerMillion(model.pricing.prompt) : null
                  const completion = model.pricing
                    ? formatPerMillion(model.pricing.completion)
                    : null
                  return (
                    <div
                      key={model.id}
                      className={clsx(
                        'provider-models-selected-row',
                        isDefault && 'is-default',
                        dragId === model.id && 'dragging',
                        dragOverId === model.id && dragId !== model.id && 'drag-over'
                      )}
                      draggable
                      onDragStart={() => setDragId(model.id)}
                      onDragEnd={() => {
                        setDragId(null)
                        setDragOverId(null)
                      }}
                      onDragOver={(e) => {
                        e.preventDefault()
                        if (dragOverId !== model.id) setDragOverId(model.id)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (dragId) moveSelected(dragId, model.id)
                        setDragId(null)
                        setDragOverId(null)
                      }}
                    >
                      <span className="provider-models-grip" aria-hidden>
                        <GripVertical size={14} strokeWidth={1.8} />
                      </span>
                      <div className="provider-models-row-main">
                        <div className="provider-models-selected-title">
                          <span className="provider-models-row-name">{shortName(model)}</span>
                          {isDefault ? (
                            <span className="provider-models-default-badge">{t('defaultModel')}</span>
                          ) : null}
                        </div>
                        <span className="provider-models-row-id">{model.id}</span>
                        {prompt && completion ? (
                          <span
                            className="provider-models-price selected"
                            title={t('pricePerMillionTokens')}
                          >
                            {prompt} / {completion}
                          </span>
                        ) : null}
                      </div>
                      <div className="provider-models-selected-actions">
                        {!isDefault ? (
                          <button
                            type="button"
                            className="provider-models-icon-btn"
                            title={t('makeDefaultModel')}
                            onClick={() => makeDefault(model.id)}
                          >
                            <Star size={13} strokeWidth={1.9} />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="provider-models-icon-btn danger"
                          title={t('removeModel')}
                          onClick={() => removeModel(model.id)}
                        >
                          <X size={14} strokeWidth={2} />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </section>

          <section className="provider-models-pane catalog-pane">
            <div className="provider-models-pane-head">
              <div>
                <h3>{t('availableModels')}</h3>
                <p>{t('availableModelsHint')}</p>
              </div>
            </div>

            <div className="provider-models-toolbar">
              <div className="provider-models-search">
                <Search size={14} strokeWidth={1.8} className="provider-models-search-icon" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('searchModels')}
                  autoFocus
                />
              </div>
            </div>

            <div className="provider-models-list scrollbar-thin">
              {loading ? (
                <p className="provider-models-empty">{t('loadingModels')}</p>
              ) : filtered.length === 0 ? (
                <p className="provider-models-empty">{t('noModelsFound')}</p>
              ) : (
                filtered.map((model) => {
                  const checked = selectedSet.has(model.id)
                  const ctx = formatContext(model.contextLength)
                  const prompt = model.pricing ? formatPerMillion(model.pricing.prompt) : null
                  const completion = model.pricing
                    ? formatPerMillion(model.pricing.completion)
                    : null
                  return (
                    <button
                      key={model.id}
                      type="button"
                      className={clsx('provider-models-row', checked && 'selected')}
                      onClick={() => (checked ? removeModel(model.id) : addModel(model.id))}
                    >
                      <span className={clsx('provider-models-check', checked && 'on')}>
                        {checked ? <X size={12} strokeWidth={2.2} /> : <Plus size={12} strokeWidth={2.2} />}
                      </span>
                      <span className="provider-models-row-main">
                        <span className="provider-models-row-name">{shortName(model)}</span>
                        <span className="provider-models-row-id">{model.id}</span>
                      </span>
                      <span className="provider-models-row-side">
                        {ctx ? <span className="provider-models-chip">{ctx}</span> : null}
                        {prompt && completion ? (
                          <span
                            className="provider-models-price"
                            title={t('pricePerMillionTokens')}
                          >
                            {prompt} / {completion}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  )
                })
              )}
            </div>
          </section>
        </div>

        <div className="provider-models-footer">
          {error ? <p className="provider-models-error">{error}</p> : <span />}
          <div className="provider-models-actions">
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              {t('cancel')}
            </Button>
            <Button variant="primary" onClick={() => void onSave()} disabled={saving || loading}>
              {saving ? '…' : t('save')}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
