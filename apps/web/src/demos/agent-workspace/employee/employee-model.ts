import { hikCases, type HikId } from './hik-model';

function consultationMatter(id: HikId) {
  const item = hikCases[id];
  return {
    title: item.title,
    source: item.person + ' · ' + (id === 'standard' ? '私聊' : item.channel),
    preview: item.initial,
  };
}
export const matters = {
  standard: consultationMatter('standard'),
  policy: consultationMatter('policy'),
  payment: consultationMatter('payment'),
  report: consultationMatter('report'),
  travel: {
    title: '上海出差申请',
    source: '智能提单',
    preview: '准备出差行程和申请草稿',
  },
  expense: {
    title: '上海出差费用报销',
    source: '差旅报销',
    preview: '核对行程、票据和报销草稿',
  },
} as const;
export type MatterId = keyof typeof matters;
export const hikIds = ['standard', 'policy', 'payment', 'report'] as const;
export type ReportPriority = 'report' | 'expense';
export interface MainTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  matter?: MatterId;
  newApplication?: boolean;
  choices?: boolean;
  request?: string;
}
export interface EmployeeState {
  autoReply: boolean;
  priority: ReportPriority;
  draft: string;
  messages: MainTurn[];
  notices: Partial<Record<MatterId, string>>;
}
export const initialEmployee: EmployeeState = {
  autoReply: true,
  priority: 'report',
  draft: '',
  messages: [],
  notices: {},
};
export function isMatter(value: string | null): value is MatterId {
  return value !== null && Object.hasOwn(matters, value);
}
export function matchMatter(text: string): MatterId | undefined {
  if (/报告|费用分析|统计口径|按人数|研发部.*(?:费用|人均|统计)/.test(text))
    return 'report';
  if (/标准|差标|超标|一晚|每晚|酒店.*多少|住宿.*多少/.test(text))
    return 'standard';
  if (/到账|支付|打款|审批完成|付款/.test(text)) return 'payment';
  if (/报告|分析|口径|人均|研发部|按人数/.test(text)) return 'report';
  if (
    /制度|政策|材料要求|报销材料|报销.*(要什么|需要什么|哪些材料|要填什么)|开票日期|交通票/.test(
      text,
    )
  )
    return 'policy';
  if (/报销|凭证|发票|票据/.test(text)) return 'expense';
  if (/提单|申请|出差|行程/.test(text)) return 'travel';
}
export function readEmployee(): EmployeeState {
  try {
    const raw = JSON.parse(
      localStorage.getItem('cx.employee.home.v1') || 'null',
    );
    if (raw && Array.isArray(raw.messages))
      return { ...initialEmployee, ...raw };
  } catch {
    /* The workspace also runs without browser storage. */
  }
  return initialEmployee;
}
export function employeeRoute(hash: string) {
  const query = new URLSearchParams(hash.split('?')[1]);
  const id = query.get('thread');
  return {
    settings: query.get('view') === 'settings',
    matter: isMatter(id) ? id : undefined,
  };
}
