<script setup lang="ts">
import { Select, SelectContent, SelectLabel, SelectTrigger, SelectValue } from '@ui-sdk/vue/select';

defineProps<{
  label: string;
  placeholder?: string;
  disabled?: boolean;
}>();
const value = defineModel<string>({ default: '' });
</script>

<template>
  <Select
    :value="value || null"
    :placeholder="placeholder"
    :disabled="disabled"
    @update:value="value = $event ?? ''"
  >
    <SelectLabel>{{ label }}</SelectLabel>
    <SelectTrigger class="admin-select">
      <SelectValue />
    </SelectTrigger>
    <SelectContent class="admin-select-options">
      <slot />
    </SelectContent>
  </Select>
</template>
