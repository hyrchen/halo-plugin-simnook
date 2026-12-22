<script setup lang="ts">
import { computed, ref } from 'vue'
import { axiosInstance, PluginV1alpha1ConsoleApi } from '@halo-dev/api-client'
import { readBackup, settingsBundle, type ImportPlan, type PluginSettings, type SettingsScope } from '../utils/settingsBackup'
import { Dialog, Toast, VAlert, VButton, VDescription, VDescriptionItem, VEntity, VEntityContainer, VEntityField, VLoading, VModal, VSpace } from '@halo-dev/components'
import { SimnookManagementV1alpha1Api, type BackupPreview, type BackupPreviewItem, type BackupRestoreDecision, type BackupRestoreResult } from '../api/generated'
import { useSimnookI18n } from '../locales'

const { t } = useSimnookI18n()
const api = new SimnookManagementV1alpha1Api(undefined, '', axiosInstance)
// Halo 原生 GET / PUT /apis/api.console.halo.run/v1alpha1/plugins/simnook/json-config。
const plugins = new PluginV1alpha1ConsoleApi(undefined, '', axiosInstance)
const plugin = { name: 'simnook' }
const plan = ref<ImportPlan>()
const settingsStatus = ref<'success' | 'failed' | 'pending'>()
const settingLabels = computed<Record<string, string>>(() => ({ general: t('展示'), announcement: t('公告'), background: t('背景') }))
const settingsTitle = (scope: SettingsScope) => scope === 'full' ? t('完整设置备份') : t('主题设置备份')
const hasSettings = computed(() => plan.value && plan.value.scope !== 'cards')
const content = ref('')
const preview = ref<BackupPreview>(), result = ref<BackupRestoreResult>()
const differences = ref<BackupPreviewItem>()
const choices = ref<Record<string, string>>({})
const busy = ref(false), exporting = ref(''), error = ref(''), fileName = ref('')
const fileInput = ref<HTMLInputElement>()
const locked = computed(() => busy.value || Boolean(exporting.value))
const exports = computed(() => [
 { format: 'full', title: t('完整设置备份'), description: t('完整设置说明') },
 { format: 'theme', title: t('主题设置备份'), description: t('主题设置说明') },
 { format: 'json', title: t('号卡 JSON 备份'), description: t('JSON 备份说明') },
 { format: 'cards', title: t('号卡清单 CSV'), description: t('CSV 备份说明') },
 { format: 'records', title: t('消费记录 CSV'), description: t('CSV 备份说明') },
])
let generation = 0
const key = (item: BackupPreviewItem) => `${item.kind}/${item.name}`
const actionLabel = (action: string) => t(({ create: '新增', skip: '跳过', overwrite: '覆盖', append: '仅追加消费记录' } as Record<string, string>)[action] || action)
const statusLabel = (status: string) => t(({ success: '成功', skipped: '已跳过', failed: '失败', pending: '未处理' } as Record<string, string>)[status] || status)
const selectedCount = computed(() => Object.values(choices.value).filter(value => value !== 'skip').length)
function message(cause: unknown): string {
 const response = (cause as { response?: { data?: { detail?: string; message?: string } } }).response?.data
 return response?.detail || response?.message || t('备份操作失败')
}

async function fetchSettings(): Promise<PluginSettings> {
 const { data } = await plugins.fetchPluginJsonConfig(plugin)
 if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Invalid plugin settings')
 return { ...data }
}

function saveFile(data: Blob, name: string) {
 const url = URL.createObjectURL(data)
 const anchor = document.createElement('a'); anchor.href = url; anchor.download = name
 anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function exportBusiness(format: string) {
 const { data, headers } = await api.exportBackup({ format }, { responseType: 'blob' })
 if (!(data instanceof Blob) || !data.size) throw new TypeError('Invalid backup response')
 return { data, headers }
}

async function download(format: string) {
 if (locked.value) return
 exporting.value = format
 try {
  if (format === 'full' || format === 'theme') {
   const settings = await fetchSettings()
   const business = format === 'full' ? await (await exportBusiness('json')).data.text() : undefined
   const bundle = settingsBundle(settings, business)
   const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' })
   if (blob.size > 32 * 1024 * 1024) { Toast.error(t('备份文件不能超过 32 MiB')); return }
   saveFile(blob, `simnook-${format}-${bundle.exportedAt.replace(/[:.]/g, '-')}.json`)
   return
  }
  const { data, headers } = await exportBusiness(format)
  const name = /filename="([^"]+)"/.exec(String(headers['content-disposition'] ?? ''))?.[1]
  saveFile(data, name ?? (format === 'json' ? 'simnook-backup.json' : `simnook-${format}.csv`))
 } catch (cause) { Toast.error(message(cause)) }
 finally { exporting.value = '' }
}

