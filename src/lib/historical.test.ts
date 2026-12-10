import { afterEach, describe, expect, it } from 'vitest'

import {
  fetchHistoricalIndex,
  historicalEnabled,
  historicalManifestUrl,
  historicalPageUrl,
  isHistoricalSlotId,
  liveSimulationId,
  liveSimulationUrl,
  normalizeHistoricalSlot,
  replaySlotId,
} from './historical'

const setUrl = (search: string) => {
  ;(globalThis as { window?: unknown }).window = {
    location: { search, href: `http://localhost/${search}`, hostname: 'localhost' },
  }
}

const slot = {
  id: 'ragasa-20250923T00-72h',
  label: 'Ragasa 2025',
  init: '2025-09-23T00:00:00Z',
  hours: 72,
  openingOffsetHours: 24,
  asOf: '2025-09-24T00:00:00Z',
  components: { advisory: 'ok', environmentAi: 'ok' },
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

describe('historical replay URL', () => {
  it('accepts a safe slot id only when the mode is enabled', () => {
    setUrl('?replay=ragasa-20250923T00-72h')
    expect(replaySlotId(undefined, true)).toBe('ragasa-20250923T00-72h')
    expect(replaySlotId()).toBeNull()
    expect(replaySlotId(undefined, false)).toBeNull()
    setUrl('?replay=../etc/passwd')
    expect(replaySlotId(undefined, true)).toBeNull()
  })

  it('builds the local manifest URL without escaping the slot root', () => {
    expect(historicalManifestUrl('ragasa-20250923T00-72h')).toBe(
      '/historical/slots/ragasa-20250923T00-72h/aifs/latest.json',
    )
    expect(isHistoricalSlotId('a/b')).toBe(false)
    expect(isHistoricalSlotId('a b')).toBe(false)
  })

  it('reads a live simulation id and builds its state URL', () => {
    setUrl('?replay=wipha-20250719T00-72h&sim=wipha')
    expect(liveSimulationId(undefined, true)).toBe('wipha')
    expect(liveSimulationId()).toBeNull()
    expect(liveSimulationUrl('wipha')).toBe(
      '/historical/simulations/wipha/wind-area-live.json',
    )
    setUrl('?sim=../etc/passwd')
    expect(liveSimulationId(undefined, true)).toBeNull()
  })

  it('preserves other query parameters when switching to replay', () => {
    setUrl('?lang=zh-Hant&replay=old')
    const url = new URL(historicalPageUrl('new-slot'))
    expect(url.searchParams.get('replay')).toBe('new-slot')
    expect(url.searchParams.get('lang')).toBe('zh-Hant')
  })
})

describe('internal-only historical mode', () => {
  it('is enabled only by the internal build flag', () => {
    expect(historicalEnabled(true, undefined, '127.0.0.1')).toBe(false)
    expect(historicalEnabled(false, '1', 'internal.example')).toBe(true)
    expect(historicalEnabled(false, undefined, 'internal.example')).toBe(false)
    expect(historicalEnabled(false, '0', 'internal.example')).toBe(false)
  })

  it('is always hidden on the public production host', () => {
    expect(historicalEnabled(false, '1', 'showind.littleai.space')).toBe(false)
    expect(historicalEnabled(true, '1', 'www.showind.littleai.space')).toBe(false)
    expect(historicalEnabled(false, '1', 'SHOWIND.LITTLEAI.SPACE')).toBe(false)
  })

  it('also stays hidden on the legacy application host', () => {
    expect(historicalEnabled(false, '1', 'knowind.littleai.space')).toBe(false)
    expect(historicalEnabled(true, '1', 'www.knowind.littleai.space')).toBe(false)
  })
})

describe('historical slot metadata', () => {
  it('normalises a complete slot', () => {
    const parsed = normalizeHistoricalSlot(slot)
    expect(parsed?.slotId).toBe('ragasa-20250923T00-72h')
    expect(parsed?.openingOffsetHours).toBe(24)
    expect(parsed?.components?.advisory).toBe('ok')
  })

  it('refuses a slot without its required timing fields', () => {
    expect(normalizeHistoricalSlot({ ...slot, hours: undefined })).toBeNull()
    expect(normalizeHistoricalSlot({ ...slot, id: '../bad' })).toBeNull()
  })
})

describe('historical index', () => {
  it('returns an empty list for an empty index', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({ slots: [] }),
    })) as unknown as typeof fetch
    try {
      await expect(fetchHistoricalIndex()).resolves.toEqual([])
    } finally {
      globalThis.fetch = original
    }
  })
})
