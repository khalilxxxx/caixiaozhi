export type FinanceKind = 'travel' | 'expense';
export type FinanceId = FinanceKind | `${FinanceKind}-${string}`;
const seedIds: FinanceId[] = ['travel', 'expense', 'expense-hangzhou'];
const storagePrefix = 'caixiaozhi.digital-employee.finance.v1.';
const generatedId =
  /^(?:travel|expense)-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const financeChanged = 'caixiaozhi-employee-matter-changed';

export function financeKind(id: FinanceId): FinanceKind {
  return id === 'travel' || id.startsWith('travel-') ? 'travel' : 'expense';
}
export type FinanceProof =
  | { kind: 'sample'; name: string; sample?: 'hangzhou' }
  | { kind: 'upload'; name: string; data: string };

export interface FinanceDraft {
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  purpose: string;
  amount: string;
  proof: FinanceProof | null;
}

export interface FinanceMessage {
  role: 'assistant' | 'user';
  text: string;
  instructionToken?: string;
}

export interface FinanceState {
  id: FinanceId;
  kind: FinanceKind;
  fromTripEvent?: boolean;
  draft: FinanceDraft;
  step: 'edit' | 'review' | 'done';
  receipt: { number: string; filedAt: string } | null;
  messages: FinanceMessage[];
  input: string;
  consumedTokens: string[];
}

export const financeNames: Record<FinanceKind, string> = {
  travel: '差旅申请',
  expense: '差旅报销',
};

export function financeStorageKey(id: FinanceId) {
  return storagePrefix + id;
}

export function financeSource(state: FinanceState): string {
  if (state.fromTripEvent) return '主对话 · 行程结束提醒';
  if (state.id === 'travel') return '智能提单';
  if (state.id === 'expense' || state.id === 'expense-hangzhou')
    return '行程结束提醒';
  return '用户主对话';
}

export function isFinanceId(id: string): id is FinanceId {
  if (seedIds.includes(id as FinanceId)) return true;
  if (!generatedId.test(id)) return false;
  try {
    const row = localStorage.getItem(storagePrefix + id);
    return !!row && JSON.parse(row).id === id;
  } catch {
    return false;
  }
}

export function listFinanceIds(): FinanceId[] {
  const ids = [...seedIds];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(storagePrefix)) continue;
      const id = key.slice(storagePrefix.length);
      if (generatedId.test(id) && isFinanceId(id)) ids.push(id);
    }
  } catch {
    /* The built-in examples work when storage is unavailable. */
  }
  return ids;
}

export function createFinance(id: FinanceId, destination = ''): FinanceState {
  const kind = financeKind(id);
  let draft: FinanceDraft = {
    origin: '',
    destination: destination.trim(),
    startDate: '',
    endDate: '',
    purpose: '',
    amount: '',
    proof: null,
  };
  let message =
    '已建立' +
    (draft.destination || '') +
    financeNames[kind] +
    '草稿，请补齐本次行程、事由和金额。';
  let step: FinanceState['step'] = 'edit';
  if (id === 'travel' || id === 'expense') {
    const travel = id === 'travel';
    draft = {
      origin: '杭州',
      destination: '上海',
      startDate: travel ? '2026-12-08' : '2026-11-16',
      endDate: travel ? '2026-12-10' : '2026-11-17',
      purpose: travel
        ? '拜访上海客户，沟通项目交付计划'
        : '上海客户项目验收期间的住宿费用',
      amount: travel ? '1800.00' : '1440.00',
      proof: null,
    };
    message = travel
      ? '上海客户拜访的差旅申请已经起草。请核对出发和返程日期，以及本次差旅预算。'
      : '上海出差的住宿费已整理好，金额是 1,440.00 元。还缺住宿凭证，补齐后就可以核对报销单。';
  } else if (id === 'expense-hangzhou') {
    draft = {
      origin: '上海',
      destination: '杭州',
      startDate: '2026-11-24',
      endDate: '2026-11-26',
      purpose: '杭州客户项目现场联调期间的住宿费用',
      amount: '860.00',
      proof: sampleProof(id),
    };
    message =
      '杭州现场联调的住宿费用为 860.00 元，住宿凭证已附在草稿中，请核对后提交。';
    step = 'review';
  }
  return {
    id,
    kind,
    draft,
    step,
    receipt: null,
    input: '',
    consumedTokens: [],
    messages: [{ role: 'assistant', text: message }],
  };
}

export function writeFinanceState(state: FinanceState) {
  localStorage.setItem(financeStorageKey(state.id), JSON.stringify(state));
  if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent(financeChanged, { detail: state.id }));
}

