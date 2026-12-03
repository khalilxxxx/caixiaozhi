import {
  financeKind,
  financeTripDestination,
  isFinanceId,
  readFinanceState,
  type FinanceKind,
} from './finance-model';
import { matchMatter, type MatterId } from './employee-model';
import { type QueueItem } from './employee-queue';
type Decision =
  | { kind: 'target'; id: MatterId }
  | { kind: 'choose'; ids: MatterId[] }
  | { kind: 'create'; type: FinanceKind; destination?: string; event: boolean }
  | { kind: 'summary' }
  | { kind: 'paused' };
export function resolveInstruction(
  text: string,
  items: QueueItem[],
  context: MatterId | undefined,
  financeDuty: boolean,
): Decision {
  const explicit = items.find((i) => text.includes(i.title));
  if (explicit && !/新建|另一[笔份]|再[办开建]/.test(text))
    return { kind: 'target', id: explicit.id };
  if (
    context &&
    items.some((i) => i.id === context) &&
    /语气|客气|礼貌|把(?:这条|这段|这份)?(?:答复|回复|措辞|文字)改|第二部分/.test(
      text,
    )
  )
    return { kind: 'target', id: context };
  const kind = matchMatter(text);
  const event = /行程(?:已|刚刚|刚)?结束|出差(?:已|刚)?结束/.test(text);
  const manual = /帮我|请|新建|另[开建起]|办理|报销/.test(text);
  if (event && !manual && !financeDuty) return { kind: 'paused' };
  if (!kind && !event && /所有|最近|汇报|在忙|整体|有哪些/.test(text))
    return { kind: 'summary' };
  if (kind === 'travel' || kind === 'expense' || event) {
    const type = event ? 'expense' : (kind as FinanceKind);
    const candidates = items.filter(
      (i) => isFinanceId(i.id) && financeKind(i.id) === type,
    );
    const cityOf = (i: QueueItem) =>
      isFinanceId(i.id)
        ? readFinanceState(i.id).draft.destination.trim().replace(/市$/, '')
        : '';
    const named = candidates.filter(
      (i) => cityOf(i) && text.includes(cityOf(i)),
    );
    const city =
      financeTripDestination(text) ??
      named.map(cityOf)[0] ??
      text.match(
        /上海|杭州|北京|深圳|苏州|南京|武汉|广州|成都|重庆|宁波|西安|天津|合肥|厦门|青岛|长沙|福州|济南|无锡|昆明/,
      )?.[0];
    if (
      event ||
      /新建|新增|再[办开建]|另[起建开]|(?:新|另|再)一[笔份个张]/.test(text) ||
      (city && !named.length && !/目的地|目的城市/.test(text))
    )
      return {
        kind: 'create',
        type,
        destination: city,
        event: event && !manual,
      };
    if (named.length === 1) return { kind: 'target', id: named[0]!.id };
    const options = named.length ? named : candidates;
    if (context && options.some((i) => i.id === context))
      return { kind: 'target', id: context };
    if (options.length === 1) return { kind: 'target', id: options[0]!.id };
    return { kind: 'choose', ids: options.map((i) => i.id) };
  }
  if (kind) return { kind: 'target', id: kind };
  const named = items.filter(
    (i) =>
      text.includes(i.title) ||
      (!isFinanceId(i.id) && text.includes(i.source.split(' · ')[0]!)),
  );
  if (named.length === 1) return { kind: 'target', id: named[0]!.id };
  if (context && items.some((i) => i.id === context))
    return { kind: 'target', id: context };
  if (/进度|进展/.test(text) && !/它|那[个笔件]|这[个笔件]/.test(text))
    return { kind: 'summary' };
  return {
    kind: 'choose',
    ids: (named.length ? named : items).map((i) => i.id),
  };
}
