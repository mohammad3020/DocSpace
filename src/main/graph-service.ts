import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'path'
import matter from 'gray-matter'
import type { GraphData, GraphEdge, GraphNode } from '../shared/types'
import { getCurrentProject } from './project-service'

function walkMarkdown(dir: string, files: string[] = []): string[] {
  if (!existsSync(dir)) return files
  for (const name of readdirSync(dir)) {
    if (name === '.docspace' || name === '.git' || name.startsWith('.')) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walkMarkdown(full, files)
    else if (extname(name).toLowerCase() === '.md') files.push(full)
  }
  return files
}

function toPosix(p: string): string {
  return p.split(sep).join('/')
}

function resolveLink(fromFile: string, projectRoot: string, target: string): string | null {
  const cleaned = target.replace(/\.md$/i, '')
  const candidates = [
    resolve(dirname(fromFile), target),
    resolve(dirname(fromFile), `${cleaned}.md`),
    resolve(projectRoot, target),
    resolve(projectRoot, `${cleaned}.md`)
  ]
  for (const c of candidates) {
    if (existsSync(c) && c.startsWith(projectRoot)) return c
  }
  // title match
  const all = walkMarkdown(projectRoot)
  const byTitle = all.find((f) => basename(f, '.md').toLowerCase() === cleaned.toLowerCase())
  return byTitle ?? null
}

export function buildGraph(): GraphData {
  const project = getCurrentProject()
  if (!project) return { nodes: [], edges: [] }
  const root = project.path
  const files = walkMarkdown(root)
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  const idFor = (abs: string): string => toPosix(relative(root, abs))

  for (const file of files) {
    const raw = readFileSync(file, 'utf8')
    const parsed = matter(raw)
    const rel = idFor(file)
    const title = (parsed.data.title as string) || basename(file, '.md')
    const tags = Array.isArray(parsed.data.tags)
      ? (parsed.data.tags as string[])
      : typeof parsed.data.tags === 'string'
        ? [parsed.data.tags]
        : []
    nodes.push({
      id: rel,
      path: file,
      title,
      type: parsed.data.type as string | undefined,
      tags,
      folder: toPosix(relative(root, dirname(file))) || '.'
    })

    const related = Array.isArray(parsed.data.related) ? (parsed.data.related as string[]) : []
    for (const r of related) {
      const target = resolveLink(file, root, String(r))
      if (!target) continue
      edges.push({
        id: `${rel}->${idFor(target)}:related`,
        source: rel,
        target: idFor(target),
        kind: 'related'
      })
    }

    const linkRegex = /\[\[([^\]]+)\]\]|\[([^\]]+)\]\(([^)]+)\)/g
    let m: RegExpExecArray | null
    while ((m = linkRegex.exec(parsed.content))) {
      const targetRaw = (m[1] || m[3] || '').split('#')[0].trim()
      if (!targetRaw || targetRaw.startsWith('http')) continue
      const target = resolveLink(file, root, targetRaw)
      if (!target) continue
      edges.push({
        id: `${rel}->${idFor(target)}:link`,
        source: rel,
        target: idFor(target),
        kind: 'link'
      })
      edges.push({
        id: `${idFor(target)}->${rel}:backlink`,
        source: idFor(target),
        target: rel,
        kind: 'backlink'
      })
    }
  }

  const indexDir = join(root, '.docspace', 'index')
  if (!existsSync(indexDir)) mkdirSync(indexDir, { recursive: true })
  const data = { nodes, edges }
  writeFileSync(join(indexDir, 'graph.json'), JSON.stringify(data, null, 2))
  return data
}

export function getGraph(): GraphData {
  const project = getCurrentProject()
  if (!project) return { nodes: [], edges: [] }
  const cached = join(project.path, '.docspace', 'index', 'graph.json')
  if (existsSync(cached)) {
    try {
      return JSON.parse(readFileSync(cached, 'utf8')) as GraphData
    } catch {
      // rebuild
    }
  }
  return buildGraph()
}
