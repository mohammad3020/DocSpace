import { useMemo } from 'react'
import Papa from 'papaparse'
import { detectDirection, directionClass } from '../../lib/rtl'
import clsx from 'clsx'

interface Props {
  value: string
  onChange: (value: string) => void
}

export function CsvEditor({ value, onChange }: Props): JSX.Element {
  const rows = useMemo(() => Papa.parse<string[]>(value, { skipEmptyLines: false }).data, [value])
  const direction = useMemo(() => detectDirection(value), [value])

  const updateCell = (r: number, c: number, cell: string): void => {
    const next = rows.map((row) => [...row])
    while (next.length <= r) next.push([])
    while (next[r].length <= c) next[r].push('')
    next[r][c] = cell
    onChange(Papa.unparse(next))
  }

  const colCount = Math.max(1, ...rows.map((r) => r.length))

  return (
    <div
      className={clsx(
        'h-full overflow-auto p-3',
        directionClass(direction),
        direction === 'rtl' ? 'csv-editor-rtl' : 'csv-editor-ltr'
      )}
      dir={direction}
      lang={direction === 'rtl' ? 'fa' : undefined}
    >
      <table className="min-w-full border-collapse text-sm">
        <tbody>
          {rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {Array.from({ length: colCount }).map((_, cIdx) => (
                <td key={cIdx} className="border border-border-subtle p-0">
                  <input
                    className="csv-cell-input w-full bg-transparent px-2 py-1 outline-none"
                    dir="auto"
                    value={row[cIdx] ?? ''}
                    onChange={(e) => updateCell(rIdx, cIdx, e.target.value)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
