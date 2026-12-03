import { useSyncExternalStore } from 'react';
import { createBlankExpense, type SubmissionDraft } from './submission-model';

export type DigitalEmployeeTab =
  'overview' | 'duties' | 'inbox' | 'memory' | 'grants';

export type DutyCategory =
  'finance_personal' | 'hiklink' | 'approval_collab' | 'scheduled';

export type DutyTriggerType = 'event' | 'schedule' | 'hybrid';

export type DutyEventTriggerId =
  | 'trip_ended'
  | 'invoice_uploaded'
  | 'claim_returned'
  | 'hiklink_message'
  | 'preaudit_issue'
  | 'collab_returned';

export type DutyScheduleFrequency = 'daily' | 'weekdays' | 'weekly';

export const DUTY_EVENT_OPTIONS: readonly {
  id: DutyEventTriggerId;
  label: string;
}[] = [
  { id: 'trip_ended', label: '差旅行程结束' },
  { id: 'invoice_uploaded', label: '发票上传未关联' },
  { id: 'claim_returned', label: '单据退回待补料' },
  { id: 'hiklink_message', label: 'HIKLINK 授权消息' },
  { id: 'preaudit_issue', label: '待审预审异常' },
  { id: 'collab_returned', label: '补料材料回传' },
] as const;

export const DUTY_WEEKDAYS = [
  '一',
  '二',
  '三',
  '四',
  '五',
  '六',
  '日',
] as const;

export function formatDutyTrigger(input: {
  triggerType: DutyTriggerType;
  eventTriggers?: DutyEventTriggerId[];
  scheduleFrequency?: DutyScheduleFrequency;
  scheduleTime?: string;
  scheduleWeekdays?: number[];
}): {
  triggerPrimary: string;
  triggerSecondary: string;
  triggerLabel: string;
  schedulePlan?: string;
} {
  const time = input.scheduleTime || '09:00';
  const freq = input.scheduleFrequency || 'daily';
  const days = (input.scheduleWeekdays ?? [1]).filter((d) => d >= 1 && d <= 7);
  const schedulePlan =
    freq === 'daily'
      ? `每天 ${time}`
      : freq === 'weekdays'
        ? `工作日 ${time}`
        : `每周${days.map((d) => DUTY_WEEKDAYS[d - 1]).join('、') || '一'} ${time}`;

  const eventLabels = (input.eventTriggers ?? [])
    .map((id) => DUTY_EVENT_OPTIONS.find((item) => item.id === id)?.label)
    .filter((v): v is string => Boolean(v));
  const eventSummary = eventLabels.length
    ? eventLabels.join(' / ')
    : '业务事件触发';

  if (input.triggerType === 'schedule') {
    return {
      triggerPrimary: schedulePlan,
      triggerSecondary: '定期巡检 · 北京时间',
      triggerLabel: `${schedulePlan} 定期巡检`,
      schedulePlan,
    };
  }
  if (input.triggerType === 'event') {
    return {
      triggerPrimary: eventSummary,
      triggerSecondary: '事件实时触发',
      triggerLabel: eventSummary,
    };
  }
  return {
    triggerPrimary: eventSummary,
    triggerSecondary: `${schedulePlan} 复查`,
    triggerLabel: `${eventSummary} · ${schedulePlan} 复查`,
    schedulePlan,
  };
}

export type GrantableActionId =
  | 'read_business_data'
  | 'prepare_submission_draft'
  | 'generate_analysis_report'
  | 'draft_hiklink_reply'
  | 'send_standard_query_reply'
  | 'send_collab_supplement_request'
  | 'run_preaudit';

export type LockedActionId =
  | 'submit_official_claim'
  | 'decide_work_approval'
  | 'send_commitment_or_sensitive_reply';

export interface ActionMeta {
  id: GrantableActionId;
  label: string;
  description: string;
  risk: 'low' | 'medium';
}

export interface LockedActionMeta {
  id: LockedActionId;
  label: string;
  scope: string;
  reason: string;
}

export const GRANTABLE_ACTIONS: readonly ActionMeta[] = [
  {
    id: 'read_business_data',
    label: '查询授权业务数据',
    description: '读取本人单据、未报销票据、待审任务及已授权部门费用台账',
    risk: 'low',
  },
  {
    id: 'prepare_submission_draft',
    label: '自动准备报销草稿',
    description: '出差结束或识别未用票据后创建可编辑报销草稿并校验缺项',
    risk: 'low',
  },
  {
    id: 'generate_analysis_report',
    label: '生成费用分析报告',
    description: '按授权部门口径汇总台账、生成对比结论与图表摘要',
    risk: 'low',
  },
  {
    id: 'draft_hiklink_reply',
    label: '起草 HIKLINK 回复建议',
    description: '结合业务结果与个人表达偏好起草回复，等待本人核对',
    risk: 'low',
  },
  {
    id: 'send_standard_query_reply',
    label: '标准制度与进度代答',
    description: '在校验接收人权限后，仅就公开制度或本人单据状态自动回复',
    risk: 'medium',
  },
  {
    id: 'run_preaudit',
    label: '执行与重跑单据预审',
    description: '按公司与个人规则检查待审单据并在补料回传后自动重审',
    risk: 'low',
  },
  {
    id: 'send_collab_supplement_request',
    label: '发起结构化补料请求',
    description: '发现待审单据缺附件时向申请人数字员工发送缺失材料清单',
    risk: 'medium',
  },
] as const;

export const SERVER_LOCKED_ACTIONS: readonly LockedActionMeta[] = [
  {
    id: 'submit_official_claim',
    label: '提交正式报销与差旅申请',
    scope: '智能提单 · 费用报销 / 差旅申请',
    reason: '涉及正式业务入账与审批流转，服务端固定要求本人核对确认后提交。',
  },
  {
    id: 'decide_work_approval',
    label: '正式审批通过或退回单据',
    scope: '我的工作 · 审批办理',
    reason: '涉及审批责任归属与版本确认，服务端固定要求本人显式决策。',
  },
  {
    id: 'send_commitment_or_sensitive_reply',
    label: '对外发送含工作承诺或部门敏感数据的回复',
    scope: 'HIKLINK 协同通道',
    reason: '须由本人核对口径并经服务端校验接收人数据权限，禁止静默外发。',
  },
] as const;

export function actionLabel(id: GrantableActionId): string {
  return GRANTABLE_ACTIONS.find((item) => item.id === id)?.label ?? id;
}

export function actionDescription(id: GrantableActionId): string {
  return GRANTABLE_ACTIONS.find((item) => item.id === id)?.description ?? '';
}

export interface DutyExecutionRecord {
  id: string;
  trigger: 'event' | 'scheduled' | 'manual' | 'simulated';
  status:
    'completed' | 'awaiting_confirmation' | 'blocked_by_policy' | 'failed';
  startedAt: number;
  summary: string;
}

export interface DutyItem {
  id: string;
  name: string;
  category: DutyCategory;
  icon?: string;
  triggerType: DutyTriggerType;
  triggerLabel: string;
  triggerPrimary?: string;
  triggerSecondary?: string;
  eventTriggers?: DutyEventTriggerId[];
  scheduleFrequency?: DutyScheduleFrequency;
  scheduleTime?: string;
  scheduleWeekdays?: number[];
  schedulePlan?: string;
  goalSummary: string;
  grantedActions: GrantableActionId[];
  enabled: boolean;
  builtIn?: boolean;
  lastRunAt: number | null;
  lastStatus: DutyExecutionRecord['status'] | 'idle';
  runs: DutyExecutionRecord[];
}

export type ProposalStoryKind =
  | 'travel_reimbursement'
  | 'unused_invoice'
  | 'hiklink_task'
  | 'collab_supplement';

export interface ProposalBreakdownRow {
  label: string;
  amount: string;
}

