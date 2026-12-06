import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from './ui'

interface Props {
  children: ReactNode
  fallbackTitle?: string
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI crashed:', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children

    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-panel p-8 text-center">
        <p className="text-sm font-medium text-fg">
          {this.props.fallbackTitle ?? 'Something went wrong opening this view.'}
        </p>
        <p className="max-w-md text-xs text-fg-muted">{this.state.error.message}</p>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => this.setState({ error: null })}
        >
          Try again
        </Button>
      </div>
    )
  }
}
