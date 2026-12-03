import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  acceptReply,
  persistHik,
  readAutoReplies,
  hikStorageKey,
  applyHikInstruction,
  initializeHikSources,
  readSavedHik,
  reportVersionView,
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
  it('重新整理报告时仅最新草稿可回传，同一指令重试不新增版本', () => {
    memoryStorage();
    const id = 'report';
    const original = createHikThread(id, true);
    const broadened = askPrivately(
      original,
      '按部门增加第二部分和人均住宿费',
      true,
      'scope',
    );
    const approved = acceptReply(broadened, broadened.turns.at(-1)!.id);
    persistHik(approved);
    const sent = sourceMessages(approved);
    const request = '整理一下研发部11月差旅报告';
    const message = applyHikInstruction(id, request, 'refresh', true);
    const revised = readSavedHik(id)!;
    expect(revised.report).toMatchObject({
      id: original.report?.id,
      revision: 3,
      byDepartment: true,
      perPerson: true,
    });
    expect(message).toContain('第 3 版');
    expect(revised.turns.filter((t) => t.delivery === 'pending')).toHaveLength(
      1,
    );
    expect(sourceMessages(revised)).toEqual(sent);
    expect(applyHikInstruction(id, request, 'refresh', true)).toBe(message);
    expect(readSavedHik(id)).toEqual(revised);
    for (const inquiry of [
      '整理好了吗？',
      '人均报告已经生成了吗？',
      '原来是怎么汇总的？',
      '研发部报告已经汇总完了没？',
      '看看之前整理的报告。',
      '不用重新生成报告',
    ]) {
      expect(askPrivately(revised, inquiry, true).report).toEqual(
        revised.report,
      );
    }
    const earlier = applyHikInstruction(
      id,
      '重新汇总销售部 10 月的报告',
      'outside',
      true,
    );
    expect(earlier).toContain('只覆盖 11 月研发部');
    expect(readSavedHik(id)?.report).toEqual(revised.report);
    expect(
      applyHikInstruction(id, '重新生成 11 月研发部的报告', 'another', true),
    ).toContain('第 4 版');
  });
  it('还没有报告的事项，超出已有明细也不会生成样例报告', () => {
    const blank = createHikThread('report', false, false);
    const query = receiveQuestion(blank, '请汇总销售部的报告', false);
    const checked = forwardOriginal(query, false);
    expect(checked.report).toBeUndefined();
    expect(checked.turns.at(-1)?.text).toContain('只覆盖');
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

afterEach(() => vi.unstubAllGlobals());
function memoryStorage() {
  const db = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => db.get(key) ?? null,
    setItem: (key: string, value: string) => db.set(key, value),
  });
}
describe('共享 HIKLINK 业务对象', () => {
  it('职责关闭时保持未承接，私下询问不自动转交；手动转交产生待核对稿', () => {
    const initial = createHikThread('policy', true, false);
    expect(initial.forwarded).toBe(false);
    expect(initial.turns).toHaveLength(1);
    const privateNote = askPrivately(initial, '这个问题是什么？', true);
    expect(privateNote.forwarded).toBe(false);
    const forwarded = forwardOriginal(privateNote, true);
    expect(forwarded.forwarded).toBe(true);
    expect(forwarded.turns.at(-1)?.delivery).toBe('pending');
    expect(sourceMessages(forwarded)).toHaveLength(1);
  });
  it('按主会话 token 幂等修订现有草稿，语气和显式替换只在核对后回传', () => {
    memoryStorage();
    const text = '把回复的语气客气一点';
    const result = applyHikInstruction('policy', text, 'a', false);
    const after = readSavedHik('policy')!;
    const pending = after.turns.filter((t) => t.delivery === 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]?.text).toMatch(/您好/);
    expect(sourceMessages(after)).toHaveLength(1);
    expect(sourceMessages(after).some((t) => t.text.includes(text))).toBe(
      false,
    );
    expect(result).toContain('草稿');
    applyHikInstruction(
      'policy',
      '把回复改成“您好，请补上实际的入住日期。”',
      'b',
      false,
    );
    expect(applyHikInstruction('policy', text, 'a', true)).toBe(result);
    const latest = readSavedHik('policy')!;
    expect(latest.turns.filter((t) => t.kind === 'private')).toHaveLength(2);
    const draft = latest.turns.find((t) => t.delivery === 'pending')!;
    expect(draft.text).toBe('您好，请补上实际的入住日期。');
    expect(sourceMessages(acceptReply(latest, draft.id)).at(-1)?.text).toBe(
      draft.text,
    );
  });
  it('报告第二部分按实际部门分组并保留历史版本的核对口径', () => {
    memoryStorage();
    const a = applyHikInstruction('report', '第二部分按部门拆开', 'a', true);
    expect(a).toContain('研发部');
    let s = readSavedHik('report')!;
    expect(s.report).toMatchObject({
      revision: 2,
      byDepartment: true,
      perPerson: false,
    });
    expect(reportVersionView(s, 1)).toMatchObject({
      byDepartment: false,
      perPerson: false,
    });
    expect(s.turns.filter((t) => t.delivery === 'pending')).toHaveLength(1);
    const older = s.turns.find((t) => t.reportVersion === 1)!;
    expect(acceptReply(s, older.id)).toBe(s);
    applyHikInstruction('report', '再补住宿人数与人均', 'b', true);
    s = readSavedHik('report')!;
    expect(s.report).toMatchObject({
      revision: 3,
      byDepartment: true,
      perPerson: true,
    });
    expect(reportVersionView(s, 2)).toMatchObject({
      byDepartment: true,
      perPerson: false,
    });
    expect(sourceMessages(s)).toHaveLength(1);
  });
  it('初始化只落库缺少的来源，禁用职责产生的未承接状态不会随授权重新开启而改变', () => {
    memoryStorage();
    initializeHikSources(false, false);
    const before = readSavedHik('report');
    expect(before?.forwarded).toBe(false);
    initializeHikSources(true, true);
    expect(readSavedHik('report')).toEqual(before);
    expect(readSavedHik('payment')?.forwarded).toBe(false);
  });
  it('已配置授权下，员工拟稿的首次制度咨询仍需本人核对，主对话发送指令不绕过核对', () => {
    memoryStorage();
    initializeHikSources(true, true);
    const before = readSavedHik('policy')!;
    expect(before.turns.at(-1)?.delivery).toBe('pending');
    const response = applyHikInstruction(
      'policy',
      '确认回传给项目交付群',
      'send',
      true,
    );
    expect(response).toContain('核对');
    expect(sourceMessages(readSavedHik('policy')!)).toEqual(
      sourceMessages(before),
    );
  });
});