export interface ProposalItem {
  id: string;
  dutyId: string;
  dutyName: string;
  storyKind: ProposalStoryKind;
  title: string;
  summary: string;
  meta: string;
  amountLabel?: string;
  sourceLabel: string;
  badgeText: string;
  badgeTone: 'amber' | 'blue' | 'green' | 'red' | 'neutral';
  status: 'pending' | 'deferred' | 'confirmed' | 'dismissed';
  createdAt: number;
  updatedAt: number;
  primaryActionLabel: string;
  targetKind: 'submission' | 'hiklink' | 'collab' | 'audit';
  targetId: string;
  breakdown?: ProposalBreakdownRow[];
  missingNote?: string;
}

export interface HiklinkMetricRow {
  label: string;
  value: string;
  delta?: string;
  share?: number;
}

export interface HiklinkMessageItem {
  id: string;
  proposalId: string;
  senderName: string;
  senderRole: string;
  senderDepartment: string;
  channelType: 'dm' | 'group';
  channelName: string;
  receivedAt: number;
  content: string;
  permissionStatus: 'passed' | 'restricted';
  permissionNote: string;
  recognizedTitle: string;
  deadlineLabel: string;
  steps: { label: string; done: boolean }[];
  deliverableTitle: string;
  dataSourceLabel: string;
  metrics: HiklinkMetricRow[];
  topDrivers: { name: string; amount: string; share: number }[];
  replyDraft: string;
  conciseReplyDraft: string;
  replyStatus:
    'pending_review' | 'sent_simulated' | 'blocked_restricted' | 'dismissed';
  sentAt?: number;
  chatPrompt: string;
}

export interface CollabRequestItem {
  id: string;
  proposalId: string;
  workDocumentId: string;
  documentTitle: string;
  applicantName: string;
  applicantDepartment: string;
  amountLabel: string;
  missingItems: string[];
  requestNote: string;
  status:
    'draft_pending' | 'sent_waiting' | 'returned_rereviewed' | 'completed';
  updatedAt: number;
  sentAt?: number;
  returnedAt?: number;
  returnedAttachments: { name: string; summary: string; receivedAt: string }[];
  beforeReview: { score: number; statusLabel: string; issue: string };
  afterReview?: { score: number; statusLabel: string; conclusion: string };
}

export type MemoryCategory =
  'habit' | 'communication' | 'data_scope' | 'experience' | 'collaboration';

export const MEMORY_CATEGORIES: readonly {
  id: MemoryCategory;
  label: string;
}[] = [
  { id: 'habit', label: '工作习惯' },
  { id: 'communication', label: '沟通偏好' },
  { id: 'data_scope', label: '数据口径' },
  { id: 'experience', label: '业务经验' },
  { id: 'collaboration', label: '协作关系' },
] as const;

export function memoryCategoryLabel(category: MemoryCategory): string {
  return (
    MEMORY_CATEGORIES.find((item) => item.id === category)?.label ?? category
  );
}

export interface PersonalMemoryItem {
  id: string;
  category: MemoryCategory;
  title: string;
  content: string;
  source: 'manual' | 'chat_confirmed';
  enabled: boolean;
  hitCount: number;
  updatedAt: number;
}

export interface PendingMemoryItem {
  id: string;
  category: MemoryCategory;
  title: string;
  content: string;
  sourceLabel: string;
  createdAt: number;
}

export interface ActivityLogItem {
  id: string;
  time: number;
  dutyName: string;
  text: string;
  tone: 'blue' | 'green' | 'amber' | 'red' | 'neutral';
  targetKind?: 'submission' | 'hiklink' | 'collab' | 'audit' | 'memory';
  targetId?: string;
}

export interface DigitalEmployeeState {
  profile: {
    employeeId: string;
    name: string;
    title: string;
    department: string;
    company: string;
    baseCity: string;
    paused: boolean;
    lastScanAt: number;
  };
  duties: DutyItem[];
  proposals: ProposalItem[];
  hiklinkMessages: HiklinkMessageItem[];
  collaborations: CollabRequestItem[];
  memories: PersonalMemoryItem[];
  pendingMemories: PendingMemoryItem[];
  activities: ActivityLogItem[];
  completedWeekCount: number;
}

export type MemoryValidationResult =
  | { ok: true }
  | {
      ok: false;
      code:
        'EMPTY' | 'RULE_THRESHOLD_REQUIRES_RULE' | 'SENSITIVE_SECRET_BLOCKED';
      message: string;
      destination?: string;
    };

/** Mirror 5173 server boundary guard: compliance thresholds belong in Rule Center, never in personal memory. */
export function validatePersonalMemoryInput(
  title: string,
  content: string,
): MemoryValidationResult {
  const combined = `${title.trim()} ${content.trim()}`.trim();
  if (!title.trim() || !content.trim()) {
    return { ok: false, code: 'EMPTY', message: '请填写记忆标题与具体内容。' };
  }
  if (
    /(api[_ -]?key|access[_ -]?token|secret|password|密码|口令|密钥|银行卡号)\s*[:：=]?|\b\d{16,19}\b/i.test(
      combined,
    )
  ) {
    return {
      ok: false,
      code: 'SENSITIVE_SECRET_BLOCKED',
      message: '个人记忆不能保存口令、密钥、令牌或完整银行卡号。',
    };
  }
  if (
    /(超过|超出|低于|阈值|限额|审核|预审|拦截|阻断|报销标准|审批条件).{0,20}(\d|元|金额|餐饮|住宿)|\d.{0,12}(元|费用|间夜).{0,16}(提醒|关注|风险|审批|拦截|阻断)/i.test(
      combined,
    )
  ) {
    return {
      ok: false,
      code: 'RULE_THRESHOLD_REQUIRES_RULE',
      message:
        '金额阈值或审核拦截条件不能保存为个人记忆，请前往规则中心配置个人规则。',
      destination: '#rules',
    };
  }
  return { ok: true };
}

