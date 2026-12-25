import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  container, resolve, isBound, rebind, resetContainer, TOKENS,
  useInject, useApiService, useMemoryCache, useLruCache, useIndexedDb, useUserDao, useUserRepository,
  useUserMapper, useErrorHandler, useSanitizationService, useNetworkStatus, useUserValidator,
  createMockInjector, removeMockInjector, type IUserService
} from '@/core/di'
import type { ISyncQueueDrainer } from '@/repository/sync-queue-drainer'
import { apiService } from '@/data/api/api.service'
import { memoryCache } from '@/data/cache/memory-cache.service'
import { lruCache } from '@/data/cache/lru-cache.service'
import { indexedDbService } from '@/data/cache/indexed-db.service'
import { userMapper } from '@/data/mappers/user.mapper'
import { errorHandler } from '@/domain/services/error-handler.service'
import { sanitizationService } from '@/domain/services/sanitization.service'
import { networkStatus } from '@/domain/services/network-status.service'
import { userValidator } from '@/domain/validators/user.validator'
import { UserRepositoryImpl } from '@/repository/impl/user.repository.impl'
import { UserDaoImpl } from '@/dao/impl/user.dao.impl'
import { userService } from '@/domain/services/user.service'

// I18nService has a token but is consumed via the useI18n() composable, not the container.
const BOUND = Object.entries(TOKENS).filter(([k]) => k !== 'I18nService').map(([, v]) => v)

describe('DI container (InversifyJS)', () => {
  afterEach(() => resetContainer())

  it('binds every service token', () => {
    for (const token of BOUND) {
      expect(isBound(token)).toBe(true)
    }
  })

  it('resolves the repository interface to UserRepositoryImpl backed by UserDaoImpl', () => {
    expect(resolve(TOKENS.UserRepository)).toBeInstanceOf(UserRepositoryImpl)
    expect(resolve(TOKENS.UserDao)).toBeInstanceOf(UserDaoImpl)
    expect(resolve(TOKENS.UserService)).toBe(userService)
  })

  it('resetContainer restores all bindings after unbindAll', () => {
    container.unbindAll()
    expect(isBound(TOKENS.UserService)).toBe(false)
    resetContainer()
    for (const token of BOUND) {
      expect(isBound(token)).toBe(true)
    }
  })
})

describe('DI container instances', () => {
  afterEach(() => resetContainer())

  // DAO and repository keep no state; the container may rebuild them on each resolve
  const isStateless = (token: symbol) => /(Dao|Repository)$/.test(token.description ?? '')

  it('hands out one shared instance of every stateful service', () => {
    for (const token of BOUND.filter((t) => !isStateless(t))) {
      expect(resolve(token)).toBe(resolve(token))
    }
  })

  it('resolves to the module singletons, not to second copies', () => {
    expect(useApiService()).toBe(apiService)
    expect(useMemoryCache()).toBe(memoryCache)
    expect(useLruCache()).toBe(lruCache)
    expect(useIndexedDb()).toBe(indexedDbService)
    expect(useUserMapper()).toBe(userMapper)
    expect(useErrorHandler()).toBe(errorHandler)
    expect(useSanitizationService()).toBe(sanitizationService)
    expect(useNetworkStatus()).toBe(networkStatus)
    expect(useUserValidator()).toBe(userValidator)
    expect(useUserDao()).toBeInstanceOf(UserDaoImpl)
  })

  it('stops the old sync drainer when it is unbound, so two never run together', () => {
    const drainer = resolve<ISyncQueueDrainer>(TOKENS.SyncQueueDrainer)
    const stop = vi.spyOn(drainer, 'stop')
    resetContainer()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(resolve(TOKENS.SyncQueueDrainer)).not.toBe(drainer)
  })
})

describe('DI container replacement', () => {
  afterEach(() => resetContainer())

  it('createMockInjector replaces a service and removeMockInjector puts the original back', () => {
    const mock = {}
    createMockInjector(TOKENS.UserService, mock)
    expect(useInject(TOKENS.UserService)).toBe(mock)
    removeMockInjector(TOKENS.UserService)
    expect(useInject(TOKENS.UserService)).toBe(userService)
  })

  it('binds and removes a token the app itself never registered', () => {
    const token = Symbol('test-only')
    createMockInjector(token, 42)
    expect(useInject(token)).toBe(42)
    removeMockInjector(token)
    expect(isBound(token)).toBe(false)
  })

  it('rebind swaps a binding through the inversify API', () => {
    const mock = {}
    rebind(TOKENS.ErrorHandler).toConstantValue(mock)
    expect(useErrorHandler()).toBe(mock)
  })

  it('a rebound API service reaches the repository even after it was already used', async () => {
    memoryCache.users.clear()
    lruCache.users.clear()
    useUserRepository()
    const get = vi.fn().mockResolvedValue({
      data: { id: 77, email: 'a@b.co', first_name: 'New', last_name: 'Api', avatar: '' }
    })
    createMockInjector(TOKENS.ApiService, { get })
    expect((await useUserRepository().getUserById(77)).firstName).toBe('New')
    expect(get).toHaveBeenCalledWith('/users/77')
    // stored in the one shared cache
    expect(useMemoryCache().users.has('users:77')).toBe(true)
    memoryCache.users.clear()
    lruCache.users.clear()
  })

  it('mapper, validator and service use a rebound dependency', () => {
    createMockInjector(TOKENS.SanitizationService, { sanitizeUrl: () => 'safe', containsXss: () => true })
    expect(useUserMapper().toEntity({ id: 1, email: '', first_name: '', last_name: '', avatar: 'x' }).avatar).toBe('safe')
    expect(useUserValidator().validateName('Plain').isValid).toBe(false)

    const verdict = { isValid: false, errors: ['no'], errorKeys: [] }
    createMockInjector(TOKENS.UserValidator, { validateCreateInput: () => verdict })
    expect(resolve<IUserService>(TOKENS.UserService).validateCreateInput({ name: 'Plain', job: 'dev' })).toBe(verdict)
  })
})
