import { useMemo } from 'react'
import { ReactFlow, Background, Controls, MiniMap, type Node, type Edge } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useAppStore } from '../../stores/app-store'
import { useTranslation } from 'react-i18next'
import { Button, Modal } from '../../shared/ui'

export function GraphModal(): JSX.Element {
  const { t } = useTranslation()
  const graph = useAppStore((s) => s.graph)
  const setGraphOpen = useAppStore((s) => s.setGraphOpen)
  const rebuildGraph = useAppStore((s) => s.rebuildGraph)
  const openFile = useAppStore((s) => s.openFile)

  const nodes: Node[] = useMemo(
    () =>
      graph.nodes.map((n, index) => ({
        id: n.id,
        position: { x: (index % 5) * 200, y: Math.floor(index / 5) * 120 },
        data: { label: n.title },
        style: {
          borderRadius: 8,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-elevated)',
          color: 'var(--fg-primary)',
          fontSize: 12,
          padding: 10,
          width: 168,
          boxShadow: 'var(--shadow-panel)'
        }
      })),
    [graph.nodes]
  )

  const edges: Edge[] = useMemo(
    () =>
      graph.edges
        .filter((e) => e.kind !== 'backlink')
        .map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.kind,
          style: { stroke: 'var(--border-strong)' },
          labelStyle: { fill: 'var(--fg-muted)', fontSize: 10 }
        })),
    [graph.edges]
  )

  return (
    <Modal
      title={t('graph')}
      wide
      flush
      onClose={() => setGraphOpen(false)}
      className="h-[82vh]"
    >
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 justify-end border-b border-border-subtle px-4 py-2">
          <Button size="sm" variant="secondary" onClick={() => void rebuildGraph()}>
            Rebuild graph
          </Button>
        </div>
        <div className="min-h-0 flex-1 bg-subtle">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            fitView
            onNodeClick={(_, node) => {
              const match = graph.nodes.find((n) => n.id === node.id)
              if (match) {
                void openFile(match.path)
                setGraphOpen(false)
              }
            }}
          >
            <Background gap={20} size={1} color="var(--border-subtle)" />
            <Controls className="!shadow-panel" />
            <MiniMap
              className="!border-border-subtle !bg-panel"
              maskColor="color-mix(in srgb, var(--bg-app) 65%, transparent)"
            />
          </ReactFlow>
        </div>
      </div>
    </Modal>
  )
}