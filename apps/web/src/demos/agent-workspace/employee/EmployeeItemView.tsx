import { useRef, useState } from 'react';
import { Badge, Button } from '../ui';
import { ResultTypeIcon } from '../ResultSummaryCard';
import { WorkDocumentIcon } from '../WorkDocumentIcon';
import { useWorkspace } from '../workspace';
import { findWorkDocument } from '../work-document-model';
import { getDraftType } from '../submission-model';
import {
  employeeApi,
  employeeTime,
  errorText,
  itemStatusNames,
  refreshEmployee,
  sourceNames,
  type EmployeeItem,
  type EmployeeItemSummary,
} from './employee-service';

export function ItemMark({ item }: { item: EmployeeItemSummary }) {
  const { state } = useWorkspace();
  if (item.ref?.type === 'approval') {
    const document = findWorkDocument(state.data, item.ref.id);
    return document ? (
      <WorkDocumentIcon doc={document} size="compact" />
    ) : (
      <WorkDocumentIcon type="general" size="compact" />
    );
  }
  if (item.ref?.type === 'draft') {
    const draft = state.data.submissions?.drafts?.[item.ref.id];
    return (
      <WorkDocumentIcon
        type={getDraftType(draft ?? item.ref.id)}
        size="compact"
      />
    );
  }
  return (
    <ResultTypeIcon
      kind={
        item.source === 'hiklink' && !/报告|汇总|分析/.test(item.title)
          ? 'knowledge'
          : 'report'
      }
    />
  );
}
const labels: Record<string, string> = {
  title: '名称',
  summary: '摘要',
  source: '数据来源',
  sourceId: '来源编号',
  period: '统计期间',
  metrics: '指标',
  coverage: '数据覆盖范围',
  startDate: '开始日期',
  endDate: '结束日期',
  label: '名称',
  value: '内容',
  unit: '单位',
  amount: '金额',
  amountCents: '金额（分）',
  documentId: '单号',
  requestId: '请求编号',
  draftId: '草稿编号',
  decision: '审批决定',
  receipt: '回执',
  document: '办理时的单据',
  businessRecord: '受理后的原单',
  businessId: '业务单号',
  acceptedAt: '受理时间',
  sourceStatus: '业务状态',
  externalStatus: '外部系统状态',
  phaseLabel: '当前环节',
  fromVersion: '核对版本',
  decidedAt: '审批时间',
  actor: '办理人',
  paymentCompany: '付款公司',
  expenses: '费用明细',
  files: '凭证与附件',
  purpose: '事由',
  documentNumber: '单据编号',
  employeeOwner: '工作台席位',
  returnedDocumentId: '原退回单号',
  returnedDocumentVersion: '退回时的版本',
  travelType: '差旅类型',
  transport: '交通方式',
  generated: '自动生成',
  autoFill: '字段补全记录',
  reviewAck: '预审核对记录',
  decisionReview: '审批时的预审',
  evidence: '核对依据',
  reply: '实际回复',
  proposedReply: '拟回复内容',
  basis: '依据',
  quote: '条款原文',
  clause: '条款',
  version: '版本',
  id: '编号',
  message: '回执信息',
  status: '状态',
  name: '名称',
  items: '明细',
  type: '类型',
  department: '部门',
  at: '时间',
  timestamp: '时间',
  submittedAt: '提交时间',
  receivedAt: '接收时间',
  createdAt: '创建时间',
  updatedAt: '更新时间',
  approval: '审批',
  approved: '已同意',
  receiptId: '回执编号',
  savedAt: '草稿保存时间',
  categoryId: '费用类别',
  activityMode: '活动要求',
  activities: '关联活动',
  materialIds: '关联材料编号',
  applicationId: '关联申请编号',
  companions: '同行人',
  subsidyCents: '补助（分）',
  size: '文件大小（字节）',
  mealCents: '餐费（分）',
  hotelNightCents: '住宿每晚金额（分）',
  nights: '住宿晚数',
  rooms: '房间数',
  people: '人数',
  days: '天数',
  person: '申请人',
  specificFields: '业务信息',
  stage: '办理阶段',
  steps: '流程节点',
  time: '办理时间',
  date: '发生日期',
  categories: '费用分类',
  categoryName: '费用类别名称',
  checkIn: '入住日期',
  checkOut: '离店日期',
  description: '说明',
  documentType: '单据类型',
  effectiveDate: '生效日期',
  expiryDate: '到期日期',
  invoiceUnique: '发票唯一',
  attachment: '已附凭证',
  kind: '业务类型',
  oaId: '关联事项编号',
  oaNumber: '关联办公单号',
  sourceFileId: '来源文件编号',
  sourceLabel: '来源系统',
  system: '系统',
  allocation: '费用分摊',
  synthetic: '合成数据',
  detail: '核对说明',
  reviewHash: '核对记录摘要值',
  findingIds: '已核对事项编号',
  path: '依据位置',
  checked: '已预审',
  stale: '预审已过期',
  checkedAt: '预审时间',
  signature: '规则版本标识',
  documentVersion: '单据版本',
  review: '预审结论',
  findings: '预审发现',
  passed: '已通过',
  inapplicable: '不适用规则',
  applicable: '适用规则',
  channel: '回传渠道',
  thread_id: '原私聊编号',
  message_id: '消息编号',
  delivered_at: '送达时间',
  sourceName: '来源名称',
  policyId: '制度编号',
  sourceTitle: '来源文件',
  amountText: '金额',
  handledAt: '办理时间',
  handledBy: '办理人',
  departureCity: '出发城市',
  arrivalCity: '到达城市',
  departureDate: '出发日期',
  arrivalDate: '到达日期',
  isReturn: '返程',
  expenseType: '费用类型',
  expenseDate: '发生日期',
  costCenter: '成本中心',
  project: '项目',
  threadId: '会话编号',
  messageId: '消息编号',
  senderName: '发送人',
  fields: '字段',
  lines: '费用明细',
  attachments: '附件',
  data: '单据数据',
  city: '城市',
  applicant: '申请人',
  applicantId: '申请人编号',
  applicantName: '申请人',
  currency: '币种',
  totalCents: '合计（分）',
  action: '办理动作',
  reason: '原因',
  comment: '意见',
  handlingNote: '本人办理结果',
  reasonText: '事由',
  day: '日期',
  end: '结束',
  start: '开始',
  fileName: '文件名',
  choices: '选项',
  legs: '行程',
  travelReason: '出差事由',
  destination: '目的地',
};
const values: Record<string, string> = {
  ...itemStatusNames,
  hiklink_sim: 'HIKLINK 本机私聊',
  current: '当前节点',
  done: '已完成',
  unknown: '待核实',
  accepted: '已受理',
  delivered: '已送达',
  sent: '已发送',
  pending: '待处理',
  approved: '已同意',
  return: '退回',
  personal: '个人费用报销',
  draft: '草稿',
  none: '无',
  approve: '同意',
  returned: '已退回',
  reject: '退回',
  failed: '未完成',
  completed: '已完成',
  travel: '出差申请',
  expense: '费用报销',
  application: '业务应用',
};
function hasContent(v: unknown) {
  return (
    v !== undefined &&
    v !== null &&
    v !== '' &&
    (typeof v !== 'object' || Object.keys(v).length > 0)
  );
}
function FactValue({ value }: { value: unknown }) {
  if (Array.isArray(value))
    return (
      <ul className="ew-fact-list">
        {value.map((v, i) => (
          <li key={i}>
            <FactValue value={v} />
          </li>
        ))}
      </ul>
    );
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    if (
      typeof o.label === 'string' &&
      (typeof o.value === 'string' || typeof o.value === 'number')
    )
      return (
        <span>
          {o.label} · {o.value}
          {typeof o.unit === 'string' ? o.unit : ''}
        </span>
      );
    return (
      <dl className="ew-facts">
        {Object.entries(o)
          .filter(([key, v]) => key !== 'source_url' && hasContent(v))
          .map(([key, v]) => (
            <div key={key}>
              <dt>{labels[key] ?? key}</dt>
              <dd>
                <FactValue value={v} />
              </dd>
            </div>
          ))}
      </dl>
    );
  }
  if (typeof value === 'boolean') return <>{value ? '是' : '否'}</>;
  return (
    <>
      {typeof value === 'string'
        ? (values[value] ?? value)
        : String(value ?? '')}
    </>
  );
}
export function EmployeeItemView({
  item,
  onOpenBusiness,
  actionOnly = false,
}: {
  item: EmployeeItem;
  onOpenBusiness?: (item: EmployeeItem) => void;
  actionOnly?: boolean;
}) {
  const archived = item.status === 'archived';
  const result = typeof item.result === 'object' ? item.result : undefined;
  const proposed =
    typeof result?.proposedReply === 'string' ? result.proposedReply : '';
  const [reply, setReply] = useState(proposed);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const pending = useRef<{ key: string; id: string } | null>(null);
  async function act(action: string) {
    if (busy || archived) return;
    const text =
      action === 'reply'
        ? reply.trim()
        : ['finish', 'note'].includes(action)
          ? note.trim()
          : '';
    const key = JSON.stringify([item.id, item.version, action, text]);
    if (pending.current?.key !== key)
      pending.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await employeeApi('/items/' + encodeURIComponent(item.id) + '/action', {
        action,
        text,
        version: item.version,
        requestId: pending.current.id,
      });
      setNotice('已接收，正在办理。');
      await refreshEmployee();
    } catch (cause) {
      setError(errorText(cause));
      await refreshEmployee();
    } finally {
      setBusy(false);
    }
  }
  const facts =
    result &&
    Object.fromEntries(
      Object.entries(result)
        .filter(
          ([key]) => key !== 'proposedReply' || (archived && !result.reply),
        )
        .sort(
          ([a], [b]) => Number(a === 'document') - Number(b === 'document'),
        ),
    );
  const originalNumber =
    item.origin?.documentId ??
    (item.ref?.type === 'approval' ? item.ref.id : undefined);
  const sender = item.origin?.senderName;
  const question = item.origin?.question;
  const hasBusiness =
    !archived &&
    onOpenBusiness &&
    (item.ref?.type === 'draft' || item.ref?.type === 'approval');
  return (
    <article className="ew-item-detail">
      <div className="ew-item-scroll">
        <div className="ew-detail-intro">
          <ItemMark item={item} />
          <Badge
            tone={
              archived
                ? 'green'
                : item.status === 'attention'
                  ? 'amber'
                  : 'blue'
            }
          >
            {itemStatusNames[item.status]}
          </Badge>
        </div>
        <h3>{item.title}</h3>
        <p>{item.summary}</p>
        {!actionOnly && (
          <dl className="ew-facts">
            <div>
              <dt>来源</dt>
              <dd>{sourceNames[item.source]}</dd>
            </div>
            {typeof originalNumber === 'string' && (
              <div>
                <dt>原单编号</dt>
                <dd>{originalNumber}</dd>
              </div>
            )}
            {typeof sender === 'string' && (
              <div>
                <dt>联系人</dt>
                <dd>{sender}</dd>
              </div>
            )}
            <div>
              <dt>{archived ? '办结时间' : '更新时间'}</dt>
              <dd>{employeeTime(item.archivedAt ?? item.updatedAt)}</dd>
            </div>
          </dl>
        )}
        {typeof question === 'string' && (
          <section>
            <h4>私聊原文</h4>
            <blockquote>{question}</blockquote>
          </section>
        )}
        {(typeof item.result === 'string' || (facts && hasContent(facts))) && (
          <section>
            <h4>{archived ? '办理结果' : '办理资料'}</h4>
            <FactValue value={facts ?? item.result} />
          </section>
        )}
        {!archived && item.action === 'reply' && (
          <label className="ew-field">
            回复内容
            <textarea
              value={reply}
              rows={5}
              maxLength={8000}
              onChange={(e) => {
                setReply(e.target.value);
                setNotice('');
              }}
            />
          </label>
        )}
        {!archived && item.action === 'finish' && (
          <label className="ew-field">
            我的办理记录（选填）
            <textarea
              value={note}
              rows={3}
              maxLength={8000}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        )}
        {notice && <p role="status">{notice}</p>}
        {error && (
          <p role="alert" className="ew-error">
            {error}
          </p>
        )}
        {!actionOnly && (
          <section>
            <h4>办理与沟通记录</h4>
            <ol className="ew-history">
              {item.history.map((entry, i) => (
                <li key={i}>
                  <time>{employeeTime(entry.at)}</time>
                  <p>{entry.text}</p>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      {!archived &&
        (hasBusiness || (item.action && item.action !== 'track-payment')) && (
          <footer className="ew-detail-actions ew-drawer-footer">
            {item.action === 'finish' && note.trim() && (
              <Button
                disabled={busy || !!notice}
                onClick={() => void act('note')}
              >
                保存进展
              </Button>
            )}
            {hasBusiness && (
              <Button variant="primary" onClick={() => onOpenBusiness(item)}>
                {item.ref?.type === 'approval' ? '审批单据' : '打开草稿'}
              </Button>
            )}
            {item.action === 'reply' && (
              <>
                <Button
                  disabled={busy || !!notice || !reply.trim()}
                  variant="primary"
                  onClick={() => void act('reply')}
                >
                  确认回复
                </Button>
                <Button
                  disabled={busy || !!notice}
                  onClick={() => void act('takeover')}
                >
                  人工接手
                </Button>
              </>
            )}
            {item.action &&
              !['reply', 'track-payment'].includes(item.action) && (
                <Button
                  disabled={busy || !!notice}
                  onClick={() => void act(item.action!)}
                >
                  {item.action === 'takeover'
                    ? '人工接手'
                    : (item.actionLabel ?? '确认办理')}
                </Button>
              )}
          </footer>
        )}
    </article>
  );
}
