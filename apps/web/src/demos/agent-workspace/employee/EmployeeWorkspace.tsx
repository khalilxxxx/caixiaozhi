import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react';
import { ContextHelp } from '../ContextHelp';
import { Badge, Icon } from '../ui';
import { ResultSummaryCard } from '../ResultSummaryCard';
import { EmployeeMatterMark } from './EmployeeMatterMark';
import { FinanceDetail } from './FinanceThread';
import {
  applyFinanceInstruction,
  createFinanceMatter,
  isFinanceId,
} from './finance-model';
import { HikDetail } from './HikThreads';
import { HikAutoReplies } from './HikAutoReplies';
import {
  applyHikInstruction,
  initializeHikSources,
  readAutoReplies,
  reportFigures,
  requestsReportGeneration,
} from './hik-model';
import EmployeeSettings from './EmployeeSettings';
import {
  employeeRoute,
  employeeHash,
  readEmployee,
  subscribeEmployee,
  updateEmployee,
  type EmployeeState,
  type MainTurn,
  type MatterId,
  type EmployeePanel,
} from './employee-model';
import { EmployeeDetailsButton, EmployeeShell } from './EmployeeShell';
import {
  queueStatusTone,
  readEmployeeQueue,
  subscribeEmployeeQueue,
  type QueueItem,
} from './employee-queue';
import { resolveInstruction } from './employee-commands';
import { reconcileEmployeeFeed } from './employee-feed';
import './employee.css';

const mark = '/agent-assets/xiaozhi-employee.svg';
const figures = reportFigures();
const subscribeRoute = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};
const turn = (
  role: MainTurn['role'],
  text: string,
  more: Partial<MainTurn> = {},
): MainTurn => ({ id: crypto.randomUUID(), role, text, ...more });

function MatterLink({
  item,
  onOpen,
  card = false,
}: {
  item: QueueItem;
  onOpen: (id: MatterId) => void;
  card?: boolean;
}) {
  return (
    <ResultSummaryCard
      mark={<EmployeeMatterMark id={item.id} />}
      title={item.title}
      subtitle={card ? item.summary : item.action}
      status={item.status}
      tone={queueStatusTone(item)}
      onOpen={() => onOpen(item.id)}
    />
  );
}

