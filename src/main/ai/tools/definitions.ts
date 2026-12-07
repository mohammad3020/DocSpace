/** OpenAI-style function tools; Anthropic is adapted at call time. */

export type ToolName =
  | 'web_search'
  | 'fetch_url'
  | 'search_files'
  | 'read_file'
  | 'list_dir'
  | 'apply_file_change'

export interface ToolDefinition {
  name: ToolName
  description: string
  parameters: Record<string, unknown>
}

const webSearch: ToolDefinition = {
  name: 'web_search',
  description:
    'Search the public web for up-to-date information. Returns titles, URLs, and short snippets. Use when you need facts, docs, or sources beyond the local project.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search query' },
      count: {
        type: 'integer',
        description: 'Max results (1–8). Default 5.',
        minimum: 1,
        maximum: 8
      }
    },
    required: ['query']
  }
}

const fetchUrl: ToolDefinition = {
  name: 'fetch_url',
  description:
    'Fetch a public http(s) URL and return cleaned page text. Use after web_search or when the user gives a link. Do not use for local files.',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'Absolute http or https URL' },
      maxChars: {
        type: 'integer',
        description: 'Max characters of extracted text (default 12000)',
        minimum: 1000,
        maximum: 30000
      }
    },
    required: ['url']
  }
}

const searchFiles: ToolDefinition = {
  name: 'search_files',
  description:
    'Search the open project by filename and file contents. Prefer this over guessing paths.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Filename or text to find' }
    },
    required: ['query']
  }
}

const readFile: ToolDefinition = {
  name: 'read_file',
  description:
    'Read a project file by path relative to the project root. Use for .md/.txt/.csv/.json/.yml/.yaml and cached .docx text.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Relative path from project root' }
    },
    required: ['path']
  }
}

const listDir: ToolDefinition = {
  name: 'list_dir',
  description: 'List files and folders under a project-relative directory (default: project root).',
  parameters: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Relative directory path. Empty or "." for project root.'
      }
    }
  }
}

const applyFileChange: ToolDefinition = {
  name: 'apply_file_change',
  description:
    'Change a project file. To edit an existing file, use operation "replace" with search (exact current text, unique in the file) and replace (only the new text for that span). Do not resend the rest of the file. Use operation "create" with full content only for a new file. Also supports mkdir, delete, rename, and move. Changes are written immediately; the user reviews with Keep/Undo.',
  parameters: {
    type: 'object',
    properties: {
      operation: {
        type: 'string',
        enum: ['replace', 'mkdir', 'create', 'update', 'delete', 'rename', 'move']
      },
      path: {
        type: 'string',
        description: 'Relative path (source path for rename/move/delete)'
      },
      search: {
        type: 'string',
        description:
          'Exact current text to replace. Must occur once in the file. Include surrounding lines if the span is not unique.'
      },
      replace: {
        type: 'string',
        description: 'New text for the search span only. Other lines stay unchanged.'
      },
      content: {
        type: 'string',
        description: 'Full file content. Only for creating a new file, not for edits.'
      },
      toPath: {
        type: 'string',
        description: 'Destination relative path for rename/move'
      }
    },
    required: ['operation', 'path']
  }
}

export function toolsForMode(mode: 'ask' | 'agent'): ToolDefinition[] {
  const shared = [webSearch, fetchUrl, searchFiles, readFile, listDir]
  return mode === 'agent' ? [...shared, applyFileChange] : shared
}

export function toOpenAiTools(defs: ToolDefinition[]): Array<{
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}> {
  return defs.map((d) => ({
    type: 'function' as const,
    function: {
      name: d.name,
      description: d.description,
      parameters: d.parameters
    }
  }))
}

export function toAnthropicTools(defs: ToolDefinition[]): Array<{
  name: string
  description: string
  input_schema: Record<string, unknown>
}> {
  return defs.map((d) => ({
    name: d.name,
    description: d.description,
    input_schema: d.parameters
  }))
}
