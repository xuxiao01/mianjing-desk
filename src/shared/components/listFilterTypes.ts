import type { Component } from 'vue';

export interface ListFilterOption {
  value: string;
  label: string;
}

export interface ListFilterChip {
  key: string;
  label: string;
  value: string;
}

export interface ListFilterTool {
  key: string;
  label: string;
  name: string;
  icon: Component;
  value: string;
  width: number;
  active?: boolean;
  badge?: number;
  heading?: string;
  popoverWidth?: number;
  direction?: 'up' | 'down';
  options?: readonly ListFilterOption[];
}
