// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { field, invalid } from './wahaFeatures'
import { validImage } from './wahaProfile'

const limit = 1024 * 1024
const ipv4 = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3]
] as const) {
  ipv4.addSubnet(network, prefix, 'ipv4')
}
const ipv6Global = new BlockList()
ipv6Global.addSubnet('2000::', 3, 'ipv6')
const ipv6Special = new BlockList()
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20]
] as const) {
  ipv6Special.addSubnet(network, prefix, 'ipv6')
}

export function publicAddress (ip: string): boolean {
  return isIP(ip) === 4
    ? !ipv4.check(ip, 'ipv4')
    : isIP(ip) === 6 && ipv6Global.check(ip, 'ipv6') && !ipv6Special.check(ip, 'ipv6')
}

function previewUrl (value: unknown): URL {
  const raw = field(value, 2048)
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return invalid()
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username !== '' || url.password !== '' || url.port !== '') {
    return invalid()
  }
  const host = url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase()
  if (
    host === '' ||
    (isIP(host) === 0 &&
      (!host.includes('.') || /(?:^|\.)(local|localhost|internal|home|lan|test|invalid|example|onion)$/.test(host)))
  ) {
    return invalid()
  }
  if (isIP(host) !== 0 && !publicAddress(host)) return invalid()
  return url
}

async function lookupPublic (url: URL, signal: AbortSignal): Promise<{ address: string, family: number }> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const family = isIP(host)
  if (family !== 0) return { address: host, family }
  const records = await new Promise<Array<{ address: string, family: number }>>((resolve, reject) => {
    const abort = (): void => {
      reject(new Error('Timeout'))
    }
    if (signal.aborted) {
      abort()
      return
    }
    signal.addEventListener('abort', abort, { once: true })
    void lookup(host, { all: true })
      .then(resolve, reject)
      .finally(() => {
        signal.removeEventListener('abort', abort)
      })
  })
  if (records.length === 0 || records.some(({ address }) => !publicAddress(address))) return invalid()
  return records[0]
}

interface ResponseBody {
  data: Buffer
  mime: string
}
async function readPublic (url: URL, signal: AbortSignal, redirects = 0): Promise<ResponseBody> {
  const target = await lookupPublic(url, signal)
  return await new Promise((resolve, reject) => {
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest
    const hostname = url.hostname.replace(/^\[|\]$/g, '')
    const req = send(
      {
        hostname: target.address,
        family: target.family,
        port: url.protocol === 'https:' ? 443 : 80,
        path: url.pathname + url.search,
        agent: false,
        signal,
        ...(url.protocol === 'https:' && isIP(hostname) === 0 ? { servername: hostname } : {}),
        headers: { Host: url.host, Accept: 'text/html,image/png,image/jpeg,image/webp', 'Accept-Encoding': 'identity' }
      },
      (response) => {
        const status = response.statusCode ?? 0
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location !== undefined) {
          response.destroy()
          if (redirects >= 3) {
            reject(new Error('Too many redirects'))
            return
          }
          try {
            void readPublic(previewUrl(new URL(response.headers.location, url).toString()), signal, redirects + 1).then(
              resolve,
              reject
            )
          } catch (err) {
            reject(err)
          }
          return
        }
        const mime = String(response.headers['content-type'] ?? '')
          .split(';')[0]
          .toLowerCase()
        if (status !== 200 || !['text/html', 'image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
          response.destroy()
          reject(new Error('Unavailable'))
          return
        }
        const chunks: Buffer[] = []
        let size = 0
        let overLimit = false
        response.on('data', (part: Buffer) => {
          if (overLimit) return
          if (size + part.length > limit) {
            overLimit = true
            if (mime === 'text/html') {
              resolve({ data: Buffer.concat([...chunks, part.subarray(0, limit - size)]), mime })
            } else reject(new Error('Image too large'))
            response.destroy()
            return
          }
          size += part.length
          chunks.push(part)
        })
        response.on('error', reject)
        response.on('end', () => {
          if (!overLimit) resolve({ data: Buffer.concat(chunks), mime })
        })
      }
    )
    req.on('error', reject)
    req.end()
  })
}

export function linkMetadata (html: string): { title: string, description: string, image?: string } {
  const meta = new Map<string, string>()
  for (const tag of html.matchAll(/<meta\b[^>]{0,4096}>/gi)) {
    const entries = [...tag[0].matchAll(/\b(property|name|content)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    const attrs = Object.fromEntries(entries.map((entry) => [entry[1].toLowerCase(), entry[2] ?? entry[3] ?? entry[4]]))
    if ((attrs.property ?? attrs.name ?? '') !== '' && (attrs.content ?? '') !== '') {
      meta.set((attrs.property ?? attrs.name).toLowerCase(), attrs.content)
    }
  }
  const decode = (value: string): string =>
    value
      .replace(
        /&(?:amp|quot|apos|lt|gt|#39);/gi,
        (entity) =>
          ({ '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>', '&#39;': "'" })[
            entity.toLowerCase()
          ] ?? entity
      )
      .trim()
  return {
    title: decode(meta.get('og:title') ?? /<title\b[^>]*>([\s\S]{0,1000}?)<\/title>/i.exec(html)?.[1] ?? '').slice(
      0,
      200
    ),
    description: decode(meta.get('og:description') ?? meta.get('description') ?? '').slice(0, 500),
    image: meta.has('og:image') ? decode(meta.get('og:image') ?? '') : undefined
  }
}

interface LinkPreview {
  title: string
  description: string
  image?: string
}
const images = new Map<string, { data: string, expires: number }>()

export async function inspectLink (session: string, value: unknown): Promise<LinkPreview> {
  const url = previewUrl(value)
  const signal = AbortSignal.timeout(5000)
  // An unsafe target is a validation error. An unavailable public page can use manually entered text.
  try {
    const page = await readPublic(url, signal)
    if (page.mime !== 'text/html') return { title: '', description: '' }
    const details = linkMetadata(page.data.toString('utf8'))
    let image: string | undefined
    if (details.image !== undefined && details.image !== '') {
      try {
        const imageUrl = previewUrl(new URL(details.image, url).toString())
        const result = await readPublic(imageUrl, signal)
        const data = result.data.toString('base64')
        validImage(data, result.mime, limit)
        if (images.size >= 64) images.delete(images.keys().next().value ?? '')
        images.set(session + ':' + url.href, { data, expires: Date.now() + 5 * 60_000 })
        image = 'data:' + result.mime + ';base64,' + data
      } catch {}
    }
    return { title: details.title, description: details.description, image }
  } catch (err) {
    if ((err as { code?: string })?.code === 'InvalidParameters') throw err
    return { title: '', description: '' }
  }
}

export async function outboundLink (session: string, input: Record<string, unknown>): Promise<object> {
  const text = field(input.text, 4096)
  const raw = field(input.url, 2048)
  const url = previewUrl(raw)
  if (!text.includes(raw)) return invalid()
  await lookupPublic(url, AbortSignal.timeout(5000))
  const title = field(input.title, 200)
  const description =
    typeof input.description === 'string' && input.description.length <= 500 ? input.description : invalid()
  const image = images.get(session + ':' + url.href)
  return {
    url: raw,
    title,
    description,
    ...(image !== undefined && image.expires > Date.now() ? { image: { data: image.data } } : {})
  }
}
