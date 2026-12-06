import clsx from 'clsx'
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'icon'
}): JSX.Element {
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 font-medium transition-colors duration-150',
        'disabled:pointer-events-none disabled:opacity-40',
        size === 'sm' && 'h-7 rounded-lg px-2.5 text-xs',
        size === 'md' && 'h-8 rounded-lg px-3 text-ui',
        size === 'icon' && 'h-8 w-8 rounded-lg',
        variant === 'primary' &&
          'bg-accent text-accent-fg shadow-panel hover:bg-accent-hover active:brightness-95',
        variant === 'secondary' &&
          'border border-border-subtle bg-panel text-fg hover:bg-hover active:bg-active',
        variant === 'ghost' && 'text-fg-secondary hover:bg-hover hover:text-fg',
        variant === 'danger' && 'text-danger hover:bg-danger/10',
        className
      )}
      {...props}
    />
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-fg-muted">{label}</span>
      {children}
    </label>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref): JSX.Element {
    return (
      <input
        ref={ref}
        className={clsx(
          'h-9 w-full rounded-lg border border-border-subtle bg-panel px-3 text-ui',
          'placeholder:text-fg-muted',
          'hover:border-border-strong',
          'focus:border-accent focus:outline-none focus:ring-0 focus:shadow-focus',
          className
        )}
        {...props}
      />
    )
  }
)

export function Select({
  className,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>): JSX.Element {
  return (
    <select
      className={clsx(
        'h-8 w-full rounded-lg border border-border-subtle bg-panel px-2.5 text-xs',
        'hover:border-border-strong',
        'focus:border-accent focus:outline-none',
        className
      )}
      {...props}
    />
  )
}

export function SectionLabel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="px-3 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wider text-fg-muted">
      {children}
    </div>
  )
}

/** Instant-feel hover label (replaces slow native `title` on icon buttons). */
export function Tooltip({
  label,
  children,
  side = 'bottom',
  align = 'center'
}: {
  label: string
  children: ReactNode
  side?: 'top' | 'bottom' | 'right'
  /** Keep end-aligned tooltips inside narrow sidebars (avoids clipping under the center pane). */
  align?: 'start' | 'center' | 'end'
}): JSX.Element {
  return (
    <span
      className={clsx(
        'ui-tooltip',
        side === 'top' && 'ui-tooltip-top',
        side === 'right' && 'ui-tooltip-right',
        align === 'start' && 'ui-tooltip-start',
        align === 'end' && 'ui-tooltip-end'
      )}
    >
      {children}
      <span className="ui-tooltip-label" role="tooltip">
        {label}
      </span>
    </span>
  )
}

export function PanelHeader({
  title,
  actions
}: {
  title: string
  actions?: ReactNode
}): JSX.Element {
  return (
    <div className="panel-header">
      <span>{title}</span>
      {actions ? (
        <div className="flex items-center gap-0.5 normal-case tracking-normal">{actions}</div>
      ) : null}
    </div>
  )
}

export function Modal({
  title,
  onClose,
  children,
  className,
  wide,
  flush
}: {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
  wide?: boolean
  flush?: boolean
}): JSX.Element {
  return (
    <div className="modal-overlay fixed inset-0 z-50 flex items-center justify-center p-6">
      <div
        className={clsx(
          'modal-shell flex max-h-[88vh] w-full flex-col overflow-hidden',
          wide ? 'max-w-5xl' : 'max-w-xl',
          className
        )}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <h2 className="text-sm font-semibold tracking-tight text-fg">{title}</h2>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
        <div
          className={clsx('scrollbar-thin min-h-0 flex-1 overflow-auto', flush ? 'p-0' : 'p-5')}
        >
          {children}
        </div>
      </div>
    </div>
  )
}