async function selectFile(event: Event) {
 const input = event.target as HTMLInputElement
 const file = input.files?.[0]
 // 清空后可以再次选择同一个文件重新预览。
 input.value = ''
 const current = ++generation
 plan.value = undefined; settingsStatus.value = undefined
 preview.value = undefined; result.value = undefined; differences.value = undefined; error.value = ''; content.value = ''; fileName.value = file?.name ?? ''
 if (!file) return
 if (file.size > 32 * 1024 * 1024) { error.value = t('备份文件不能超过 32 MiB'); return }
 try { const text = await file.text(); if (current === generation) { content.value = text; await inspect() } }
 catch (cause) { if (current === generation) error.value = message(cause) }
}

async function inspect() {
 if (!content.value || busy.value) return
 const current = generation
 busy.value = true; error.value = ''; result.value = undefined; preview.value = undefined
 plan.value = undefined; settingsStatus.value = undefined; choices.value = {}
 try {
  const parsed = readBackup(content.value)
  if (parsed.scope !== 'theme') {
   const { data } = await api.previewBackup({ backupPreviewRequest: { content: parsed.content } })
   if (current !== generation) return
   if (!data.fileHash || !Array.isArray(data.items)) throw new TypeError('Invalid preview')
   preview.value = data
   choices.value = Object.fromEntries(data.items.map(item => [key(item), item.actions?.[0] || 'skip']))
  }
  plan.value = parsed
 } catch (cause) {
  if (current === generation) error.value = cause instanceof SyntaxError || cause instanceof TypeError ? t('不支持的备份格式或版本') : message(cause)
 }
 finally { busy.value = false }
}

function restore() {
 const target = plan.value
 if (!target || busy.value || result.value || (!hasSettings.value && !selectedCount.value)) return
 const description = target.scope === 'theme' ? t('主题恢复确认')
  : t(target.scope === 'full' ? '完整恢复确认' : '恢复确认说明', { count: selectedCount.value })
 Dialog.warning({ title: t('确认恢复数据'), description, confirmText: t('按预览恢复'), showCancel: true,
  onConfirm: async () => {
   if (target !== plan.value || busy.value || result.value) return
   busy.value = true; error.value = ''
   try {
    if (target.scope !== 'theme') {
     const snapshot = preview.value
     if (!snapshot?.fileHash || !snapshot.items) throw new Error('Missing preview')
     const decisions: BackupRestoreDecision[] = snapshot.items.map(item => ({ kind: item.kind, name: item.name, action: choices.value[key(item)], expectedVersion: item.expectedVersion }))
     const { data } = await api.restoreBackup({ backupRestoreRequest: { content: target.content, fileHash: snapshot.fileHash, decisions } })
     if (!Array.isArray(data.items) || data.items.length !== decisions.length) throw new Error('Incomplete restore response')
     result.value = data
     // 业务接口可能以 HTTP 200 返回部分失败，不能接着覆盖插件设置。
     if (data.items.some(item => item.status !== 'success' && item.status !== 'skipped')) {
      if (target.scope === 'full') settingsStatus.value = 'pending'
      return
     }
    }
    if (target.scope === 'cards') return
    const body = target.scope === 'theme' ? { ...await fetchSettings(), ...target.settings } : target.settings
    await plugins.updatePluginJsonConfig({ ...plugin, body })
    settingsStatus.value = 'success'
    result.value ??= { items: [] }
   } catch (cause) {
    if (target.scope === 'theme' || (result.value && target.scope === 'full')) {
     settingsStatus.value = 'failed'
     result.value ??= { items: [] }
     error.value = target.scope === 'theme' ? message(cause) : `${t('设置恢复失败说明')} ${message(cause)}`
    } else error.value = message(cause)
   } finally { busy.value = false }
  },
 })
}
</script>

