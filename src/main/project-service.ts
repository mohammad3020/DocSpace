import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'fs'
import { join, basename } from 'path'
import { app } from 'electron'
import { v4 as uuid } from 'uuid'
import type { ProjectInfo } from '../shared/types'
import { upsertRecentProject } from './db'

let currentProject: ProjectInfo | null = null

const DOCSPACE_VERSION = 1

function templatesRoot(): string {
  // In prod, templates ship next to resources; in dev, repo templates/
  const candidates = [
    join(app.getAppPath(), 'templates'),
    join(process.cwd(), 'templates'),
    join(__dirname, '../../templates')
  ]
  return candidates.find((p) => existsSync(p)) ?? join(process.cwd(), 'templates')
}

export function listTemplates(): Array<{ id: string; name: string; description: string }> {
  const root = templatesRoot()
  if (!existsSync(root)) return []
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const metaPath = join(root, d.name, 'template.json')
      if (existsSync(metaPath)) {
        return JSON.parse(readFileSync(metaPath, 'utf8')) as {
          id: string
          name: string
          description: string
        }
      }
      return {
        id: d.name,
        name: d.name,
        description: ''
      }
    })
}

export function bootstrapDocspace(projectPath: string, info: ProjectInfo): void {
  const dir = join(projectPath, '.docspace')
  mkdirSync(join(dir, 'rules'), { recursive: true })
  mkdirSync(join(dir, 'conversations'), { recursive: true })
  mkdirSync(join(dir, 'history'), { recursive: true })
  mkdirSync(join(dir, 'index'), { recursive: true })
  writeFileSync(join(dir, 'project.json'), JSON.stringify(info, null, 2), 'utf8')
  if (!existsSync(join(dir, 'settings.json'))) {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ version: DOCSPACE_VERSION }, null, 2))
  }
}

export function getCurrentProject(): ProjectInfo | null {
  return currentProject
}

export function closeProject(): void {
  currentProject = null
}

export function openProject(projectPath: string): ProjectInfo {
  if (!existsSync(projectPath)) {
    throw new Error('Project folder does not exist')
  }
  const projectFile = join(projectPath, '.docspace', 'project.json')
  let info: ProjectInfo
  if (existsSync(projectFile)) {
    info = JSON.parse(readFileSync(projectFile, 'utf8')) as ProjectInfo
    info.path = projectPath
  } else {
    info = {
      id: uuid(),
      name: basename(projectPath),
      path: projectPath,
      createdAt: new Date().toISOString(),
      version: DOCSPACE_VERSION
    }
    bootstrapDocspace(projectPath, info)
  }
  currentProject = info
  upsertRecentProject({
    id: info.id,
    name: info.name,
    path: info.path,
    lastOpenedAt: new Date().toISOString()
  })
  return info
}

export function createProject(input: {
  name: string
  path: string
  templateId?: string
}): ProjectInfo {
  mkdirSync(input.path, { recursive: true })
  if (input.templateId) {
    const templateDir = join(templatesRoot(), input.templateId)
    if (!existsSync(templateDir)) {
      throw new Error(`Template not found: ${input.templateId}`)
    }
    for (const entry of readdirSync(templateDir)) {
      if (entry === 'template.json') continue
      cpSync(join(templateDir, entry), join(input.path, entry), { recursive: true })
    }
  }
  const info: ProjectInfo = {
    id: uuid(),
    name: input.name,
    path: input.path,
    createdAt: new Date().toISOString(),
    templateId: input.templateId,
    version: DOCSPACE_VERSION
  }
  bootstrapDocspace(input.path, info)
  return openProject(input.path)
}
