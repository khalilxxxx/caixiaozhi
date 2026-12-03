import type { EmployeeState, MainTurn } from './employee-model';
import { isFinanceId } from './finance-model';
import type { QueueItem } from './employee-queue';
import { hikCases, type readAutoReplies } from './hik-model';

function digestText(records: ReturnType<typeof readAutoReplies>) {
  if (records.length === 1) {
    const r = records[0]!;
    return (
      '我已在 HIKLINK 模拟回复' +
      r.person +
      '的「' +
      hikCases[r.matter].title +
      '」咨询。'
    );
  }
  return (
    '我已在 HIKLINK 模拟回复 ' +
    records.length +
    ' 条咨询，可在右侧查看回复汇总。'
  );
}
/** Only recorded deliveries and newly actionable business states produce chat notices. */
export function reconcileEmployeeFeed(
  prev: EmployeeState,
  items: QueueItem[],
  records: ReturnType<typeof readAutoReplies>,
): EmployeeState {
  const seen = new Set(prev.seenAlerts);
  const messages = prev.messages.slice();
  const fresh = records.filter((r) => !seen.has('auto/' + r.id));
  if (fresh.length) {
    fresh.forEach((r) => seen.add('auto/' + r.id));
    const last = messages.at(-1);
    const ids = [
      ...(last?.autoSummary ? (last.autoIds ?? []) : []),
      ...fresh.map((r) => r.id),
    ];
    const entries = records.filter((r) => ids.includes(r.id));
    const turn: MainTurn = {
      id: 'digest/' + fresh[0]!.id,
      role: 'assistant',
      text: digestText(entries),
      autoSummary: true,
      autoIds: ids,
    };
    if (last?.autoSummary)
      messages[messages.length - 1] = { ...turn, id: last.id };
    else messages.push(turn);
  }
  for (const item of items) {
    if (!item.alertId || item.id === 'report') continue;
    const key = item.id + '/' + item.alertId;
    if (seen.has(key)) continue;
    seen.add(key);
    if (
      isFinanceId(item.id) &&
      !prev.financeDuty &&
      item.status !== '已模拟提交'
    )
      continue;
    if (item.id === 'travel' && item.status === '待核对') continue;
    messages.push({
      id: 'notice/' + key,
      role: 'assistant',
      matter: item.id,
      card: true,
      text:
        item.status === '已模拟提交'
          ? item.title + '已模拟提交，本地回执已生成。'
          : item.group === 'review' && !isFinanceId(item.id)
            ? '有一条给' + hikCases[item.id].person + '的回复需要你核对。'
            : item.title + '已准备好，请核对单据。',
    });
  }
  if (seen.size === prev.seenAlerts.length) return prev;
  return { ...prev, seenAlerts: [...seen], messages };
}
