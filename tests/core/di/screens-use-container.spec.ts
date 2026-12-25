import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import type { Component } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createMockInjector, resetContainer, TOKENS } from '@/core/di'
import HomePage from '@/presentation/features/home/HomePage.vue'
import UserListPage from '@/presentation/features/users/UserListPage.vue'
import UserDetailPage from '@/presentation/features/users/UserDetailPage.vue'
import UserFormPage from '@/presentation/features/users/UserFormPage.vue'
import {
  useUserDetailViewModel,
  useUserFormViewModel,
  useUserListViewModel
} from '@/presentation/view-models'

/**
 * Real screens, no module mocks: the only thing replaced is the container binding.
 * If a screen or view-model goes back to importing a service singleton, the replacement
 * is never called and these tests fail.
 */
const user = { id: 7, email: 'rebound@example.com', firstName: 'Rebound', lastName: 'Person', avatar: '' }
const page = { users: [user], page: 1, perPage: 6, total: 12, totalPages: 2 }

const userService = {
  getUsers: vi.fn(),
  getUserById: vi.fn(),
  searchUsers: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  deleteUser: vi.fn()
}

let wrapper: VueWrapper | undefined

async function open(component: Component, path: string): Promise<VueWrapper> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component },
      { path: '/users/:id', component }
    ]
  })
  await router.push(path)
  wrapper = mount(component, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  userService.getUsers.mockResolvedValue(page)
  userService.getUserById.mockResolvedValue(user)
  userService.createUser.mockResolvedValue({ id: '1', name: '', job: '', createdAt: '' })
  createMockInjector(TOKENS.UserService, userService)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  resetContainer()
})

describe('screens use the service bound in the container', () => {
  it('HomePage', async () => {
    const w = await open(HomePage, '/')
    expect(userService.getUsers).toHaveBeenCalledWith(1)
    expect(w.text()).toContain('Rebound Person')
  })

  it('UserListPage', async () => {
    const w = await open(UserListPage, '/')
    expect(userService.getUsers).toHaveBeenCalledWith(1)
    expect(w.text()).toContain('rebound@example.com')
  })

  it('UserDetailPage', async () => {
    const w = await open(UserDetailPage, '/users/7')
    expect(userService.getUserById).toHaveBeenCalledWith(7)
    expect(w.text()).toContain('rebound@example.com')
  })

  it('UserFormPage', async () => {
    const w = await open(UserFormPage, '/users/7')
    expect(userService.getUserById).toHaveBeenCalledWith(7)
    expect((w.find('#firstName').element as HTMLInputElement).value).toBe('Rebound')
  })
})

describe('view-models use the other services bound in the container', () => {
  it('list: repository (prefetch)', async () => {
    const prefetchUsers = vi.fn().mockResolvedValue(undefined)
    createMockInjector(TOKENS.UserRepository, { prefetchUsers })
    const vm = useUserListViewModel()
    await vm.inputs.loadUsers()
    await vm.inputs.prefetchNextPage()
    expect(prefetchUsers).toHaveBeenCalledWith([2])
  })

  it('detail: sanitization', async () => {
    createMockInjector(TOKENS.SanitizationService, { sanitizeInteger: () => 99 })
    await useUserDetailViewModel().inputs.loadUser(1)
    expect(userService.getUserById).toHaveBeenCalledWith(99)
  })

  it('form: sanitization', async () => {
    createMockInjector(TOKENS.SanitizationService, { sanitizeInteger: () => 98, sanitizeText: (v: string) => v, containsXss: () => false })
    await useUserFormViewModel().inputs.initEditMode(1)
    expect(userService.getUserById).toHaveBeenCalledWith(98)
  })

  it('form: validator', () => {
    const reject = () => ({ isValid: false, errorKey: 'rebound.rule' })
    createMockInjector(TOKENS.UserValidator, { validateName: reject, validateEmail: reject, validateJob: reject })
    const vm = useUserFormViewModel()
    vm.models.firstName.value = 'Perfectly Fine'
    expect(vm.inputs.validateField('firstName')).toBe(false)
    expect(vm.outputs.errors.firstName.value).toBe('rebound.rule')
  })
})
