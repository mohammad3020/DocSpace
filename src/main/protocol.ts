import { protocol, net } from 'electron'
import { pathToFileURL } from 'url'

export function registerLocalFileProtocol(): void {
  protocol.handle('docspace', (request) => {
    const url = request.url.replace('docspace://', '')
    const decoded = decodeURIComponent(url)
    return net.fetch(pathToFileURL(decoded).toString())
  })
}
