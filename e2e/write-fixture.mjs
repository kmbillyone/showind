// Write the fixture into a built site, so tests can observe real files over HTTP.
//
// Most of the suite serves the fixture by intercepting the app's requests, which is exact
// and needs nothing on disk. The cache tests cannot use that: a `Cache-Control` header on
// an intercepted response says nothing about what the host sends. Those tests need a file
// on the real server, and on a fresh clone there is no published run to ask for.
//
// Written into dist rather than public, so it never reaches a real build's output.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { frameBody, manifest, OFFSETS, packet, pointer, RUN_ID, tracks, valueAt, contourDocument, contourFile, troughDocument } from './fixtureData.mjs'

const root = resolve(process.argv[2] ?? 'dist')
const base = join(root, 'aifs')
const runDir = join(base, 'runs', RUN_ID)

// Whatever was there is a leftover from a previous run and would answer a request the test
// expects to 404.
rmSync(base, { recursive: true, force: true })

const write = (path, contents) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, contents)
}

write(join(base, 'latest.json'), `${JSON.stringify(pointer(), null, 2)}\n`)
write(join(runDir, 'manifest.json'), `${JSON.stringify(manifest(), null, 2)}\n`)
write(join(runDir, 'tracks.json'), `${JSON.stringify(tracks(), null, 2)}\n`)
  write(join(runDir, 'packet.json'), `${JSON.stringify(packet(), null, 2)}\n`)

const contours = contourDocument()
write(join(runDir, 'contours.json'), `${JSON.stringify(contours, null, 2)}\n`)
write(join(runDir, 'troughs.json'), `${JSON.stringify(troughDocument(), null, 2)}\n`)
for (const offsetHours of OFFSETS) {
  for (const field of Object.keys(contours.fields)) {
    write(
      join(runDir, 'contours', `${String(offsetHours).padStart(3, '0')}h-${field}.json`),
      `${JSON.stringify(contourFile(field, offsetHours))}\n`,
    )
  }
}

let bytes = 0
for (const offsetHours of OFFSETS) {
  for (const name of Object.keys(manifest().variables)) {
    const body = frameBody(valueAt(name, offsetHours))
    write(join(runDir, 'frames', `${String(offsetHours).padStart(3, '0')}h-${name}.bin`), body)
    bytes += body.length
  }
}

console.log(`fixture run ${RUN_ID} written to ${base}: ${OFFSETS.length} positions, ${bytes} bytes`)
