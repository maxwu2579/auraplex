// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export function coordinatesFromMapLink (value: string): { latitude: string, longitude: string } | undefined {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return undefined
    let points: RegExpMatchArray | null = null
    if (['openstreetmap.org', 'www.openstreetmap.org'].includes(url.hostname)) {
      const lat = url.searchParams.get('mlat')
      const lon = url.searchParams.get('mlon')
      points =
        lat != null && lon != null
          ? (lat + ',' + lon).match(/^(-?[0-9.]+),(-?[0-9.]+)$/)
          : url.hash.match(/^#map=[0-9]+\/(-?[0-9.]+)\/(-?[0-9.]+)(?:$|[&/])/)
    } else if (['maps.google.com', 'www.google.com', 'google.com'].includes(url.hostname)) {
      points =
        url.pathname.match(/@(-?[0-9.]+),(-?[0-9.]+),/) ??
        (url.searchParams.get('query') ?? url.searchParams.get('q') ?? '').match(/^(-?[0-9.]+),\s*(-?[0-9.]+)$/)
    }
    if (points === null || !validCoordinates(points[1], points[2])) return undefined
    return { latitude: points[1], longitude: points[2] }
  } catch {
    return undefined
  }
}

export function validCoordinates (latitude: string, longitude: string): boolean {
  return (
    [latitude, longitude].every((value) => /^-?\d+(?:\.\d+)?$/.test(value.trim())) &&
    Math.abs(Number(latitude)) <= 90 &&
    Math.abs(Number(longitude)) <= 180
  )
}
