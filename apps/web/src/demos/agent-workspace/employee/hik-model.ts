export type HikId = 'standard' | 'policy' | 'payment' | 'report';
export type ClauseId = 'standard' | 'materials' | 'payment';
export interface HikTurn {
  id: string;
  kind: 'incoming' | 'private' | 'answer';
  text: string;
  delivery?: 'pending' | 'sent' | 'private' | 'superseded';
  replyMode?: 'auto' | 'manual';
  sentAt?: string | null;
  questionId?: string;
  reason?: string;
  clause?: ClauseId;
  reportVersion?: number;
  reportView?: { perPerson: boolean; byDepartment: boolean };
  sourceOrder?: number;
  expectsDetails?: boolean;
}
export interface HikReport {
  id: string;
  revision: number;
  perPerson: boolean;
  byDepartment?: boolean;
}
export interface HikState {
  id: HikId;
  turns: HikTurn[];
  forwarded: boolean;
  report?: HikReport;
  tokens: string[];
  instructionResults?: Record<string, string>;
}

export const hikStorageKey = (id: HikId) => `cx.employee.hik.v1.${id}`;
export function readSavedHik(id: HikId): HikState | undefined {
  try {
    const raw = JSON.parse(
      localStorage.getItem(hikStorageKey(id)) || 'null',
    ) as HikState | null;
    if (
      raw &&
      raw.id === id &&
      Array.isArray(raw.turns) &&
      raw.turns.length > 0 &&
      raw.turns.every(
        (turn) =>
          turn &&
          typeof turn.id === 'string' &&
          typeof turn.text === 'string' &&
          ['incoming', 'private', 'answer'].includes(turn.kind),
      )
    )
      return { ...raw, tokens: Array.isArray(raw.tokens) ? raw.tokens : [] };
  } catch {
    /* Browser storage can be disabled. Keep this session usable. */
  }
}

export const hikCases = {
  standard: {
    title: '上海住宿差标',
    person: '陈曦',
    channel: '与陈曦的私聊',
    initial: '下周出差，酒店一晚能订多少？',
    questions: [
      '上海，一个人住。',
      '酒店 650 元一晚，可以报吗？',
      '客户指定了这家酒店，可以特批吗？',
    ],
  },
  policy: {
    title: '住宿与交通报销材料',
    person: '林悦',
    channel: '项目交付群',
    initial: '@吴侠 酒店发票有了，住宿和交通报销还要填什么？',
    questions: [
      '交通票的开票日期能替代出行日期吗？',
      '住宿发票找不到了，可以先报吗？',
    ],
  },
  payment: {
    title: '审批与到账查询',
    person: '周琦',
    channel: '项目交付群',
    initial: '我的报销审批已经完成了，怎么还没到账？',
    questions: ['那我要看什么才能确认到账？', '这笔今天下午能到账吗？'],
  },
  report: {
    title: '研发部差旅费用分析',
    person: '周经理',
    channel: '研发管理群',
    initial: '@吴侠 帮忙汇总一下 11 月研发部的差旅费用，看看各项费用占比。',
    questions: ['把住宿费按人数和人均拆分。'],
  },
} as const;

export const clauses = {
  standard: {
    name: '差旅费用管理办法',
    version: '2026.09',
    article: '第十二条',
    title: '住宿费用',
    text: '上海、北京住宿标准为每人每晚 600 元。费用按实际入住间夜计算，发票金额与住宿期间应相互对应。超标准部分需提供专项说明并按审批权限处理。',
  },
  materials: {
    name: '差旅费用管理办法',
    version: '2026.09',
    article: '第十六条',
    title: '材料要求',
    text: '住宿费用需提供有效发票及入住期间。交通费用应关联出行日期和行程；开票日期不能直接替代费用发生日期。',
  },
  payment: {
    name: '费用报销及票据管理细则',
    version: '2026.08',
    article: '第九条',
    title: '审批与支付',
    text: '报销申请经业务与财务审核后进入资金支付。审批完成不代表已支付，以业务系统支付回执为准。',
  },
} as const;

