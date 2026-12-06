export interface WebSearchResult {
  title: string
  url: string
  snippet: string
}

const DEFAULT_UA =
  'DocSpace/0.1 (local-first document workspace; research assistant)'

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

function stripTags(html: string): string {
  return decodeBasicEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

function unwrapDuckDuckGoHref(href: string): string {
  try {
    const absolute = href.startsWith('//')
      ? `https:${href}`
      : href.startsWith('http')
        ? href
        : `https://${href.replace(/^\/+/, '')}`
    const u = new URL(absolute)
    if (u.hostname.includes('duckduckgo.com')) {
      const uddg = u.searchParams.get('uddg')
      if (uddg) return decodeURIComponent(uddg)
    }
    return absolute
  } catch {
    return href
  }
}

function pushUnique(results: WebSearchResult[], item: WebSearchResult, limit: number): void {
  if (results.length >= limit) return
  if (!item.url.startsWith('http') || !item.title) return
  if (results.some((r) => r.url === item.url)) return
  results.push(item)
}

function parseResultAnchors(
  html: string,
  className: string,
  count: number
): WebSearchResult[] {
  const results: WebSearchResult[] = []
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(html)) && results.length < count) {
    const attrs = match[1]
    if (!attrs.includes(className)) continue
    const hrefMatch = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(attrs)
    if (!hrefMatch) continue
    const href = unwrapDuckDuckGoHref(decodeBasicEntities(hrefMatch[2]))
    const title = stripTags(match[2])
    const after = html.slice(match.index + match[0].length, match.index + match[0].length + 700)
    const snippetMatch =
      /class=(["'])result__snippet\1[^>]*>([\s\S]*?)<\//i.exec(after) ||
      /class=(["'])result-snippet\1[^>]*>([\s\S]*?)<\//i.exec(after)
    const snippet = snippetMatch ? stripTags(snippetMatch[2]) : ''
    pushUnique(results, { title, url: href, snippet }, count)
  }
  return results
}

async function searchBrave(query: string, count: number, signal?: AbortSignal): Promise<WebSearchResult[]> {
  const key = process.env.BRAVE_SEARCH_API_KEY?.trim()
  if (!key) return []
  const url = new URL('https://api.search.brave.com/res/v1/web/search')
  url.searchParams.set('q', query)
  url.searchParams.set('count', String(count))
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': key
    },
    signal
  })
  if (!res.ok) throw new Error(`Brave search error: ${res.status}`)
  const data = (await res.json()) as {
    web?: { results?: Array<{ title?: string; url?: string; description?: string }> }
  }
  return (data.web?.results ?? [])
    .filter((r) => r.url && r.title)
    .slice(0, count)
    .map((r) => ({
      title: r.title!.trim(),
      url: r.url!,
      snippet: (r.description ?? '').trim()
    }))
}

async function searchDuckDuckGoInstant(
  query: string,
  count: number,
  signal?: AbortSignal
): Promise<WebSearchResult[]> {
  const url =
    `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}` +
    '&format=json&no_redirect=1&no_html=1'
  const res = await fetch(url, {
    headers: { 'user-agent': DEFAULT_UA, accept: 'application/json' },
    signal
  })
  if (!res.ok) return []
  const data = (await res.json()) as {
    Heading?: string
    AbstractText?: string
    AbstractURL?: string
    RelatedTopics?: Array<
      | { Text?: string; FirstURL?: string }
      | { Name?: string; Topics?: Array<{ Text?: string; FirstURL?: string }> }
    >
  }
  const results: WebSearchResult[] = []
  if (data.AbstractURL && (data.Heading || data.AbstractText)) {
    pushUnique(
      results,
      {
        title: data.Heading || data.AbstractURL,
        url: data.AbstractURL,
        snippet: data.AbstractText || ''
      },
      count
    )
  }
  const flatten = (
    topics: typeof data.RelatedTopics
  ): Array<{ Text?: string; FirstURL?: string }> => {
    const out: Array<{ Text?: string; FirstURL?: string }> = []
    for (const t of topics ?? []) {
      if (t && 'FirstURL' in t) out.push(t)
      if (t && 'Topics' in t && Array.isArray(t.Topics)) out.push(...t.Topics)
    }
    return out
  }
  for (const topic of flatten(data.RelatedTopics)) {
    if (!topic.FirstURL || !topic.Text) continue
    pushUnique(
      results,
      {
        title: topic.Text.split(' - ')[0] || topic.Text,
        url: topic.FirstURL,
        snippet: topic.Text
      },
      count
    )
  }
  return results
}

async function searchWikipedia(
  query: string,
  count: number,
  signal?: AbortSignal
): Promise<WebSearchResult[]> {
  const url =
    'https://en.wikipedia.org/w/api.php?action=opensearch' +
    `&search=${encodeURIComponent(query)}&limit=${count}&namespace=0&format=json`
  const res = await fetch(url, {
    headers: { 'user-agent': DEFAULT_UA, accept: 'application/json' },
    signal
  })
  if (!res.ok) return []
  const data = (await res.json()) as [string, string[], string[], string[]]
  const titles = data[1] ?? []
  const snippets = data[2] ?? []
  const links = data[3] ?? []
  const results: WebSearchResult[] = []
  for (let i = 0; i < titles.length; i += 1) {
    pushUnique(
      results,
      {
        title: titles[i],
        url: links[i],
        snippet: snippets[i] || ''
      },
      count
    )
  }
  return results
}