describe('HIKLINK 自动回传归档', () => {
  it('只记录明确自动发出的对外回复，保存原始问题、依据和时间', () => {
    memoryStorage();
    let s = createHikThread('standard', true);
    s = receiveQuestion(s, '上海，一个人住。', true, true, 'follow-1');
    expect(receiveQuestion(s, '上海，一个人住。', true, true, 'follow-1')).toBe(
      s,
    );
    s = askPrivately(s, '私下核对我自己的金额 980 元', true, 'private');
    s = receiveQuestion(s, '酒店 650 元一晚，可以报吗？', true);
    const draft = s.turns.at(-1)!;
    expect(draft.delivery).toBe('pending');
    s = acceptReply(s, draft.id);
    expect(s.turns.at(-1)?.replyMode).toBe('manual');
    persistHik(s);
    const records = readAutoReplies();
    expect(records).toHaveLength(2);
    expect(new Set(records.map((r) => r.id)).size).toBe(2);
    expect(records[0]).toMatchObject({
      matter: 'standard',
      person: '陈曦',
      channel: '与陈曦的私聊',
      question: '上海，一个人住。',
      replyMode: 'auto',
    });
    expect(records[0]?.sentAt).toMatch(/^\d{4}-/);
    expect(records[0]?.basis).toContain('第十二条');
    expect(records[1]?.sentAt).toBeNull();
    expect(JSON.stringify(records)).not.toMatch(/980|650/);
  });
  it('职责暂停后不自动回复；超标及报告仍需核对', () => {
    memoryStorage();
    const first = createHikThread('standard', true);
    const disabled = receiveQuestion(first, '上海，一个人住。', true, false);
    expect(disabled.turns.at(-1)?.delivery).toBe('pending');
    const excess = receiveQuestion(
      disabled,
      '650 元一晚可以报吗？',
      true,
      true,
    );
    expect(excess.turns.at(-1)?.delivery).toBe('pending');
    persistHik(excess);
    const report = createHikThread('report', true);
    persistHik(acceptReply(report, report.turns.at(-1)!.id));
    expect(readAutoReplies()).toHaveLength(1);
  });
  it('旧版无发送方式的人工和自动历史都不推定为自动，根据已有记录还原缺失时间和问题关联', () => {
    memoryStorage();
    const old = createHikThread('standard', false);
    localStorage.setItem(
      hikStorageKey('standard'),
      JSON.stringify({
        ...old,
        tokens: undefined,
        turns: [
          { id: 'q1', kind: 'incoming', text: '上海住宿限额？' },
          { id: 'old-sent', kind: 'answer', text: '老消息', delivery: 'sent' },
          {
            id: 'note',
            kind: 'private',
            text: '内部指令',
            delivery: 'private',
          },
          {
            id: 'known',
            kind: 'answer',
            text: '正式回复',
            delivery: 'sent',
            replyMode: 'auto',
            clause: 'standard',
          },
          {
            id: 'corrupt',
            kind: 'private',
            text: '内部记录',
            delivery: 'sent',
            replyMode: 'auto',
          },
        ],
      }),
    );
    initializeHikSources(false, false);
    expect(readSavedHik('standard')?.turns).toHaveLength(5);
    const list = readAutoReplies();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      question: '上海住宿限额？',
      text: '正式回复',
      sentAt: null,
    });
    expect(
      sourceMessages(readSavedHik('standard')!).map((x) => x.id),
    ).not.toContain('corrupt');
  });
});
