import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { readWorkspace } from '../runtime-client';
import { DetailPanelHeader } from '../DetailPanelHeader';
import { Badge, Button, Icon } from '../ui';
import { ResultSummaryCard, ResultTypeIcon } from '../ResultSummaryCard';
import EmployeeSettings, { type SettingsTab } from './EmployeeSettings';
import { EmployeeItemView, ItemMark } from './EmployeeItemView';
import {
  employeeApi,
  employeeTime,
  errorText,
  refreshEmployee,
  ruleStatusNames,
  sourceNames,
  useEmployeeState,
  type EmployeeItem,
  type EmployeeItemSummary,
  type EmployeeRule,
  type EmployeeSource,
} from './employee-service';
import { useArchivePage } from './employee-archive';
import { EmployeeTaskCard, PendingRow } from './EmployeeTaskCard';
import './employee-workbench.css';

type List =
  'overview' | 'attention' | 'following' | 'archive' | 'hik' | 'channel';
interface Location {
  view: List;
  id?: string;
  manage?: SettingsTab;
}
const listTitles = {
  overview: '工作概览',
  attention: '待处理',
  following: '正在跟进',
  archive: '已办归档',
  hik: 'HIKLINK 协作',
  channel: 'HIKLINK 私聊',
};
function initialRoute(): Location {
  const query = new URLSearchParams(location.hash.split('?')[1]);
  const requested = query.get('view');
  const manage = query.get('manage');
  return {
    view:
      requested && Object.hasOwn(listTitles, requested)
        ? (requested as List)
        : 'overview',
    id: query.get('item') ?? query.get('thread') ?? undefined,
    manage:
      location.hash === '#schedules' || manage === 'schedules'
        ? 'schedules'
        : manage
          ? manage === 'connections'
            ? 'contacts'
            : 'rules'
          : undefined,
  };
}
// 兼容已经保存的旧通知，仅补全助手的通用提示，不改写用户的对话。
function cardMessage(text: string, item: EmployeeItemSummary) {
  if (
    item.action === 'reply' &&
    text === item.summary &&
    typeof item.origin?.question === 'string'
  ) {
    const sender = item.origin.senderName || '对方';
    const prepared =
      typeof item.result === 'object' && item.result.metrics
        ? '报告已整理好'
        : '答复已拟好';
    return `${sender}在 HIKLINK 发来请求：“${item.origin.question}”。${prepared}，请核对后回复。`;
  }
  if (text === '有一笔单据流转到你，需要你核对审批。')
    return '《' + item.title + '》已流转到你，请核对预审结果并审批。';
  if (
    text === '我已根据这条私聊准备未提交的出差申请，请核对行程和事由。' &&
    item.origin?.senderName
  )
    return (
      item.origin.senderName +
      '希望与你安排出差。我已准备《' +
      item.title +
      '》，请核对行程和事由。'
    );
  if (text === '已关联获批行程并准备报销草稿，请补充实际费用和凭证。')
    return (
      '「' +
      item.title.replace(/ · 费用报销$/, '') +
      '」行程已结束，我已准备报销草稿，请补充实际费用和凭证。'
    );
  if (
    item.origin?.event === 'returned' &&
    item.status === 'attention' &&
    text === item.summary
  )
    return (
      '《' + item.title.replace(/ · 补充报销材料$/, '') + '》已退回。' + text
    );
  if (text === '已准备未提交草稿，请核对后继续填写。')
    return '我已准备《' + item.title + '》草稿，请核对后继续填写。';
  return text;
}
function readDraft() {
  try {
    return sessionStorage.getItem('cx.employee.composer.v2') ?? '';
  } catch {
    return '';
  }
}
const wideScreen = () => window.matchMedia('(min-width:1100px)').matches;
function ItemRow({
  item,
  onClick,
}: {
  item: EmployeeItemSummary;
  onClick: () => void;
}) {
  if (item.status === 'attention')
    return <PendingRow item={item} onClick={onClick} />;
  return (
    <button
      className="ew-row"
      type="button"
      data-item-id={item.id}
      onClick={onClick}
    >
      <ItemMark item={item} />
      <span className="ew-row-copy">
        <strong>{item.title}</strong>
        <small>
          {item.source === 'hiklink' &&
          typeof item.origin?.senderName === 'string'
            ? item.origin.senderName + ' · '
            : ''}
          {sourceNames[item.source]}
        </small>
      </span>
      <Icon name="chevron" size={14} />
    </button>
  );
}
export default function EmployeeWorkspace({
  onOpenBusiness,
  onOpenConversation,
}: {
  onOpenBusiness?: (item: EmployeeItem) => void;
  onOpenConversation?: (id: string) => Promise<void>;
}) {
  const { state, error: connectionError } = useEmployeeState();
  // 私聊和应用事件可以在另一个页面创建或更新关联单据。
  const linkedVersions = state?.items
    .filter(
      (item) => item.ref?.type === 'draft' || item.ref?.type === 'approval',
    )
    .map((item) => item.id + '/' + item.version)
    .sort()
    .join(',');
  useEffect(() => {
    if (linkedVersions)
      void readWorkspace().catch(() => {
        // 工作区连接状态会报告读取失败；事项本身的摘要仍可用。
      });
  }, [linkedVersions]);
  const [route, setRoute] = useState(initialRoute);
  const [manager, setManager] = useState<SettingsTab | undefined>(route.manage);
  const [ruleId, setRuleId] = useState<string>();
  const [wide, setWide] = useState(wideScreen);
  const [showRail, setShowRail] = useState(
    () => wideScreen() || !!route.id || route.view !== 'overview',
  );
  const [actionId, setActionId] = useState<string>();
  const actionDialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = actionDialog.current;
    if (actionId && node && !node.open) node.showModal();
  }, [actionId]);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [retry, setRetry] = useState(0);
  const [lookup, setLookup] = useState<EmployeeItem>();
  const [lookupError, setLookupError] = useState('');
  const [draft, setDraft] = useState(readDraft);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const draftRequest = useRef<{ text: string; id: string } | null>(null);
  const railTrigger = useRef<HTMLElement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const drawerOpen = !!route.id || route.view !== 'overview';
  const drawerHistory = useRef<
    Array<{ route: Location; rail: boolean; trigger: HTMLElement | null }>
  >([]);
  const overviewScroll = useRef<HTMLDivElement>(null);
  const detailScroll = useRef<HTMLDivElement>(null);
  const listScroll = useRef<Partial<Record<List, number>>>({});
  const focusDirection = useRef<string | undefined>(undefined);
  const stream = useRef<HTMLDivElement>(null);
  const textbox = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);
  const restorePosition = useRef<number | null>(null);
  useEffect(() => {
    const q = window.matchMedia('(min-width:1100px)');
    const widthChanged = () => {
      setWide(q.matches);
      setShowRail(q.matches || !!initialRoute().id);
    };
    const changed = () => {
      const next = initialRoute();
      drawerHistory.current = [];
      setRoute(next);
      setManager(next.manage);
      if (next.id || next.view !== 'overview') setShowRail(true);
    };
    q.addEventListener('change', widthChanged);
    window.addEventListener('hashchange', changed);
    return () => {
      q.removeEventListener('change', widthChanged);
      window.removeEventListener('hashchange', changed);
    };
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem('cx.employee.composer.v2', draft);
    } catch {
      /* storage is optional */
    }
  }, [draft]);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!wide && showRail && !node.open) node.showModal();
    if ((wide || !showRail) && node.open) node.close();
  }, [wide, showRail]);
  useLayoutEffect(() => {
    const el = drawer.current;
    if (drawerOpen && el && !el.open) el.showModal();
    return () => el?.close();
  }, [drawerOpen, wide]);
  const filtering = !!(query.trim() || source || from || to);
  const archiveList = route.view === 'archive' || route.view === 'hik';
  const params = new URLSearchParams({
    source: route.view === 'hik' ? 'hiklink' : source,
  });
  if (route.view === 'archive') {
    if (query.trim()) params.set('q', query.trim());
    if (from) params.set('from', from);
    if (to) params.set('to', to);
  }
  const archiveVersion =
    String(state?.hikArchivedToday ?? 0) +
    '/' +
    String(state?.archivedCards?.length ?? 0);
  const archived = useArchivePage(
    params.toString(),
    archiveList && !route.id && showRail,
    archiveList && showRail,
    archiveVersion,
  );
  const byId = useMemo(
    () =>
      new Map<string, EmployeeItemSummary>(
        [...(state?.archivedCards ?? []), ...(state?.items ?? [])].map((i) => [
          i.id,
          i,
        ]),
      ),
    [state],
  );
  const known = route.id
    ? state?.items.find((i) => i.id === route.id)
    : undefined;
  useEffect(() => {
    const id = route.id;
    setLookupError('');
    setLookup(undefined);
    if (!id || known) return;
    let current = true;
    employeeApi<{ item: EmployeeItem }>('/items/' + encodeURIComponent(id))
      .then(({ item }) => {
        if (current) setLookup(item);
      })
      .catch((e) => {
        if (current) setLookupError(errorText(e));
      });
    return () => {
      current = false;
    };
  }, [route.id, known, retry]);
  const item = known ?? (lookup?.id === route.id ? lookup : undefined);
  function rememberTrigger() {
    railTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  }
  function show(view: List, id?: string) {
    const area = drawerOpen ? detailScroll.current : overviewScroll.current;
    if (!route.id && area) listScroll.current[route.view] = area.scrollTop;
    drawerHistory.current.push({
      route,
      rail: showRail,
      trigger:
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
    });
    focusDirection.current = 'heading';
    rememberTrigger();
    setRoute({ view, id });
    setShowRail(true);
  }
  function openChatCard(id: string) {
    const active = state?.items.find((i) => i.id === id);
    if (active?.action && active.action !== 'track-payment') setActionId(id);
    else if (
      active &&
      onOpenBusiness &&
      (active.ref?.type === 'draft' || active.ref?.type === 'approval')
    )
      onOpenBusiness(active);
    else show(active ? 'following' : 'archive', id);
  }
  const actionItem = state?.items.find((i) => i.id === actionId);
  function back() {
    const previous = drawerHistory.current.pop();
    focusDirection.current = route.id ?? 'heading';
    setRoute(previous?.route ?? { view: 'overview' });
    setShowRail(previous?.rail ?? wide);
    if (previous?.trigger)
      requestAnimationFrame(() => {
        if (previous.trigger?.isConnected)
          previous.trigger.focus({ preventScroll: true });
      });
  }
  function closeRail() {
    const entry = drawerHistory.current[0];
    drawerHistory.current = [];
    setRoute({ view: 'overview' });
    setShowRail(drawerOpen ? (entry?.rail ?? wide) : false);
    requestAnimationFrame(() => {
      const trigger = entry?.trigger ?? railTrigger.current;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      else textbox.current?.focus({ preventScroll: true });
    });
  }
  function openRule(rule: EmployeeRule) {
    setRuleId(rule.id);
    setManager('rules');
  }
  useLayoutEffect(() => {
    if (!showRail) return;
    const area = drawerOpen ? detailScroll.current : overviewScroll.current;
    if (area && !route.id) area.scrollTop = listScroll.current[route.view] ?? 0;
    const target = focusDirection.current;
    if (!target) return;
    const row =
      target !== 'heading' && area
        ? Array.from(
            area.querySelectorAll<HTMLButtonElement>('[data-item-id]'),
          ).find((node) => node.dataset.itemId === target)
        : null;
    const heading =
      document.querySelector<HTMLElement>('#ew-panel-title') ??
      document.querySelector<HTMLElement>('.ew-profile .icon-btn');
    (row ?? heading)?.focus({ preventScroll: true });
    focusDirection.current = undefined;
  }, [route, showRail]);
  const lastMessage = state?.messages.at(-1)?.id;
  useLayoutEffect(() => {
    if (!lastMessage || !stream.current) return;
    if (restorePosition.current === null) {
      let stored: string | null = null;
      try {
        stored = sessionStorage.getItem('cx.employee.scroll.v2');
      } catch {
        /* optional */
      }
      stream.current.scrollTop =
        stored === null ? stream.current.scrollHeight : Number(stored);
      restorePosition.current = stream.current.scrollTop;
    } else if (nearBottom.current)
      stream.current.scrollTop = stream.current.scrollHeight;
  }, [lastMessage]);
  async function send(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    if (draftRequest.current?.text !== text)
      draftRequest.current = { text, id: crypto.randomUUID() };
    setSending(true);
    setSendError('');
    try {
      await employeeApi('/messages', {
        text,
        requestId: draftRequest.current.id,
      });
      draftRequest.current = null;
      setDraft((s) => (s.trim() === text ? '' : s));
      nearBottom.current = true;
      await refreshEmployee();
    } catch (cause) {
      setSendError(errorText(cause));
    } finally {
      setSending(false);
      textbox.current?.focus();
    }
  }
  async function retryJob(id: string) {
    setSendError('');
    try {
      await employeeApi('/jobs/retry', { requestId: id });
      await refreshEmployee();
    } catch (cause) {
      setSendError(errorText(cause));
    }
  }
  const attention = (state?.items ?? [])
    .filter((i) => i.status === 'attention')
    .sort((a, b) => (a.priority ?? 1) - (b.priority ?? 1));
  const following = (state?.items ?? []).filter((i) => i.status === 'active');
  const hik = [
    ...(state?.items ?? []).filter((i) => i.source === 'hiklink'),
    ...archived.items,
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const list =
    route.view === 'archive'
      ? archived.items
      : route.view === 'hik'
        ? hik
        : route.view === 'attention'
          ? attention
          : following;
  function listRows(items: EmployeeItemSummary[], view: List) {
    return items.map((i) => (
      <ItemRow key={i.id} item={i} onClick={() => show(view, i.id)} />
    ));
  }
  function group(
    label: '待处理' | '正在跟进',
    items: EmployeeItem[],
    view: List,
  ) {
    return (
      <section className="ew-group" aria-label={label}>
        <div className="ew-section-head">
          <h3>
            {label} <span>{items.length}</span>
          </h3>
          {items.length > 0 && (
            <button
              type="button"
              className="ew-link"
              aria-label={'查看全部' + label}
              onClick={() => show(view)}
            >
              查看全部
            </button>
          )}
        </div>
        {items.length ? (
          listRows(items.slice(0, 3), view)
        ) : (
          <p className="ew-empty">
            {label === '待处理' ? '暂无待处理事项' : '暂无正在跟进的事项'}
          </p>
        )}
      </section>
    );
  }
  const archiveToday = state?.hikArchivedToday ?? 0;
  const overview = (
    <>
      <div className="ew-profile">
        <div className="ew-profile-row">
          <img src="/agent-assets/xiaozhi-employee.svg" alt="" />
          <div>
            <h2>你的小智</h2>
            <p>吴侠的个人财务助理</p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="收起工作概览"
            onClick={closeRail}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <Button
          icon="settings"
          onClick={() => {
            setRuleId(undefined);
            setManager('rules');
          }}
        >
          管理小智
        </Button>
      </div>
      <div className="ew-rail-scroll" ref={overviewScroll}>
        {!state ? (
          <p className="ew-empty" role="status">
            {connectionError ? '工作记录暂不可用' : '正在读取工作记录…'}
          </p>
        ) : (
          <>
            {group('待处理', attention, 'attention')}
            {group('正在跟进', following, 'following')}
            <section className="ew-group">
              <div className="ew-section-head">
                <h3>HIKLINK 协作</h3>
                <button
                  type="button"
                  className="ew-link"
                  onClick={() => show('channel')}
                >
                  打开 HIKLINK <Icon name="chevron" size={14} />
                </button>
              </div>
              <button
                type="button"
                className="ew-summary-link"
                onClick={() => show('hik')}
              >
                <img src="/agent-assets/hiklink-icon.png" alt="" />
                <span>
                  <strong>私聊协作记录</strong>
                  <small>今日已办 {archiveToday} 件</small>
                </span>
                <Icon name="chevron" size={15} />
              </button>
            </section>
            <button
              type="button"
              className="ew-archive-entry"
              onClick={() => show('archive')}
            >
              <Icon name="folder" size={18} />
              <span>已办归档</span>
              <Icon name="chevron" size={15} />
            </button>
          </>
        )}
      </div>
    </>
  );
  const panel = (
    <>
      <DetailPanelHeader
        title={
          route.id
            ? item?.status === 'archived'
              ? '归档详情'
              : '事项详情'
            : listTitles[route.view]
        }
        titleId="ew-panel-title"
        onClose={closeRail}
        back={{
          label:
            drawerHistory.current.at(-1)?.route.view === 'archive'
              ? '返回归档列表'
              : route.id &&
                  drawerHistory.current.at(-1)?.route.view !== 'overview' &&
                  drawerHistory.current.length
                ? '返回事项列表'
                : '返回' +
                  listTitles[
                    drawerHistory.current.at(-1)?.route.view ?? 'overview'
                  ],
          onClick: back,
        }}
      />
      <div
        className="ew-rail-scroll ew-detail-scroll"
        ref={detailScroll}
        key={route.id ?? route.view}
      >
        {route.view === 'channel' ? (
          <iframe
            title="HIKLINK 私聊"
            src="/hiklink.html"
            className="ew-channel-frame"
          />
        ) : route.id ? (
          item ? (
            <EmployeeItemView
              key={item.id + ':' + item.version}
              item={item}
              onOpenBusiness={onOpenBusiness}
            />
          ) : lookupError ? (
            <p role="alert">
              {lookupError}{' '}
              <button
                className="ew-link"
                onClick={() => setRetry((s) => s + 1)}
              >
                重试
              </button>
            </p>
          ) : (
            <p role="status">正在读取事项…</p>
          )
        ) : (
          <>
            {route.view === 'archive' && (
              <div className="ew-filter">
                <label className="ew-search">
                  <Icon name="search" size={16} />
                  <input
                    type="search"
                    value={query}
                    aria-label="搜索已办归档"
                    placeholder="搜索已办归档"
                    maxLength={500}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <label>
                  来源
                  <select
                    aria-label="筛选归档来源"
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                  >
                    <option value="">全部来源</option>
                    {Object.entries(sourceNames).map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <details>
                  <summary>办结日期</summary>
                  <div className="ew-dates">
                    <label>
                      起始日期
                      <input
                        type="date"
                        value={from}
                        max={to || undefined}
                        onChange={(e) => setFrom(e.target.value)}
                      />
                    </label>
                    <label>
                      结束日期
                      <input
                        type="date"
                        value={to}
                        min={from || undefined}
                        onChange={(e) => setTo(e.target.value)}
                      />
                    </label>
                  </div>
                </details>
              </div>
            )}
            {archiveList && archived.error ? (
              <p role="alert">{archived.error} </p>
            ) : archiveList && archived.busy && !list.length ? (
              <p role="status">正在搜索…</p>
            ) : list.length ? (
              listRows(list, route.view)
            ) : (
              <p className="ew-empty">
                {route.view === 'archive' && filtering
                  ? '没有符合条件的归档'
                  : '暂无记录'}
              </p>
            )}
          </>
        )}
      </div>
      {!route.id && archiveList && (
        <footer className="ew-drawer-footer">
          {route.view === 'hik' && (
            <button
              type="button"
              className="ew-external"
              onClick={() => show('channel')}
            >
              打开 HIKLINK 私聊 <Icon name="chevron" size={14} />
            </button>
          )}

          {archiveList && archived.offset < archived.total && (
            <Button
              variant="link"
              disabled={archived.busy}
              onClick={() => void archived.loadMore()}
            >
              {archived.busy ? '正在读取…' : '加载更多'}
            </Button>
          )}
          {archiveList && !archived.busy && !archived.error && (
            <button
              type="button"
              className="ew-link"
              onClick={() => void archived.reload()}
            >
              刷新记录
            </button>
          )}
          {archived.error && (
            <button className="ew-link" onClick={() => void archived.reload()}>
              重试
            </button>
          )}
        </footer>
      )}
    </>
  );
  return (
    <section
      className={'ew-space' + (showRail && wide ? ' ew-with-rail' : '')}
      aria-label="你的小智工作台"
    >
      <div className="ew-chat">
        {!showRail && (
          <div className="ew-top">
            <Button
              icon="layout"
              onClick={() => {
                rememberTrigger();
                setShowRail(true);
              }}
            >
              工作概览
            </Button>
          </div>
        )}
        {connectionError && (
          <div className="ew-connection" role="alert">
            {connectionError}
            <button className="ew-link" onClick={() => void refreshEmployee()}>
              重新连接
            </button>
          </div>
        )}
        <div
          className="ew-chat-stream"
          ref={stream}
          onScroll={(e) => {
            const el = e.currentTarget;
            nearBottom.current =
              el.scrollHeight - el.clientHeight - el.scrollTop < 90;
            try {
              sessionStorage.setItem(
                'cx.employee.scroll.v2',
                String(el.scrollTop),
              );
            } catch {
              /* optional */
            }
          }}
        >
          <div
            className="ew-messages"
            role="log"
            aria-label="主会话消息"
            aria-live="polite"
          >
            {!state && !connectionError && (
              <p role="status">正在读取工作记录…</p>
            )}
            {state && !state.messages.length && (
              <div className="ew-welcome">
                <h2>有什么工作需要我跟进？</h2>
              </div>
            )}
            {state?.messages.map((m, index) => {
              const linked = m.itemId ? byId.get(m.itemId) : undefined;
              const rule = m.ruleId
                ? state.rules.find((r) => r.id === m.ruleId)
                : undefined;
              const date = new Date(m.at).toLocaleDateString('zh-CN', {
                month: 'long',
                day: 'numeric',
              });
              const showDate =
                index === 0 ||
                new Date(state.messages[index - 1]!.at).toDateString() !==
                  new Date(m.at).toDateString();
              return (
                <div key={m.id}>
                  {showDate && <div className="ew-date">{date}</div>}
                  <article
                    className={'ew-message ' + m.role}
                    aria-label={m.role === 'user' ? '我的消息' : '小智的消息'}
                  >
                    <div className="ew-message-body">
                      <p>
                        {m.role === 'assistant' && linked
                          ? cardMessage(m.text, linked)
                          : m.text}
                      </p>
                      {m.role === 'assistant' && linked && (
                        <EmployeeTaskCard
                          item={linked}
                          onDetail={() =>
                            show(
                              linked.status === 'archived'
                                ? 'archive'
                                : 'overview',
                              linked.id,
                            )
                          }
                          onAction={() => openChatCard(linked.id)}
                        />
                      )}
                      {rule && (
                        <ResultSummaryCard
                          mark={<ResultTypeIcon kind="rule" />}
                          title={rule.text}
                          subtitle={rule.trigger}
                          status={ruleStatusNames[rule.status]}
                          onOpen={() => openRule(rule)}
                        />
                      )}
                      {m.retryRequestId && (
                        <Button
                          variant="link"
                          onClick={() => void retryJob(m.retryRequestId!)}
                        >
                          重新办理
                        </Button>
                      )}
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        </div>
        <div className="ew-composer-wrap">
          {sendError && (
            <p role="alert" className="ew-error">
              {sendError}
            </p>
          )}
          <form className="ew-composer" onSubmit={send}>
            <textarea
              ref={textbox}
              aria-label="给你的小智发消息"
              rows={1}
              maxLength={8000}
              placeholder="给你的小智发消息…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button
              type="submit"
              aria-label="发送"
              className="send-button"
              disabled={!state || !draft.trim() || sending}
            >
              <Icon name="up" size={18} />
            </button>
          </form>
        </div>
      </div>
      {wide ? (
        showRail && (
          <aside
            className="ew-rail ew-floating"
            aria-label="工作概览"
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.defaultPrevented && !manager) {
                e.stopPropagation();
                closeRail();
              }
            }}
          >
            {overview}
          </aside>
        )
      ) : (
        <dialog
          className="ew-rail ew-mobile-rail ew-floating"
          aria-label="工作概览"
          ref={dialog}
          onCancel={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault();
              closeRail();
            }
          }}
        >
          {showRail && overview}
        </dialog>
      )}
      {drawerOpen && (
        <dialog
          ref={drawer}
          className="ew-rail ew-mobile-rail ew-detail-rail"
          aria-label="工作详情"
          onCancel={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault();
              closeRail();
            }
          }}
        >
          {panel}
        </dialog>
      )}
      {actionId && (
        <dialog
          className="ew-action-dialog"
          ref={actionDialog}
          aria-labelledby="ew-action-title"
          onClose={() => setActionId(undefined)}
        >
          <div className="ew-action-heading">
            <h2 id="ew-action-title">
              {actionItem?.actionLabel ?? '办理结果'}
            </h2>
            <button
              className="icon-btn"
              aria-label="关闭办理窗口"
              onClick={() => actionDialog.current?.close()}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
          {actionItem ? (
            <EmployeeItemView
              key={actionItem.id + ':' + actionItem.version}
              item={actionItem}
              actionOnly
            />
          ) : (
            <p role="status">{byId.get(actionId)?.summary ?? '事项已办结。'}</p>
          )}
        </dialog>
      )}
      {manager && (
        <EmployeeSettings
          state={state}
          initialTab={manager}
          initialRule={ruleId}
          onClose={() => setManager(undefined)}
          onOpenConversation={onOpenConversation}
        />
      )}
    </section>
  );
}