async function searchDuckDuckGoHtml(
  query: string,
  count: number,
  signal?: AbortSignal
): Promise<WebSearchResult[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      accept: 'text/html,application/xhtml+xml',
      'accept-language': 'en-US,en;q=0.9'
    },
    signal
  })
  if (!res.ok) throw new Error(`Web search error: ${res.status}`)
  return parseResultAnchors(await res.text(), 'result__a', count)
}

async function searchDuckDuckGoLite(
  query: string,
  count: number,
  signal?: AbortSignal
): Promise<WebSearchResult[]> {
  const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      accept: 'text/html,application/xhtml+xml',
      'accept-language': 'en-US,en;q=0.9'
    },
    signal
  })
  if (!res.ok) throw new Error(`Web search error: ${res.status}`)
  return parseResultAnchors(await res.text(), 'result-link', count)
}

export async function webSearch(
  query: string,
  count = 5,
  signal?: AbortSignal
): Promise<WebSearchResult[]> {
  const q = query.trim()
  if (!q) return []
  const n = Math.min(8, Math.max(1, count || 5))
  const merged: WebSearchResult[] = []
  const errors: string[] = []

  const backends = [
    searchBrave,
    searchDuckDuckGoInstant,
    searchWikipedia,
    searchDuckDuckGoHtml,
    searchDuckDuckGoLite
  ]

  for (const fn of backends) {
    if (merged.length >= n) break
    try {
      const hits = await fn(q, n, signal)
      for (const hit of hits) pushUnique(merged, hit, n)
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'search failed')
    }
  }

  if (!merged.length) {
    throw new Error(
      errors[0]
        ? `Web search returned no results (${errors[0]})`
        : 'Web search returned no results. Ask the user for a URL and use fetch_url.'
    )
  }
  return merged
}

async function fetchViaJina(
  url: string,
  maxChars: number,
  signal?: AbortSignal
): Promise<{ url: string; title?: string; text: string; truncated: boolean }> {
  const res = await fetch(`https://r.jina.ai/${url}`, {
    headers: {
      'user-agent': DEFAULT_UA,
      accept: 'text/plain'
    },
    signal
  })
  if (!res.ok) throw new Error(`Jina fetch failed: ${res.status}`)
  const raw = await res.text()
  const titleMatch = /^Title:\s*(.+)$/m.exec(raw)
  const truncated = raw.length > maxChars
  return {
    url,
    title: titleMatch?.[1]?.trim(),
    text: truncated ? `${raw.slice(0, maxChars)}\n\n[truncated]` : raw,
    truncated
  }
}

export async function fetchUrlText(
  url: string,
  maxChars = 12000,
  signal?: AbortSignal
): Promise<{ url: string; title?: string; text: string; truncated: boolean }> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Invalid URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http(s) URLs are allowed')
  }

  const limit = Math.min(30000, Math.max(1000, maxChars || 12000))

  try {
    const res = await fetch(parsed.toString(), {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5'
      },
      redirect: 'follow',
      signal
    })
    if (!res.ok) throw new Error(`Fetch failed: ${res.status} ${res.statusText}`)

    const contentType = res.headers.get('content-type') ?? ''
    const finalUrl = res.url || parsed.toString()
    const raw = await res.text()

    if (
      /application\/json/i.test(contentType) ||
      raw.trim().startsWith('{') ||
      raw.trim().startsWith('[')
    ) {
      const text = raw.length > limit ? `${raw.slice(0, limit)}\n\n[truncated]` : raw
      return { url: finalUrl, text, truncated: raw.length > limit }
    }

    if (
      !/html|xml|text\/plain|markdown/i.test(contentType) &&
      contentType &&
      !contentType.includes('text')
    ) {
      throw new Error(`Unsupported content type: ${contentType}`)
    }

    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)
    const title = titleMatch ? stripTags(titleMatch[1]) : undefined
    const cleaned = stripTags(
      raw
        .replace(/<head[\s\S]*?<\/head>/gi, ' ')
        .replace(/<(nav|footer|aside|header)[\s\S]*?<\/\1>/gi, ' ')
    )
    if (cleaned.length < 80) {
      // Likely a JS shell — fall through to Jina reader.
      throw new Error('Page content too sparse')
    }
    const truncated = cleaned.length > limit
    return {
      url: finalUrl,
      title,
      text: truncated ? `${cleaned.slice(0, limit)}\n\n[truncated]` : cleaned,
      truncated
    }
  } catch (err) {
    if (signal?.aborted) throw err
    try {
      return await fetchViaJina(parsed.toString(), limit, signal)
    } catch {
      throw err instanceof Error ? err : new Error('Fetch failed')
    }
  }
}

/** Extract http(s) URLs from free text for prefetch. */
export function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? []
  const cleaned = matches.map((u) => u.replace(/[.,;:!?)]+$/, ''))
  return [...new Set(cleaned)]
}
