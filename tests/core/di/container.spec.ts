import { describe, it, expect, afterEach } from 'vitest'
import { container, resolve, isBound, resetContainer } from '@/core/di/container'
import { TOKENS } from '@/core/di/tokens'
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
