<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { createBlockEditor } from '@block-editor/editor'
import type { BlockEditorInstance } from '@block-editor/editor'
import SceneFrame from '../SceneFrame.vue'
import {
  cmsDocumentCodec,
  createSampleCmsDocument,
  type CmsDocument,
} from '../external-document/cmsCodec'

const route = useRoute()
const editorContainer = ref<HTMLElement | null>(null)
const documentJson = ref('')
const blockCount = ref(0)
const readonly = ref(false)

let editor: BlockEditorInstance<CmsDocument> | null = null

const demoAssets: Record<string, string> = {
  file_demo_cover:
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="200">' +
        '<rect width="640" height="200" rx="12" fill="#4f7cff"/>' +
        '<text x="320" y="112" font-size="30" fill="#ffffff" text-anchor="middle" font-family="sans-serif">' +
        'file_demo_cover</text></svg>',
    ),
}

const locale = computed<'zh-CN' | 'en-US'>(() =>
  String(route.query.lang || 'zh-CN')
    .toLowerCase()
    .startsWith('en')
    ? 'en-US'
    : 'zh-CN',
)

const theme = computed<'light' | 'dark' | 'auto'>(() => {
  const raw = String(route.query.theme || 'light').toLowerCase()
  return raw === 'dark' || raw === 'auto' ? raw : 'light'
})

function syncDocumentPreview(document: CmsDocument): void {
  documentJson.value = JSON.stringify(document, null, 2)
  blockCount.value = document.blocks.length
}

function destroyEditor(): void {
  editor?.destroy()
  editor = null
}

function mountEditor(): void {
  destroyEditor()
  const container = editorContainer.value
  if (!container) return

  readonly.value = false
  const sample = createSampleCmsDocument()
  syncDocumentPreview(sample)

  editor = createBlockEditor<CmsDocument>({
    container,
    document: sample,
    codec: cmsDocumentCodec,
    blockIds: true,
    resolveImageSrc: (src) => demoAssets[src] || src,
    i18n: locale.value,
    ui: {
      theme: theme.value,
      layout: {
        preset: 'default',
        modules: {
          outline: { enabled: false },
          commentPanel: { enabled: false },
        },
      },
    },
    onReady: (instance) => {
      const win = window as unknown as Record<string, unknown>
      win.__externalDocEditor = instance
      win.__externalDocAssets = demoAssets
    },
    onChange: (event) => {
      if (event.document) syncDocumentPreview(event.document)
    },
    onError: (error, phase) => {
      console.error(`[external-document] ${phase} failed`, error)
    },
  })
}

function toggleReadonly(): void {
  if (!editor) return
  const nextReadonly = !readonly.value
  editor.setEditable(!nextReadonly)
  readonly.value = nextReadonly
}

function reloadSample(): void {
  if (!editor) return
  const sample = createSampleCmsDocument()
  editor.setDocument(sample)
  syncDocumentPreview(sample)
  readonly.value = !editor.editable
}

onMounted(mountEditor)
onBeforeUnmount(destroyEditor)

watch(
  () => [route.query.theme, route.query.lang],
  () => {
    mountEditor()
  },
)
</script>

<template>
  <SceneFrame
    title="外部块文档接入（CMS 示例）"
    description="用 createBlockEditor + DocumentCodec 把扁平块模型接入编辑器；编辑器内核不包含任何业务字段。"
  >
    <div class="external-doc">
      <section class="external-doc__main">
        <div class="external-doc__actions">
          <button type="button" class="demo-btn" @click="toggleReadonly">
            {{ readonly ? '切回编辑' : '只读预览' }}
          </button>
          <button type="button" class="demo-btn demo-btn--ghost" @click="reloadSample">
            重新载入示例
          </button>
          <span class="demo-hint"
            >{{ readonly ? '只读' : '编辑中' }} · {{ blockCount }} 个外部块</span
          >
        </div>
        <div ref="editorContainer" class="external-doc__canvas" />
      </section>

      <aside class="external-doc__aside">
        <header>外部文档 JSON（实时）</header>
        <pre>{{ documentJson }}</pre>
      </aside>
    </div>
  </SceneFrame>
</template>

<style scoped>
.external-doc {
  display: flex;
  height: 100%;
  min-height: 0;
}

.external-doc__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.external-doc__actions {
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

.external-doc__canvas {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.external-doc__canvas :deep(.layout) {
  height: 100%;
}

.external-doc__canvas :deep(.editor-scroll-area) {
  padding: 12px;
}

.external-doc__canvas :deep(.editor-container) {
  min-height: 100%;
  border-radius: 6px;
}

.external-doc__aside {
  display: flex;
  flex-direction: column;
  width: 360px;
  min-width: 300px;
  border-left: 1px solid var(--pg-border);
  background: #0b1220;
  color: #cbd5e1;
}

.external-doc__aside header {
  flex-shrink: 0;
  padding: 10px 14px;
  border-bottom: 1px solid #1e293b;
  font-size: 12px;
  color: #93c5fd;
}

.external-doc__aside pre {
  flex: 1;
  margin: 0;
  padding: 12px 14px;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
