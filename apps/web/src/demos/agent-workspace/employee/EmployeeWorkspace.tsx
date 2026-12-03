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
  hikIds,
  matchMatter,
  matters,
  readEmployee,
  type MainTurn,
  type MatterId,
} from './employee-model';
import './employee.css';

const mark = '/agent-assets/xiaozhi-employee.svg';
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
  const [index, setIndex] = useState<'hik' | 'all' | null>(null);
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
    setIndex(null);
  }, [hash]);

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
  function choose(id: MatterId, input?: string) {
    setIndex(null);
    setInitialMessage(input ? { id, text: input, token: uuid() } : undefined);
    location.hash = 'employee?thread=' + id;
  }
  function openIndex(which: 'hik' | 'all', opener: HTMLElement, text?: string) {
    indexOpener.current = opener;
    setForwardText(text);
    setIndex(which);
  }
  function closeIndex() {
    setIndex(null);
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
  const hasNews = Boolean(state.notices.report || state.notices.expense);
  return (
    <section className="employee-space" aria-label="你的小智工作区">
      {settings ? (
        <EmployeeSettings
          state={state}
          onBack={goHome}
          onSchedules={onSchedules}
          setAutoReply={(autoReply) =>
            setState((prev) => ({ ...prev, autoReply }))
          }
          setPriority={(priority) =>
            setState((prev) => ({ ...prev, priority }))
          }
        />
      ) : matter === 'travel' || matter === 'expense' ? (
        <FinanceThread
          key={matter}
          id={matter}
          onBack={goHome}
          onSummary={updateSummary}
          initialMessage={pending}
        />
      ) : matter ? (
        <HikThread
          key={matter}
          id={matter}
          autoReply={state.autoReply}
          onBack={goHome}
          onSummary={updateSummary}
          initialMessage={pending}
        />
      ) : (
        <>
          <header className="emp-header">
            <div className="emp-header-title">
              <img className="emp-header-mark" src={mark} alt="" />
              <h1>你的小智</h1>
              <span className="emp-data-label">示例数据</span>
            </div>
            <div className="emp-header-actions">
              <ContextHelp />
              <button
                type="button"
                className="emp-manage"
                onClick={() => {
                  location.hash = 'employee?view=settings';
                }}
              >
                <Icon name="settings" size={15} />
                管理小智
              </button>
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
              <div className="emp-dateline">
                <span />
                12 月 3 日<span />
              </div>
              <div className="emp-prior-message">
                <span>
                  帮我跟进上海出差的报销。研发部的差旅分析有进展也告诉我。
                </span>
              </div>
              <div className="emp-brief">
                <img
                  className="emp-greeting-mascot"
                  src="/agent-assets/xiaozhi-ready.webp"
                  alt=""
                />
                <div>
                  <h2>吴侠，有新进展。</h2>
                  <p>
                    {hasNews
                      ? '这是这两件事的最新办理情况。'
                      : '研发部的差旅分析初稿整理好了。上次上海出差的报销也备好了，还差一份住宿凭证。'}
                  </p>
                </div>
              </div>
              <div className="emp-deliverables">
                {ordered.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={'emp-deliverable emp-' + id}
                    onClick={() => choose(id)}
                  >
                    <span className="emp-paper" aria-hidden="true">
                      <Icon
                        name={id === 'report' ? 'chart' : 'wallet'}
                        size={21}
                      />
                      <i />
                      <i />
                    </span>
                    <span className="emp-artifact-body">
                      <span className="emp-origin">
                        {id === 'report' ? (
                          <>
                            <img src={hikIcon} alt="HIKLINK" /> 研发管理群
                          </>
                        ) : (
                          <>
                            <Icon name="plane" size={12} /> 行程与票据
                          </>
                        )}
                      </span>
                      <strong>{matterTitle(id)}</strong>
                      <small>{state.notices[id] || initialNotes[id]}</small>
                    </span>
                    <Icon name="chevron" size={16} />
                  </button>
                ))}
              </div>
              <div className="emp-incoming">
                <div className="emp-thread-heading">
                  <h3>
                    <img src={hikIcon} alt="" />
                    HIKLINK 沟通
                  </h3>
                  <button
                    type="button"
                    onClick={(e) => openIndex('hik', e.currentTarget)}
                  >
                    全部消息 <Icon name="chevron" size={13} />
                  </button>
                </div>
                {(['standard', 'policy'] as const).map((id) => (
                  <button
                    type="button"
                    className="emp-incoming-row"
                    key={id}
                    onClick={() => choose(id)}
                  >
                    <span
                      className={'emp-person emp-person-' + id}
                      aria-hidden="true"
                    >
                      {id === 'standard' ? '陈' : '林'}
                    </span>
                    <span>
                      <strong>{matters[id].source}</strong>
                      <small>{state.notices[id] || matters[id].preview}</small>
                    </span>
                    <Icon name="chevron" size={14} />
                  </button>
                ))}
              </div>
              <div
                className="emp-main-turns"
                role="log"
                aria-label="主会话消息"
              >
                {state.messages.map((msg) => (
                  <div key={msg.id} className={'emp-main-turn ' + msg.role}>
                    {msg.role === 'assistant' && <img src={mark} alt="小智" />}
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
                            openIndex('all', e.currentTarget, msg.request)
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
              <textarea
                aria-label="给你的小智发消息"
                ref={textBox}
                rows={2}
                placeholder="给小智交代工作，或追问进展…"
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
              <div className="emp-composer-tools">
                <button
                  type="button"
                  onClick={(e) => openIndex('all', e.currentTarget)}
                >
                  <Icon name="tasks" size={15} />
                  关联事项
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setState((prev) => ({
                      ...prev,
                      draft: prev.draft
                        ? prev.draft
                        : '帮我准备下周去' + cities.travel + '的出差申请。',
                    }));
                    textBox.current?.focus();
                  }}
                >
                  <Icon name="plane" size={15} />
                  智能提单
                </button>
                <button
                  className="emp-send"
                  type="submit"
                  aria-label="发送给小智"
                  disabled={!state.draft.trim()}
                >
                  <Icon name="up" size={18} />
                </button>
              </div>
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
              <h2 id="emp-index-title">
                {index === 'hik' ? 'HIKLINK 消息' : '关联事项'}
              </h2>
              <button
                className="emp-icon-button"
                type="button"
                aria-label="关闭事项列表"
                onClick={closeIndex}
              >
                <Icon name="close" size={17} />
              </button>
            </header>
            {(index === 'hik' ? hikIds : allIds).map((id) => (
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
    </section>
  );
}
