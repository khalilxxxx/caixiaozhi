import { useSyncExternalStore } from 'react';
import { api } from '../runtime-client';

export type EmployeeSource = 'application' | 'hiklink' | 'custom';
export interface EmployeeItem {
  id: string;
  title: string;
  source: EmployeeSource;
  status: 'attention' | 'active' | 'archived';
  summary: string;
  priority?: number;
  action?: string;
  actionLabel?: string;
  version: number;
  updatedAt: string;
  archivedAt?: string;
  history: Array<{ at: string; text: string; kind?: string }>;
  ref?: { type: 'draft' | 'approval' | 'report'; id: string };
  origin?: Record<string, unknown>;
  result?: string | Record<string, unknown>;
}
export type EmployeeItemSummary = Pick<
  EmployeeItem,
  | 'id'
  | 'title'
  | 'source'
  | 'status'
  | 'updatedAt'
  | 'summary'
  | 'result'
  | 'action'
  | 'actionLabel'
  | 'origin'
  | 'ref'
>;
export interface EmployeeRule {
  id: string;
  text: string;
  trigger: string;
  scope: string;
  action: string;
  destination?: string;
  kind?: string;
  status: 'draft' | 'enabled' | 'paused';
  version: number;
  pendingPreview?: EmployeeRule;
  lastRun?: { at: string; summary: string; status: string };
  recentRuns?: Array<{ at: string; summary: string; status: string }>;
}
export interface EmployeeContact {
  id: string;
  name: string;
  enabled: boolean;
}
export interface EmployeeMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  itemId?: string;
  ruleId?: string;
  retryRequestId?: string;
  kind?: string;
}
export interface EmployeeSnapshot {
  cursor: number;
  hikArchivedToday: number;
  archivedCards: EmployeeItemSummary[];
  messages: EmployeeMessage[];
  items: EmployeeItem[];
  rules: EmployeeRule[];
  contacts: EmployeeContact[];
}
export const sourceNames: Record<EmployeeSource, string> = {
  application: '业务应用',
  hiklink: 'HIKLINK 私聊',
  custom: '个人交办',
};
export const itemStatusNames = {
  attention: '待处理',
  active: '跟进中',
  archived: '已归档',
};
export const ruleStatusNames = {
  draft: '待确认',
  enabled: '已启用',
  paused: '已暂停',
};
export function employeeApi<T>(path: string, body?: unknown) {
  return api<T>('/employee' + path, body);
}
export function employeeTime(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
}
export function errorText(error: unknown) {
  return error instanceof Error ? error.message : '请求未完成，请重试。';
}
let view: { state: EmployeeSnapshot | null; error: string } = {
  state: null,
  error: '',
};
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let refreshing: Promise<void> | undefined;
let polling = false;

function publish(next: typeof view) {
  view = next;
  listeners.forEach((listener) => listener());
}
export function refreshEmployee() {
  if (!refreshing)
    refreshing = employeeApi<EmployeeSnapshot>('/state')
      .then((state) => publish({ state, error: '' }))
      .catch((cause) => publish({ ...view, error: errorText(cause) }))
      .finally(() => {
        refreshing = undefined;
      });
  return refreshing;
}
async function poll() {
  if (polling || !listeners.size) return;
  polling = true;
  try {
    if (!view.state || view.error) await refreshEmployee();
    else {
      const events = await employeeApi<{ events: unknown[] }>(
        '/events?after=' + view.state.cursor + '&wait=4',
      );
      if (events.events.length) await refreshEmployee();
    }
  } catch (cause) {
    publish({ ...view, error: errorText(cause) });
  } finally {
    polling = false;
    if (listeners.size) timer = setTimeout(poll, view.error ? 2500 : 300);
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    clearTimeout(timer);
    void poll();
    window.addEventListener('focus', refreshEmployee);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearTimeout(timer);
      window.removeEventListener('focus', refreshEmployee);
    }
  };
}
export function useEmployeeState() {
  return useSyncExternalStore(subscribe, () => view);
}
