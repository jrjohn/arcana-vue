/**
 * Vue Integration Decorators and Composables
 * Helpers for using DI container with Vue components and composables
 */

import { container, overrideService, restoreService } from './container'
import { TOKENS } from './tokens'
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

/**
 * Inject a service from the DI container
 * Use this in Vue composables and setup functions
 *
 * @param token - The service identifier symbol
 * @returns The resolved service instance
 *
 * @example
 * ```typescript
 * // In a composable or component setup
 * const userService = useInject<IUserService>(TOKENS.UserService)
 * ```
 */
export function useInject<T>(token: symbol): T {
  return container.get<T>(token)
}

/**
 * Type-safe service injection composables
 * These provide better developer experience with auto-complete
 */

export function useApiService(): IApiService {
  return useInject<IApiService>(TOKENS.ApiService)
}

export function useMemoryCache(): ICacheManager {
  return useInject<ICacheManager>(TOKENS.MemoryCache)
}

export function useLruCache(): ILruCacheManager {
  return useInject<ILruCacheManager>(TOKENS.LruCache)
}

export function useIndexedDb(): IIndexedDbService {
  return useInject<IIndexedDbService>(TOKENS.IndexedDbService)
}

export function useUserDao(): IUserDao {
  return useInject<IUserDao>(TOKENS.UserDao)
}

export function useUserRepository(): IUserRepository {
  return useInject<IUserRepository>(TOKENS.UserRepository)
}

export function useUserMapper(): IUserMapper {
  return useInject<IUserMapper>(TOKENS.UserMapper)
}

export function useUserService(): IUserService {
  return useInject<IUserService>(TOKENS.UserService)
}

export function useErrorHandler(): IErrorHandler {
  return useInject<IErrorHandler>(TOKENS.ErrorHandler)
}

export function useSanitizationService(): ISanitizationService {
  return useInject<ISanitizationService>(TOKENS.SanitizationService)
}

export function useNetworkStatus(): INetworkStatus {
  return useInject<INetworkStatus>(TOKENS.NetworkStatus)
}

export function useUserValidator(): IUserValidator {
  return useInject<IUserValidator>(TOKENS.UserValidator)
}

// @new-feature:composables — tools/new-feature.sh inserts use<Name>Dao/Repository/Service above this line

/**
 * Replace a service, e.g. with a mock in a test
 * Do this before mounting the screen: view-models resolve their services when created.
 *
 * @example
 * ```typescript
 * const mockUserService = { getUsers: vi.fn() }
 * createMockInjector(TOKENS.UserService, mockUserService)
 * ```
 */
export function createMockInjector<T>(token: symbol, mock: T): void {
  overrideService(token, mock)
}

/**
 * Remove a mock and restore the original binding
 * Call this in test cleanup
 */
export function removeMockInjector(token: symbol): void {
  restoreService(token)
}
