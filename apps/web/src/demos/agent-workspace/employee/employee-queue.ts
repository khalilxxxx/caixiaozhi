import { hikIds, type MatterId } from './employee-model';
import {
  financeKind,
  financeMatterTitle,
  financeStatus,
  financeSource,
  listFinanceIds,
  readFinanceState,
  type FinanceId,
} from './finance-model';
import {
  createHikThread,
  hikCases,
  readSavedHik,
  sourceMessages,
  type HikId,
} from './hik-model';

export const phases = {
  all: '全部',
  attention: '待我处理',
  active: '进行中',
  waiting: '等待他人',
  done: '已完成',
} as const;
export type QueueFilter = keyof typeof phases;
type Phase = Exclude<QueueFilter, 'all'>;
export type QueueGroup = 'todo' | 'review' | 'following' | 'done';
export interface QueueItem {
  id: MatterId;
  title: string;
  source: string;
  group: QueueGroup;
  phase: Phase;
  status: string;
  summary: string;
  action: string;
  alertId?: string;
  automatic?: boolean;
}
export function queueStatusTone(item: QueueItem) {
  if (item.group === 'done' || item.status === '已模拟提交') return 'green';
  if (item.group === 'following') return 'blue';
  if (item.status === '待转交') return 'neutral';
  return 'amber';
}
const changed = 'caixiaozhi-employee-matter-changed';
export function notifyEmployeeMatterChanged(id: MatterId) {
  window.dispatchEvent(new CustomEvent(changed, { detail: id }));
}
export function subscribeEmployeeQueue(listener: () => void) {
  function storage(event: StorageEvent) {
    if (
      !event.key ||
      event.key.startsWith('cx.employee.hik.') ||
      event.key.startsWith('caixiaozhi.digital-employee.finance.')
    )
      listener();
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
  const base = {
    id,
    title: financeMatterTitle(state),
    source: financeSource(state),
  };
  const status = state.step === 'review' ? '待确认提交' : financeStatus(state);
  if (state.receipt)
    return {
      ...base,
      status,
      phase: 'waiting',
      group: 'following',
      alertId: state.receipt.number,
      action: '查看进度',
      summary: '已有本地提交回执，审批进度尚未接入。',
    };
  if (status === '待补凭证')
    return {
      ...base,
      status,
      phase: 'attention',
      group: 'todo',
      action: '补充凭证',
      summary: '报销草稿缺少住宿凭证。',
    };
  if (status === '待补信息')
    return {
      ...base,
      status,
      phase: 'attention',
      group: 'todo',
      action: '补全草稿',
      summary: '请补齐单据中的必填信息。',
    };
  const amount = Number(state.draft.amount).toLocaleString('zh-CN');
  return {
    ...base,
    status,
    phase: 'attention',
    group: 'review',
    action: '核对提交',
    alertId: id + ':' + status,
    summary:
      (financeKind(id) === 'expense' ? '报销金额' : '申请预算') +
      ' ' +
      amount +
      ' 元，等待本人核对。',
  };
}
function hikItem(
  id: HikId,
  autoReply: boolean,
  autoAccept: boolean,
): QueueItem {
  const entry = hikCases[id];
  const base = {
    id,
    title: entry.title,
    source: entry.person + ' · ' + (id === 'standard' ? '私聊' : entry.channel),
  };
  const stored = readSavedHik(id);
  const state =
    stored ??
    createHikThread(id, id === 'policy' ? false : autoReply, autoAccept);
  if (!state.forwarded)
    return {
      ...base,
      group: 'todo',
      phase: 'attention',
      status: '待转交',
      summary: entry.initial,
      action: '查看原消息',
    };
  const pending = state.turns.filter((t) => t.delivery === 'pending').at(-1);
  if (pending)
    return {
      ...base,
      alertId: stored ? pending.id : 'initial-' + id,
      group: 'review',
      phase: 'attention',
      status: id === 'report' ? '待回传' : '待确认回复',
      action: id === 'report' ? '查看并核对' : '核对回复',
      summary:
        id === 'report'
          ? '第 ' + state.report?.revision + ' 版已整理，等待核对后回传。'
          : '已拟好给' + entry.person + '的答复，等待核对。',
    };
  if (id === 'report') {
    const sent = state.turns.some(
      (t) =>
        t.delivery === 'sent' &&
        state.report &&
        t.reportVersion === state.report.revision,
    );
    return sent
      ? {
          ...base,
          group: 'done',
          phase: 'done',
          status: '已模拟回传',
          summary:
            '第 ' +
            state.report?.revision +
            ' 版已模拟回传至' +
            entry.channel +
            '。',
          action: '查看报告',
        }
      : {
          ...base,
          group: 'following',
          phase: 'active',
          status: '整理中',
          summary: '正在整理本期差旅费用。',
          action: '查看报告',
        };
  }
  const last = sourceMessages(state).at(-1);
  if (last?.delivery !== 'sent')
    return {
      ...base,
      group: 'following',
      phase: 'active',
      status: '跟进中',
      summary: entry.initial,
      action: '查看进度',
    };
  const waiting =
    last.expectsDetails ??
    /^这次出差去哪个城市、几个人入住|^多人合住时，住宿标准按每人每晚核对/.test(
      last.text,
    );
  return waiting
    ? {
        ...base,
        group: 'following',
        phase: 'waiting',
        status: '待对方补充',
        summary: '已模拟回复，等待' + entry.person + '补充信息。',
        action: '查看进度',
      }
    : {
        ...base,
        group: 'done',
        phase: 'done',
        automatic: last.replyMode === 'auto',
        status: '已模拟回复',
        summary: '答复已写入本地来源会话。',
        action: '查看回复',
      };
}
export function readEmployeeQueue(
  autoReply: boolean,
  autoAccept = true,
): QueueItem[] {
  const financeIds = listFinanceIds();
  return [
    hikItem('report', autoReply, autoAccept),
    ...financeIds
      .filter((id) => financeKind(id) === 'expense')
      .map(financeItem),
    ...financeIds.filter((id) => financeKind(id) === 'travel').map(financeItem),
    ...hikIds
      .filter((id) => id !== 'report')
      .map((id) => hikItem(id, autoReply, autoAccept)),
  ];
}
export function queueCounts(items: QueueItem[]) {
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
