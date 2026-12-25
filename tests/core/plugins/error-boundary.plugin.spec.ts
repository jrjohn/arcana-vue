import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, defineComponent, h, inject } from 'vue'
import { errorBoundaryPlugin, useErrorLog, type ErrorLogAccessor } from '@/core/plugins/error-boundary.plugin'

describe('errorBoundaryPlugin', () => {
  beforeEach(() => {
    for (const method of ['group', 'groupEnd', 'log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation(() => {})
    }
    useErrorLog().clearErrors()
  })
  afterEach(() => vi.restoreAllMocks())

  function mountThrowing(thrown: unknown, name?: string): void {
    const app = createApp(defineComponent({
      name,
      setup() {
        throw thrown
      },
      render: () => h('div')
    }))
    app.use(errorBoundaryPlugin)
    app.mount(document.createElement('div'))
    app.unmount()
  }

  it('logs a component error and announces it as a vue:error event', () => {
    const onError = vi.fn()
    globalThis.addEventListener('vue:error', onError)
    const error = new Error('boom')
    mountThrowing(error, 'BrokenPanel')
    globalThis.removeEventListener('vue:error', onError)

    expect(useErrorLog().getLastError()).toMatchObject({ error, component: 'BrokenPanel' })
    expect(onError).toHaveBeenCalledTimes(1)
    expect((onError.mock.calls[0]![0] as CustomEvent).detail.error).toBe(error)
  })

  it('wraps non-Error values and tolerates unnamed components', () => {
    mountThrowing('just a string')
    expect(useErrorLog().getLastError()).toMatchObject({ error: new Error('just a string'), component: null })
  })

  it('keeps the newest 100 errors', () => {
    for (let i = 0; i < 101; i++) mountThrowing(new Error(`e${i}`))
    const errors = useErrorLog().getErrors()
    expect(errors).toHaveLength(100)
    expect(errors[0]!.error.message).toBe('e100')
  })

  it('provides the same log to components', () => {
    mountThrowing(new Error('seen'))
    let log: ErrorLogAccessor | undefined
    const app = createApp({
      setup() {
        log = inject<ErrorLogAccessor>('errorLog')
        return () => h('div')
      }
    })
    app.use(errorBoundaryPlugin)
    app.mount(document.createElement('div'))
    expect(log!.getLastError()?.error.message).toBe('seen')
    expect(log!.getErrors()).toHaveLength(1)
    log!.clearErrors()
    expect(useErrorLog().getLastError()).toBeNull()
    app.unmount()
  })

  it('reports Vue warnings in development', () => {
    const app = createApp({ render: () => h('div') })
    app.use(errorBoundaryPlugin)
    app.config.warnHandler!('careful', null, 'trace')
    expect(console.warn).toHaveBeenCalledWith('⚠️ Vue Warning:', 'careful')
    expect(console.log).toHaveBeenCalledWith('Trace:', 'trace')
  })
})