export function readDigitalEmployeeTab(hash: string): DigitalEmployeeTab {
  const clean = hash.replace(/^#/, '');
  const [route, queryStr] = clean.split('?');
  if (route === 'schedules') return 'duties';
  const tab = new URLSearchParams(queryStr ?? '').get('tab');
  if (
    tab === 'overview' ||
    tab === 'duties' ||
    tab === 'inbox' ||
    tab === 'memory' ||
    tab === 'grants'
  ) {
    return tab;
  }
  return 'overview';
}

export function readDigitalEmployeeDutyScope(
  hash: string,
): 'all' | 'continuous' | 'scheduled' | 'paused' {
  const clean = hash.replace(/^#/, '');
  const [route, queryStr] = clean.split('?');
  if (route === 'schedules') return 'scheduled';
  const scope = new URLSearchParams(queryStr ?? '').get('scope');
  if (scope === 'continuous' || scope === 'scheduled' || scope === 'paused') {
    return scope;
  }
  return 'all';
}

export function buildDelegateExpenseDraft(
  targetId: string,
): { draft: SubmissionDraft; notice: string } | null {
  if (targetId === 'expense-delegate-shanghai') {
    const train = createBlankExpense('long-distance');
    train.id = 'de-sh-exp-train';
    train.name = '沪杭往返高铁';
    train.amount = '292.00';
    train.reason = '杭州往返上海参加客户产品验收';
    train.tripId = 'TA-20261113-015';
    train.departureDate = '2026-11-17';
    train.arrivalDate = '2026-11-18';
    train.departureCity = '杭州';
    train.arrivalCity = '上海';
    train.transport = '火车-二等座';
    train.generated = true;
    train.files = [
      {
        id: 'de-sh-file-train',
        name: '沪杭往返电子客票_1117-1118.pdf',
        size: 96240,
        type: 'application/pdf',
      },
    ];

    const hotel = createBlankExpense('hotel');
    hotel.id = 'de-sh-exp-hotel';
    hotel.name = '上海虹桥商务酒店';
    hotel.amount = '960.00';
    hotel.reason = '上海客户验收期间住宿（1晚）';
    hotel.checkIn = '2026-11-17';
    hotel.checkOut = '2026-11-18';
    hotel.city = '上海';
    hotel.rooms = '1';
    hotel.nights = '1';
    hotel.rental = '否';
    hotel.generated = true;
    hotel.files = [
      {
        id: 'de-sh-file-hotel',
        name: '上海虹桥商务酒店住宿发票.pdf',
        size: 158420,
        type: 'application/pdf',
      },
    ];

    const taxi = createBlankExpense('taxi');
    taxi.id = 'de-sh-exp-taxi';
    taxi.name = '上海客户现场往返接驳';
    taxi.amount = '312.00';
    taxi.reason = '虹桥站、酒店与客户现场往返接驳（待补 1 份回程发票）';
    taxi.date = '2026-11-18';
    taxi.transport = '网约车';
    taxi.generated = true;
    taxi.files = [
      {
        id: 'de-sh-file-taxi',
        name: '上海网约车行程单_去程.pdf',
        size: 84110,
        type: 'application/pdf',
      },
    ];

    const draft: SubmissionDraft = {
      id: 'expense-delegate-shanghai',
      type: 'expense',
      title: '上海客户验收差旅报销',
      applicant: '吴侠',
      department: '财务部',
      paymentCompany: '华川科技',
      travelType: '普通差旅',
      purpose: '上海客户产品验收及交付。',
      applicationId: 'TA-20261113-015',
      legs: [
        {
          id: 'de-sh-leg-1',
          departureCity: '杭州',
          arrivalCity: '上海',
          departureDate: '2026-11-17',
          arrivalDate: '2026-11-17',
          transport: '火车-二等座',
        },
        {
          id: 'de-sh-leg-2',
          departureCity: '上海',
          arrivalCity: '杭州',
          departureDate: '2026-11-18',
          arrivalDate: '2026-11-18',
          transport: '火车-二等座',
          isReturn: true,
        },
      ],
      activities: [],
      activityMode: 'optional',
      companions: [],
      expenses: [train, hotel, taxi],
      files: [
        {
          id: 'de-sh-file-itinerary',
          name: '上海客户验收出差行程单.pdf',
          size: 74200,
          type: 'application/pdf',
        },
      ],
      subsidyCents: 30000,
      materialIds: [
        'de-sh-file-train',
        'de-sh-file-hotel',
        'de-sh-file-taxi',
        'de-sh-file-itinerary',
      ],
      version: 1,
      savedAt: '数字员工草稿',
      status: 'draft',
    };
    return {
      draft,
      notice:
        '数字员工草稿（本地合成数据）· 已关联 TA-20261113-015 与 4 份行程材料，缺少 1 份市内交通发票；当前尚未提交。',
    };
  }

  if (targetId === 'expense-delegate-nanjing') {
    const train = createBlankExpense('long-distance');
    train.id = 'de-nj-exp-train';
    train.name = '杭宁往返高铁';
    train.amount = '360.00';
    train.reason = '杭州往返南京客户调研';
    train.tripId = 'TA-20261120-021';
    train.departureDate = '2026-11-24';
    train.arrivalDate = '2026-11-25';
    train.departureCity = '杭州';
    train.arrivalCity = '南京';
    train.transport = '火车-二等座';
    train.generated = true;
    train.files = [
      {
        id: 'de-nj-file-train',
        name: '杭宁往返电子客票_1124-1125.pdf',
        size: 91200,
        type: 'application/pdf',
      },
    ];

    const hotel = createBlankExpense('hotel');
    hotel.id = 'de-nj-exp-hotel';
    hotel.name = '南京河西商务酒店';
    hotel.amount = '680.00';
    hotel.reason = '南京客户调研期间住宿（1晚）';
    hotel.checkIn = '2026-11-24';
    hotel.checkOut = '2026-11-25';
    hotel.city = '南京';
    hotel.rooms = '1';
    hotel.nights = '1';
    hotel.rental = '否';
    hotel.generated = true;
    hotel.files = [
      {
        id: 'de-nj-file-hotel',
        name: '南京河西商务酒店住宿发票.pdf',
        size: 132400,
        type: 'application/pdf',
      },
    ];

    const taxi = createBlankExpense('taxi');
    taxi.id = 'de-nj-exp-taxi';
    taxi.name = '南京市内交通';
    taxi.amount = '180.00';
    taxi.reason = '南京南站与客户调研现场往返';
    taxi.date = '2026-11-25';
    taxi.transport = '网约车';
    taxi.generated = true;
    taxi.files = [
      {
        id: 'de-nj-file-taxi',
        name: '南京网约车电子发票.pdf',
        size: 72100,
        type: 'application/pdf',
      },
    ];

    const draft: SubmissionDraft = {
      id: 'expense-delegate-nanjing',
      type: 'expense',
      title: '南京客户调研差旅报销',
      applicant: '吴侠',
      department: '财务部',
      paymentCompany: '华川科技',
      travelType: '普通差旅',
      purpose: '南京重点客户年度财务需求调研及回访。',
      applicationId: 'TA-20261120-021',
      legs: [
        {
          id: 'de-nj-leg-1',
          departureCity: '杭州',
          arrivalCity: '南京',
          departureDate: '2026-11-24',
          arrivalDate: '2026-11-24',
          transport: '火车-二等座',
        },
        {
          id: 'de-nj-leg-2',
          departureCity: '南京',
          arrivalCity: '杭州',
          departureDate: '2026-11-25',
          arrivalDate: '2026-11-25',
          transport: '火车-二等座',
          isReturn: true,
        },
      ],
      activities: [],
      activityMode: 'optional',
      companions: [],
      expenses: [train, hotel, taxi],
      files: [],
      subsidyCents: 20000,
      materialIds: ['de-nj-file-train', 'de-nj-file-hotel', 'de-nj-file-taxi'],
      version: 1,
      savedAt: '数字员工草稿',
      status: 'draft',
    };
    return {
      draft,
      notice:
        '数字员工草稿（本地合成数据）· 已关联 3 份电子票据，建议核对住宿入住日期后提交；当前尚未提交。',
    };
  }

  return null;
}

const STORAGE_KEY = 'cx.agent.digital-employee.ui.v2';
const CHANGE_EVENT = 'caixiaozhi-digital-employee-change';

function minutesAgo(mins: number): number {
  return Date.now() - mins * 60_000;
}

export function createInitialDigitalEmployeeState(): DigitalEmployeeState {
  return {
    profile: {
      employeeId: 'local-wuxia',
      name: '吴侠',
      title: '财务部主管',
      department: '财务部',
      company: '华川科技',
      baseCity: '杭州',
      paused: false,
      lastScanAt: minutesAgo(6),
    },
    completedWeekCount: 12,
    duties: [
      {
        id: 'duty-travel-reimburse',
        name: '个人差旅与报销管理',
        category: 'finance_personal',
        icon: 'plane',
        triggerType: 'hybrid',
        eventTriggers: ['trip_ended'],
        scheduleFrequency: 'daily',
        scheduleTime: '09:00',
        triggerPrimary: '差旅行程结束',
        triggerSecondary: '每日 09:00 复查',
        triggerLabel: '差旅行程结束 · 每日 09:00 复查',
        schedulePlan: '每天 09:00',
        goalSummary:
          '监测已审批差旅行程结束状态，自动匹配票据并准备报销草稿，提醒缺失发票及逾期风险。',
        grantedActions: ['read_business_data', 'prepare_submission_draft'],
        enabled: true,
        builtIn: true,
        lastRunAt: minutesAgo(38),
        lastStatus: 'awaiting_confirmation',
        runs: [
          {
            id: 'run-tr-1',
            trigger: 'event',
            status: 'awaiting_confirmation',
            startedAt: minutesAgo(38),
            summary:
              '检测到上海客户验收差旅（TA-20261113-015）已结束，已准备报销草稿 ¥1,864.00（待补 1 份市内交通发票）。',
          },
          {
            id: 'run-tr-2',
            trigger: 'scheduled',
            status: 'completed',
            startedAt: minutesAgo(1440),
            summary: '巡检 3 笔在途个人单据，无新增到期提醒。',
          },
        ],
      },
      {
        id: 'duty-unused-invoices',
        name: '未报销发票与退回单据跟踪',
        category: 'finance_personal',
        icon: 'file',
        triggerType: 'hybrid',
        eventTriggers: ['invoice_uploaded', 'claim_returned'],
        scheduleFrequency: 'weekdays',
        scheduleTime: '18:00',
        triggerPrimary: '发票上传 / 单据退回',
        triggerSecondary: '工作日 18:00 复查',
        triggerLabel: '发票上传 / 单据退回 · 工作日 18:00 复查',
        schedulePlan: '工作日 18:00',
        goalSummary:
          '持续识别已上传但尚未关联报销单的发票，跟踪已退回单据的补料进度，避免临近报销时限遗漏。',
        grantedActions: ['read_business_data', 'prepare_submission_draft'],
        enabled: true,
        builtIn: true,
        lastRunAt: minutesAgo(95),
        lastStatus: 'completed',
        runs: [
          {
            id: 'run-inv-1',
            trigger: 'event',
            status: 'completed',
            startedAt: minutesAgo(95),
            summary:
              '发现北京客户拜访报销（EX-20261116-018）已退回待补住宿发票，已同步标记关注。',
          },
        ],
      },
      {
        id: 'duty-hiklink-copilot',
        name: 'HIKLINK 工作消息协理',
        category: 'hiklink',
        icon: 'chat',
        triggerType: 'event',
        eventTriggers: ['hiklink_message'],
        triggerPrimary: 'HIKLINK 授权消息',
        triggerSecondary: '实时监听 · 本地模拟通道',
        triggerLabel: 'HIKLINK 授权消息',
        goalSummary:
          '识别授权对话中的财务问数与分析任务，在校验接收人数据权限后生成台账分析与回复草稿，供本人核对发送。',
        grantedActions: [
          'read_business_data',
          'generate_analysis_report',
          'draft_hiklink_reply',
        ],
        enabled: true,
        builtIn: true,
        lastRunAt: minutesAgo(14),
        lastStatus: 'awaiting_confirmation',
        runs: [
          {
            id: 'run-hl-1',
            trigger: 'event',
            status: 'awaiting_confirmation',
            startedAt: minutesAgo(14),
            summary:
              '承接财务总监张伟 HIKLINK 私聊任务：研发部 11 月差旅费用分析已生成，回复草稿待核对。',
          },
        ],
      },
      {
        id: 'duty-approval-collab',
        name: '审单异常与补料协同',
        category: 'approval_collab',
        icon: 'shield',
        triggerType: 'event',
        eventTriggers: ['preaudit_issue', 'collab_returned'],
        triggerPrimary: '待审预审异常 / 补料回传',
        triggerSecondary: '事件实时触发',
        triggerLabel: '待审预审异常 / 补料回传',
        goalSummary:
          '发现待审报销单缺失关键业务证明时起草结构化补料请求；收到申请人数字员工回传材料后自动重新预审并汇总审批依据。',
        grantedActions: [
          'read_business_data',
          'run_preaudit',
          'send_collab_supplement_request',
        ],
        enabled: true,
        builtIn: true,
        lastRunAt: minutesAgo(26),
        lastStatus: 'awaiting_confirmation',
        runs: [
          {
            id: 'run-col-1',
            trigger: 'event',
            status: 'awaiting_confirmation',
            startedAt: minutesAgo(26),
            summary:
              '待审单 BX-20261116-001（林晓 · 上海客户拜访）缺少客户拜访证明，已准备结构化补料请求待确认发起。',
          },
        ],
      },
    ],
    proposals: [
      {
        id: 'prop-story1-shanghai',
        dutyId: 'duty-travel-reimburse',
        dutyName: '个人差旅与报销管理',
        storyKind: 'travel_reimbursement',
        title: '上海客户验收 · 差旅报销草稿已准备',
        summary:
          '已关联差旅申请 TA-20261113-015（杭州 ↔ 上海）与 4 份行程材料，缺少 1 份市内交通发票。',
        meta: '11月17日 — 11月18日 · 杭州 — 上海',
        amountLabel: '¥1,864.00',
        sourceLabel: '本地合成业务数据',
        badgeText: '待核对提交',
        badgeTone: 'amber',
        status: 'pending',
        createdAt: minutesAgo(38),
        updatedAt: minutesAgo(38),
        primaryActionLabel: '打开报销草稿',
        targetKind: 'submission',
        targetId: 'expense-delegate-shanghai',
        breakdown: [
          { label: '往返高铁', amount: '¥292.00' },
          { label: '酒店住宿', amount: '¥960.00' },
          { label: '市内交通', amount: '¥312.00' },
          { label: '差旅补贴', amount: '¥300.00' },
        ],
        missingNote:
          '已匹配 4 份材料，缺少 1 份市内交通发票；提交前请核对完整明细。',
      },
      {
        id: 'prop-story2-rd-travel',
        dutyId: 'duty-hiklink-copilot',
        dutyName: 'HIKLINK 工作消息协理',
        storyKind: 'hiklink_task',
        title: '研发部 11 月差旅费用结构分析 · 回复草稿已准备',
        summary:
          '来源：HIKLINK 财务总监张伟私聊。已基于费用与差旅台账汇总 10 月与 11 月（截至 22 日）对比数据并起草回复。',
        meta: '接收人数据权限已核验 · 附件：研发部差旅费用分析摘要',
        amountLabel: '¥29,362.10',
        sourceLabel: 'HIKLINK 本地模拟通道',
        badgeText: '待核对回复',
        badgeTone: 'blue',
        status: 'pending',
        createdAt: minutesAgo(14),
        updatedAt: minutesAgo(14),
        primaryActionLabel: '核对并回复',
        targetKind: 'hiklink',
        targetId: 'hl-rd-travel-11',
      },
      {
        id: 'prop-story3-bx001-collab',
        dutyId: 'duty-approval-collab',
        dutyName: '审单异常与补料协同',
        storyKind: 'collab_supplement',
        title: 'BX-20261116-001 缺少客户拜访证明 · 待发起补料协同',
        summary:
          '市场部林晓提交的上海客户拜访差旅报销（¥3,260.00）缺少拜访签收材料，已起草结构化补料清单待发起。',
        meta: '单号 BX-20261116-001 · 申请人：林晓（市场部）',
        amountLabel: '¥3,260.00',
        sourceLabel: '跨分身补料协同（本地模拟）',
        badgeText: '待确认发起',
        badgeTone: 'amber',
        status: 'pending',
        createdAt: minutesAgo(26),
        updatedAt: minutesAgo(26),
        primaryActionLabel: '查看补料协同',
        targetKind: 'collab',
        targetId: 'collab-bx-001',
      },
    ],
    hiklinkMessages: [
      {
        id: 'hl-rd-travel-11',
        proposalId: 'prop-story2-rd-travel',
        senderName: '张伟',
        senderRole: '财务总监',
        senderDepartment: '财务部',
        channelType: 'dm',
        channelName: '张伟（私聊）',
        receivedAt: minutesAgo(16),
        content:
          '帮我看一下研发部 11 月截至目前的差旅费用情况和主要出差人分布，和 10 月做个简要对比，下午开会前发我一份结论。',
        permissionStatus: 'passed',
        permissionNote:
          '张伟具备财务部与研发部汇总费用查看授权，可输出部门汇总口径。',
        recognizedTitle: '研发部 11 月差旅费用结构分析',
        deadlineLabel: '今天下午开会前',
        steps: [
          { label: '校验接收人张伟的研发部费用查看权限', done: true },
          {
            label: '查询 2026 年 10 月与 11 月（截至 22 日）研发部差旅台账',
            done: true,
          },
          { label: '拆解核心出差人员与金额集中度', done: true },
          {
            label: '按吴侠「先给结论，再列依据」偏好生成回复草稿',
            done: true,
          },
        ],
        deliverableTitle: '研发部 10–11 月差旅费用对比摘要（台账口径）',
        dataSourceLabel: '费用报销与差旅台账（本地合成数据 · 截至 2026-11-22）',
        metrics: [
          {
            label: '11 月差旅费（截至 22 日）',
            value: '¥29,362.10',
            delta: '14 笔行程',
          },
          {
            label: '10 月全月差旅费',
            value: '¥45,219.80',
            delta: '22 笔行程',
          },
          {
            label: '11 月研发部总费用',
            value: '¥53,375.30',
            delta: '差旅占比 55.0%',
          },
          {
            label: '单笔平均差旅费',
            value: '¥2,097.29',
            delta: '较 10 月（¥2,055.45）+2.0%',
          },
        ],
        topDrivers: [
          { name: '沈一', amount: '¥17,034.40', share: 58 },
          { name: '赵齐', amount: '¥5,462.40', share: 19 },
          { name: '陆遥', amount: '¥5,105.80', share: 17 },
          { name: '周宁', amount: '¥1,759.50', share: 6 },
        ],
        replyDraft:
          '张总，研发部 11 月（截至 22 日）差旅费用核心结论如下：\n\n1. 总体规模：11 月累计发生差旅费 ¥29,362.10（14 笔），占研发部当月总费用（¥53,375.30）的 55.0%；对比 10 月全月 ¥45,219.80（22 笔），按自然日进度基本持平，但单笔均值小幅上升 2.0%（¥2,097.29 vs ¥2,055.45）。\n2. 人员分布：支出高度集中于核心项目驻场人员，其中沈一 ¥17,034.40（占比 58.0%）、赵齐 ¥5,462.40（18.6%）、陆遥 ¥5,105.80（17.4%），前三人合计占研发部差旅总额的 94.0%。\n\n数据口径：费用报销与差旅台账（截至 2026-11-22）。如需按项目或城市进一步下钻，我可继续在财小智中导出明细报告。',
        conciseReplyDraft:
          '张总，研发部 11 月截至 22 日差旅费 ¥29,362.10（14 笔，占部门总费用 55.0%），单笔均值 ¥2,097.29 较 10 月小升 2.0%。费用主要集中在沈一（¥17,034.40，58.0%）、赵齐（¥5,462.40）和陆遥（¥5,105.80），前三人占 94.0%。需要明细表我随时发您。',
        replyStatus: 'pending_review',
        chatPrompt:
          '帮我进一步分析研发部 2026 年 10 月和 11 月（截至 22 日）的差旅费用结构、重点人员出差路线并生成可视化报告',
      },
    ],
    collaborations: [
      {
        id: 'collab-bx-001',
        proposalId: 'prop-story3-bx001-collab',
        workDocumentId: 'BX-20261116-001',
        documentTitle: '上海客户拜访差旅报销',
        applicantName: '林晓',
        applicantDepartment: '市场部',
        amountLabel: '¥3,260.00',
        missingItems: [
          '上海客户拜访签收单或现场拜访证明',
          '超标住宿（单晚 ¥780）专项业务说明',
        ],
        requestNote:
          '您好，吴侠的数字员工在预审您的差旅报销单 BX-20261116-001（上海客户拜访，¥3,260.00）时发现缺少客户拜访证明及住宿超标说明（单晚 ¥780），请补充相关材料，系统收到后将自动重新预审并提交审批人确认。',
        status: 'draft_pending',
        updatedAt: minutesAgo(26),
        returnedAttachments: [],
        beforeReview: {
          score: 74,
          statusLabel: '需关注',
          issue:
            '缺少客户拜访佐证材料，且上海酒店单晚金额（¥780）超出基准需补专项说明。',
        },
      },
    ],
    memories: [
      {
        id: 'mem-1',
        category: 'communication',
        title: '汇报表达先给结论再列依据',
        content:
          '给管理层和业务负责人起草分析回复时，先用 1～2 句给出核心结论，再分点列金额口径、环比变化和数据来源。',
        source: 'manual',
        enabled: true,
        hitCount: 9,
        updatedAt: minutesAgo(320),
      },
      {
        id: 'mem-2',
        category: 'data_scope',
        title: '日常重点盯防研发部与销售部差旅波动',
        content:
          '月度费用复盘优先对比研发部、销售部、财务部三个授权部门的差旅费和业务招待费，同时标明台账统计截止日期。',
        source: 'chat_confirmed',
        enabled: true,
        hitCount: 6,
        updatedAt: minutesAgo(1440),
      },
      {
        id: 'mem-3',
        category: 'habit',
        title: '出差结束次日上午集中核对报销草稿',
        content:
          '本人差旅结束后优先自动归集高铁、酒店与补贴明细并生成草稿，缺失单据保留待补清单，由我在上午集中核对提交。',
        source: 'manual',
        enabled: true,
        hitCount: 4,
        updatedAt: minutesAgo(2880),
      },
      {
        id: 'mem-4',
        category: 'collaboration',
        title: '财务总监张伟偏好看人员与金额集中度',
        content:
          '向张伟汇报部门费用变化时，除总额和笔数外，优先补充 Top 3 出差人金额及占比。',
        source: 'chat_confirmed',
        enabled: true,
        hitCount: 3,
        updatedAt: minutesAgo(4320),
      },
    ],
    pendingMemories: [
      {
        id: 'pmem-1',
        category: 'experience',
        title: '客户拜访类差旅补料优先核对签收记录',
        content:
          '在历史审单对话中总结：市场部与销售部的大额客户拜访报销若缺少拜访佐证，优先向申请人发起结构化补料请求再做审批决定。',
        sourceLabel: '来自最近对话提炼 · 待本人确认入库',
        createdAt: minutesAgo(42),
      },
    ],
    activities: [
      {
        id: 'act-1',
        time: minutesAgo(14),
        dutyName: 'HIKLINK 工作消息协理',
        text: '你的数字员工已完成 10–11 月研发部差旅台账汇总，并核验接收人张伟的数据权限',
        tone: 'blue',
        targetKind: 'hiklink',
        targetId: 'hl-rd-travel-11',
      },
      {
        id: 'act-2',
        time: minutesAgo(32),
        dutyName: '每日待办预审',
        text: '你的数字员工已完成 13 张待审单据自动预审，其中 9 张未发现异常',
        tone: 'green',
      },
      {
        id: 'act-3',
        time: minutesAgo(38),
        dutyName: '个人差旅与报销管理',
        text: '你的数字员工已归集 TA-20261113-015 关联的 4 份行程票据并核对补贴标准',
        tone: 'green',
        targetKind: 'submission',
        targetId: 'expense-delegate-shanghai',
      },
      {
        id: 'act-4',
        time: minutesAgo(95),
        dutyName: '未报销发票与退回单据跟踪',
        text: '你的数字员工持续关注退回单据 EX-20261116-018，暂未检测到新上传住宿发票',
        tone: 'neutral',
      },
    ],
  };
}

let cachedState: DigitalEmployeeState | null = null;
const subscribers = new Set<() => void>();

function loadState(): DigitalEmployeeState {
  if (cachedState) return cachedState;
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(STORAGE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw) as DigitalEmployeeState;
      if (parsed && parsed.profile && Array.isArray(parsed.duties)) {
        cachedState = parsed;
        return cachedState;
      }
    }
  } catch {
    // Fallback to initial seeded state if browser storage is unavailable.
  }
  cachedState = createInitialDigitalEmployeeState();
  return cachedState;
}

