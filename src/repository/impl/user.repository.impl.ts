import type {
  User,
  UserListResult,
  CreateUserInput,
  UpdateUserInput,
  CreatedUser,
  UpdatedUser
} from '@/domain/entities/user.entity'
import type { IUserRepository } from '@/data/repositories/user.repository'
import type { IUserDao } from '@/dao/user.dao'
import type {
  ICacheManager,
  ILruCacheManager,
  IIndexedDbService,
  INetworkStatus,
  IUserMapper
} from '@/core/di/types'

/**
 * Cache key helpers — kept identical to the legacy repository so that the
 * same in-memory entries can be shared if both implementations coexist.
 */
const CACHE_KEYS = {
  userList: (page: number) => `users:list:${page}`,
  user: (id: number) => `users:${id}`
}

/**
 * UserRepositoryImpl — 4-layer caching repository.
 *
 * Layer 1: Memory Cache  (<1 ms)   — Hot data, 50 items
 * Layer 2: LRU Cache     (2–5 ms)  — Recent data, 100 items, 5 min TTL
 * Layer 3: IndexedDB     (10–50 ms) — Offline persistence
 * Layer 4: DAO / API     (100 ms+) — Source of truth
 *
 * This class formally `implements IUserRepository` and receives the DAO, the
 * caches, the network status and the mapper as interfaces. It keeps no state of
 * its own — the state lives in the injected caches — so the container may build
 * it on every resolve.
 */
export class UserRepositoryImpl implements IUserRepository {
  constructor(
    private readonly dao: IUserDao,
    private readonly memoryCache: ICacheManager,
    private readonly lruCache: ILruCacheManager,
    private readonly indexedDb: IIndexedDbService,
    private readonly networkStatus: INetworkStatus,
    private readonly mapper: IUserMapper
  ) {}

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  async getUsers(page: number = 1): Promise<UserListResult> {
    const cacheKey = CACHE_KEYS.userList(page)

    // Layer 1
    const memHit = this.memoryCache.users.get(cacheKey) as UserListResult | undefined
    if (memHit) return memHit

    // Layer 2
    const lruHit = this.lruCache.users.get(cacheKey) as UserListResult | undefined
    if (lruHit) {
      this.memoryCache.users.set(cacheKey, lruHit)
      return lruHit
    }

    // Layer 3 — offline fallback
    if (!this.networkStatus.isOnline.value) {
      const cached = await this.indexedDb.getUsers()
      if (cached.length > 0) {
        return {
          users: cached,
          page: 1,
          perPage: cached.length,
          total: cached.length,
          totalPages: 1
        }
      }
    }

    // Layer 4 — fetch via DAO
    const dto = await this.dao.fetchUsers(page)
    const result = this.mapper.toListResult(dto)

    this.memoryCache.users.set(cacheKey, result)
    this.lruCache.users.set(cacheKey, result)
    await this.indexedDb.saveUsers(result.users)

    return result
  }

  async getUserById(id: number): Promise<User> {
    const cacheKey = CACHE_KEYS.user(id)

    // Layer 1
    const memHit = this.memoryCache.users.get(cacheKey) as User | undefined
    if (memHit) return memHit

    // Layer 2
    const lruHit = this.lruCache.users.get(cacheKey) as User | undefined
    if (lruHit) {
      this.memoryCache.users.set(cacheKey, lruHit)
      return lruHit
    }

    // Layer 3 — offline fallback
    if (!this.networkStatus.isOnline.value) {
      const cached = await this.indexedDb.getUserById(id)
      if (cached) return cached
    }

    // Layer 4 — fetch via DAO
    const dto = await this.dao.fetchUserById(id)
    const user = this.mapper.toEntity(dto.data)

    this.memoryCache.users.set(cacheKey, user)
    this.lruCache.users.set(cacheKey, user)
    await this.indexedDb.saveUser(user)

    return user
  }

  // ---------------------------------------------------------------------------
  // Write
  // ---------------------------------------------------------------------------

  async createUser(input: CreateUserInput): Promise<CreatedUser> {
    const requestDto = this.mapper.toCreateRequest(input)

    if (!this.networkStatus.isOnline.value) {
      await this.indexedDb.addToSyncQueue({
        type: 'create',
        entityType: 'user',
        entityId: `temp_${Date.now()}`,
        payload: requestDto,
        createdAt: Date.now(),
        retryCount: 0
      })
      return {
        id: `temp_${Date.now()}`,
        name: input.name,
        job: input.job,
        createdAt: new Date().toISOString()
      }
    }

    const responseDto = await this.dao.createUser(requestDto)
    const created = this.mapper.toCreatedUser(responseDto)
    this.invalidateListCache()
    return created
  }

  async updateUser(id: number, input: UpdateUserInput): Promise<UpdatedUser> {
    const requestDto = this.mapper.toUpdateRequest(input)

    if (!this.networkStatus.isOnline.value) {
      await this.indexedDb.addToSyncQueue({
        type: 'update',
        entityType: 'user',
        entityId: id,
        payload: requestDto,
        createdAt: Date.now(),
        retryCount: 0
      })
      return {
        name: input.name,
        job: input.job,
        updatedAt: new Date().toISOString()
      }
    }

    const responseDto = await this.dao.updateUser(id, requestDto)
    const updated = this.mapper.toUpdatedUser(responseDto)

    const cacheKey = CACHE_KEYS.user(id)
    this.memoryCache.users.delete(cacheKey)
    this.lruCache.users.delete(cacheKey)
    this.invalidateListCache()

    return updated
  }

  async deleteUser(id: number): Promise<void> {
    if (!this.networkStatus.isOnline.value) {
      await this.indexedDb.addToSyncQueue({
        type: 'delete',
        entityType: 'user',
        entityId: id,
        payload: null,
        createdAt: Date.now(),
        retryCount: 0
      })
      await this.indexedDb.deleteUser(id)
      return
    }

    await this.dao.deleteUser(id)

    const cacheKey = CACHE_KEYS.user(id)
    this.memoryCache.users.delete(cacheKey)
    this.lruCache.users.delete(cacheKey)
    await this.indexedDb.deleteUser(id)
    this.invalidateListCache()
  }

  // ---------------------------------------------------------------------------
  // Cache helpers
  // ---------------------------------------------------------------------------

  invalidateListCache(): void {
    for (const key of this.memoryCache.users.keys()) {
      if (key.startsWith('users:list:')) this.memoryCache.users.delete(key)
    }
    this.lruCache.users.deletePattern(/^users:list:/)
  }

  async clearAllCaches(): Promise<void> {
    this.memoryCache.users.clear()
    this.lruCache.users.clear()
    await this.indexedDb.clearUsers()
  }

  async prefetchUsers(pages: number[]): Promise<void> {
    await Promise.all(pages.map(p => this.getUsers(p)))
  }
}
