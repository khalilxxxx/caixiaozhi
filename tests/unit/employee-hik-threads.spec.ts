import { describe, expect, it } from 'vitest';
import {
  acceptReply,
  askPrivately,
  createHikThread,
  editReply,
  forwardOriginal,
  receiveQuestion,
  sourceMessages,
  reportFigures,
} from '../../apps/web/src/demos/agent-workspace/employee/hik-model';

describe('HIKLINK 同事咨询', () => {
  it('自动回复差标，可以在原问题后追问两晚的超支金额', () => {
    const first = createHikThread('standard', true);
    expect(sourceMessages(first).at(-1)?.text).toContain('城市');
    expect(sourceMessages(first).at(-1)?.text).not.toContain('600');
    const city = receiveQuestion(first, '上海，一个人住', true);
    expect(city.turns.at(-1)?.text).toContain('600 元');
    expect(first.turns.at(-1)?.delivery).toBe('sent');
    const quote = receiveQuestion(city, '酒店 650 元一晚，可以报吗？', true);
    expect(quote.turns.at(-1)?.delivery).toBe('pending');
    const next = receiveQuestion(quote, '那我住两晚，一共超多少？', true);
    expect(next.turns.at(-1)?.text).toContain('100 元');
    expect(next.turns.at(-1)?.delivery).toBe('pending');
  });
  it('例外一律待确认，私下说明不写入原私聊，人工可以编辑并一次回传', () => {
    const first = receiveQuestion(
      createHikThread('standard', true),
      '客户指定的酒店能不能特批？',
      true,
    );
    const draft = first.turns.at(-1)!;
    expect(draft.delivery).toBe('pending');
    const next = askPrivately(first, '这句是我的内部备注', true, 'unique');
    expect(askPrivately(next, '这句是我的内部备注', true, 'unique')).toBe(next);
    expect(sourceMessages(next).some((m) => m.text.includes('内部备注'))).toBe(
      false,
    );
    const edited = editReply(
      next,
      draft.id,
      '请补一下指定酒店的说明，我来核对。',
    );
    const sent = acceptReply(edited, draft.id);
    expect(sourceMessages(sent).at(-1)?.text).toBe(
      '请补一下指定酒店的说明，我来核对。',
    );
    expect(acceptReply(sent, draft.id)).toBe(sent);
  });
  it('材料回复先确认，追问日期引用差旅材料条款', () => {
    const first = createHikThread('policy', false);
    expect(sourceMessages(first)).toHaveLength(1);
    expect(first.turns.at(-1)?.delivery).toBe('pending');
    const next = receiveQuestion(first, '交通票开票日期能当出行日期吗？', true);
    expect(sourceMessages(next).at(-1)?.text).toContain('出行日期');
  });
  it('主动转交同一条原消息只创建一次草稿，支付查询缺少回执时不承诺到账', () => {
    const first = createHikThread('payment', true);
    const next = forwardOriginal(first, true);
    expect(forwardOriginal(next, true)).toBe(next);
    expect(next.turns.at(-1)?.delivery).toBe('pending');
    expect(sourceMessages(next)).toHaveLength(1);
    const query = receiveQuestion(next, '那这单今天几点到账？', true);
    expect(query.turns.at(-1)?.delivery).toBe('pending');
    expect(query.turns.at(-1)?.text).toContain('回执');
  });
  it('研发报告按追加口径原地修订，私下修改和未确认的更新不写入原群聊', () => {
    const original = createHikThread('report', true);
    const next = askPrivately(original, '把住宿按人数和人均拆分', true, 'r2');
    expect(next.report?.id).toBe(original.report?.id);
    expect(next.report?.revision).toBe(2);
    expect(next.report?.perPerson).toBe(true);
    expect(sourceMessages(next)).toHaveLength(1);
    const offer = next.turns.at(-1)!;
    const sent = acceptReply(next, offer.id);
    expect(sourceMessages(sent).at(-1)?.reportVersion).toBe(2);
    const numbers = reportFigures();
    expect(numbers.lodging / numbers.lodgers).toBe(numbers.average);
    expect(numbers.byCategory.reduce((sum, row) => sum + row.amount, 0)).toBe(
      numbers.total,
    );
  });
  it('公开答复金额只取原同事消息，人工补发按实际先后显示', () => {
    let state = createHikThread('standard', false);
    const firstDraft = state.turns.at(-1)!;
    state = receiveQuestion(state, '上海，一个人住', true);
    state = askPrivately(state, '内部核对：我自己的酒店 980 元', false);
    state = receiveQuestion(state, '那我两晚能订多少？', true);
    expect(state.turns.at(-1)?.text).toContain('1,200 元');
    expect(state.turns.at(-1)?.text).not.toContain('980');
    state = acceptReply(state, firstDraft.id);
    expect(sourceMessages(state).at(-1)?.id).toBe(firstDraft.id);
  });
  it('已生成的同一份报告只保留一次回传待办，重复主对话交办不复制产物', () => {
    const original = createHikThread('report', true);
    const repeated = askPrivately(
      original,
      '帮我整理研发部差旅分析报告',
      true,
      'main',
    );
    expect(repeated.turns.filter((turn) => turn.reportVersion)).toHaveLength(1);
    const outside = askPrivately(repeated, '改成销售部 10 月的费用报告', true);
    expect(outside.report).toEqual(original.report);
    expect(outside.turns.at(-1)?.text).toContain('11 月研发部');
  });
  it('多人合住房价须核对人均或分摊口径，补足后才按每人标准计算', () => {
    const city = receiveQuestion(
      createHikThread('standard', true),
      '上海，我们两个人合住，房费 900 元一晚。',
      true,
    );
    expect(city.turns.at(-1)?.text).toContain('分摊');
    expect(city.turns.at(-1)?.text).not.toContain('超出 300');
    const split = receiveQuestion(city, '每人每晚分摊 450 元。', true);
    expect(split.turns.at(-1)?.text).toContain('在标准内');
    expect(split.turns.at(-1)?.delivery).toBe('sent');
  });
  it.each(['广州', '南京', '景德镇'])(
    '改去%s后继续问房价，不沿用上一城市的住宿标准',
    (city) => {
      let state = receiveQuestion(
        createHikThread('standard', true),
        '上海，一个人住。',
        true,
      );
      state = receiveQuestion(state, `换去${city}，酒店多少钱？`, true);
      expect(state.turns.at(-1)?.delivery).toBe('pending');
      state = askPrivately(state, '我个人去北京，不用回复群里', true);
      state = receiveQuestion(state, '那酒店550元一晚可以吗？', true);
      expect(state.turns.at(-1)).toMatchObject({
        delivery: 'pending',
        reason: '目的地标准待核实',
      });
      expect(state.turns.at(-1)?.text).toContain(city);
      expect(state.turns.at(-1)?.text).not.toContain('在标准内');
    },
  );
  it('合住改单住后使用新的单人报价，再次合住需重新确认分摊', () => {
    let state = receiveQuestion(
      createHikThread('standard', true),
      '上海，两个人合住，每人每晚分摊550元。',
      true,
    );
    expect(state.turns.at(-1)?.text).toContain('在标准内');
    state = receiveQuestion(
      state,
      '现在只有我一个人住，酒店650元一晚能报吗？',
      true,
    );
    expect(state.turns.at(-1)).toMatchObject({ delivery: 'pending' });
    expect(state.turns.at(-1)?.text).toContain('超出 50 元');
    state = receiveQuestion(
      state,
      '同事也来了，两个人合住，房费980元一晚',
      true,
    );
    expect(state.turns.at(-1)?.text).toContain('实际分摊依据');
  });
  it('主动转交前只接收群内追问，转交后按最近的群内问题生成一次待核对回复', () => {
    const initial = createHikThread('payment', true);
    let state = receiveQuestion(initial, '那我要看什么才能确认到账？', true);
    expect(state.forwarded).toBe(false);
    expect(
      sourceMessages(state).every((turn) => turn.kind === 'incoming'),
    ).toBe(true);
    state = forwardOriginal(state, true);
    expect(state.turns.at(-1)).toMatchObject({ delivery: 'pending' });
    expect(state.turns.at(-1)?.text).toContain('原单的支付记录');
    expect(forwardOriginal(state, true)).toBe(state);
  });
});
