import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import clsx from 'clsx'
import { detectDirection, directionClass } from '../../lib/rtl'

/** Hide machine file-operation fences from the chat transcript (review UI shows them). */
function stripFileOperations(markdown: string): string {
  return markdown.replace(/```file-operation\s+[\s\S]*?```/gi, '').trim()
}

export function ChatMarkdown({
  content,
  streaming = false,
  className
}: {
  content: string
  streaming?: boolean
  className?: string
}): JSX.Element {
  const display = stripFileOperations(content)
  const direction = detectDirection(display || content)

  return (
    <div
      className={clsx(
        'prose-doc chat-md',
        directionClass(direction),
        streaming && 'is-streaming',
        className
      )}
      dir={direction}
      lang={direction === 'rtl' ? 'fa' : undefined}
    >
      {display ? (
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            p: ({ children }) => <p dir="auto">{children}</p>,
            h1: ({ children }) => <h1 dir="auto">{children}</h1>,
            h2: ({ children }) => <h2 dir="auto">{children}</h2>,
            h3: ({ children }) => <h3 dir="auto">{children}</h3>,
            h4: ({ children }) => <h4 dir="auto">{children}</h4>,
            li: ({ children }) => <li dir="auto">{children}</li>,
            td: ({ children }) => <td dir="auto">{children}</td>,
            th: ({ children }) => <th dir="auto">{children}</th>,
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            ),
            table: ({ children }) => (
              <div className="table-wrap">
                <table>{children}</table>
              </div>
            ),
            pre: ({ children }) => <pre className="chat-md-pre">{children}</pre>
          }}
        >
          {display}
        </ReactMarkdown>
      ) : null}
      {streaming ? <span className="chat-stream-caret" aria-hidden /> : null}
    </div>
  )
}
