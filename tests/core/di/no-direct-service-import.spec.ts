import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix, relative, resolve, sep } from 'node:path'

/**
 * Guard: services are handed out by the DI container only.
 *
 * 1. Screens, view-models, components, layouts, the router and App.vue never import a
 *    service, validator, cache, API, repository or DAO module at runtime.
 * 2. No file but container.ts imports a module whose singleton the container binds — a
 *    second way in would bypass a rebound service.
 *
 * `import type` is always fine. i18n.service is not a container binding: it is the
 * useI18n() composable every view uses (AGENTS.md R3).
 */
const SRC = resolve(process.cwd(), 'src')
const CONTAINER = 'core/di/container.ts'
const I18N = 'domain/services/i18n.service'
const SERVICE_DIRS = /^(domain\/(services|validators)|data|dao|repository)(\/|$)/

interface Import { file: string; target: string }

/** Path under src/ that an import specifier points at, without extension; undefined for packages */
function targetOf(file: string, specifier: string): string | undefined {
  let path: string | undefined
  if (specifier.startsWith('@/')) path = specifier.slice(2)
  else if (specifier.startsWith('.')) path = posix.join(posix.dirname(file), specifier)
  return path?.replace(/\.(ts|js)$/, '')
}

/** `type X` and `{ type X, type Y }` disappear at compile time */
function isTypeOnly(clause: string): boolean {
  const c = clause.trim()
  if (/^type\s+[\w*{]/.test(c)) return true
  const names = /^\{([\s\S]*)\}$/.exec(c)?.[1]?.split(',').map((n) => n.trim()).filter(Boolean)
  return names !== undefined && names.length > 0 && names.every((n) => n.startsWith('type '))
}

function runtimeImports(file: string, source: string): Import[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const found: Import[] = []
  const add = (specifier: string): void => {
    const target = targetOf(file, specifier)
    if (target !== undefined) found.push({ file, target })
  }
  for (const m of code.matchAll(/\b(?:import|export)\s+([\w*{][^'";]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
    if (!isTypeOnly(m[1]!)) add(m[2]!)
  }
  for (const m of code.matchAll(/\bimport\s*\(?\s*['"]([^'"]+)['"]/g)) add(m[1]!)
  return found
}

function screenViolations(imports: Import[]): string[] {
  return imports
    .filter((i) => /^(presentation|router)\/|^App\.vue$/.test(i.file))
    .filter((i) => SERVICE_DIRS.test(i.target) && i.target !== I18N)
    .map((i) => `${i.file} -> ${i.target}`)
}

const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((f) => relative(SRC, join(SRC, f)).split(sep).join('/'))
  .filter((f) => /\.(ts|vue)$/.test(f) && !f.endsWith('.d.ts'))
const all = files.flatMap((f) => runtimeImports(f, readFileSync(join(SRC, f), 'utf8')))

describe('services come from the DI container', () => {
  it('really looks at the screens and view-models', () => {
    expect(files).toContain('presentation/features/home/HomePage.vue')
    expect(files.filter((f) => f.endsWith('.view-model.ts')).length).toBeGreaterThanOrEqual(5)
    expect(files.filter((f) => f.endsWith('Page.vue')).length).toBeGreaterThanOrEqual(5)
    expect(all.some((i) => i.file === 'presentation/features/home/HomePage.vue')).toBe(true)
  })

  it('no screen or view-model imports a service directly', () => {
    expect(screenViolations(all)).toEqual([])
  })

  it('no .vue file resolves services itself — that is the view-model\'s job', () => {
    const views = all.filter((i) => i.file.endsWith('.vue') && i.target.startsWith('core/di'))
    expect(views.map((i) => `${i.file} -> ${i.target}`)).toEqual([])
  })

  it('only container.ts imports the modules it binds', () => {
    const bound = new Set(all
      .filter((i) => i.file === CONTAINER && SERVICE_DIRS.test(i.target) && !i.target.includes('/impl/'))
      .map((i) => i.target))
    expect(bound).toContain('domain/services/user.service')
    expect(bound).toContain('data/cache/memory-cache.service')
    const leaks = all.filter((i) => i.file !== CONTAINER && bound.has(i.target))
    expect(leaks.map((i) => `${i.file} -> ${i.target}`)).toEqual([])
  })

  it.each([
    ['named', "import { userService } from '@/domain/services/user.service'"],
    ['multi-line', "import {\n  userService\n} from '@/domain/services/user.service'"],
    ['namespace', "import * as s from '@/domain/services/user.service'"],
    ['type mixed with value', "import { type A, userService } from '@/domain/services/user.service'"],
    ['relative path', "import { userValidator } from '../../domain/validators/user.validator'"],
    ['barrel', "import { UserRepositoryImpl } from '@/repository'"],
    ['re-export', "export { apiService } from '@/data/api/api.service'"],
    ['side effect', "import '@/data/api/api.service'"],
    ['dynamic', "const m = await import('@/domain/services/user.service')"]
  ])('catches a %s import', (_kind, source) => {
    expect(screenViolations(runtimeImports('presentation/view-models/x.view-model.ts', source))).toHaveLength(1)
  })

  it.each([
    ['type import', "import type { UserDto } from '@/data/dtos/user.dto'"],
    ['inline type import', "import { type Language } from '@/domain/services/i18n.service'"],
    ['i18n', "import { useI18n } from '@/domain/services/i18n.service'"],
    ['container', "import { useUserService } from '@/core/di/decorators'"],
    ['comment', "// import { userService } from '@/domain/services/user.service'"]
  ])('allows a %s', (_kind, source) => {
    expect(screenViolations(runtimeImports('presentation/view-models/x.view-model.ts', source))).toEqual([])
  })
})