export function createFinanceMatter(
  kind: FinanceKind,
  destination = '',
  fromTripEvent = false,
): FinanceId {
  const id: FinanceId = `${kind}-${crypto.randomUUID()}`;
  const state = createFinance(id, destination);
  if (fromTripEvent) state.fromTripEvent = true;
  writeFinanceState(state);
  return id;
}

export function applyFinanceInstruction(
  id: FinanceId,
  text: string,
  token: string,
): string {
  if (!isFinanceId(id) || !text.trim() || !token)
    return '请重新选择事项并填写指令。';
  const state = readFinanceState(id);
  if (state.consumedTokens.includes(token)) {
    return (
      state.messages.find(
        (m) => m.role === 'assistant' && m.instructionToken === token,
      )?.text ?? '这条指令已处理。'
    );
  }
  const next = financeMessage(state, text, token);
  try {
    writeFinanceState(next);
  } catch {
    return '这条指令未能保存在本机，请检查浏览器可用空间后重试。';
  }
  return next.messages.at(-1)!.text;
}

export function parseFinance(id: FinanceId, raw: string | null): FinanceState {
  if (raw) {
    try {
      const saved = JSON.parse(raw) as FinanceState;
      if (
        saved.id === id &&
        ['edit', 'review', 'done'].includes(saved.step) &&
        [
          'origin',
          'destination',
          'startDate',
          'endDate',
          'purpose',
          'amount',
        ].every(
          (key) => typeof saved.draft?.[key as keyof FinanceDraft] === 'string',
        ) &&
        Array.isArray(saved.messages) &&
        saved.messages.length > 0 &&
        saved.messages.every(
          (m) =>
            m &&
            ['assistant', 'user'].includes(m.role) &&
            typeof m.text === 'string',
        ) &&
        Array.isArray(saved.consumedTokens) &&
        typeof saved.input === 'string' &&
        (saved.draft.proof === null || validProof(saved.draft.proof)) &&
        (saved.step === 'done'
          ? typeof saved.receipt?.number === 'string' &&
            Number.isFinite(Date.parse(saved.receipt.filedAt))
          : saved.receipt === null)
      )
        return { ...saved, kind: financeKind(id) };
    } catch {
      /* The other matter has a separate storage key. */
    }
  }
  return createFinance(id);
}

export function readFinanceState(id: FinanceId): FinanceState {
  try {
    return parseFinance(id, localStorage.getItem(financeStorageKey(id)));
  } catch {
    return createFinance(id);
  }
}

export function readFinanceDestination(id: FinanceId): string {
  return (
    readFinanceState(id).draft.destination.trim() ||
    createFinance(id).draft.destination
  );
}

export function financeMatterTitle(state: FinanceState): string {
  const destination = state.draft.destination.trim();
  if (!destination) return financeNames[state.kind];
  return destination + (state.kind === 'travel' ? '出差申请' : '出差费用报销');
}

export function financeTripDestination(text: string): string | undefined {
  const beforeActivity = text.match(
    /(?:前往|去往|去|到)\s*([\p{Script=Han}·]{2,12}?)(?=(?:的)?(?:出差|差旅|出席|开会|拜访|参会|参加|培训|考察|调研|办事|洽谈))/u,
  );
  const afterActivity = /出差|差旅|下周|下个月|明天/.test(text)
    ? text.match(
        /(?:前往|去往|去|到)\s*([\p{Script=Han}·]{2,12}?)(?=[，,。！；!?？;\s]|$)/u,
      )
    : null;
  const declared = text.match(
    /(?:目的地|目的城市)(?:是|为|[：:])\s*([\p{Script=Han}·]{2,12})(?=[，,。！；!?？;\s]|$)/u,
  );
  const city = (beforeActivity ?? declared ?? afterActivity)?.[1];
  return city && !/哪|什么|怎么|几|时候|申请|返程|出发|预算/.test(city)
    ? city
    : undefined;
}

function validProof(value: FinanceProof) {
  return (
    value &&
    typeof value.name === 'string' &&
    (value.kind === 'sample' ||
      (value.kind === 'upload' &&
        typeof value.data === 'string' &&
        /^data:(application\/pdf|image\/(jpeg|png|webp));base64,/.test(
          value.data,
        )))
  );
}

export function sampleProof(id: FinanceId = 'expense'): FinanceProof {
  if (id === 'expense-hangzhou')
    return {
      kind: 'sample',
      sample: 'hangzhou',
      name: '杭州住宿凭证（本地样例）.txt',
    };
  return { kind: 'sample', name: '江北商务酒店住宿凭证（示例）.webp' };
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}

