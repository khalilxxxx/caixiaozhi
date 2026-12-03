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
import { Icon } from '../ui';
import { FinanceThread } from './FinanceThread';
import {
  financeTripDestination,
  readFinanceDestination,
} from './finance-model';
import { HikThread } from './HikThreads';
import EmployeeSettings from './EmployeeSettings';
import {
  employeeRoute,
  matchMatter,
  matters,
  readEmployee,
  type MainTurn,
  type MatterId,
} from './employee-model';
import { EmployeeDetailsButton, EmployeeShell } from './EmployeeShell';
import { reportFigures } from './hik-model';
import './employee.css';

const mark = '/agent-assets/xiaozhi-employee.svg';
const figures = reportFigures();
const formatAmount = new Intl.NumberFormat('zh-CN');
const hikIcon = '/agent-assets/hiklink-icon.png';
const allIds = Object.keys(matters) as MatterId[];
const initialNotes = {
  report: '11 月费用明细已整理，可继续核对住宿费用。',
  expense: '草稿已备好，还缺一份住宿凭证。',
};
const subscribeRoute = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
function goHome() {
  location.hash = 'employee';
}
function uuid() {
  return crypto.randomUUID();
}

export default function EmployeeWorkspace({
  onSchedules,
}: {
  onSchedules: () => void;
}) {
  const hash = useSyncExternalStore(subscribeRoute, () => location.hash);
  const { settings, matter } = employeeRoute(hash);
  const [state, setState] = useState(readEmployee);
  const cities = useMemo(
    () => ({
      travel: readFinanceDestination('travel'),
      expense: readFinanceDestination('expense'),
    }),
    [hash, state.notices.travel, state.notices.expense],
  );
  function matterTitle(id: MatterId) {
    if (id === 'travel') return cities.travel + '出差申请';
    if (id === 'expense') return cities.expense + '出差费用报销';
    return matters[id].title;
  }
  const [initialMessage, setInitialMessage] = useState<{
    text: string;
    token: string;
    id: MatterId;
  }>();
  const [index, setIndex] = useState(false);
  const [initialDetail, setInitialDetail] = useState<MatterId>();
  const [forwardText, setForwardText] = useState<string>();
  const indexDialog = useRef<HTMLDialogElement>(null);
  const indexOpener = useRef<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const savedScroll = useRef(0);
  const textBox = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    try {
      localStorage.setItem('cx.employee.home.v1', JSON.stringify(state));
    } catch {
      /* Keep the in-memory session available. */
    }
  }, [state]);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = savedScroll.current;
  }, [matter, settings]);
  useEffect(() => {
    if (index && indexDialog.current && !indexDialog.current.open)
      indexDialog.current.showModal();
    else if (!index && indexDialog.current?.open) indexDialog.current.close();
  }, [index]);
  useEffect(() => {
    setIndex(false);
  }, [hash]);

  useEffect(() => {
    if (initialDetail && initialDetail === matter) setInitialDetail(undefined);
  }, [initialDetail, matter]);

  const updateSummary = useCallback(
    (text: string) => {
      if (!matter || !text) return;
      setState((prev) =>
        prev.notices[matter] === text
          ? prev
          : { ...prev, notices: { ...prev.notices, [matter]: text } },
      );
    },
    [matter],
  );
  function choose(id: MatterId, input?: string, detail = false) {
    setInitialDetail(detail ? id : undefined);
    setIndex(false);
    setInitialMessage(input ? { id, text: input, token: uuid() } : undefined);
    location.hash = 'employee?thread=' + id;
  }
  function openIndex(opener: HTMLElement, text?: string) {
    indexOpener.current = opener;
    setForwardText(text);
    setIndex(true);
  }
  function closeIndex() {
    setIndex(false);
    requestAnimationFrame(() => indexOpener.current?.focus());
  }
  function scrollToLatest() {
    requestAnimationFrame(() =>
      scroller.current?.scrollTo({ top: scroller.current.scrollHeight }),
    );
  }
  function send(event: FormEvent) {
    event.preventDefault();
    const text = state.draft.trim();
    if (!text) return;
    const user: MainTurn = { id: uuid(), role: 'user', text };
    const id = matchMatter(text);
    const isPreference =
      /以后|今后|优先汇报/.test(text) &&
      /优先|先汇报|先看/.test(text) &&
      (id === 'expense' || id === 'report');
    if (isPreference) {
      setState((prev) => ({
        ...prev,
        priority: id,
        draft: '',
        messages: [
          ...prev.messages,
          user,
          {
            id: uuid(),
            role: 'assistant',
            text:
              '记下了，以后优先汇报' +
              (id === 'report' ? '分析报告' : '差旅报销') +
              '。你也可以在「管理小智」中调整。',
          },
        ],
      }));
      scrollToLatest();
      return;
    }
    if (id) {
      const destination =
        id === 'travel' ? financeTripDestination(text) : undefined;
      const newApplication = Boolean(
        destination &&
        destination.replace(/市$/, '') !== cities.travel.replace(/市$/, ''),
      );
      setState((prev) => ({
        ...prev,
        draft: '',
        messages: [
          ...prev.messages,
          user,
          {
            id: uuid(),
            role: 'assistant',
            text: newApplication
              ? '这次去' +
                destination +
                '，现有草稿是' +
                cities.travel +
                '的行程。可以到智能提单另起一份出差申请。'
              : '已关联到「' + matterTitle(id) + '」。',
            matter: newApplication ? undefined : id,
            newApplication,
          },
        ],
      }));
      if (newApplication) scrollToLatest();
      else choose(id, text);
      return;
    }
    const progress = /进展|进度|最近|汇报|在忙/.test(text);
    const answer = progress
      ? ordered
          .map(
            (key) =>
              (key === 'report' ? '分析报告：' : '差旅报销：') +
              (state.notices[key] || initialNotes[key]),
          )
          .join('\n')
      : '这条消息要接着哪件事办理？';
    setState((prev) => ({
      ...prev,
      draft: '',
      messages: [
        ...prev.messages,
        user,
        {
          id: uuid(),
          role: 'assistant',
          text: answer,
          choices: true,
          request: progress ? undefined : text,
        },
      ],
    }));
    scrollToLatest();
  }

  const ordered =
    state.priority === 'report'
      ? (['report', 'expense'] as const)
      : (['expense', 'report'] as const);
  const pending =
    matter && initialMessage?.id === matter ? initialMessage : undefined;
  return (
    <section className="employee-space" aria-label="你的小智工作区">
      {settings ? (
        <EmployeeSettings
          state={state}
          onBack={() => {
            location.hash = matter ? 'employee?thread=' + matter : 'employee';
          }}
          onSchedules={onSchedules}
          setAutoReply={(autoReply) =>
            setState((prev) => ({ ...prev, autoReply }))
          }
          setPriority={(priority) =>
            setState((prev) => ({ ...prev, priority }))
          }
        />
      ) : (
        <EmployeeShell
          autoReply={state.autoReply}
          onOpen={(id) => choose(id)}
          onSettings={() => {
            location.hash =
              'employee?view=settings' + (matter ? '&thread=' + matter : '');
          }}
        >
          {matter === 'travel' || matter === 'expense' ? (
            <FinanceThread
              openDraft={initialDetail === matter}
              key={matter}
              id={matter}
              onBack={goHome}
              onSummary={updateSummary}
              initialMessage={pending}
            />
          ) : matter ? (
            <HikThread
              openReport={initialDetail === matter}
              key={matter}
              id={matter}
              autoReply={state.autoReply}
              onBack={goHome}
              onSummary={updateSummary}
              initialMessage={pending}
            />
          ) : (
            <>
              <header className="ed-header">
                <h1>你的小智</h1>
                <div className="ed-header-actions">
                  <ContextHelp />
                  <EmployeeDetailsButton />
                </div>
              </header>
              <div
                ref={scroller}
                className="emp-stream"
                onScroll={(e) => {
                  savedScroll.current = e.currentTarget.scrollTop;
                }}
              >
                <div className="emp-stream-inner">
                  <div className="ed-dateline">12 月 3 日 · 示例会话</div>
                  {ordered.map((id) => {
                    const isReport = id === 'report';
                    const question = isReport
                      ? '研发部 11 月的差旅分析，整理好了吗？'
                      : '上海那次出差的报销，也帮我跟一下。';
                    const answer = isReport
                      ? `初稿整理好了。研发部 11 月共 ${figures.trips} 笔差旅，合计 ${formatAmount.format(figures.total)} 元。其中住宿费 ${formatAmount.format(figures.lodging)} 元，是支出最多的一项。`
                      : '行程和费用已经整理进报销草稿了，还差一份住宿凭证。补齐后就能核对提交。';
                    return (
                      <div className="ed-exchange" key={id}>
                        <div className="ed-user-message">
                          <p>{question}</p>
                        </div>
                        <div className="ed-answer">
                          <p>{state.notices[id] || answer}</p>
                          <button
                            type="button"
                            className="ed-task-link"
                            onClick={() => choose(id, undefined, true)}
                          >
                            <span
                              className={
                                isReport
                                  ? 'ed-doc-icon is-report'
                                  : 'ed-doc-icon'
                              }
                            >
                              <Icon
                                name={isReport ? 'chart' : 'file'}
                                size={15}
                              />
                            </span>
                            <span>{matterTitle(id)}</span>
                            <Icon name="chevron" size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  <div
                    className="emp-main-turns"
                    role="log"
                    aria-label="主会话消息"
                  >
                    {state.messages.map((msg) => (
                      <div key={msg.id} className={'emp-main-turn ' + msg.role}>
                        {msg.role === 'assistant' && (
                          <img src={mark} alt="小智" />
                        )}
                        <div>
                          <p>{msg.text}</p>
                          {msg.newApplication && (
                            <a className="emp-text-action" href="#submission">
                              前往智能提单 <Icon name="chevron" size={14} />
                            </a>
                          )}
                          {msg.matter && (
                            <button
                              type="button"
                              className="emp-text-action"
                              onClick={() => choose(msg.matter!)}
                            >
                              继续办理 <Icon name="chevron" size={14} />
                            </button>
                          )}
                          {msg.choices && (
                            <button
                              type="button"
                              className="emp-text-action"
                              onClick={(e) =>
                                openIndex(e.currentTarget, msg.request)
                              }
                            >
                              选择事项 <Icon name="chevron" size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="emp-composer-wrap">
                <form className="emp-composer" onSubmit={send}>
                  <button
                    type="button"
                    className="ed-associate"
                    title="关联事项"
                    aria-label="关联事项"
                    onClick={(e) => openIndex(e.currentTarget)}
                  >
                    <Icon name="plus" size={20} />
                  </button>
                  <textarea
                    aria-label="给你的小智发消息"
                    ref={textBox}
                    rows={1}
                    placeholder="给你的小智发消息…"
                    value={state.draft}
                    onChange={(e) =>
                      setState((prev) => ({ ...prev, draft: e.target.value }))
                    }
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
                    className="emp-send"
                    type="submit"
                    aria-label="发送给小智"
                    disabled={!state.draft.trim()}
                  >
                    <Icon name="up" size={18} />
                  </button>
                </form>
              </div>
              <dialog
                ref={indexDialog}
                className="emp-index"
                aria-labelledby="emp-index-title"
                onCancel={(e) => {
                  e.preventDefault();
                  closeIndex();
                }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (
                      e.clientX < rect.left ||
                      e.clientX > rect.right ||
                      e.clientY < rect.top ||
                      e.clientY > rect.bottom
                    )
                      closeIndex();
                  }
                }}
              >
                <header>
                  <h2 id="emp-index-title">关联事项</h2>
                  <button
                    className="emp-icon-button"
                    type="button"
                    aria-label="关闭事项列表"
                    onClick={closeIndex}
                  >
                    <Icon name="close" size={17} />
                  </button>
                </header>
                {allIds.map((id) => (
                  <button
                    className="emp-index-row"
                    type="button"
                    key={id}
                    onClick={() => choose(id, forwardText)}
                  >
                    {id === 'expense' || id === 'travel' ? (
                      <span className="emp-index-mark">
                        <Icon
                          name={id === 'expense' ? 'wallet' : 'plane'}
                          size={20}
                        />
                      </span>
                    ) : (
                      <img src={hikIcon} alt="" />
                    )}
                    <span>
                      <small>{matters[id].source}</small>
                      <strong>{matterTitle(id)}</strong>
                      <span>{state.notices[id] || matters[id].preview}</span>
                    </span>
                    <Icon name="chevron" size={15} />
                  </button>
                ))}
              </dialog>
            </>
          )}
        </EmployeeShell>
      )}
    </section>
  );
}
