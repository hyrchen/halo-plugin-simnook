<script setup lang="ts">
import { VButton, VModal, VSpace } from '@halo-dev/components'
import { useSimnookI18n } from '../locales'

defineProps<{ title: string; saving: boolean; disabled?: boolean }>()
const emit = defineEmits<{ close: []; submit: [] }>()
const { t } = useSimnookI18n()
</script>

<template>
 <VModal :title="title" :width="760" mount-to-body :layer-closable="false" @close="!saving && emit('close')">
  <slot />
  <template #footer>
   <VSpace spacing="sm">
    <VButton color="neutral" variant="solid" :loading="saving" :disabled="disabled || saving" @click="emit('submit')">{{ t('保存') }}</VButton>
    <VButton :disabled="saving" @click="emit('close')">{{ t('取消') }}</VButton>
   </VSpace>
  </template>
 </VModal>
</template>
