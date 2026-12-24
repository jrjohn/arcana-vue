/**
 * InversifyJS Container
 * Central dependency injection container for the application
 */

import 'reflect-metadata'
import { Container } from 'inversify'
import { TOKENS } from './tokens'

// Service implementations. This file is the only place in the app that hands them out:
// everyone else resolves them with useX() / useInject() (src/core/di/decorators.ts).
import { apiService } from '@/data/api/api.service'
import { memoryCache } from '@/data/cache/memory-cache.service'
import { lruCache } from '@/data/cache/lru-cache.service'
import { indexedDbService } from '@/data/cache/indexed-db.service'
import { userMapper } from '@/data/mappers/user.mapper'
import { userService } from '@/domain/services/user.service'
import { errorHandler } from '@/domain/services/error-handler.service'
import { sanitizationService } from '@/domain/services/sanitization.service'
import { networkStatus } from '@/domain/services/network-status.service'
import { userValidator } from '@/domain/validators/user.validator'

// Import new DAO and Repository layer
import { UserDaoImpl } from '@/dao/impl/user.dao.impl'
import { UserRepositoryImpl } from '@/repository/impl/user.repository.impl'
import { SyncQueueDrainerImpl } from '@/repository/impl/sync-queue-drainer.impl'
import { syncDrainerConfigFromEnv, type ISyncQueueDrainer } from '@/repository/sync-queue-drainer'

// Import interfaces
import type {
  IApiService,
  ICacheManager,
  ILruCacheManager,
  IIndexedDbService,
  IUserService,
  IErrorHandler,
  ISanitizationService,
  INetworkStatus,
  IUserValidator,
  IUserMapper,
  IUserRepository,
  IUserDao
} from './types'
// @new-feature:imports — tools/new-feature.sh inserts feature imports above this line

type Registration = (c: Container) => void

/** How to bind each token; replayed by createContainer(), resetContainer() and restoreService() */
const registrations = new Map<symbol, Registration>()

/**
 * One shared instance for the whole app — required for anything that holds state
 * (caches, IndexedDB, network status, services, the sync drainer).
 * @param dispose - called when the instance is unbound or replaced
 */
function singleton<T>(token: symbol, create: (c: Container) => T, dispose?: (instance: T) => void): void {
  registrations.set(token, (c) => {
    const binding = c.bind<T>(token).toDynamicValue(() => create(c)).inSingletonScope()
    if (dispose) binding.onDeactivation(dispose)
  })
}

/**
 * Built on every resolve — only for classes that hold no state of their own (DAOs,
 * repositories). Their dependencies are looked up each time, so rebinding e.g. the API
 * service or a cache takes effect even after the repository has already been used.
 */
function stateless<T>(token: symbol, create: (c: Container) => T): void {
  registrations.set(token, (c) => {
    c.bind<T>(token).toDynamicValue(() => create(c)).inTransientScope()
  })
}

// The factories run on first resolve, never at module load, so the circular import
// (container -> service -> decorators -> container) is safe whichever module loads first.

// Data Layer - API & Cache
singleton<IApiService>(TOKENS.ApiService, () => apiService)
singleton<ICacheManager>(TOKENS.MemoryCache, () => memoryCache)
singleton<ILruCacheManager>(TOKENS.LruCache, () => lruCache)
singleton<IIndexedDbService>(TOKENS.IndexedDbService, () => indexedDbService)

// Data Layer - DAO, Repository, Mapper
stateless<IUserDao>(TOKENS.UserDao, (c) => new UserDaoImpl(c.get<IApiService>(TOKENS.ApiService)))
stateless<IUserRepository>(TOKENS.UserRepository, (c) => new UserRepositoryImpl(
  c.get<IUserDao>(TOKENS.UserDao),
  c.get<ICacheManager>(TOKENS.MemoryCache),
  c.get<ILruCacheManager>(TOKENS.LruCache),
  c.get<IIndexedDbService>(TOKENS.IndexedDbService),
  c.get<INetworkStatus>(TOKENS.NetworkStatus),
  c.get<IUserMapper>(TOKENS.UserMapper)
))
singleton<IUserMapper>(TOKENS.UserMapper, () => userMapper)

// Offline-first: replays the sync queue through the same DAO; started from main.ts.
// Stopped when unbound, so a replacement never runs next to the old timer.
singleton<ISyncQueueDrainer>(
  TOKENS.SyncQueueDrainer,
  (c) => new SyncQueueDrainerImpl(
    c.get<IUserDao>(TOKENS.UserDao),
    c.get<IIndexedDbService>(TOKENS.IndexedDbService),
    c.get<INetworkStatus>(TOKENS.NetworkStatus),
    syncDrainerConfigFromEnv(import.meta.env)
  ),
  (drainer) => drainer.stop()
)

// Domain Layer - Services
singleton<IUserService>(TOKENS.UserService, () => userService)
singleton<IErrorHandler>(TOKENS.ErrorHandler, () => errorHandler)
singleton<ISanitizationService>(TOKENS.SanitizationService, () => sanitizationService)
singleton<INetworkStatus>(TOKENS.NetworkStatus, () => networkStatus)

// Domain Layer - Validators
singleton<IUserValidator>(TOKENS.UserValidator, () => userValidator)
// @new-feature:bind — tools/new-feature.sh inserts feature bindings above this line

function bindAll(c: Container): void {
  for (const register of registrations.values()) register(c)
}

/**
 * Create and configure the DI container
 */
function createContainer(): Container {
  const c = new Container({
    defaultScope: 'Singleton'
  })
  bindAll(c)
  return c
}

/**
 * Application DI container instance
 */
export const container = createContainer()

/**
 * Resolve a service from the container
 * @param token - The service identifier symbol
 * @returns The resolved service instance
 */
export function resolve<T>(token: symbol): T {
  return container.get<T>(token)
}

/**
 * Check if a service is registered
 * @param token - The service identifier symbol
 */
export function isBound(token: symbol): boolean {
  return container.isBound(token)
}

/**
 * Rebind a service (useful for testing)
 * @param token - The service identifier symbol
 */
export function rebind<T>(token: symbol) {
  return container.rebind<T>(token)
}

/**
 * Replace one service with a fixed value; screens mounted afterwards use it
 * @param token - The service identifier symbol
 * @param value - The replacement
 */
export function overrideService<T>(token: symbol, value: T): void {
  if (container.isBound(token)) container.unbind(token)
  container.bind<T>(token).toConstantValue(value)
}

/**
 * Put back the app's own binding for one token (undoes overrideService)
 * @param token - The service identifier symbol
 */
export function restoreService(token: symbol): void {
  if (container.isBound(token)) container.unbind(token)
  registrations.get(token)?.(container)
}

/**
 * Reset the container to initial state
 * Useful for testing cleanup
 */
export function resetContainer(): void {
  container.unbindAll()
  bindAll(container)
}