export default function EmployeeWorkspace({
  onOpenConversation,
}: {
  onOpenConversation: (id: string) => Promise<void>;
}) {
  const hash = useSyncExternalStore(subscribeRoute, () => location.hash);
  const { panel, settings } = employeeRoute(hash);
  const state = useSyncExternalStore(
    subscribeEmployee,
    readEmployee,
    readEmployee,
  );
  const [sourcesReady, setSourcesReady] = useState(false);
  const initial = useRef(state);
  useEffect(() => {
    initializeHikSources(initial.current.autoReply, initial.current.hikDuty);
    setSourcesReady(true);
  }, []);
  const snapshot = useCallback(
    () =>
      JSON.stringify({
        items: readEmployeeQueue(state.autoReply, state.hikDuty),
        records: readAutoReplies(),
      }),
    [state.autoReply, state.hikDuty],
  );
  const data = useSyncExternalStore(subscribeEmployeeQueue, snapshot, snapshot);
  const { items: queue, records } = useMemo(
    () =>
      JSON.parse(data) as {
        items: QueueItem[];
        records: ReturnType<typeof readAutoReplies>;
      },
    [data],
  );
  const job = state.reportJob;
  const items = useMemo(
    () =>
      job
        ? queue.map((item): QueueItem =>
            item.id === 'report'
              ? {
                  ...item,
                  group: 'following',
                  phase: 'active',
                  status: '正在汇总明细',
                  summary: '正在整理本期差旅费用。',
                }
              : item,
          )
        : queue,
    [queue, job],
  );
  useEffect(() => {
    if (sourcesReady)
      updateEmployee((prev) => reconcileEmployeeFeed(prev, items, records));
  }, [items, records, sourcesReady]);
  const lookup = (id?: MatterId) => items.find((i) => i.id === id);
  const refItem = lookup(state.context);
  const selected =
    panel && panel !== 'auto-replies' ? lookup(panel) : undefined;
  const [returnToDigest, setReturnToDigest] = useState(false);
  const [picker, setPicker] = useState<true | MainTurn>();
  const pickerDialog = useRef<HTMLDialogElement>(null);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const stream = useRef<HTMLDivElement>(null);
  const chatOpener = useRef<HTMLElement | null>(null);
  const focusAfterClose = useRef(false);
  const useComposerOnClose = useRef(false);
  useLayoutEffect(() => {
    if (panel || !focusAfterClose.current) return;
    focusAfterClose.current = false;
    const source = chatOpener.current;
    const openDialog = document.querySelector<HTMLDialogElement>(
      '.ed-rail-dialog[open]',
    );
    if (useComposerOnClose.current)
      prompt.current?.focus({ preventScroll: true });
    else if (
      source?.isConnected &&
      !source.closest('[hidden], dialog:not([open])') &&
      (!openDialog || openDialog.contains(source))
    )
      source.focus({ preventScroll: true });
    else
      (
        openDialog?.querySelector<HTMLButtonElement>('.er-close') ??
        prompt.current
      )?.focus({ preventScroll: true });
    useComposerOnClose.current = false;
  }, [panel]);
  const nearBottom = useRef(true);
  useLayoutEffect(() => {
    try {
      const node = stream.current;
      const saved = sessionStorage.getItem('cx.employee.chat.scroll');
      if (node && saved !== null) {
        node.scrollTop = Number(saved) || 0;
        nearBottom.current =
          node.scrollHeight - node.clientHeight - node.scrollTop < 56;
      }
    } catch {
      /* optional */
    }
  }, []);
  const scrollToLatest = () =>
    requestAnimationFrame(() => {
      if (stream.current)
        stream.current.scrollTop = stream.current.scrollHeight;
    });
  const lastMessage = state.messages.at(-1)?.id;
  useEffect(() => {
    if (nearBottom.current && lastMessage) scrollToLatest();
  }, [lastMessage]);
  useLayoutEffect(() => {
    if (picker && !pickerDialog.current?.open)
      pickerDialog.current?.showModal();
    if (!picker && pickerDialog.current?.open) pickerDialog.current.close();
  }, [picker]);
  function patch(changes: Partial<EmployeeState>) {
    updateEmployee((prev) => ({ ...prev, ...changes }));
  }
  function openPanel(id: EmployeePanel) {
    chatOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setReturnToDigest(false);
    location.hash = employeeHash(id);
  }
  function dismissPanel() {
    focusAfterClose.current = true;
    setReturnToDigest(false);
    location.hash = employeeHash();
  }
  function join(id: MatterId) {
    useComposerOnClose.current = window.matchMedia(
      '(max-width: 1099px)',
    ).matches;
    patch({ context: id });
    requestAnimationFrame(() => prompt.current?.focus({ preventScroll: true }));
  }
  function apply(id: MatterId, text: string, token: string) {
    return isFinanceId(id)
      ? applyFinanceInstruction(id, text, token)
      : applyHikInstruction(id, text, token, state.autoReply, state.hikDuty);
  }
  useEffect(() => {
    if (!job) return;
    const timer = window.setTimeout(
      () => {
        const result = applyHikInstruction(
          'report',
          job.instruction,
          job.token,
          state.autoReply,
          state.hikDuty,
        );
        const finished = turn('assistant', result, {
          matter: 'report',
          card: true,
        });
        updateEmployee((prev) =>
          prev.reportJob?.token === job.token
            ? {
                ...prev,
                reportJob: undefined,
                messages: [...prev.messages, finished],
              }
            : prev,
        );
      },
      Math.max(0, job.readyAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [job, state.autoReply, state.hikDuty]);
  function send(event: FormEvent) {
    event.preventDefault();
    const text = state.draft.trim();
    if (!text) return;
    const user = turn('user', text);
    let reply: MainTurn;
    const changes: Partial<EmployeeState> = { draft: '' };
    if (
      /以后|今后|优先汇报/.test(text) &&
      /优先|先汇报|先看/.test(text) &&
      /报告|分析|报销/.test(text)
    ) {
      changes.priority = /报销/.test(text) ? 'expense' : 'report';
      reply = turn(
        'assistant',
        '记下了，以后优先汇报' +
          (changes.priority === 'expense' ? '差旅报销' : '分析报告') +
          '。',
      );
    } else {
      const decision = resolveInstruction(
        text,
        items,
        refItem?.id,
        state.financeDuty,
      );
      if (decision.kind === 'summary')
        reply = turn(
          'assistant',
          items.map((item) => item.title + ' · ' + item.status).join('\n'),
        );
      else if (decision.kind === 'choose')
        reply = turn('assistant', '你指的是哪一件工作？', {
          choices: true,
          request: text,
          candidates: decision.ids,
        });
      else if (decision.kind === 'paused')
        reply = turn(
          'assistant',
          '差旅与报销的主动提醒已暂停。需要办理时，可以直接交代我新建报销。',
        );
      else if (decision.kind === 'target' && decision.id === 'report' && job)
        reply = turn(
          'assistant',
          '上一条分析指令正在处理，完成后我会把报告发在这里。',
        );
      else if (
        decision.kind === 'target' &&
        decision.id === 'report' &&
        requestsReportGeneration(text)
      ) {
        changes.reportJob = {
          token: user.id,
          instruction: text,
          readyAt: Date.now() + 2600,
        };
        reply = turn(
          'assistant',
          '收到，我来整理研发部 11 月的差旅明细，完成后把报告发给你。',
        );
      } else {
        try {
          const id =
            decision.kind === 'create'
              ? createFinanceMatter(
                  decision.type,
                  decision.destination,
                  decision.event,
                )
              : decision.id;
          const result = apply(id, text, user.id);
          reply = turn(
            'assistant',
            (decision.kind === 'create'
              ? '已新建' +
                (decision.destination ?? '') +
                (decision.type === 'expense' ? '报销' : '出差申请') +
                '草稿。\n'
              : '') + result,
            { matter: id },
          );
        } catch {
          reply = turn(
            'assistant',
            '这次草稿未保存，请检查浏览器可用空间后重试。',
          );
        }
      }
    }
    nearBottom.current = true;
    updateEmployee((prev) => ({
      ...prev,
      ...changes,
      messages: [...prev.messages, user, reply],
    }));
    scrollToLatest();
  }
  function pick(id: MatterId) {
    if (picker && picker !== true && picker.request && !picker.resolved) {
      const msg = picker;
      const result = apply(id, msg.request!, msg.id);
      const response = turn('assistant', result, { matter: id });
      updateEmployee((prev) => ({
        ...prev,
        messages: [
          ...prev.messages.map((m) =>
            m.id === msg.id ? { ...m, resolved: true } : m,
          ),
          response,
        ],
      }));
      scrollToLatest();
    } else join(id);
    setPicker(undefined);
  }
  const renderDetail = (attach: () => void) =>
    panel === 'auto-replies' ? (
      <HikAutoReplies
        records={records}
        onOpen={(id) => {
          setReturnToDigest(true);
          location.hash = employeeHash(id);
        }}
      />
    ) : (
      selected &&
      (isFinanceId(selected.id) ? (
        <FinanceDetail id={selected.id} onDiscuss={attach} />
      ) : (
        <HikDetail
          id={selected.id}
          autoReply={state.autoReply}
          autoAccept={state.hikDuty}
          onDiscuss={attach}
        />
      ))
    );
  const railItems = items.filter((item) => !item.automatic);
  const today = new Date().toLocaleDateString();
  const todayCount = records.filter(
    (r) => r.sentAt && new Date(r.sentAt).toLocaleDateString() === today,
  ).length;
  const ordered =
    state.priority === 'report'
      ? (['report', 'expense'] as const)
      : (['expense', 'report'] as const);
  return (
    <section className="employee-space" aria-label="你的小智工作区">
      <EmployeeShell
        panel={panel}
        renderDetail={renderDetail}
        panelTitle={
          panel === 'auto-replies'
            ? 'HIKLINK 自动回复'
            : (selected?.title ?? '工作详情')
        }
        items={railItems}
        autoCount={records.length}
        todayCount={todayCount}
        onOpen={openPanel}
        onDismiss={dismissPanel}
        onJoin={join}
        backToDigest={returnToDigest && panel !== 'auto-replies'}
        onBack={() => {
          if (returnToDigest) {
            setReturnToDigest(false);
            location.hash = employeeHash('auto-replies');
          } else dismissPanel();
        }}
        onSettings={() => {
          location.hash = employeeHash(panel, 'duties');
        }}
      >
        <header className="ed-header">
          <h1>你的小智</h1>
          <div className="ed-header-actions">
            {!panel && <ContextHelp />}
            <EmployeeDetailsButton />
          </div>
        </header>
        <div
          className="emp-stream"
          ref={stream}
          onScroll={(e) => {
            const node = e.currentTarget;
            nearBottom.current =
              node.scrollHeight - node.clientHeight - node.scrollTop < 56;
            try {
              sessionStorage.setItem(
                'cx.employee.chat.scroll',
                String(node.scrollTop),
              );
            } catch {
              /* optional */
            }
          }}
        >
          <div className="emp-stream-inner">
            <div className="ed-dateline">12 月 3 日 · 示例会话</div>
            {ordered.map((id) => {
              const row = lookup(id)!;
              const question =
                id === 'report'
                  ? '研发部 11 月的差旅分析，整理好了吗？'
                  : '上海那次出差的报销，也帮我跟一下。';
              const answer =
                id === 'report' && row.status !== '待转交'
                  ? '研发部 11 月共 ' +
                    figures.trips +
                    ' 笔差旅，合计 ' +
                    figures.total.toLocaleString('zh-CN') +
                    ' 元。' +
                    row.summary
                  : row.summary;
              return (
                <div className="ed-exchange" key={id}>
                  <div className="ed-user-message">
                    <p>{question}</p>
                  </div>
                  <div className="ed-answer">
                    <p>{answer}</p>
                    <MatterLink item={row} onOpen={openPanel} />
                  </div>
                </div>
              );
            })}
            <div className="emp-main-turns" role="log" aria-label="主会话消息">
              {state.messages.map((msg) => {
                const row = lookup(msg.matter);
                return (
                  <div key={msg.id} className={'emp-main-turn ' + msg.role}>
                    {msg.role === 'assistant' && <img src={mark} alt="小智" />}
                    <div>
                      <p>{msg.text}</p>
                      {row && (
                        <MatterLink
                          item={row}
                          onOpen={openPanel}
                          card={msg.card}
                        />
                      )}
                      {msg.autoSummary && (
                        <button
                          type="button"
                          className="emp-text-action"
                          onClick={() => openPanel('auto-replies')}
                        >
                          查看自动回复
                          <Icon name="chevron" size={12} />
                        </button>
                      )}
                      {msg.newApplication && (
                        <a className="emp-text-action" href="#submission">
                          前往智能提单
                        </a>
                      )}
                      {msg.choices && !msg.resolved && (
                        <button
                          type="button"
                          className="emp-text-action"
                          onClick={() => setPicker(msg)}
                        >
                          选择事项
                          <Icon name="chevron" size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="emp-composer-wrap">
          {refItem && (
            <div className="emp-reference ref-chip">
              <Icon name="link" size={13} />
              <span>{refItem.title}</span>
              <button
                type="button"
                className="ref-chip-remove"
                aria-label="移除事项引用"
                onClick={() => patch({ context: undefined })}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          )}
          <form className="emp-composer" onSubmit={send}>
            <button
              type="button"
              className="ed-associate"
              title="关联事项"
              aria-label="关联事项"
              onClick={() => setPicker(true)}
            >
              <Icon name="plus" size={20} />
            </button>
            <textarea
              ref={prompt}
              aria-label="给你的小智发消息"
              rows={1}
              placeholder="给你的小智发消息…"
              value={state.draft}
              onChange={(e) => patch({ draft: e.target.value })}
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
              className="send-button"
              type="submit"
              aria-label="发送给小智"
              disabled={!state.draft.trim()}
            >
              <Icon name="up" size={18} />
            </button>
          </form>
        </div>
        <dialog
          ref={pickerDialog}
          className="emp-index"
          aria-labelledby="emp-index-title"
          onCancel={(e) => {
            e.preventDefault();
            setPicker(undefined);
          }}
        >
          <header>
            <h2 id="emp-index-title">关联事项</h2>
            <button
              className="icon-btn"
              type="button"
              aria-label="关闭事项列表"
              onClick={() => setPicker(undefined)}
            >
              <Icon name="close" size={17} />
            </button>
          </header>
          {items
            .filter(
              (i) =>
                !picker ||
                picker === true ||
                !picker.candidates ||
                picker.candidates.includes(i.id),
            )
            .map((i) => (
              <button
                type="button"
                key={i.id}
                className="emp-index-row"
                onClick={() => pick(i.id)}
              >
                <EmployeeMatterMark id={i.id} />
                <span className="emp-index-text">
                  <strong>{i.title}</strong>
                  <small>{i.source}</small>
                </span>
                <Badge tone={queueStatusTone(i)}>{i.status}</Badge>
                <Icon name="chevron" size={15} />
              </button>
            ))}
        </dialog>
      </EmployeeShell>
      {settings && (
        <EmployeeSettings
          state={state}
          onChange={patch}
          onClose={() => {
            location.hash = employeeHash(panel);
          }}
          onOpenConversation={onOpenConversation}
          initialSection={settings}
        />
      )}
    </section>
  );
}