// A dedicated, itemized November example. Each traveler counts once in the lodging denominator.
const travelRows = [
  { person: '沈一', train: 840, lodging: 1200, local: 168 },
  { person: '陆遥', train: 780, lodging: 1080, local: 124 },
  { person: '赵齐', train: 920, lodging: 1440, local: 150 },
  { person: '周宁', train: 460, lodging: 600, local: 86 },
  { person: '沈一', train: 520, lodging: 960, local: 112 },
  { person: '闻川', train: 280, lodging: 0, local: 64 },
];
export function reportFigures() {
  const totalOf = (field: 'train' | 'lodging' | 'local') =>
    travelRows.reduce((sum, row) => sum + row[field], 0);
  const lodging = totalOf('lodging');
  const lodgingByPerson = Array.from(
    new Set(
      travelRows.filter((row) => row.lodging > 0).map((row) => row.person),
    ),
  ).map((person) => ({
    person,
    amount: travelRows
      .filter((row) => row.person === person)
      .reduce((sum, row) => sum + row.lodging, 0),
  }));
  const byCategory = [
    { label: '住宿费', amount: lodging },
    { label: '城际交通', amount: totalOf('train') },
    { label: '市内交通', amount: totalOf('local') },
  ];
  return {
    total: byCategory.reduce((sum, row) => sum + row.amount, 0),
    byCategory,
    lodging,
    lodgers: lodgingByPerson.length,
    average: lodging / lodgingByPerson.length,
    lodgingByPerson,
    trips: travelRows.length,
  };
}
const money = (value: number) =>
  new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value);
