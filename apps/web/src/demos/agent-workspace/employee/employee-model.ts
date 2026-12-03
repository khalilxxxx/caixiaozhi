import { hikCases, type HikId } from './hik-model';
import { isFinanceId, type FinanceId } from './finance-model';

export const hikIds = ['standard', 'policy', 'payment', 'report'] as const;
export type MatterId = FinanceId | HikId;
export type EmployeePanel = MatterId | 'auto-replies';
export type ManagementSection =
  'duties' | 'schedules' | 'memory' | 'connections';
export type ReportPriority = 'report' | 'expense';
export interface MainTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  matter?: MatterId;
  candidates?: MatterId[];
  request?: string;
  resolved?: boolean;
  choices?: boolean;
  newApplication?: boolean;
  autoSummary?: boolean;
  autoIds?: string[];
  card?: boolean;
}
export interface EmployeeState {
  financeDuty: boolean;
  hikDuty: boolean;
  autoReply: boolean;
  memory: string;
  priority: ReportPriority;
  draft: string;
  messages: MainTurn[];
  notices: Partial<Record<MatterId, string>>;
  context?: MatterId;
  reportJob?: { token: string; instruction: string; readyAt: number };
  seenAlerts: string[];
}
export const initialEmployee: EmployeeState = {
  financeDuty: true,
  hikDuty: true,
  autoReply: true,
  memory: '',
  priority: 'report',
  draft: '',
  messages: [],
  notices: {},
  seenAlerts: [],
};
export function isMatter(value: string | null): value is MatterId {
  return !!value && (Object.hasOwn(hikCases, value) || isFinanceId(value));
}
export function matchMatter(text: string): FinanceId | HikId | undefined {
  if (/报告|费用分析|统计口径|按人数|研发部|人均|按部门/.test(text))
    return 'report';
  if (/差标|超标|住宿标准|酒店.*多少|住宿.*多少|一晚能/.test(text))
    return 'standard';
  if (/到账|支付|打款|审批完成|付款/.test(text)) return 'payment';
  if (
    /制度|政策|材料要求|报销材料|报销.*(要什么|需要什么|哪些材料|要填什么)|开票日期|交通票/.test(
      text,
    )
  )
    return 'policy';
  if (/报销|凭证|发票|票据|行程结束/.test(text)) return 'expense';
  if (/提单|申请|出差|行程/.test(text)) return 'travel';
}
const homeKey = 'cx.employee.home.v1';
const homeChanged = 'caixiaozhi-employee-home-changed';
let cachedRaw: string | null | undefined;
let cachedHome = initialEmployee;

export function readEmployee(): EmployeeState {
  try {
    const raw = localStorage.getItem(homeKey);
    if (raw === cachedRaw) return cachedHome;
    cachedRaw = raw;
    const saved = raw ? JSON.parse(raw) : null;
    cachedHome =
      saved && Array.isArray(saved.messages)
        ? {
            ...initialEmployee,
            ...saved,
            seenAlerts: Array.isArray(saved.seenAlerts) ? saved.seenAlerts : [],
          }
        : initialEmployee;
  } catch {
    // Keep the current session available when storage is disabled.
  }
  return cachedHome;
}
export function updateEmployee(
  change: (current: EmployeeState) => EmployeeState,
) {
  const current = readEmployee();
  const next = change(current);
  if (next === current) return;
  cachedHome = next;
  try {
    const raw = JSON.stringify(next);
    localStorage.setItem(homeKey, raw);
    cachedRaw = raw;
  } catch {
    /* The in-memory snapshot remains editable. */
  }
  window.dispatchEvent(new Event(homeChanged));
}
export function subscribeEmployee(listener: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === homeKey || event.key === null) listener();
  };
  window.addEventListener('storage', storage);
  window.addEventListener(homeChanged, listener);
  return () => {
    window.removeEventListener('storage', storage);
    window.removeEventListener(homeChanged, listener);
  };
}
export function employeeRoute(hash: string) {
  const query = new URLSearchParams(hash.split('?')[1]);
  const id = query.get('item') ?? query.get('thread');
  const panel: EmployeePanel | undefined =
    id === 'auto-replies' || isMatter(id) ? id : undefined;
  const section = query.get('manage');
  const settings: ManagementSection | undefined =
    hash.split('?')[0] === '#schedules'
      ? 'schedules'
      : section === 'connections' ||
          section === 'memory' ||
          section === 'schedules'
        ? section
        : section === 'duties' || query.get('view') === 'settings'
          ? 'duties'
          : undefined;
  return { panel, settings };
}
export function employeeHash(
  panel?: EmployeePanel,
  manage?: ManagementSection,
) {
  const query = new URLSearchParams();
  if (panel) query.set('item', panel);
  if (manage) query.set('manage', manage);
  return 'employee' + (query.size ? '?' + query.toString() : '');
}
