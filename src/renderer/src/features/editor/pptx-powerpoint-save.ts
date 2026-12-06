type Saver = () => Promise<void>

const savers = new Map<string, Saver>()

export function registerPptxPowerPointSaver(path: string, saver: Saver): () => void {
  savers.set(path, saver)
  return () => {
    if (savers.get(path) === saver) savers.delete(path)
  }
}

export async function savePptxPowerPointIfRegistered(path: string): Promise<boolean> {
  const saver = savers.get(path)
  if (!saver) return false
  await saver()
  return true
}
