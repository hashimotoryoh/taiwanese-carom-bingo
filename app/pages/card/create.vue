<script setup lang="ts">
import type { FetchError } from 'ofetch'
import type { BingoCardSummary } from '#shared/types/bingo'

useHead({ title: 'ビンゴカード作成 | カイルンBINGO' })
useBreadcrumbs(() => [{ label: 'ビンゴカード作成' }])

const { data: summaries } = useFetch<BingoCardSummary[]>('/api/cards')
const api = useBingoApi()

const archivedNames = computed(() => [
  ...new Set((summaries.value ?? []).filter((c) => c.archived).map((c) => c.name)),
])

const name = ref('')
const creating = ref(false)
const errors = ref<string[]>([])

async function create() {
  if (creating.value) return
  creating.value = true
  errors.value = []
  try {
    const card = await api.createCard(name.value)
    await navigateTo(`/card/${card.id}`)
  } catch (e) {
    const data = (e as FetchError).data as { data?: { errors?: string[] } } | undefined
    errors.value = data?.data?.errors ?? [
      'ビンゴカードの作成に失敗しました。もう一度お試しください。',
    ]
    creating.value = false
  }
}
</script>

<template>
  <div>
    <h2 class="page-title">ビンゴカード作成</h2>
    <p class="page-sub">
      あなたのお名前を入力して作成してください。カードの番号はランダムに決まります
    </p>
    <div v-if="errors.length > 0" class="errors">
      <strong>作成できませんでした</strong>
      <ul>
        <li v-for="e in errors" :key="e">{{ e }}</li>
      </ul>
    </div>

    <form @submit.prevent="create">
      <div class="name-field">
        <label for="card-name-input">
          あなたのお名前{{
            archivedNames.length > 0 ? '（アーカイブ済みの名前からも選べます）' : ''
          }}
        </label>
        <input
          id="card-name-input"
          v-model="name"
          type="text"
          list="archived-names"
          placeholder="あなたのお名前"
        />
        <datalist id="archived-names">
          <option v-for="n in archivedNames" :key="n" :value="n" />
        </datalist>
      </div>

      <div class="row" style="margin-top: 22px; justify-content: flex-end">
        <button type="submit" class="btn btn-primary" :disabled="creating">
          {{ creating ? '作成中...' : '作成する' }}
        </button>
      </div>
    </form>
  </div>
</template>
