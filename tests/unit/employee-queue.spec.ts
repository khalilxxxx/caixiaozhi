import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readEmployeeQueue,
  queueCounts,
  notifyEmployeeMatterChanged,
  subscribeEmployeeQueue,
} from '../../apps/web/src/demos/agent-workspace/employee/employee-queue';
import {
  createHikThread,
  forwardOriginal,
  receiveQuestion,
  acceptReply,
  askPrivately,
  hikStorageKey,
} from '../../apps/web/src/demos/agent-workspace/employee/hik-model';
import {
  createFinance,
  editFinance,
  sampleProof,
  checkFinance,
  confirmFinance,
  financeStorageKey,
} from '../../apps/web/src/demos/agent-workspace/employee/finance-model';

function browserStore() {
  const records = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => records.get(key) ?? null,
  });
  return (key: string, value: unknown) =>
    records.set(key, JSON.stringify(value));
}
afterEach(() => vi.unstubAllGlobals());
describe('数字员工工作详情', () => {
  it('初始七项有来源，行程与咨询按各自阶段分组', () => {
    browserStore();
    const rows = readEmployeeQueue(true);
    expect(rows.map((r) => r.id).sort()).toEqual([
      'expense',
      'expense-hangzhou',
      'payment',
      'policy',
      'report',
      'standard',
      'travel',
    ]);
    expect(rows.find((r) => r.id === 'standard')?.status).toBe('待对方补充');
    expect(rows.find((r) => r.id === 'report')?.status).toBe('待回传');
    expect(rows.find((r) => r.id === 'payment')?.status).toBe('待转交');
    expect(rows.find((r) => r.id === 'expense')?.status).toBe('待补凭证');
    const counts = queueCounts(rows);
    expect(counts.all).toBe(7);
    expect(counts.done).toBe(0);
    expect(counts.todo + counts.review + counts.following + counts.done).toBe(
      7,
    );
  });
  it('实际转交和私下核对分开计，确认后才改为已回传', () => {
    const save = browserStore();
    const initial = createHikThread('payment', true);
    let state = receiveQuestion(
      initial,
      '那我应该查看什么才能确认到账？',
      true,
    );
    const status = () =>
      readEmployeeQueue(true).find((r) => r.id === 'payment')?.status;
    save(hikStorageKey('payment'), state);
    expect(status()).toBe('待转交');
    state = forwardOriginal(state, true);
    save(hikStorageKey('payment'), state);
    expect(status()).toBe('待确认回复');
    state = acceptReply(state, state.turns.at(-1)!.id);
    save(hikStorageKey('payment'), state);
    expect(status()).toBe('已模拟回复');
  });
  it('未补齐凭证、核对通过、模拟提交分别可见，已改目的地沿用草稿标题', () => {
    const save = browserStore();
    const row = () => readEmployeeQueue(true).find((r) => r.id === 'expense');
    let state = editFinance(createFinance('expense'), {
      destination: '北京',
      proof: sampleProof(),
    });
    save(financeStorageKey('expense'), state);
    expect(row()).toMatchObject({
      title: '北京出差费用报销',
      status: '待核对',
    });
    state = checkFinance(state);
    save(financeStorageKey('expense'), state);
    expect(row()?.status).toBe('待确认提交');
    state = confirmFinance(state);
    save(financeStorageKey('expense'), state);
    expect(row()).toMatchObject({
      group: 'following',
      phase: 'waiting',
      status: '已模拟提交',
    });
  });
  it('报告重新修订会回到待回传，私下消息保持当前状态', () => {
    const save = browserStore();
    const row = () => readEmployeeQueue(true).find((r) => r.id === 'report');
    let state = createHikThread('report', true);
    state = acceptReply(state, state.turns.at(-1)!.id);
    save(hikStorageKey('report'), state);
    expect(row()?.status).toBe('已模拟回传');
    state = askPrivately(state, '是否已发？', true);
    save(hikStorageKey('report'), state);
    expect(row()?.group).toBe('done');
    state = askPrivately(state, '请按人均拆分住宿费用', true);
    save(hikStorageKey('report'), state);
    expect(row()).toMatchObject({ group: 'review', status: '待回传' });
  });
  it('自动追问保留待同事补充，收到目的地并回复差标后归入已处理', () => {
    const save = browserStore(),
      row = () => readEmployeeQueue(true).find((r) => r.id === 'standard');
    let state = createHikThread('standard', true);
    save(hikStorageKey('standard'), state);
    expect(row()?.group).toBe('following');
    state = receiveQuestion(state, '上海，一个人住。', true);
    save(hikStorageKey('standard'), state);
    expect(row()?.group).toBe('done');
    state = receiveQuestion(state, '酒店650元一晚能报吗？', true);
    save(hikStorageKey('standard'), state);
    expect(row()?.group).toBe('review');
  });
  it('同页与跨页的业务保存均刷新列表，其他存储变化不会触发更新', () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const listener = vi.fn();
    const unsubscribe = subscribeEmployeeQueue(listener);
    notifyEmployeeMatterChanged('report');
    const storage = (key: string | null) =>
      events.dispatchEvent(Object.assign(new Event('storage'), { key }));
    storage('unrelated');
    expect(listener).toHaveBeenCalledTimes(1);
    storage(financeStorageKey('expense'));
    storage(hikStorageKey('payment'));
    storage(null);
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
    notifyEmployeeMatterChanged('expense');
    expect(listener).toHaveBeenCalledTimes(4);
  });
  it('损坏的单个存档不影响其他事项', () => {
    const save = browserStore();
    save(hikStorageKey('policy'), {
      id: 'policy',
      turns: [null],
      tokens: [],
      forwarded: true,
    });
    const rows = readEmployeeQueue(true);
    expect(rows).toHaveLength(7);
    expect(rows.find((r) => r.id === 'policy')?.status).toBe('待确认回复');
  });
});
