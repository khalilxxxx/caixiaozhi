import { describe, expect, it, vi } from 'vitest';
import {
  createFinance,
  financeMessage,
  financeTripDestination,
  financeMatterTitle,
  readFinanceDestination,
  financeStorageKey,
  editFinance,
  checkFinance,
  confirmFinance,
  financeIssues,
  parseFinance,
  sampleProof,
} from '../../apps/web/src/demos/agent-workspace/employee/finance-model.js';

describe('数字员工的差旅和报销事项', () => {
  it('申请可进入核对，缺住宿凭证的报销无法核对或提交', () => {
    expect(checkFinance(createFinance('travel')).step).toBe('review');
    const expense = createFinance('expense');
    expect(financeIssues(expense)).toHaveProperty('proof');
    expect(checkFinance(expense).step).toBe('edit');
    expect(confirmFinance(expense).receipt).toBeNull();
  });

  it('草稿保留已选凭证，修改后重新核对且刷新后复用同一回执', () => {
    let state = editFinance(createFinance('expense'), { proof: sampleProof() });
    state = checkFinance(state);
    expect(state.step).toBe('review');
    state = editFinance(state, { purpose: '客户现场结项' });
    expect(state.step).toBe('edit');
    expect(confirmFinance(state).receipt).toBeNull();
    const submitted = confirmFinance(checkFinance(state));
    expect(submitted.receipt?.number).toContain('BX');
    const restored = parseFinance('expense', JSON.stringify(submitted));
    expect(confirmFinance(restored)).toEqual(submitted);
    expect(editFinance(restored, { purpose: '修改已提交单据' })).toEqual(
      submitted,
    );
    expect(parseFinance('travel', JSON.stringify(submitted)).id).toBe('travel');
  });

  it('检查真实日期、同城行程、金额格式和先后顺序', () => {
    const state = editFinance(createFinance('travel'), {
      startDate: '2026-02-30',
      endDate: '2026-01-15',
      destination: '杭州',
      amount: '2.345',
    });
    expect(financeIssues(state)).toMatchObject({
      startDate: expect.any(String),
      destination: expect.any(String),
      amount: expect.any(String),
    });
    expect(
      financeIssues(editFinance(state, { startDate: '2026-01-16' })),
    ).toHaveProperty('endDate');
  });

  it('事项接收主对话的首条消息恰好一次，并可追问、修改草稿', () => {
    const seed = createFinance('travel');
    const asked = financeMessage(seed, '这次去哪儿，哪天返程？', 'opening-1');
    expect(asked.messages.at(-1)?.text).toContain(seed.draft.endDate);
    expect(
      financeMessage(
        parseFinance('travel', JSON.stringify(asked)),
        '这次去哪儿，哪天返程？',
        'opening-1',
      ),
    ).toEqual(asked);
    const changed = financeMessage(asked, '把返程改为12月11日');
    expect(changed.draft.endDate).toBe('2026-12-11');
    expect(changed.draft.startDate).toBe(seed.draft.startDate);
    expect(changed.messages.at(-1)?.text).toContain('12-11');
    expect(financeMessage(changed, '帮我提交').receipt).toBeNull();
    expect(
      financeMessage(createFinance('expense'), '缺什么材料？').messages.at(-1)
        ?.text,
    ).toContain('住宿凭证');
  });
});

describe('差旅行程的对话补正', () => {
  it('分别保存出发和返程；核实已有金额不会更改预算', () => {
    const state = createFinance('travel');
    const changed = financeMessage(
      state,
      '把出发改为12月14日，返程改为12月16日',
    );
    expect(changed.draft).toMatchObject({
      startDate: '2026-12-14',
      endDate: '2026-12-16',
    });
    expect(financeMessage(state, '预算是100元吗？').draft).toEqual(state.draft);
    const later = financeMessage(state, '把返程从12月10日改为12月12日');
    expect(later.draft.endDate).toBe('2026-12-12');
  });
});

describe('差旅事项归属与显式预算', () => {
  it('同目的地的首条交办提取直接给出的金额，同时保留查询和区间预算', () => {
    const original = createFinance('travel');
    const edited = financeMessage(
      original,
      '帮我申请下周去上海出差，预算3200元。',
      'initial-budget',
    );
    expect(edited.draft.amount).toBe('3200');
    expect(edited.messages.at(-1)?.text).toContain('3,200.00 元');
    expect(financeMessage(original, '预算3200元够吗？').draft).toEqual(
      original.draft,
    );
    expect(financeMessage(original, '预算3000至3200元').draft).toEqual(
      original.draft,
    );
  });
  it.each([
    '下周去北京出差，预算3200元。',
    '申请下周去北京的出差申请。',
    '下周出差去北京，预算3200元。',
    '下次出差的目的地是北京，预算3200元。',
  ])('新的目的地保留当前草稿并导向另起申请：%s', (msg) => {
    const original = createFinance('travel');
    expect(financeTripDestination(msg)).toBe('北京');
    const result = financeMessage(original, msg);
    expect(result.draft).toEqual(original.draft);
    expect(result.messages.at(-1)?.text).toContain('另起申请');
    expect(result.messages.at(-1)?.text).toContain('目的地改为北京');
  });
  it('目的地仅按明确的修改更新，标题和保存后读取的城市一致', () => {
    const original = createFinance('travel');
    const changed = financeMessage(original, '把目的地改为北京，预算3200元');
    expect(changed.draft).toMatchObject({
      destination: '北京',
      amount: '3200',
    });
    expect(financeMatterTitle(changed)).toBe('北京出差申请');
    expect(
      financeMatterTitle(
        editFinance(createFinance('expense'), { destination: '济南' }),
      ),
    ).toBe('济南出差费用报销');
    expect(
      financeMessage(original, '下周去北京出差，把目的地改为北京。').draft
        .destination,
    ).toBe('北京');
    const closed = confirmFinance(checkFinance(changed));
    expect(
      financeMessage(closed, '我要去深圳出差').messages.at(-1)?.text,
    ).toContain('另起申请');
    vi.stubGlobal('localStorage', {
      getItem: (key: string) =>
        key === financeStorageKey('travel') ? JSON.stringify(changed) : null,
    });
    try {
      expect(readFinanceDestination('travel')).toBe('北京');
      expect(readFinanceDestination('expense')).toBe('上海');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