function nextSourceOrder(state: HikState) {
  return (
    Math.max(0, ...state.turns.map((turn, i) => turn.sourceOrder ?? i + 1)) + 1
  );
}
function addTurn(state: HikState, turn: Omit<HikTurn, 'id'>): HikState {
  const order =
    turn.kind === 'incoming' || turn.delivery === 'sent'
      ? { sourceOrder: nextSourceOrder(state) }
      : {};
  return {
    ...state,
    turns: [
      ...state.turns,
      { ...turn, ...order, id: `${state.id}-${state.turns.length + 1}` },
    ],
  };
}
function destinationIn(text: string) {
  // A stated change overrides an earlier city, including destinations absent from the policy.
  const change = [
    ...text.matchAll(
      /(?:换去|改去|改到|换到|改为去|改成去|改在|目的地(?:改成|改为|是|为)?|前往|去|到)\s*([\p{Script=Han}A-Za-z]{2,16})/gu,
    ),
  ].at(-1)?.[1];
  if (change) {
    const city = change
      .split(
        /出差|的酒店|酒店|住宿|入住|办事|开会|可[以不]|要住|住|那边|的话|这边|怎么样|标准|呢|了/,
      )[0]
      ?.replace(/市$/, '');
    if (city && !/哪[里个座]|什么|这[个里]|那[个里]/.test(city)) return city;
  }
  const named = [
    ...text.matchAll(
      /上海|北京|广州|深圳|杭州|苏州|成都|南京|境外|国外|其他城市/g,
    ),
  ].at(-1)?.[0];
  if (named) return named;
  // A colleague can answer the destination question with just a place name.
  const bare =
    /^([\p{Script=Han}]{2,8}?)(?:市)?(?:[。！？?!]?$|[，,]\s*.*(?:人住|个人|合住|一晚|酒店|出差))/u.exec(
      text.trim(),
    )?.[1];
  if (
    bare &&
    !/出差|住|酒店|房|分摊|人|晚|费用|请问|好的|同事|情况|现在|那我|谢谢/.test(
      bare,
    )
  )
    return bare;
}
const chineseNumbers: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};
function quantity(value: string) {
  return Number(value) || chineseNumbers[value] || 1;
}
interface LodgingContext {
  city?: string;
  guests?: number | 'shared';
  price?: number;
  perPerson?: boolean;
  nights?: number;
}
function lodgingContext(state: HikState): LodgingContext {
  const privateQuestion = state.turns.at(-1)?.kind === 'private';
  let context: LodgingContext = {};
  for (const turn of state.turns) {
    if (
      turn.kind !== 'incoming' &&
      !(privateQuestion && turn.kind === 'private')
    )
      continue;
    const text = turn.text;
    const city = destinationIn(text);
    if (city && city !== context.city) context = { city };
    const guests = [
      ...text.matchAll(
        /(\d+|[一二两三四五六七八九十])\s*(?:个)?人|自己住|独住|单住|合住|同住|拼房/g,
      ),
    ];
    // Count is more specific than an immediately adjacent “合住”.
    const lastGuest = guests.at(-1);
    const count =
      lastGuest?.[1] ??
      (/合住|同住|拼房/.test(lastGuest?.[0] ?? '')
        ? guests.at(-2)?.[1]
        : undefined);
    const party = count
      ? quantity(count)
      : lastGuest
        ? /自己住|独住|单住/.test(lastGuest[0])
          ? 1
          : 'shared'
        : undefined;
    if (party !== undefined && party !== context.guests)
      context = {
        ...context,
        guests: party,
        price: undefined,
        perPerson: false,
      };
    const amount = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:元|块)/g)].at(-1);
    if (amount) {
      context.price = Number(amount[1]);
      const prefix = text.slice(0, amount.index);
      context.perPerson =
        /(?:每人|人均|每位)(?:每晚)?(?:分摊|承担|支付|约|是|为|各)?\s*$/.test(
          prefix,
        );
    }
    const nights = [
      ...text.matchAll(/(\d+|[一二两三四五六七八九十])\s*(?:个)?晚/g),
    ].at(-1);
    if (nights?.[1] && !/(?:元|块)\s*$/.test(text.slice(0, nights.index)))
      context.nights = quantity(nights[1]);
  }
  return context;
}
function consultation(
  state: HikState,
  question: string,
): Pick<HikTurn, 'text' | 'clause' | 'reason' | 'expectsDetails'> {
  if (
    /特批|破例|豁免|通融|免批|免说明|不用.{0,6}说明|指定.{0,4}酒店|超标.{0,4}(全额|全报)|丢了|丢失|找不到|没有发票|无票|没[有带拿]票/.test(
      question,
    )
  ) {
    const material = /发票|无票|没[有带拿]票/.test(question);
    return {
      text: material
        ? '住宿报销需要有效发票和入住期间。请先联系酒店补开发票。若无法补开，我会请财务核对可用的补充材料。'
        : '请补充指定酒店的原因和实际费用。超标准部分需要专项说明，并按审批权限处理，我先帮你核对材料。',
      clause: material ? 'materials' : 'standard',
      reason: '涉及例外处理',
    };
  }
  if (
    /到账|到[帐账]|付款|支付|打款|回执/.test(question) ||
    (state.id === 'payment' && !/住宿|差标|交通/.test(question))
  ) {
    const specific =
      /还没到账|几点|什么时候|多久|哪天|今天|明天|下午|保证|查一下|查一查|帮我查|催|具体/.test(
        question,
      );
    return {
      text: specific
        ? '目前只有审批信息，缺少这笔报销的支付回执，无法确认具体到账时间。请补充单号，我帮你核对资金支付记录。'
        : '审批通过后会进入资金支付环节。请在原单的支付记录里查看业务系统的支付回执，凭回执确认是否已付款。',
      clause: 'payment',
      ...(specific ? { reason: '缺少本单支付回执' } : {}),
    };
  }
  if (
    /材料|发票|行程|开票|票据|交通|入住期间/.test(question) ||
    state.id === 'policy'
  ) {
    const dates = /开票|出行日期|行程日期/.test(question);
    return {
      text: dates
        ? '交通费用要关联实际出行日期和行程。请填写实际出行日，开票日期不能直接替代费用发生日期。'
        : '住宿请准备有效发票，并注明实际入住和离店日期。交通请附上对应的出行日期和行程；票面开票日不能直接作为费用发生日。',
      clause: 'materials',
    };
  }
  if (
    /酒店|住宿|差标|标准|一晚|两晚|超多少|报多少|超支|房价|房费|合住|分摊|人均/.test(
      question,
    ) ||
    (state.id === 'standard' &&
      (/超|那.*晚|补充.*说明|自己住|独住|一个人住/.test(question) ||
        !!destinationIn(question)))
  ) {
    const {
      city,
      guests,
      perPerson,
      price,
      nights = 1,
    } = lodgingContext(state);
    if (!city)
      return {
        text: '这次出差去哪个城市、几个人入住？我按目的地帮你核对住宿标准。',
        expectsDetails: true,
      };
    if (city !== '上海' && city !== '北京')
      return {
        text: `手头这条制度只列出上海和北京。${city}的住宿标准需要另行核实，我先请财务核对。`,
        reason: '目的地标准待核实',
        clause: 'standard',
      };
    if (guests !== undefined && guests !== 1 && !perPerson)
      return {
        text: '多人合住时，住宿标准按每人每晚核对。请补充每人每晚分摊的金额或实际分摊依据。',
        expectsDetails: true,
        clause: 'standard',
      };
    if (!price)
      return {
        text: `${city}住宿标准是每人每晚 600 元。${nights > 1 ? `按 ${nights} 晚计算，每人的住宿标准合计 ${money(nights * 600)} 元。` : '报销时按实际入住间夜计算，请保留与入住期间对应的发票。'}`,
        clause: 'standard',
      };
    const excess = Math.max(0, price - 600);
    return {
      ...(excess ? { reason: '涉及超标准费用' } : {}),
      text: `${city}住宿标准是每人每晚 600 元。按每晚 ${money(price)} 元${nights > 1 ? `、${nights} 晚` : ''}计算，${excess ? `${nights > 1 ? '合计' : '每晚'}超出 ${money(excess * nights)} 元。超出部分需提供专项说明，再按审批权限处理。` : '在标准内。请按实际入住间夜报销，并核对发票金额。'}`,
      clause: 'standard',
    };
  }
  return {
    text: '这条消息还缺少可核对的业务信息。请补充想确认的事项，我再整理给同事的答复。',
    reason: '问题需补充',
  };
}
export function reportVersionView(
  state: HikState,
  revision = state.report?.revision ?? 1,
) {
  if (state.report?.revision === revision)
    return {
      revision,
      perPerson: state.report.perPerson,
      byDepartment: !!state.report.byDepartment,
    };
  const archived = state.turns.find(
    (turn) => turn.reportVersion === revision && turn.reportView,
  )?.reportView;
  // Before department grouping, the only possible revision was adding per-person lodging.
  return {
    revision,
    perPerson: archived?.perPerson ?? revision >= 2,
    byDepartment: archived?.byDepartment ?? false,
  };
}
const reportScopeUnavailable =
  /销售部|财务部|运营部|市场部|人事部|上季度|全年|同比|预算|(?<!\d)(?:[1-9]|10|12)\s*月|(?:19|20)(?!26)\d{2}\s*年/;