<template>
 <VSpace direction="column" align="stretch" spacing="lg" class="w-full p-4">
  <section>
   <h2 class="mb-2 text-sm font-medium text-foreground">{{ t('导出备份') }}</h2>
   <VEntityContainer class="overflow-hidden rounded-base border">
    <VEntity v-for="item in exports" :key="item.format">
     <template #start><VEntityField class="simnook-text" max-width="100%" :title="item.title" :description="item.description" /></template>
     <template #end><VButton size="sm" :loading="exporting === item.format" :disabled="locked" @click="download(item.format)">{{ t('导出') }}</VButton></template>
    </VEntity>
   </VEntityContainer>
  </section>
  <section>
   <h2 class="mb-2 text-sm font-medium text-foreground">{{ t('恢复备份') }}</h2>
   <VEntityContainer class="overflow-hidden rounded-base border">
    <VEntity>
     <template #start><VEntityField class="simnook-text" max-width="100%" :title="fileName || t('选择 JSON 备份')" :description="t('恢复范围说明')" /></template>
     <template #end>
      <input ref="fileInput" type="file" class="hidden" accept=".json,application/json" :disabled="locked" @change="selectFile">
      <div class="simnook-file-actions">
       <VButton size="sm" :disabled="locked" @click="fileInput?.click()">{{ t('选择文件') }}</VButton>
       <VButton v-if="content && !locked" size="sm" @click="inspect">{{ t('重新预览') }}</VButton>
      </div>
     </template>
    </VEntity>
   </VEntityContainer>
  </section>
  <VLoading v-if="busy" />
  <VAlert v-if="error" color="danger" :description="error" :closable="false" />
  <template v-if="plan && !result">
   <section v-if="plan.scope !== 'cards'">
    <h2 class="mb-2 text-sm font-medium text-foreground">{{ settingsTitle(plan.scope) }} · {{ t('设置预览') }}</h2>
    <VDescription>
     <VDescriptionItem v-for="(value, group) in plan.settings" :key="group" :label="settingLabels[group] ?? group">
      <pre class="max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">{{ JSON.stringify(value, null, 2) }}</pre>
     </VDescriptionItem>
    </VDescription>
    <VAlert v-if="!Object.keys(plan.settings).length" color="warning" :description="t('空设置说明')" :closable="false" />
   </section>
   <VEntityContainer v-if="preview?.items?.length" class="overflow-hidden rounded-base border">
    <VEntity v-for="item in preview.items" :key="key(item)">
     <template #start><VEntityField class="simnook-text" max-width="100%" :title="item.title" :description="`${t('号卡')} · ${item.name}`" /></template>
     <template #end><VButton v-if="item.differences?.length" size="sm" @click="differences = item">{{ t('查看字段差异') }}</VButton></template>
     <template #footer>
      <VSpace direction="column" align="stretch" spacing="sm" class="w-full p-4">
       <FormKit v-model="choices[key(item)]" :ignore="true" type="select" :label="t('恢复方式')" :options="(item.actions ?? []).map(value => ({ value, label: actionLabel(value) }))" :disabled="busy" />
       <VEntityField v-if="choices[key(item)] === 'append'" :description="t('将追加记录', { count: item.appendCount })" />
       <VAlert v-for="warning in item.warnings" :key="warning" color="warning" :description="warning" :closable="false" />
       <VEntityField v-if="!item.differences?.length" :description="t('业务字段一致')" />
      </VSpace>
     </template>
    </VEntity>
   </VEntityContainer>
   <VButton color="neutral" variant="solid" :disabled="locked || (!hasSettings && !selectedCount)" @click="restore">{{ t('按预览恢复') }} ({{ selectedCount + (hasSettings ? 1 : 0) }})</VButton>
  </template>
  <template v-if="result">
   <h2 class="text-sm font-medium text-foreground">{{ t('恢复结果') }}</h2>
   <VEntityContainer class="overflow-hidden rounded-base border">
    <VEntity v-if="settingsStatus && plan && plan.scope !== 'cards'">
     <template #start><VEntityField class="simnook-text" max-width="100%" :title="settingsTitle(plan.scope)" /></template>
     <template #end><VEntityField :title="statusLabel(settingsStatus)" /></template>
    </VEntity>
    <VEntity v-for="item in result.items" :key="`${item.kind}/${item.name}`">
     <template #start><VEntityField class="simnook-text" max-width="100%" :title="item.name" :description="item.message" /></template>
     <template #end><VEntityField :title="statusLabel(item.status || '')" /></template>
    </VEntity>
   </VEntityContainer>
  </template>
 </VSpace>
 <VModal v-if="differences" :title="`${differences.title} · ${t('查看字段差异')}`" :width="800" mount-to-body @close="differences = undefined">
  <VEntityContainer>
   <VEntity v-for="difference in differences.differences" :key="difference.field">
    <template #start><VEntityField class="simnook-text" max-width="100%" :title="difference.field" /></template>
    <template #footer>
     <VDescription>
      <VDescriptionItem :label="t('当前数据')"><pre class="max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">{{ difference.before }}</pre></VDescriptionItem>
      <VDescriptionItem :label="t('备份数据')"><pre class="max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">{{ difference.after }}</pre></VDescriptionItem>
     </VDescription>
    </template>
   </VEntity>
  </VEntityContainer>
 </VModal>
</template>