export function formatMoney(amount: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return '待填写';
  return (
    Number(amount).toLocaleString('zh-CN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + ' 元'
  );
}

export function financeIssues(state: FinanceState) {
  const d = state.draft;
  const issues: Partial<Record<keyof FinanceDraft, string>> = {};
  if (!d.origin.trim()) issues.origin = '请填写出发城市。';
  if (!d.destination.trim()) issues.destination = '请填写目的城市。';
  else if (d.origin.trim() === d.destination.trim())
    issues.destination = '目的城市须与出发城市不同。';
  if (!validDate(d.startDate)) issues.startDate = '请填写有效的出发日期。';
  if (!validDate(d.endDate)) issues.endDate = '请填写有效的返程日期。';
  else if (!issues.startDate && d.endDate < d.startDate)
    issues.endDate = '返程日期不能早于出发日期。';
  if (!d.purpose.trim()) issues.purpose = '请填写本次出差的业务事由。';
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(d.amount) || Number(d.amount) <= 0) {
    issues.amount = '金额须大于 0，最多两位小数、九位整数。';
  }
  if (state.kind === 'expense' && !d.proof)
    issues.proof = '请补充本次住宿凭证。';
  return issues;
}

export function financeStatus(state: FinanceState) {
  if (state.receipt) return '已模拟提交';
  if (state.kind === 'expense' && !state.draft.proof) return '待补凭证';
  return Object.keys(financeIssues(state)).length ? '待补信息' : '待核对';
}

export function editFinance(
  state: FinanceState,
  changes: Partial<FinanceDraft>,
): FinanceState {
  if (state.receipt) return state;
  return { ...state, step: 'edit', draft: { ...state.draft, ...changes } };
}

export function checkFinance(state: FinanceState): FinanceState {
  if (state.receipt || Object.keys(financeIssues(state)).length) return state;
  return { ...state, step: 'review' };
}

export function confirmFinance(
  state: FinanceState,
  now = new Date(),
  reviewedDraft: FinanceDraft = state.draft,
): FinanceState {
  if (
    state.receipt ||
    state.step !== 'review' ||
    Object.keys(financeIssues(state)).length ||
    (reviewedDraft !== state.draft &&
      JSON.stringify(reviewedDraft) !== JSON.stringify(state.draft))
  )
    return state;
  const prefix = state.kind === 'travel' ? 'CL' : 'BX';
  const serial =
    state.id === 'expense-hangzhou'
      ? '002'
      : seedIds.includes(state.id)
        ? '001'
        : state.id
            .slice(state.kind.length + 1)
            .replaceAll('-', '')
            .toUpperCase();
  const number =
    'DE-' +
    prefix +
    '-' +
    state.draft.startDate.replaceAll('-', '') +
    '-' +
    serial;
  const reply =
    financeNames[state.kind] + '已在本地模拟提交。回执号 ' + number + '。';
  return {
    ...state,
    step: 'done',
    receipt: { number, filedAt: now.toISOString() },
    messages: [...state.messages, { role: 'assistant', text: reply }],
  };
}

function matchingDate(text: string, year: string): string | undefined {
  const iso = text.match(/\b(\d{4}-\d{1,2}-\d{1,2})\b/);
  const cn = text.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]?/);
  const parts =
    iso?.[1]?.split('-') ?? (cn ? [cn[1] ?? year, cn[2]!, cn[3]!] : undefined);
  return parts
    ? parts
        .map((value, i) => (i === 0 ? value : value.padStart(2, '0')))
        .join('-')
    : undefined;
}

function history(
  state: FinanceState,
  text: string,
  reply: string,
  token?: string,
): FinanceState {
  return {
    ...state,
    messages: [
      ...state.messages,
      { role: 'user', text },
      {
        role: 'assistant',
        text: reply,
        ...(token ? { instructionToken: token } : {}),
      },
    ],
    consumedTokens: token
      ? [...state.consumedTokens, token]
      : state.consumedTokens,
  };
}

