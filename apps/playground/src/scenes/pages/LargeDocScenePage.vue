<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { createBlockEditor } from '@block-editor/editor'
import type { BlockEditorInstance } from '@block-editor/editor'
import SceneFrame from '../SceneFrame.vue'
import {
  cmsDocumentCodec,
  createLargeCmsDocument,
  type CmsDocument,
} from '../external-document/cmsCodec'

const route = useRoute()
const host = ref<HTMLElement | null>(null)
const blockCount = ref(0)
const readonly = ref(false)

let editor: BlockEditorInstance<CmsDocument> | null = null

function theme(): 'light' | 'dark' | 'auto' {
  const raw = String(route.query.theme || 'light').toLowerCase()
  return raw === 'dark' || raw === 'auto' ? raw : 'light'
}

function locale(): 'zh-CN' | 'en-US' {
  return String(route.query.lang || 'zh-CN')
    .toLowerCase()
    .startsWith('en')
    ? 'en-US'
    : 'zh-CN'
}

function mount(): void {
  const container = host.value
  if (!container) return
  editor?.destroy()
  const document = createLargeCmsDocument()
  blockCount.value = document.blocks.length
  readonly.value = false
  ;(window as unknown as Record<string, unknown>).__largeDocChangeCount = 0
  editor = createBlockEditor<CmsDocument>({
    container,
    document,
    codec: cmsDocumentCodec,
    blockIds: true,
    i18n: locale(),
    ui: {
      theme: theme(),
      layout: {
        preset: 'default',
        modules: {
          outline: { enabled: false },
          commentPanel: { enabled: false },
        },
      },
    },
    onChange: (event) => {
      const win = window as unknown as Record<string, unknown>
      win.__largeDocChangeCount = Number(win.__largeDocChangeCount || 0) + 1
      if (event.document) blockCount.value = event.document.blocks.length
    },
    onReady: (instance) => {
      const win = window as unknown as Record<string, unknown>
      win.__largeDocEditor = instance
    },
    onError: (error, phase) => console.error(`[large-doc] ${phase}`, error),
  })
}

function toggleReadonly(): void {
  if (!editor) return
  const next = !readonly.value
  editor.setEditable(!next)
  readonly.value = next
}

function reload(): void {
  mount()
}

onMounted(mount)
onBeforeUnmount(() => {
  editor?.destroy()
  editor = null
  delete (window as unknown as Record<string, unknown>).__largeDocEditor
})

watch(
  () => [route.query.theme, route.query.lang],
  () => mount(),
)
</script>

<template>
  <SceneFrame
    title="大数据可用性冒烟"
    description="约 250 个外部块、长表格与长列表，用于复现 handle 漂移、滚动定位和保存往返问题。"
  >
    <div class="large-doc">
      <div class="large-doc__bar">
        <button type="button" class="demo-btn" @click="toggleReadonly">
          {{ readonly ? '切回编辑' : '只读预览' }}
        </button>
        <button type="button" class="demo-btn demo-btn--ghost" @click="reload">重新载入</button>
        <span class="demo-hint"
          >{{ readonly ? '只读' : '编辑中' }} · {{ blockCount }} 个外部块</span
        >
      </div>
      <div ref="host" class="large-doc__host" />
    </div>
  </SceneFrame>
</template>

<style scoped>
.large-doc {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.large-doc__bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  padding: 8px 14px;
  border-bottom: 1px solid var(--pg-border);
  background: var(--pg-surface);
}

.demo-btn {
  padding: 5px 12px;
  border: 1px solid var(--pg-border);
  border-radius: 6px;
  background: var(--pg-surface);
  color: var(--pg-text);
  font-size: 12px;
  cursor: pointer;
}

.demo-btn:hover {
  border-color: #4f7cff;
  color: #4f7cff;
}

.demo-btn--ghost {
  background: transparent;
}

.demo-hint {
  margin-left: auto;
  font-size: 12px;
  color: var(--pg-text-muted);
}

.large-doc__host {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.large-doc__host :deep(.layout) {
  height: 100%;
}

.large-doc__host :deep(.editor-scroll-area) {
  padding: 12px;
}

.large-doc__host :deep(.editor-container) {
  min-height: 100%;
  border-radius: 6px;
}
</style>
