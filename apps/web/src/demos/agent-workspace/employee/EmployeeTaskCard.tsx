import { Badge, Button, Icon } from '../ui';
import { useWorkspace } from '../workspace';
import { findWorkDocument } from '../work-document-model';
import {
  amountCents,
  draftCurrencyTotals,
  draftPeriod,
  type SubmissionDraft,
  getExpenseCategory,
} from '../submission-model';
import { ItemMark } from './EmployeeItemView';
import {
  employeeTime,
  itemStatusNames,
  sourceNames,
  type EmployeeItemSummary,
} from './employee-service';

function money(cents: number, currency: string) {
  return (
    (currency === 'CNY' ? '¥' : currency + ' ') +
    (cents / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
  );
}

function useTaskFacts(item: EmployeeItemSummary) {
  const {
    state: { data },
  } = useWorkspace();
  const ref = item.status !== 'archived' && item.ref;
  const doc =
    ref && ref.type === 'approval' ? findWorkDocument(data, ref.id) : undefined;
  const draft: SubmissionDraft | undefined =
    ref && ref.type === 'draft'
      ? (data.submissions?.edits?.[ref.id] ??
        data.submissions?.drafts?.[ref.id])
      : undefined;
  const facts: [string, string][] = [];
  const add = (label: string, value?: string) => {
    if (value) facts.push([label, value]);
  };
  const result = typeof item.result === 'object' ? item.result : undefined;
  const legs = draft?.legs ?? doc?.legs ?? [];
  const cities: string[] = [];
  for (const leg of legs) {
    for (const city of [leg.departureCity, leg.arrivalCity])
      if (city && city !== cities.at(-1)) cities.push(city);
  }
  add('行程', cities.join(' → '));
  if (draft) {
    const { start, end } = draftPeriod(draft);
    add('日期', [start, end !== start && end].filter(Boolean).join(' 至 '));
  } else add('期间', doc?.period);
  add('事由', doc?.purpose ?? draft?.purpose);
  const expenses =
    doc?.expenses ??
    draft?.expenses.map((e) => ({
      categoryName: getExpenseCategory(e.categoryId)?.label ?? e.name,
      currency: e.currency,
      amountCents: amountCents(e.amount),
    })) ??
    [];
  const amounts = new Map<
    string,
    { label: string; currency: string; cents: number }
  >();
  for (const e of expenses) {
    if (e.amountCents == null || !e.currency) continue;
    const label = e.categoryName || '其他费用';
    const key = e.currency + label;
    amounts.set(key, {
      label,
      currency: e.currency,
      cents: (amounts.get(key)?.cents ?? 0) + e.amountCents,
    });
  }
  const totals = draft
    ? draftCurrencyTotals(draft)
        .map((t) => money(t.amountCents, t.currency))
        .join('、')
    : doc?.amountCents != null
      ? money(doc.amountCents, 'CNY')
      : '';
  const reimbursement =
    draft && ['expense', 'personal'].includes(draft.type ?? '');
  add('金额', totals || (reimbursement ? '待补充实际费用' : ''));
  add(
    '费用构成',
    [...amounts.values()]
      .map((e) => e.label + ' ' + money(e.cents, e.currency))
      .join('、'),
  );
  const files = draft?.files ?? doc?.files;
  if (files?.length) add('附件', files.length + ' 份');
  else if (reimbursement) add('附件', '尚未附凭证');
  if (typeof result?.period === 'string') add('统计期间', result.period);
  if (typeof result?.summary === 'string') add('报告摘要', result.summary);
  else if (typeof result?.proposedReply === 'string')
    add('拟回复', result.proposedReply);
  const sender = item.origin?.senderName;
  const source = [
    typeof sender === 'string' ? sender : doc?.person,
    doc?.sourceLabel || sourceNames[item.source],
  ]
    .filter(Boolean)
    .join(' · ');
  return { facts, source };
}

export function PendingRow({
  item,
  onClick,
}: {
  item: EmployeeItemSummary;
  onClick: () => void;
}) {
  const { facts, source } = useTaskFacts(item);
  const highlights = facts.filter(([k]) =>
    ['金额', '行程', '附件', '报告摘要', '拟回复'].includes(k),
  );
  return (
    <button
      className="ew-row ew-pending"
      type="button"
      onClick={onClick}
      data-item-id={item.id}
    >
      <strong>{item.title}</strong>
      <span>
        {item.action === 'reply' && typeof item.origin?.question === 'string'
          ? item.origin.question + ' · ' + item.summary
          : item.summary}
      </span>
      {highlights.length > 0 && (
        <span className="ew-highlight">
          {highlights.map(([k, v]) => k + ' ' + v).join(' · ')}
        </span>
      )}
      <small>
        {source} · {employeeTime(item.updatedAt)}
      </small>
    </button>
  );
}

export function EmployeeTaskCard({
  item,
  onDetail,
  onAction,
}: {
  item: EmployeeItemSummary;
  onDetail: () => void;
  onAction: () => void;
}) {
  const { facts, source } = useTaskFacts(item);
  const archived = item.status === 'archived';
  const actionable =
    item.action !== 'track-payment' &&
    (item.action || ['draft', 'approval'].includes(item.ref?.type ?? ''));
  return (
    <div className="ew-task-card" data-item-id={item.id}>
      <button
        type="button"
        className="ew-task-detail"
        onClick={onDetail}
        aria-label={'查看明细：' + item.title}
      >
        <span className="ew-task-heading">
          <ItemMark item={item} />
          <strong>{item.title}</strong>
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
        </span>
        {facts.map(([label, value]) => (
          <span key={label} className="ew-task-fact">
            <span>{label}</span>
            <span>{value}</span>
          </span>
        ))}
        {(!facts.length || item.ref?.type === 'approval') && (
          <span className="ew-task-summary">{item.summary}</span>
        )}
        <span className="ew-task-meta">
          {source}
          <span>
            查看明细 <Icon name="chevron" size={13} />
          </span>
        </span>
      </button>
      {(archived || actionable) && (
        <div className="ew-task-actions">
          <Button disabled={archived} onClick={onAction}>
            {archived ? '已办理' : item.actionLabel || '去办理'}
          </Button>
        </div>
      )}
    </div>
  );
}