function commitState(next: DigitalEmployeeState) {
  cachedState = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Keep in-memory state when storage quota or access fails.
  }
  for (const listener of subscribers) listener();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  }
}

function mutateState(
  updater: (current: DigitalEmployeeState) => DigitalEmployeeState,
) {
  const next = updater(loadState());
  commitState(next);
  return next;
}

function subscribe(listener: () => void) {
  subscribers.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) {
      cachedState = null;
      listener();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    subscribers.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function getDigitalEmployeeState(): DigitalEmployeeState {
  return loadState();
}

export function useDigitalEmployeeStore(): DigitalEmployeeState {
  return useSyncExternalStore(subscribe, loadState, loadState);
}

function prependActivity(
  list: ActivityLogItem[],
  item: ActivityLogItem,
): ActivityLogItem[] {
  return [item, ...list].slice(0, 30);
}

function iconForCategory(category: DutyCategory): string {
  if (category === 'hiklink') return 'chat';
  if (category === 'approval_collab') return 'shield';
  if (category === 'scheduled') return 'clock';
  return 'plane';
}

export const digitalEmployeeActions = {
  togglePaused() {
    return mutateState((s) => {
      const paused = !s.profile.paused;
      return {
        ...s,
        profile: { ...s.profile, paused },
        activities: prependActivity(s.activities, {
          id: `act-${Date.now()}`,
          time: Date.now(),
          dutyName: '授权管理',
          text: paused
            ? '已暂停你的数字员工后台监听与自动准备，已有草稿保留'
            : '你的数字员工已恢复主动运行，持续职责恢复监听',
          tone: paused ? 'amber' : 'green',
        }),
      };
    });
  },

  runManualScan() {
    return mutateState((s) => {
      if (s.profile.paused) return s;
      const now = Date.now();
      const pendingCount = s.proposals.filter(
        (p) => p.status === 'pending',
      ).length;
      return {
        ...s,
        profile: { ...s.profile, lastScanAt: now },
        activities: prependActivity(s.activities, {
          id: `act-scan-${now}`,
          time: now,
          dutyName: '主动巡检',
          text: `你的数字员工已完成业务巡检：${s.duties.filter((d) => d.enabled).length} 项持续职责正常，${pendingCount} 项待确认`,
          tone: 'blue',
        }),
      };
    });
  },

  saveDuty(input: {
    id?: string;
    name: string;
    category: DutyCategory;
    triggerType: DutyTriggerType;
    triggerLabel: string;
    triggerPrimary?: string;
    triggerSecondary?: string;
    eventTriggers?: DutyEventTriggerId[];
    scheduleFrequency?: DutyScheduleFrequency;
    scheduleTime?: string;
    scheduleWeekdays?: number[];
    schedulePlan?: string;
    goalSummary: string;
    grantedActions: GrantableActionId[];
    enabled: boolean;
  }) {
    return mutateState((s) => {
      const now = Date.now();
      const cleanActions = Array.from(
        new Set(
          input.grantedActions.filter((a) =>
            GRANTABLE_ACTIONS.some((meta) => meta.id === a),
          ),
        ),
      );
      if (input.id) {
        return {
          ...s,
          duties: s.duties.map((d) =>
            d.id === input.id
              ? {
                  ...d,
                  name: input.name.trim(),
                  category: input.category,
                  triggerType: input.triggerType,
                  triggerLabel: input.triggerLabel.trim(),
                  triggerPrimary: input.triggerPrimary,
                  triggerSecondary: input.triggerSecondary,
                  eventTriggers: input.eventTriggers,
                  scheduleFrequency: input.scheduleFrequency,
                  scheduleTime: input.scheduleTime,
                  scheduleWeekdays: input.scheduleWeekdays,
                  schedulePlan: input.schedulePlan,
                  goalSummary: input.goalSummary.trim(),
                  grantedActions: cleanActions,
                  enabled: input.enabled,
                }
              : d,
          ),
        };
      }
      const created: DutyItem = {
        id: `duty-${now}`,
        name: input.name.trim(),
        category: input.category,
        icon: iconForCategory(input.category),
        triggerType: input.triggerType,
        triggerLabel: input.triggerLabel.trim(),
        triggerPrimary: input.triggerPrimary,
        triggerSecondary: input.triggerSecondary,
        eventTriggers: input.eventTriggers,
        scheduleFrequency: input.scheduleFrequency,
        scheduleTime: input.scheduleTime,
        scheduleWeekdays: input.scheduleWeekdays,
        schedulePlan: input.schedulePlan,
        goalSummary: input.goalSummary.trim(),
        grantedActions: cleanActions,
        enabled: input.enabled,
        lastRunAt: null,
        lastStatus: 'idle',
        runs: [],
      };
      return {
        ...s,
        duties: [created, ...s.duties],
        activities: prependActivity(s.activities, {
          id: `act-duty-${now}`,
          time: now,
          dutyName: created.name,
          text: `已为你的数字员工新增职责「${created.name}」（授权 ${cleanActions.length} 项操作）`,
          tone: 'green',
        }),
      };
    });
  },

  toggleDuty(dutyId: string) {
    return mutateState((s) => ({
      ...s,
      duties: s.duties.map((d) =>
        d.id === dutyId ? { ...d, enabled: !d.enabled } : d,
      ),
    }));
  },

  deleteDuty(dutyId: string) {
    return mutateState((s) => ({
      ...s,
      duties: s.duties.filter((d) => d.id !== dutyId),
    }));
  },

  runDutyNow(dutyId: string) {
    return mutateState((s) => {
      const now = Date.now();
      const target = s.duties.find((d) => d.id === dutyId);
      if (!target) return s;
      const blocked = s.profile.paused;
      const record: DutyExecutionRecord = {
        id: `run-${now}`,
        trigger: 'manual',
        status: blocked ? 'blocked_by_policy' : 'completed',
        startedAt: now,
        summary: blocked
          ? '当前处于全局暂停状态，本次手动触发已拦截，未执行外部读写。'
          : `你的数字员工已按「${target.name}」授权范围（${target.grantedActions.map(actionLabel).join('、') || '仅感知提醒'}）完成即时巡检。`,
      };
      return {
        ...s,
        duties: s.duties.map((d) =>
          d.id === dutyId
            ? {
                ...d,
                lastRunAt: now,
                lastStatus: record.status,
                runs: [record, ...d.runs].slice(0, 30),
              }
            : d,
        ),
        activities: prependActivity(s.activities, {
          id: `act-run-${now}`,
          time: now,
          dutyName: target.name,
          text: record.summary,
          tone: blocked ? 'amber' : 'blue',
        }),
      };
    });
  },

  revokeGrant(dutyId: string, actionId: GrantableActionId) {
    return mutateState((s) => {
      const now = Date.now();
      const duty = s.duties.find((d) => d.id === dutyId);
      if (!duty) return s;
      return {
        ...s,
        duties: s.duties.map((d) =>
          d.id === dutyId
            ? {
                ...d,
                grantedActions: d.grantedActions.filter((a) => a !== actionId),
              }
            : d,
        ),
        activities: prependActivity(s.activities, {
          id: `act-revoke-${now}`,
          time: now,
          dutyName: '授权管理',
          text: `已回收「${duty.name}」的「${actionLabel(actionId)}」授权`,
          tone: 'amber',
        }),
      };
    });
  },

  revokeAllDutyGrants(dutyId: string) {
    return mutateState((s) => {
      const now = Date.now();
      const duty = s.duties.find((d) => d.id === dutyId);
      if (!duty || duty.grantedActions.length === 0) return s;
      return {
        ...s,
        duties: s.duties.map((d) =>
          d.id === dutyId ? { ...d, grantedActions: [] } : d,
        ),
        activities: prependActivity(s.activities, {
          id: `act-revoke-all-${now}`,
          time: now,
          dutyName: '授权管理',
          text: `已回收「${duty.name}」的全部 ${duty.grantedActions.length} 项自动操作授权`,
          tone: 'amber',
        }),
      };
    });
  },

  saveMemory(input: {
    id?: string;
    category: MemoryCategory;
    title: string;
    content: string;
    enabled: boolean;
  }): MemoryValidationResult {
    const check = validatePersonalMemoryInput(input.title, input.content);
    if (!check.ok) return check;
    const now = Date.now();
    mutateState((s) => {
      if (input.id) {
        return {
          ...s,
          memories: s.memories.map((m) =>
            m.id === input.id
              ? {
                  ...m,
                  category: input.category,
                  title: input.title.trim(),
                  content: input.content.trim(),
                  enabled: input.enabled,
                  updatedAt: now,
                }
              : m,
          ),
        };
      }
      const created: PersonalMemoryItem = {
        id: `mem-${now}`,
        category: input.category,
        title: input.title.trim(),
        content: input.content.trim(),
        source: 'manual',
        enabled: input.enabled,
        hitCount: 0,
        updatedAt: now,
      };
      return {
        ...s,
        memories: [created, ...s.memories],
        activities: prependActivity(s.activities, {
          id: `act-mem-${now}`,
          time: now,
          dutyName: '个人记忆',
          text: `已新增个人记忆「${created.title}」`,
          tone: 'green',
          targetKind: 'memory',
        }),
      };
    });
    return { ok: true };
  },

  toggleMemory(id: string) {
    return mutateState((s) => ({
      ...s,
      memories: s.memories.map((m) =>
        m.id === id ? { ...m, enabled: !m.enabled, updatedAt: Date.now() } : m,
      ),
    }));
  },

  deleteMemory(id: string) {
    return mutateState((s) => ({
      ...s,
      memories: s.memories.filter((m) => m.id !== id),
    }));
  },

  decidePendingMemory(id: string, approve: boolean) {
    return mutateState((s) => {
      const pending = s.pendingMemories.find((m) => m.id === id);
      if (!pending) return s;
      const now = Date.now();
      const rest = s.pendingMemories.filter((m) => m.id !== id);
      if (!approve) {
        return { ...s, pendingMemories: rest };
      }
      const promoted: PersonalMemoryItem = {
        id: `mem-chat-${now}`,
        category: pending.category,
        title: pending.title,
        content: pending.content,
        source: 'chat_confirmed',
        enabled: true,
        hitCount: 0,
        updatedAt: now,
      };
      return {
        ...s,
        pendingMemories: rest,
        memories: [promoted, ...s.memories],
        activities: prependActivity(s.activities, {
          id: `act-pmem-${now}`,
          time: now,
          dutyName: '个人记忆',
          text: `已确认将对话提炼记忆「${promoted.title}」入库生效`,
          tone: 'green',
          targetKind: 'memory',
        }),
      };
    });
  },

  setProposalStatus(id: string, status: ProposalItem['status']) {
    return mutateState((s) => {
      const now = Date.now();
      const item = s.proposals.find((p) => p.id === id);
      if (!item) return s;
      const increment =
        status === 'confirmed' && item.status !== 'confirmed' ? 1 : 0;
      return {
        ...s,
        completedWeekCount: s.completedWeekCount + increment,
        proposals: s.proposals.map((p) =>
          p.id === id
            ? {
                ...p,
                status,
                updatedAt: now,
                badgeText:
                  status === 'confirmed'
                    ? '已处理'
                    : status === 'deferred'
                      ? '稍后处理'
                      : status === 'dismissed'
                        ? '已忽略'
                        : p.badgeText,
                badgeTone:
                  status === 'confirmed'
                    ? 'green'
                    : status === 'deferred' || status === 'dismissed'
                      ? 'neutral'
                      : p.badgeTone,
              }
            : p,
        ),
      };
    });
  },

  updateHiklinkDraft(id: string, replyDraft: string) {
    return mutateState((s) => ({
      ...s,
      hiklinkMessages: s.hiklinkMessages.map((m) =>
        m.id === id ? { ...m, replyDraft } : m,
      ),
    }));
  },

  applyConciseStyle(id: string) {
    return mutateState((s) => ({
      ...s,
      hiklinkMessages: s.hiklinkMessages.map((m) =>
        m.id === id ? { ...m, replyDraft: m.conciseReplyDraft } : m,
      ),
      memories: s.memories.map((mem) =>
        mem.category === 'communication' && mem.enabled
          ? { ...mem, hitCount: mem.hitCount + 1 }
          : mem,
      ),
    }));
  },

  sendHiklinkReply(id: string): { ok: boolean; message: string } {
    const current = loadState();
    const msg = current.hiklinkMessages.find((m) => m.id === id);
    if (!msg) return { ok: false, message: '未找到该协同消息。' };
    if (msg.permissionStatus === 'restricted') {
      return {
        ok: false,
        message: '接收人不具备该部门费用明细查看权限，服务端已阻止外发。',
      };
    }
    const now = Date.now();
    mutateState((s) => ({
      ...s,
      completedWeekCount: s.completedWeekCount + 1,
      hiklinkMessages: s.hiklinkMessages.map((m) =>
        m.id === id ? { ...m, replyStatus: 'sent_simulated', sentAt: now } : m,
      ),
      proposals: s.proposals.map((p) =>
        p.id === msg.proposalId
          ? {
              ...p,
              status: 'confirmed',
              badgeText: '已回复',
              badgeTone: 'green',
              updatedAt: now,
            }
          : p,
      ),
      activities: prependActivity(s.activities, {
        id: `act-hl-send-${now}`,
        time: now,
        dutyName: 'HIKLINK 工作消息协理',
        text: `你的数字员工已按本人核对稿向 ${msg.senderName}（${msg.channelName}）发送分析结论（本地模拟回执）`,
        tone: 'green',
        targetKind: 'hiklink',
        targetId: msg.id,
      }),
    }));
    return { ok: true, message: '已确认回复（本地模拟回执）。' };
  },

  sendCollabRequest(id: string, requestNote: string) {
    return mutateState((s) => {
      const target = s.collaborations.find((c) => c.id === id);
      if (!target) return s;
      const now = Date.now();
      return {
        ...s,
        collaborations: s.collaborations.map((c) =>
          c.id === id
            ? {
                ...c,
                requestNote: requestNote.trim() || c.requestNote,
                status: 'sent_waiting',
                sentAt: now,
                updatedAt: now,
              }
            : c,
        ),
        proposals: s.proposals.map((p) =>
          p.id === target.proposalId
            ? {
                ...p,
                status: 'deferred',
                title: `${target.workDocumentId} 已发起补料协同 · 等待回传`,
                summary: `已向 ${target.applicantName}（${target.applicantDepartment}）的数字员工发送缺失材料清单，回传后将自动重新预审。`,
                badgeText: '等待回传',
                badgeTone: 'blue',
                updatedAt: now,
              }
            : p,
        ),
        activities: prependActivity(s.activities, {
          id: `act-col-send-${now}`,
          time: now,
          dutyName: '审单异常与补料协同',
          text: `你的数字员工已向 ${target.applicantName} 的数字员工发送 ${target.workDocumentId} 补料清单`,
          tone: 'blue',
          targetKind: 'collab',
          targetId: id,
        }),
      };
    });
  },

  simulateCollabReturn(id = 'collab-bx-001') {
    return mutateState((s) => {
      const target = s.collaborations.find((c) => c.id === id);
      if (!target) return s;
      const now = Date.now();
      const timeLabel = new Date(now).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      return {
        ...s,
        collaborations: s.collaborations.map((c) =>
          c.id === id
            ? {
                ...c,
                status: 'returned_rereviewed',
                sentAt: c.sentAt ?? now - 120_000,
                returnedAt: now,
                updatedAt: now,
                returnedAttachments: [
                  {
                    name: '上海客户现场拜访签收表.pdf',
                    summary: '含客户方签字盖章及拜访时间（11月17日 14:30）',
                    receivedAt: `今天 ${timeLabel}`,
                  },
                  {
                    name: '上海住宿超标专项说明.txt',
                    summary:
                      '客户会场周边酒店旺季溢价说明（单晚 ¥780），已由部门知悉',
                    receivedAt: `今天 ${timeLabel}`,
                  },
                ],
                afterReview: {
                  score: 94,
                  statusLabel: '重审已更新 · 低风险',
                  conclusion:
                    '已补齐客户拜访签收单与住宿超标专项说明，原有缺失材料风险项已消除，可进入人工最终审批。',
                },
              }
            : c,
        ),
        proposals: s.proposals.map((p) =>
          p.id === target.proposalId
            ? {
                ...p,
                status: 'pending',
                title: `${target.workDocumentId} 补料已回传并完成重审 · 待审批`,
                summary: `${target.applicantName} 的数字员工已回传 2 份补充材料，自动重审评分升至 94 分，可前往核对并确认审批。`,
                badgeText: '重审待审批',
                badgeTone: 'green',
                primaryActionLabel: '核对并审批',
                updatedAt: now,
              }
            : p,
        ),
        activities: prependActivity(s.activities, {
          id: `act-col-ret-${now}`,
          time: now,
          dutyName: '审单异常与补料协同',
          text: `你的数字员工已接收 ${target.applicantName} 回传的 2 份补料并完成 ${target.workDocumentId} 重审（94 分）`,
          tone: 'green',
          targetKind: 'collab',
          targetId: id,
        }),
      };
    });
  },

  markCollabCompleted(id: string) {
    return mutateState((s) => {
      const target = s.collaborations.find((c) => c.id === id);
      if (!target) return s;
      const now = Date.now();
      return {
        ...s,
        completedWeekCount: s.completedWeekCount + 1,
        collaborations: s.collaborations.map((c) =>
          c.id === id ? { ...c, status: 'completed', updatedAt: now } : c,
        ),
        proposals: s.proposals.map((p) =>
          p.id === target.proposalId
            ? {
                ...p,
                status: 'confirmed',
                badgeText: '已完成审批',
                badgeTone: 'green',
                updatedAt: now,
              }
            : p,
        ),
      };
    });
  },

  simulateEvent(
    kind: 'trip_ended' | 'hiklink_restricted' | 'collab_returned' | 'reset',
  ) {
    if (kind === 'reset') {
      const fresh = createInitialDigitalEmployeeState();
      commitState(fresh);
      return fresh;
    }
    if (kind === 'collab_returned') {
      return this.simulateCollabReturn('collab-bx-001');
    }
    const now = Date.now();
    if (kind === 'trip_ended') {
      return mutateState((s) => {
        const id = 'prop-sim-nanjing-trip';
        const exists = s.proposals.some((p) => p.id === id);
        const proposal: ProposalItem = {
          id,
          dutyId: 'duty-travel-reimburse',
          dutyName: '个人差旅与报销管理',
          storyKind: 'travel_reimbursement',
          title: '南京客户调研 · 差旅报销草稿已准备',
          summary:
            '监测到南京客户调研行程已结束，已自动匹配往返高铁与住宿记录并生成报销草稿。',
          meta: '11月24日 — 11月25日 · 杭州 — 南京',
          amountLabel: '¥1,420.00',
          sourceLabel: '本地合成业务数据',
          badgeText: '待核对提交',
          badgeTone: 'amber',
          status: 'pending',
          createdAt: now,
          updatedAt: now,
          primaryActionLabel: '打开报销草稿',
          targetKind: 'submission',
          targetId: 'expense-delegate-nanjing',
          breakdown: [
            { label: '往返高铁', amount: '¥360.00' },
            { label: '酒店住宿', amount: '¥680.00' },
            { label: '市内交通', amount: '¥180.00' },
            { label: '差旅补贴', amount: '¥200.00' },
          ],
          missingNote: '已关联 3 份电子票据，建议核对住宿入住日期后确认提交。',
        };
        return {
          ...s,
          proposals: exists
            ? s.proposals.map((p) => (p.id === id ? proposal : p))
            : [proposal, ...s.proposals],
          activities: prependActivity(s.activities, {
            id: `act-sim-trip-${now}`,
            time: now,
            dutyName: '个人差旅与报销管理',
            text: '你的数字员工检测到南京客户调研差旅结束，已自动准备报销草稿 ¥1,420.00',
            tone: 'green',
            targetKind: 'submission',
            targetId: 'expense-delegate-nanjing',
          }),
        };
      });
    }
    return mutateState((s) => {
      const msgId = 'hl-sim-restricted';
      const propId = 'prop-sim-hl-restricted';
      const msg: HiklinkMessageItem = {
        id: msgId,
        proposalId: propId,
        senderName: '许言',
        senderRole: '运营专员',
        senderDepartment: '运营部',
        channelType: 'group',
        channelName: '季度费用沟通群',
        receivedAt: now,
        content:
          '@吴侠 能把研发部 11 月每位同事的差旅报销明细表发群里参考一下吗？',
        permissionStatus: 'restricted',
        permissionNote:
          '运营部成员及当前群聊无权查看研发部人员级费用明细，已拦截自动代答与直接外发。',
        recognizedTitle: '跨部门人员级差旅明细索取（权限受限）',
        deadlineLabel: '需本人审慎处理',
        steps: [
          { label: '识别群聊 @吴侠 数据索取意图', done: true },
          {
            label: '核验接收人许言及群成员的研发部数据授权 → 不通过',
            done: true,
          },
          {
            label: '起草脱敏拒答建议话术，禁止附带研发部人员明细',
            done: true,
          },
        ],
        deliverableTitle: '权限校验拦截说明（未附带敏感明细）',
        dataSourceLabel: 'HIKLINK 权限校验（本地模拟）',
        metrics: [
          { label: '请求数据范围', value: '研发部人员级差旅明细' },
          { label: '群成员权限核验', value: '未通过（跨部门隔离）' },
        ],
        topDrivers: [],
        replyDraft:
          '因涉及研发部内部人员级费用明细，按公司数据权限规范不便在跨部门群聊中直接提供；如需公开汇总口径或制度参考，请按流程提出跨部门数据申请。',
        conciseReplyDraft:
          '研发部人员级差旅明细属部门受限数据，无法在跨部门群直接提供，如需汇总数据请走授权申请。',
        replyStatus: 'blocked_restricted',
        chatPrompt: '帮我起草一条委婉说明跨部门费用数据保密规范的回复',
      };
      const proposal: ProposalItem = {
        id: propId,
        dutyId: 'duty-hiklink-copilot',
        dutyName: 'HIKLINK 工作消息协理',
        storyKind: 'hiklink_task',
        title: '跨部门明细索取已拦截 · 权限核验未通过',
        summary:
          '运营部许言在群聊索取研发部人员级差旅明细，已阻止自动代答并起草拒答建议。',
        meta: '季度费用沟通群 · 权限受限拦截',
        sourceLabel: 'HIKLINK 本地模拟通道',
        badgeText: '权限拦截',
        badgeTone: 'red',
        status: 'pending',
        createdAt: now,
        updatedAt: now,
        primaryActionLabel: '查看拦截详情',
        targetKind: 'hiklink',
        targetId: msgId,
      };
      return {
        ...s,
        hiklinkMessages: [
          msg,
          ...s.hiklinkMessages.filter((item) => item.id !== msgId),
        ],
        proposals: [
          proposal,
          ...s.proposals.filter((item) => item.id !== propId),
        ],
        activities: prependActivity(s.activities, {
          id: `act-sim-hl-${now}`,
          time: now,
          dutyName: 'HIKLINK 工作消息协理',
          text: '你的数字员工已拦截季度费用沟通群对研发部人员级明细的越权索取',
          tone: 'red',
          targetKind: 'hiklink',
          targetId: msgId,
        }),
      };
    });
  },
};

export function resetDigitalEmployeeCacheForTests() {
  cachedState = null;
}
