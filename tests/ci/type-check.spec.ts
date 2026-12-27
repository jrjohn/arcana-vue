import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// `vite build` and vitest both drop types without checking them, so type errors
// only show up if CI really runs vue-tsc. These cases fail when that step is lost.
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('type check in CI', () => {
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> }

  it('is the first step of the build script, and its failure stops the build', () => {
    expect(scripts.build).toMatch(/^vue-tsc -b && /)
  })

  it('runs in the image Jenkins builds', () => {
    const steps = read('Dockerfile.ci').split('\n').filter((line) => line.startsWith('RUN '))
    expect(steps).toContain('RUN npm run build')
  })
})