function reportReadOnly(text: string) {
  const cancelled =
    /(?:不用|不必|无需|不要|先别|暂缓)(?:再|重新)*(?:整理|汇总|生成|统计)/.test(
      text,
    );
  const progress =
    /进度|进展|(?:整理|汇总|生成|统计)(?:好了|好没有|好没|完了|完没|完成了|出来了|得怎么样|到哪|了[吗么没])|(?:是否|有没有)(?:已经)?(?:整理|汇总|生成)|(?:好了|完成了)[吗没么]/.test(
      text,
    );
  const previous =
    /(?:怎么|如何)(?:整理|汇总|生成)|(?:查看|看看|查阅|打开).{0,12}(?:上次|已|之前)(?:经)?(?:整理|汇总|生成)|(?:整理|汇总|生成)的报告(?:在哪|发了吗|什么时间|什么时候)/.test(
      text,
    );
  return cancelled || progress || previous;
}

export function requestsReportGeneration(text: string) {
  return (
    /整理|汇总|生成|分析一下|重新统计/.test(text) &&
    !reportReadOnly(text) &&
    !reportScopeUnavailable.test(text)
  );
}

function reportReply(state: HikState, question: string): HikState {
  const wantsLodging =
    /人均|按人数|按人拆|分人|每人|住宿.{0,10}(人数|拆分|按人)/.test(question);
  const wantsDepartment =
    /按(?:照)?部门|分部门|部门.{0,6}(拆开|拆分|分组|划分)/.test(question);
  if (reportScopeUnavailable.test(question)) {
    return addTurn(state, {
      kind: 'answer',
      delivery: 'private',
      text: '当前明细只覆盖 11 月研发部。请补充其他部门或期间的明细，再调整报告。',
    });
  }
  const old = state.report;
  const changed =
    (wantsLodging && !old?.perPerson) ||
    (wantsDepartment && !old?.byDepartment);
  if (
    reportReadOnly(question) ||
    (old && !changed && !requestsReportGeneration(question))
  ) {
    const sent = state.turns.some(
      (turn) =>
        turn.delivery === 'sent' && turn.reportVersion === old?.revision,
    );
    return addTurn(state, {
      kind: 'answer',
      delivery: 'private',
      text: old
        ? `原报告第 ${old.revision} 版${sent ? '已模拟回传，可查看原消息。' : '已整理好，可以查看并确认是否回传。'}`
        : '目前没有已生成的研发部差旅报告。',
    });
  }
  const report: HikReport = {
    id: old?.id ?? 'rd-travel-202611',
    revision: (old?.revision ?? 0) + 1,
    perPerson: !!old?.perPerson || wantsLodging,
    byDepartment: !!old?.byDepartment || wantsDepartment,
  };
  const previous = state.turns.map((turn) => {
    if (!turn.reportVersion) return turn;
    const reportView =
      turn.reportView ?? reportVersionView(state, turn.reportVersion);
    return {
      ...turn,
      reportView,
      delivery:
        turn.delivery === 'pending' ? ('superseded' as const) : turn.delivery,
    };
  });
  const data = reportFigures();
  const parts = [
    `11 月研发部有 ${data.trips} 笔差旅行程，费用合计 ${money(data.total)} 元，其中住宿费 ${money(data.lodging)} 元。`,
  ];
  if (report.byDepartment)
    parts.push('第二部分按部门列示。现有明细只覆盖研发部。');
  if (report.perPerson)
    parts.push(`住宿涉及 ${data.lodgers} 人，人均 ${money(data.average)} 元。`);
  if (!report.byDepartment && !report.perPerson)
    parts.push('各项费用和占比已整理到报告中。');
  return addTurn(
    { ...state, turns: previous, report },
    {
      kind: 'answer',
      text: parts.join(''),
      reportVersion: report.revision,
      reportView: {
        perPerson: report.perPerson,
        byDepartment: !!report.byDepartment,
      },
      delivery: 'pending',
      reason: '报告待确认',
    },
  );
}
function reply(
  state: HikState,
  question: string,
  autoReply: boolean,
  sentAt: string | null = null,
) {
  if (state.id === 'report') return reportReply(state, question);
  const answer = consultation(state, question);
  const automatic = autoReply && !answer.reason;
  return addTurn(state, {
    kind: 'answer',
    ...answer,
    questionId: state.turns.filter((turn) => turn.kind === 'incoming').at(-1)
      ?.id,
    delivery: automatic ? 'sent' : 'pending',
    ...(automatic ? { replyMode: 'auto', sentAt } : {}),
  });
}
export function createHikThread(
  id: HikId,
  autoReply: boolean,
  autoAccept = true,
): HikState {
  const blank: HikState = {
    id,
    turns: [],
    forwarded: autoAccept && id !== 'payment',
    tokens: [],
  };
  const incoming = addTurn(blank, {
    kind: 'incoming',
    text: hikCases[id].initial,
  });
  return incoming.forwarded
    ? reply(incoming, hikCases[id].initial, autoReply && id !== 'policy')
    : incoming;
}
export function forwardOriginal(state: HikState, _autoReply: boolean) {
  if (state.forwarded) return state;
  const lastQuestion = state.turns
    .filter((turn) => turn.kind === 'incoming')
    .at(-1);
  return reply(
    { ...state, forwarded: true },
    lastQuestion?.text ?? hikCases[state.id].initial,
    false,
  );
}
export function receiveQuestion(
  state: HikState,
  raw: string,
  autoReply: boolean,
  autoAccept = true,
  eventId?: string,
) {
  const text = raw.trim();
  const token = eventId ? 'incoming:' + eventId : undefined;
  if (!text || (token && state.tokens.includes(token))) return state;
  const received = token
    ? { ...state, tokens: [...state.tokens, token] }
    : state;
  const next = addTurn(received, { kind: 'incoming', text });
  return state.forwarded
    ? reply(next, text, autoReply && autoAccept, new Date().toISOString())
    : next;
}
export function askPrivately(
  state: HikState,
  raw: string,
  autoReply: boolean,
  token?: string,
) {
  const text = raw.trim();
  if (!text || (token && state.tokens.includes(token))) return state;
  const next = addTurn(
    { ...state, tokens: token ? [...state.tokens, token] : state.tokens },
    { kind: 'private', text },
  );
  if (!next.forwarded) {
    if (
      /转交|交给小智|接手|帮我(?:处理|回复|准备|整理|生成)|请(?:处理|回复)/.test(
        text,
      )
    )
      return forwardOriginal(next, autoReply);
    return addTurn(next, {
      kind: 'answer',
      delivery: 'private',
      text: '这条原消息尚未转交。需要我拟稿时，请选择“转交给小智”。',
    });
  }
  if (/确认(?:回传|发送)|直接(?:回传|发送|发给)|请(?:回传|发送)给/.test(text))
    return addTurn(next, {
      kind: 'answer',
      delivery: 'private',
      text: next.turns.some((turn) => turn.delivery === 'pending')
        ? '请在事项详情核对接收对象和待发送内容，再确认模拟回传。'
        : '当前没有待回传的草稿，可在原消息中查看已回传的内容。',
    });
  if (next.id === 'report') return reportReply(next, text);
  const polite = /客气|礼貌|委婉|语气柔和|语气温和/.test(text);
  const replacement = text
    .match(
      /(?:把?回复|答复|措辞|文字|内容)?(?:改成|改为|写成|替换成|替换为)[：:\s]*[“「"](.+?)[”」"]/s,
    )?.[1]
    ?.trim();
  if (polite || replacement) {
    const pending = next.turns
      .filter((turn) => turn.delivery === 'pending')
      .at(-1);
    const prior =
      pending ??
      sourceMessages(next)
        .filter((turn) => turn.delivery === 'sent')
        .at(-1);
    if (!prior)
      return addTurn(next, {
        kind: 'answer',
        delivery: 'private',
        text: '还没有可修改的回复草稿。请先转交需要回复的原消息。',
      });
    const wording =
      replacement ??
      (prior.text.startsWith('您好，')
        ? prior.text
        : `您好，${prior.text.replaceAll('你', '您')}谢谢。`);
    const updated = pending
      ? editReply(next, pending.id, wording)
      : addTurn(next, {
          kind: 'answer',
          text: wording,
          clause: prior.clause,
          delivery: 'pending',
          reason: '补充回复待确认',
        });
    return addTurn(updated, {
      kind: 'answer',
      delivery: 'private',
      text: pending
        ? '回复草稿已调整，原消息保持原样。请核对措辞后再回传。'
        : '上一条回复已模拟回传。新的补充回复已拟好，等待你核对。',
    });
  }
  const answer = consultation(next, text);
  if (/拟[一个条份]*回复|拟[一条句个]*答复|草拟|起草回复|回复写成/.test(text))
    return addTurn(next, { kind: 'answer', ...answer, delivery: 'pending' });
  return addTurn(next, { kind: 'answer', ...answer, delivery: 'private' });
}
export function editReply(state: HikState, id: string, text: string) {
  if (!text.trim()) return state;
  return {
    ...state,
    turns: state.turns.map((turn) =>
      turn.id === id && turn.delivery === 'pending'
        ? {
            ...turn,
            text: text.trim(),
            expectsDetails: turn.text === text.trim() && turn.expectsDetails,
          }
        : turn,
    ),
  };
}
export function acceptReply(state: HikState, id: string) {
  if (
    !state.turns.some((turn) => turn.id === id && turn.delivery === 'pending')
  )
    return state;
  return {
    ...state,
    turns: state.turns.map((turn) =>
      turn.id === id
        ? {
            ...turn,
            delivery: 'sent' as const,
            replyMode: 'manual' as const,
            sentAt: new Date().toISOString(),
            sourceOrder: nextSourceOrder(state),
          }
        : turn,
    ),
  };
}
export function sourceMessages(state: HikState) {
  return state.turns
    .flatMap((turn, index) =>
      turn.kind === 'incoming' ||
      (turn.kind === 'answer' && turn.delivery === 'sent')
        ? [{ ...turn, sourceOrder: turn.sourceOrder ?? index + 1 }]
        : [],
    )
    .sort((a, b) => a.sourceOrder - b.sourceOrder);
}