export function financeMessage(
  previous: FinanceState,
  message: string,
  token?: string,
): FinanceState {
  const text = message.trim();
  if (!text || (token && previous.consumedTokens.includes(token)))
    return previous;
  const d = previous.draft;
  const { kind, receipt } = previous;
  const title = financeNames[kind];
  const destination = text.match(
    /(?:目的地|目的城市)(?:改为|改成|调整为|换成|变更为)\s*([\p{Script=Han}·]{2,12})(?=[，,。！；!?？;\s]|$)/u,
  );
  const tripCity = financeTripDestination(text);
  if (
    tripCity &&
    (receipt ||
      tripCity.replace(/市$/, '') !== destination?.[1]?.replace(/市$/, '')) &&
    tripCity.replace(/市$/, '') !== d.destination.trim().replace(/市$/, '')
  ) {
    const current = d.destination.trim() || '目的地待填';
    const editHint = receipt
      ? ''
      : '如要修改当前草稿，请说“把目的地改为' + tripCity + '”。';
    return history(
      previous,
      text,
      '当前事项是' +
        current +
        '的' +
        title +
        '。请在「智能提单」另起申请，办理' +
        tripCity +
        '的行程。' +
        editHint,
      token,
    );
  }
  if (receipt) {
    return history(
      previous,
      text,
      title +
        '已在本地模拟提交。回执号 ' +
        receipt.number +
        '，金额 ' +
        formatMoney(d.amount) +
        '。',
      token,
    );
  }
  const changes: Partial<FinanceDraft> = {};
  let reply: string;
  const action = /改|调整|更新|推迟|提前|延到|延至|定在|设为|补充/.test(text);
  const question = /[?？]|(?:吗|么|是否|能否)/.test(text);
  const dates = (
    text.match(/\d{4}-\d{1,2}-\d{1,2}|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]?/g) ??
    []
  ).map((part) => matchingDate(part, d.startDate.slice(0, 4) || '2026')!);
  const date = dates.at(-1);
  const field = /返程|返回|回程|回来/.test(text) ? 'endDate' : 'startDate';
  const reason = text.match(
    /(?:事由|用途|出差目的)(?:改成|改为|调整为|换成|是|为|[：:])\s*(.+)/,
  );
  const amount = text.match(
    /(?:预算|金额|住宿费)(?:改为|改成|更新为|调至|调整为|是|为|[：:])?\s*(?:人民币|[¥￥])?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?=\s*(?:元(?:人民币)?)?\s*(?:[，,。！；、!?？;]|$))/,
  );
  if (!question && reason?.[1])
    changes.purpose = reason[1].replace(/[。！]$/, '');
  if (!question && amount?.[1]) changes.amount = amount[1].replaceAll(',', '');
  if (!question && destination?.[1]) changes.destination = destination[1];
  if (
    !question &&
    date &&
    (action || /[日号]\s*(出发|返程|回程|回去)/.test(text))
  ) {
    if (
      dates.length === 2 &&
      /出发|行程|出差日期/.test(text) &&
      /返程|回程|至|到/.test(text)
    ) {
      changes.startDate = dates[0];
      changes.endDate = date;
    } else {
      changes[field] = date;
    }
  }
  if (Object.keys(changes).length) {
    const candidate = editFinance(previous, changes);
    const errors = financeIssues(candidate);
    const problem = (Object.keys(changes) as (keyof FinanceDraft)[])
      .map((k) => errors[k])
      .find(Boolean);
    if (
      problem ||
      (changes.startDate && candidate.draft.endDate && errors.endDate)
    ) {
      return history(
        previous,
        text,
        (problem ?? errors.endDate!) + ' 原草稿已保留。',
        token,
      );
    }
    const updates: string[] = [];
    if (changes.startDate) updates.push('出发日期为 ' + changes.startDate);
    if (changes.endDate) updates.push('返程日期为 ' + changes.endDate);
    if (changes.amount) updates.push('金额为 ' + formatMoney(changes.amount));
    if (changes.destination) updates.push('目的地为' + changes.destination);
    if (changes.purpose) updates.push('事由为“' + changes.purpose + '”');
    return history(
      candidate,
      text,
      '草稿已更新，' + updates.join('，') + '。',
      token,
    );
  }

  if (/材料|附件|凭证|票据|发票|缺|还差|怎么报/.test(text)) {
    reply =
      kind === 'expense'
        ? d.proof
          ? '住宿凭证已附在草稿中，文件为“' + d.proof.name + '”。'
          : '还缺本次出差的住宿凭证。请在草稿的「住宿凭证」处添加发票或凭证影像。'
        : '这张差旅申请需要行程、事由和预算，当前不要求上传凭证。';
  } else if (/金额|预算|费用|多少|多少钱/.test(text)) {
    reply =
      (kind === 'travel' ? '本次差旅预计支出 ' : '本次报销的是住宿费，共 ') +
      formatMoney(d.amount) +
      '。';
  } else if (/哪天|日期|哪[儿里]|几号|行程|出发|返程|返回|目的地/.test(text)) {
    reply =
      '本次从' +
      d.origin +
      '前往' +
      d.destination +
      '，' +
      d.startDate +
      ' 出发，' +
      d.endDate +
      ' 返程。';
  } else if (/事由|目的|原因/.test(text)) {
    reply = '草稿内登记的事由是“' + d.purpose + '”。';
  } else if (/提交|报销|申请|进度|办理|确认|核对|草稿|帮我|开始/.test(text)) {
    const missing = Object.values(financeIssues(previous)).join('');
    reply = missing || title + '的信息已齐，请打开草稿核对并确认模拟提交。';
  } else {
    reply =
      '我可以核对这笔' +
      title +
      '的行程、事由、金额' +
      (kind === 'expense' ? '和凭证' : '') +
      '。想先看哪一项？';
  }
  return history(previous, text, reply, token);
}
