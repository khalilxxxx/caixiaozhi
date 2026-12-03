import { matters, hikIds, type MatterId } from './employee-model';
import {
  financeMatterTitle,
  financeStatus,
  financeStorageKey,
  readFinanceState,
  type FinanceId,
} from './finance-model';
import {
  createHikThread,
  hikStorageKey,
  readSavedHik,
  sourceMessages,
  type HikId,
} from './hik-model';

export const queueGroups = {
  todo: '待办理',
  review: '待确认',
  following: '跟进中',
  done: '已处理',
} as const;
export type QueueGroup = keyof typeof queueGroups;
export type QueueFilter = 'all' | QueueGroup;
export interface QueueItem {
  id: MatterId;
  title: string;
  source: string;
  group: QueueGroup;
  status: string;
}
const changed = 'caixiaozhi-employee-matter-changed';
const storageKeys = new Set([
  ...hikIds.map(hikStorageKey),
  financeStorageKey('travel'),
  financeStorageKey('expense'),
]);
export function notifyEmployeeMatterChanged(id: MatterId) {
  window.dispatchEvent(new CustomEvent(changed, { detail: id }));
}
export function subscribeEmployeeQueue(listener: () => void) {
  function storage(event: StorageEvent) {
    if (event.key === null || storageKeys.has(event.key)) listener();
  }
  window.addEventListener(changed, listener);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(changed, listener);
    window.removeEventListener('storage', storage);
  };
}
function financeItem(id: FinanceId): QueueItem {
  const state = readFinanceState(id);
  const title = financeMatterTitle(state);
  const status = state.step === 'review' ? '待确认提交' : financeStatus(state);
  const group = state.receipt
    ? 'done'
    : status === '待核对' || status === '待确认提交'
      ? 'review'
      : 'todo';
  return { id, title, group, status, source: matters[id].source };
}
function hikItem(id: HikId, autoReply: boolean): QueueItem {
  const meta = { id, title: matters[id].title, source: matters[id].source };
  const stored = readSavedHik(id);
  if (!stored && id !== 'report')
    return {
      ...meta,
      group: 'todo',
      status: id === 'payment' ? '待转交' : autoReply ? '待接待' : '待拟回复',
    };
  const state = stored ?? createHikThread(id, autoReply);
  if (!state.forwarded) return { ...meta, group: 'todo', status: '待转交' };
  const pending = state.turns.some((turn) => turn.delivery === 'pending');
  if (pending)
    return {
      ...meta,
      group: 'review',
      status: id === 'report' ? '待回传' : '待确认回复',
    };
  if (id === 'report') {
    const delivered = state.turns.some(
      (turn) =>
        turn.delivery === 'sent' &&
        state.report &&
        turn.reportVersion === state.report.revision,
    );
    return delivered
      ? { ...meta, group: 'done', status: '已模拟回传' }
      : { ...meta, group: 'following', status: '整理中' };
  }
  const last = sourceMessages(state).at(-1);
  if (last?.delivery !== 'sent')
    return { ...meta, group: 'following', status: '跟进中' };
  // Old local examples predate the explicit follow-up flag on clarification messages.
  const needsReply =
    last.expectsDetails ??
    /^这次出差去哪个城市、几个人入住|^多人合住时，住宿标准按每人每晚核对/.test(
      last.text,
    );
  return needsReply
    ? { ...meta, group: 'following', status: '待对方补充' }
    : { ...meta, group: 'done', status: '已模拟回复' };
}
export function readEmployeeQueue(autoReply: boolean): QueueItem[] {
  return [
    hikItem('report', autoReply),
    financeItem('expense'),
    financeItem('travel'),
    hikItem('standard', autoReply),
    hikItem('policy', autoReply),
    hikItem('payment', autoReply),
  ];
}
export function queueCounts(items: QueueItem[]): Record<QueueFilter, number> {
  const counts = {
    all: items.length,
    todo: 0,
    review: 0,
    following: 0,
    done: 0,
  };
  for (const item of items) counts[item.group]++;
  return counts;
}
