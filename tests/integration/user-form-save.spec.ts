import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import UserFormPage from '@/presentation/features/users/UserFormPage.vue'
import { useUserRepository } from '@/core/di'
import { indexedDbService } from '@/data/cache/indexed-db.service'
import { apiService } from '@/data/api/api.service'

/**
 * From the typed form to the HTTP request: only the HTTP client and the router are replaced,
 * so validator, view model, service, repository, mapper and DAO are the real ones.
 */
vi.mock('@/data/api/api.service', () => ({
  apiService: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }
}))

const route = vi.hoisted(() => ({ params: {} as { id?: string } }))
vi.mock('vue-router', () => ({ useRoute: () => route }))
vi.mock('@/router', () => ({ navGraph: { users: { toList: vi.fn(), toDetail: vi.fn() } } }))

describe('user form: what is typed is what is sent', () => {
  let wrapper: VueWrapper

  async function open(id?: string): Promise<void> {
    route.params = id ? { id } : {}
    wrapper = mount(UserFormPage)
    // An edit form is shown again once the user has been read
    const loaded = id ? 'old@example.com' : ''
    await vi.waitFor(() => expect((wrapper.find('#email').element as HTMLInputElement).value).toBe(loaded))
  }

  async function fill(fields: Record<string, string>): Promise<void> {
    for (const [id, value] of Object.entries(fields)) await wrapper.find(`#${id}`).setValue(value)
  }

  const saveButton = () => wrapper.find('button[type="submit"]').element as HTMLButtonElement

  async function save(): Promise<void> {
    expect(saveButton().disabled).toBe(false)
    await wrapper.find('form').trigger('submit')
    await flushPromises()
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    await useUserRepository().clearAllCaches()
    await indexedDbService.clearAll()
    vi.mocked(apiService.get).mockResolvedValue({
      data: { id: 7, email: 'old@example.com', first_name: 'Ann', last_name: 'Lee', avatar: '' },
      support: { url: '', text: '' }
    })
    vi.mocked(apiService.post).mockResolvedValue({ id: '9', name: '', job: '', createdAt: '' })
    vi.mocked(apiService.put).mockResolvedValue({ name: '', job: '', updatedAt: '' })
  })

  afterEach(() => wrapper.unmount())

  it('creates a user with one-character names and the email', async () => {
    await open()
    await fill({ firstName: '明', lastName: '王', email: 'ming@example.com', job: '工程師' })
    await save()

    expect(apiService.post).toHaveBeenCalledWith('/users', {
      name: '明 王',
      email: 'ming@example.com',
      job: '工程師'
    })
  })

  it('sends a changed email when a user is edited', async () => {
    await open('7')
    await fill({ email: 'new@example.com', job: 'Designer' })
    await save()

    expect(apiService.put).toHaveBeenCalledWith('/users/7', {
      name: 'Ann Lee',
      email: 'new@example.com',
      job: 'Designer'
    })
  })

  it('still refuses a single Latin letter and says why', async () => {
    await open()
    await fill({ firstName: 'A', lastName: 'Lee', email: 'a@example.com', job: 'Designer' })

    expect(saveButton().disabled).toBe(true)
    expect(wrapper.find('#firstName-error').text()).toContain('at least 2 characters')
  })
})
