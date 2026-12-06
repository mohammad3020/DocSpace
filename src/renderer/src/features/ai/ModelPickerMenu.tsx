import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown } from 'lucide-react'
import clsx from 'clsx'
import type { AiProviderId, ProviderConfig } from '@shared/types'

function shortModelName(model: string): string {
  const parts = model.split('/')
  return parts[parts.length - 1] || model
}

function providerModels(provider: ProviderConfig): string[] {
  return provider.enabledModels.length > 0 ? provider.enabledModels : provider.availableModels
}

function providerDefault(provider: ProviderConfig, models: string[]): string | null {
  if (models.length === 0) return null
  if (provider.defaultModel && models.includes(provider.defaultModel)) return provider.defaultModel
  return models[0] ?? null
}

export function ModelPickerMenu({
  providers,
  selectedProviderId,
  selectedModel,
  onSelect
}: {
  providers: ProviderConfig[]
  selectedProviderId: AiProviderId | null
  selectedModel: string | null
  onSelect: (providerId: AiProviderId, model: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [expandedProviderId, setExpandedProviderId] = useState<AiProviderId | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  const sections = useMemo(() => {
    return providers
      .map((provider) => {
        const models = providerModels(provider)
        const defaultModel = providerDefault(provider, models)
        if (!defaultModel) return null
        return {
          provider,
          models,
          defaultModel,
          moreModels: models.filter((model) => model !== defaultModel)
        }
      })
      .filter(Boolean) as Array<{
      provider: ProviderConfig
      models: string[]
      defaultModel: string
      moreModels: string[]
    }>
  }, [providers])

  const multiProvider = sections.length > 1
  const simpleMode = sections.length === 1
  const label = selectedModel ? shortModelName(selectedModel) : t('noModelConfigured')

  useEffect(() => {
    if (!open) {
      setExpandedProviderId(null)
      return
    }

    if (multiProvider) {
      const activeSection = sections.find(
        (section) =>
          section.provider.id === selectedProviderId &&
          selectedModel &&
          selectedModel !== section.defaultModel &&
          section.moreModels.includes(selectedModel)
      )
      setExpandedProviderId(activeSection?.provider.id ?? null)
    }

    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [multiProvider, open, sections, selectedModel, selectedProviderId])

  const choose = (providerId: AiProviderId, model: string): void => {
    onSelect(providerId, model)
    setOpen(false)
    setExpandedProviderId(null)
  }

  return (
    <div className="composer-menu model-picker" ref={rootRef}>
      <button
        type="button"
        className={clsx('composer-menu-trigger', open && 'open')}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
      >
        <span className="truncate">{label}</span>
        <ChevronDown size={12} strokeWidth={2} className="composer-menu-caret" />
      </button>

      {open ? (
        <div
          className="composer-menu-panel model-picker-panel"
          onClick={(e) => e.stopPropagation()}
        >
          {simpleMode
            ? (
                <section className="model-picker-section">
                  <div className="model-picker-section-title">{sections[0].provider.name}</div>
                  {sections[0].models.map((model) => {
                    const provider = sections[0].provider
                    const active =
                      selectedProviderId === provider.id && selectedModel === model
                    const isDefault = model === sections[0].defaultModel
                    return (
                      <button
                        key={model}
                        type="button"
                        className={clsx(
                          'composer-menu-item model-picker-row',
                          active && 'selected'
                        )}
                        onClick={() => choose(provider.id, model)}
                      >
                        <span className="model-picker-row-main">
                          <span className="model-picker-row-name">{shortModelName(model)}</span>
                          {isDefault ? (
                            <span className="model-picker-default-badge">{t('defaultModel')}</span>
                          ) : null}
                        </span>
                        {active ? (
                          <Check size={13} strokeWidth={2.2} className="model-picker-check" />
                        ) : null}
                      </button>
                    )
                  })}
                </section>
              )
            : sections.map(({ provider, defaultModel, moreModels }) => {
                const isDefaultActive =
                  selectedProviderId === provider.id && selectedModel === defaultModel
                const expanded = expandedProviderId === provider.id
                const selectedInMore =
                  selectedProviderId === provider.id &&
                  selectedModel !== null &&
                  selectedModel !== defaultModel &&
                  moreModels.includes(selectedModel)

                return (
                  <section key={provider.id} className="model-picker-section">
                    <div className="model-picker-section-title">{provider.name}</div>

                    <button
                      type="button"
                      className={clsx(
                        'composer-menu-item model-picker-row',
                        isDefaultActive && 'selected'
                      )}
                      onClick={() => choose(provider.id, defaultModel)}
                    >
                      <span className="model-picker-row-main">
                        <span className="model-picker-row-name">
                          {shortModelName(defaultModel)}
                        </span>
                        <span className="model-picker-default-badge">{t('defaultModel')}</span>
                      </span>
                      {isDefaultActive ? (
                        <Check size={13} strokeWidth={2.2} className="model-picker-check" />
                      ) : null}
                    </button>

                    {moreModels.length > 0 ? (
                      <>
                        <button
                          type="button"
                          className={clsx(
                            'composer-menu-item model-picker-more-btn',
                            expanded && 'expanded',
                            selectedInMore && !expanded && 'selected'
                          )}
                          aria-expanded={expanded}
                          onClick={(e) => {
                            e.stopPropagation()
                            setExpandedProviderId((id) =>
                              id === provider.id ? null : provider.id
                            )
                          }}
                        >
                          <span className="model-picker-row-main">
                            <span className="model-picker-row-name">
                              {selectedInMore && selectedModel && !expanded
                                ? shortModelName(selectedModel)
                                : t('moreModels')}
                            </span>
                            <span className="model-picker-more-count">{moreModels.length}</span>
                          </span>
                          {selectedInMore && !expanded ? (
                            <Check size={13} strokeWidth={2.2} className="model-picker-check" />
                          ) : (
                            <ChevronDown
                              size={13}
                              strokeWidth={2}
                              className={clsx('model-picker-more-caret', expanded && 'open')}
                            />
                          )}
                        </button>

                        {expanded ? (
                          <div className="model-picker-more-list">
                            {moreModels.map((model) => {
                              const active =
                                selectedProviderId === provider.id && selectedModel === model
                              return (
                                <button
                                  key={model}
                                  type="button"
                                  className={clsx(
                                    'composer-menu-item model-picker-row nested',
                                    active && 'selected'
                                  )}
                                  onClick={() => choose(provider.id, model)}
                                >
                                  <span className="model-picker-row-name">
                                    {shortModelName(model)}
                                  </span>
                                  {active ? (
                                    <Check
                                      size={13}
                                      strokeWidth={2.2}
                                      className="model-picker-check"
                                    />
                                  ) : null}
                                </button>
                              )
                            })}
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </section>
                )
              })}
        </div>
      ) : null}
    </div>
  )
}
