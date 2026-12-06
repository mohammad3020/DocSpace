const IPC_PREFIX =
  /^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i

const FRIENDLY: Array<{ match: RegExp; message: string }> = [
  {
    match: /folder already exists/i,
    message: 'A folder with this name already exists here.'
  },
  {
    match: /file already exists/i,
    message: 'A file with this name already exists here.'
  },
  {
    match: /already exists/i,
    message: 'An item with this name already exists here.'
  },
  {
    match: /invalid folder name|invalid name/i,
    message: 'Please enter a valid name.'
  },
  {
    match: /path escapes project root/i,
    message: 'That location is outside the project.'
  },
  {
    match: /cannot move a folder into itself/i,
    message: 'You can’t move a folder into itself.'
  },
  {
    match: /destination is not a folder/i,
    message: 'Drop target must be a folder.'
  },
  {
    match: /cannot delete project root/i,
    message: 'The project root can’t be deleted.'
  },
  {
    match: /cannot move project root/i,
    message: 'The project root can’t be moved.'
  },
  {
    match: /no project open/i,
    message: 'Open a project folder first.'
  },
  {
    match: /unavailable\. restart/i,
    message: 'This action isn’t available yet. Restart the app and try again.'
  },
  {
    match: /central directory|is this a zip file|invalid_docx|not a valid \.docx/i,
    message:
      'This Word file is damaged or not a valid .docx. Create a new document or re-save it in Word.'
  }
]

/** Strip Electron IPC wrappers and map known errors to readable copy. */
export function humanizeError(error: unknown, fallback = 'Something went wrong.'): string {
  let raw = ''
  if (typeof error === 'string') raw = error
  else if (error instanceof Error) raw = error.message
  else if (error && typeof error === 'object' && 'message' in error) {
    raw = String((error as { message: unknown }).message)
  }

  if (!raw.trim()) return fallback

  let message = raw.replace(IPC_PREFIX, '').trim()
  // Sometimes nested: "Error: Folder already exists"
  message = message.replace(/^Error:\s*/i, '').trim()

  for (const rule of FRIENDLY) {
    if (rule.match.test(message)) return rule.message
  }

  // Avoid dumping long IPC/stack-looking text
  if (/invoking remote method/i.test(message) || message.length > 180) {
    return fallback
  }

  return message || fallback
}
