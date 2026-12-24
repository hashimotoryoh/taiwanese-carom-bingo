import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import CreatePage from '../../app/pages/card/create.vue'
import { navigateTo, useFetch } from '../setup/nuxtStubs'
import { useBingoApi } from '../../app/composables/useBingoApi'
import { resetTestState } from '../setup/nitroGlobals'
import { useBreadcrumbsState } from '../../app/composables/useBreadcrumbs'
import { makeCard, makeSummary } from '../setup/fixtures'

vi.mock('../../app/composables/useBingoApi', () => ({ useBingoApi: vi.fn() }))

const createCard = vi.fn()

/** 名前を入力して「作成する」を押す */
async function submit(name: string) {
  const wrapper = mount(CreatePage)
  await wrapper.find('#card-name-input').setValue(name)
  await wrapper.find('form').trigger('submit')
  return wrapper
}

beforeEach(() => {
  resetTestState()
  createCard.mockReset()
  vi.mocked(useBingoApi).mockReturnValue({ createCard } as unknown as ReturnType<
    typeof useBingoApi
  >)
  vi.mocked(useFetch).mockReturnValue({ data: ref([]), status: ref('success') })
})

describe('card/create.vue', () => {
  it('入力欄は名前だけで、番号の入力欄はない', () => {
    const wrapper = mount(CreatePage)
    expect(wrapper.findAll('input').map((i) => i.attributes('id'))).toEqual(['card-name-input'])
  })

  it('名前を送って作成し、作成されたカードの詳細ページへ遷移する', async () => {
    createCard.mockResolvedValue(makeCard({ id: 'new-card' }))
    await submit('太郎')
    await vi.waitFor(() => expect(navigateTo).toHaveBeenCalledWith('/card/new-card'))
    expect(createCard).toHaveBeenCalledWith('太郎')
  })

  it('作成中はボタンを無効にし、二重に作成しない', async () => {
    createCard.mockReturnValue(new Promise(() => {}))
    const wrapper = await submit('太郎')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('.btn-primary').attributes('disabled')).toBeDefined()
    expect(createCard).toHaveBeenCalledTimes(1)
  })

  it('作成が失敗すればサーバーのエラーメッセージを表示し、再度作成できる', async () => {
    createCard.mockRejectedValue({ data: { data: { errors: ['名前が重複しています。'] } } })
    const wrapper = await submit('太郎')
    await vi.waitFor(() => expect(wrapper.find('.errors').exists()).toBe(true))
    expect(wrapper.text()).toContain('名前が重複しています。')
    expect(wrapper.find('.btn-primary').attributes('disabled')).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('作成が失敗しエラー詳細が無ければ汎用メッセージを表示する', async () => {
    createCard.mockRejectedValue(new Error('network error'))
    const wrapper = await submit('太郎')
    await vi.waitFor(() =>
      expect(wrapper.text()).toContain(
        'ビンゴカードの作成に失敗しました。もう一度お試しください。',
      ),
    )
  })

  it('アーカイブ済みの名前を候補として表示する', () => {
    vi.mocked(useFetch).mockReturnValue({
      data: ref([makeSummary({ name: '花子', archived: true })]),
      status: ref('success'),
    })
    const wrapper = mount(CreatePage)
    expect(wrapper.text()).toContain('アーカイブ済みの名前からも選べます')
    expect(wrapper.find('#archived-names option').attributes('value')).toBe('花子')
  })

  it('パンくずリストにビンゴカード作成を登録する', () => {
    mount(CreatePage)
    expect(useBreadcrumbsState().value).toEqual([
      { label: 'ビンゴカード一覧', to: '/' },
      { label: 'ビンゴカード作成' },
    ])
  })
})
