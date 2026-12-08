// Types for the fixture's data module.
//
// The values live in `fixtureData.mjs` because a build step needs to read them too, and
// this is the declaration that lets the specs stay type-checked against it.

import type { CacheRule } from './cachePolicy.mjs'

export interface FrameRequest {
  name: string
  offsetHours: number
}

export declare const RUN_ID: string
export declare const RUN_TIME: string
export declare const OFFSETS: number[]
export declare const WIDTH: number
export declare const HEIGHT: number
export declare const CELLS: number
export declare const VARIABLES: string[]
export declare const WIND_U: string
export declare const WIND_V: string
export declare const WINDOW_FIELD: string
export declare const TOTAL_FIELD: string

/** int16 little-endian, the encoding the app's `decodeFrame` is handed. */
export declare function frameBody(value: number | null | ((index: number) => number | null)): Buffer

/** The value each field holds at each position, and null where it holds nothing. */
export declare function valueAt(name: string, offsetHours: number): number | null
export declare function pressureAt(index: number): number
export declare function isPressureField(name: string): boolean
export declare function isHeightField(name: string): boolean
export declare function heightAt(index: number): number

export declare function manifest(options?: { contours?: boolean; ensemble?: boolean; troughs?: boolean }): Record<string, unknown>
export declare function contourDocument(): Record<string, unknown>
export declare function contourFile(field: string, offsetHours: number): Record<string, unknown>
export declare function troughDocument(): Record<string, unknown>
export declare function parseContourUrl(url: string): { field: string; offsetHours: number } | null
export declare function tracks(): Record<string, unknown>
export declare function ensembleDocument(): Record<string, unknown>
export declare function guidanceIndex(): Record<string, unknown>
export declare function guidanceTrackDocument(modelId: string): Record<string, unknown>
export declare function guidanceEnsembleDocument(modelId: string): Record<string, unknown>
export declare function pointer(): { manifest: string }
export declare function parseFrameUrl(url: string): FrameRequest | null
export declare function describeRequest(request: FrameRequest): string

export type { CacheRule }