/** Shared by the conversation, work view and expanded thread. */
export function persistHik(state: HikState) {
  localStorage.setItem(hikStorageKey(state.id), JSON.stringify(state));
  if (typeof window !== 'undefined')
    window.dispatchEvent(
      new CustomEvent('caixiaozhi-employee-matter-changed', {
        detail: state.id,
      }),
    );
}
export function applyHikInstruction(
  id: HikId,
  text: string,
  token: string,
  autoReply: boolean,
  autoAccept = true,
): string {
  const current =
    readSavedHik(id) ?? createHikThread(id, autoReply, autoAccept);
  if (!token || !text.trim()) return '请说明需要小智处理的内容。';
  if (current.tokens.includes(token))
    return Object.hasOwn(current.instructionResults ?? {}, token)
      ? current.instructionResults![token]!
      : '这条指令已关联到原事项。';
  const updated = askPrivately(current, text, autoReply, token);
  const last = updated.turns.at(-1);
  const result = last?.reportVersion
    ? `研发部差旅报告已更新至第 ${last.reportVersion} 版。${last.text}请核对后回传。`
    : last?.delivery === 'pending'
      ? `给${hikCases[id].person}的回复草稿已整理，等待你核对。`
      : (last?.text ?? '已关联到原事项。');
  try {
    persistHik({
      ...updated,
      instructionResults: { ...updated.instructionResults, [token]: result },
    });
  } catch {
    return '浏览器未能保存本次修改，请检查可用空间后重试。';
  }
  return result;
}

