<script setup lang="ts">
import { watch } from 'vue'
/**
 * 一块只做桥接的隐形组件：shadcn 的 Command 把搜索词藏在它自己的 context 里，
 * 面板外边读不到。这块挂在 Command 内部，把搜索词抛出来，让面板能据此决定
 * 分组范围（scope 只在没有输入时生效）与高亮。
 */
import { useCommand } from '@/components/ui/command'

const emit = defineEmits<{
  query: [value: string]
}>()

const { filterState } = useCommand()

watch(() => filterState.search, value => emit('query', value), { immediate: true })
</script>

<template>
  <span hidden />
</template>