export function initializeHikSources(
  autoReply: boolean,
  autoAccept = true,
): void {
  for (const id of Object.keys(hikCases) as HikId[]) {
    if (!readSavedHik(id)) {
      try {
        localStorage.setItem(
          hikStorageKey(id),
          JSON.stringify(createHikThread(id, autoReply, autoAccept)),
        );
      } catch {
        return;
      }
    }
  }
}

export interface HikAutoReply {
  id: string;
  matter: HikId;
  sentAt: string | null;
  person: string;
  channel: string;
  question: string;
  text: string;
  basis: string;
  replyMode: 'auto';
}

export function readAutoReplies(): HikAutoReply[] {
  const records: HikAutoReply[] = [];
  for (const matter of Object.keys(hikCases) as HikId[]) {
    const thread = readSavedHik(matter);
    if (!thread) continue;
    const incoming = new Map<string, string>();
    const { person, channel } = hikCases[matter];
    let previousQuestion = '';
    for (const turn of thread.turns) {
      if (turn.kind === 'incoming') {
        incoming.set(turn.id, turn.text);
        previousQuestion = turn.text;
      }
      if (
        turn.kind !== 'answer' ||
        turn.delivery !== 'sent' ||
        turn.replyMode !== 'auto'
      )
        continue;
      const clause = turn.clause && clauses[turn.clause];
      const parsed =
        typeof turn.sentAt === 'string' ? Date.parse(turn.sentAt) : NaN;
      records.push({
        id: matter + ':' + turn.id,
        matter,
        person,
        channel,
        replyMode: 'auto',
        question: turn.questionId
          ? (incoming.get(turn.questionId) ?? '')
          : previousQuestion,
        text: turn.text,
        basis: clause
          ? `《${clause.name}》${clause.article}（${clause.version} 版）。${clause.text}`
          : turn.expectsDetails
            ? '原咨询缺少核定住宿标准所需的目的地或入住信息，已向同事询问。'
            : '',
        sentAt: Number.isFinite(parsed) ? new Date(parsed).toISOString() : null,
      });
    }
  }
  return records.sort((a, b) => (b.sentAt ?? '').localeCompare(a.sentAt ?? ''));
}
