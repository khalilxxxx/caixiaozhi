import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Icon } from '../ui';
import { ContextHelp } from '../ContextHelp';
import { EmployeeDetailsButton } from './EmployeeShell';
import {
  acceptReply,
  askPrivately,
  clauses,
  createHikThread,
  hikStorageKey as storageKey,
  readSavedHik as saved,
  editReply,
  forwardOriginal,
  hikCases,
  receiveQuestion,
  reportFigures,
  sourceMessages,
  type ClauseId,
  type HikId,
  type HikState,
  type HikTurn,
} from './hik-model';
import { notifyEmployeeMatterChanged } from './employee-queue';
import './hik.css';

interface Props {
  openReport?: boolean;
  id: HikId;
  autoReply: boolean;
  onBack: () => void;
  initialMessage?: { text: string; token: string };
  onSummary: (message: string) => void;
}
type Panel =
  | { kind: 'source' }
  | { kind: 'clause'; clause: ClauseId }
  | { kind: 'report'; revision?: number };
const sourceIcon = '/agent-assets/hiklink-icon.png';
const employeeIcon = '/agent-assets/xiaozhi-employee.svg';
const money = (v: number) =>
  new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(v);
function save(state: HikState) {
  try {
    localStorage.setItem(storageKey(state.id), JSON.stringify(state));
    notifyEmployeeMatterChanged(state.id);
  } catch {
    /* State is still available in memory. */
  }
}
function getDraft(key: string) {
  try {
    return sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}
function draft(key: string, text: string) {
  try {
    if (text) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
  } catch {
    /* Keep the on-screen draft. */
  }
}
function SourceMark() {
  return (
    <span className="hik-source-mark">
      <img src={sourceIcon} alt="" />
      HIKLINK
    </span>
  );
}
function ReportDetail({
  perPerson,
  revision,
}: {
  perPerson: boolean;
  revision: number;
}) {
  const data = reportFigures();
  return (
    <article className="hik-report">
      <span className="hik-kicker">财务分析报告 · 第 {revision} 版</span>
      <h3>研发部差旅费用分析</h3>
      <p className="hik-muted">2026 年 11 月 1 日至 30 日</p>
      <div className="hik-figures">
        <div>
          <span>差旅费用合计</span>
          <strong>¥{money(data.total)}</strong>
        </div>
        <div>
          <span>差旅行程</span>
          <strong>
            {data.trips} <small>笔</small>
          </strong>
        </div>
      </div>
      <h4>费用构成</h4>
      <table>
        <thead>
          <tr>
            <th>费用类别</th>
            <th>金额（元）</th>
            <th>占比</th>
          </tr>
        </thead>
        <tbody>
          {data.byCategory.map((row) => (
            <tr key={row.label}>
              <td>{row.label}</td>
              <td>{money(row.amount)}</td>
              <td>{((row.amount / data.total) * 100).toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      {perPerson && (
        <>
          <h4>住宿费用按人拆分</h4>
          <p>
            {data.lodgers} 人产生住宿费，人均 {money(data.average)} 元。
          </p>
          <table>
            <thead>
              <tr>
                <th>出差人</th>
                <th>住宿费（元）</th>
              </tr>
            </thead>
            <tbody>
              {data.lodgingByPerson.map((row) => (
                <tr key={row.person}>
                  <td>{row.person}</td>
                  <td>{money(row.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hik-muted">
            同一人多次入住合并计算。人均金额按实际产生住宿费的人数计算。
          </p>
        </>
      )}
      <div className="hik-citation">
        <span>数据来源</span>研发部 11 月差旅明细 · 本地样例
      </div>
    </article>
  );
}

export function HikThread(props: Props) {
  return <Thread key={props.id} {...props} />;
}
function Thread({
  id,
  autoReply,
  onBack,
  initialMessage,
  onSummary,
  openReport,
}: Props) {
  const item = hikCases[id];
  const [state, setState] = useState(
    () => saved(id) ?? createHikThread(id, autoReply),
  );
  const [panel, setPanel] = useState<Panel | null>(() =>
    openReport && id === 'report' ? { kind: 'report' } : null,
  );
  const [input, setInput] = useState(() =>
    getDraft(`${storageKey(id)}.private`),
  );
  const [question, setQuestion] = useState(() =>
    getDraft(`${storageKey(id)}.question`),
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [edited, setEdited] = useState('');
  const feed = useRef<HTMLDivElement>(null);
  const sourceFeed = useRef<HTMLDivElement>(null);
  const panelClose = useRef<HTMLButtonElement>(null);
  const launcher = useRef<HTMLElement | null>(null);
  const current = useRef(state);
  const summarize = useRef(onSummary);
  summarize.current = onSummary;
  function apply(next: HikState) {
    if (next === current.current) return;
    current.current = next;
    save(next);
    setState(next);
  }
  useEffect(() => {
    const pending = state.turns.some((turn) => turn.delivery === 'pending');
    const lastPublic = sourceMessages(state).at(-1);
    let summary = pending
      ? `${item.person}的回复待确认`
      : lastPublic?.delivery === 'sent'
        ? `已模拟回复${item.person}`
        : state.forwarded
          ? `${item.person}的咨询处理中`
          : `${item.person}的群消息待转交`;
    if (state.report)
      summary = `研发部差旅分析 · 第 ${state.report.revision} 版${pending ? '待确认' : '已模拟回传'}`;
    summarize.current(summary);
  }, [state, item.person]);
  useEffect(() => {
    if (!saved(id)) save(current.current);
    function storage(event: StorageEvent) {
      if (event.key !== storageKey(id)) return;
      const next = saved(id);
      if (next) {
        current.current = next;
        setState(next);
      }
    }
    window.addEventListener('storage', storage);
    return () => window.removeEventListener('storage', storage);
  }, [id]);
  useEffect(() => {
    if (initialMessage?.token)
      apply(
        askPrivately(
          current.current,
          initialMessage.text,
          autoReply,
          initialMessage.token,
        ),
      );
  }, [initialMessage?.token, initialMessage?.text, autoReply]);
  useLayoutEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
    if (sourceFeed.current)
      sourceFeed.current.scrollTop = sourceFeed.current.scrollHeight;
  }, [state.turns.length, panel?.kind]);
  useEffect(() => {
    if (panel) panelClose.current?.focus();
  }, [panel?.kind]);
  function open(next: Panel) {
    if (!panel) launcher.current = document.activeElement as HTMLElement;
    setPanel(next);
  }
  function close() {
    setPanel(null);
    requestAnimationFrame(() => {
      const target = launcher.current?.isConnected
        ? launcher.current
        : feed.current
            ?.closest('.hik-thread')
            ?.querySelector<HTMLButtonElement>('.hik-header-action');
      target?.focus();
    });
  }
  function updatePrivate(value: string) {
    setInput(value);
    draft(`${storageKey(id)}.private`, value);
  }
  function updateQuestion(value: string) {
    setQuestion(value);
    draft(`${storageKey(id)}.question`, value);
  }
  function sendPrivate(event: FormEvent) {
    event.preventDefault();
    if (!input.trim()) return;
    apply(askPrivately(current.current, input, autoReply));
    updatePrivate('');
  }
  function followup(text: string) {
    if (!text.trim()) return;
    apply(receiveQuestion(current.current, text, autoReply));
    updateQuestion('');
  }
  function reply(turn: HikTurn) {
    const next =
      editing === turn.id
        ? editReply(current.current, turn.id, edited)
        : current.current;
    apply(acceptReply(next, turn.id));
    setEditing(null);
    draft(`${storageKey(id)}.edit.${turn.id}`, '');
  }
  const availablePrompts = item.questions.filter(
    (q) =>
      !state.turns.some((turn) => turn.kind === 'incoming' && turn.text === q),
  );
  const showReport = (version?: number) =>
    open({ kind: 'report', revision: version });
  const revision =
    panel?.kind === 'report'
      ? (panel.revision ?? state.report?.revision ?? 1)
      : 1;
  const clause = panel?.kind === 'clause' ? clauses[panel.clause] : undefined;
  return (
    <section
      className={`hik-thread${panel ? ' hik-with-panel' : ''}`}
      aria-label={item.title}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && panel) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <header className="hik-header">
        <button
          type="button"
          className="hik-icon-button"
          aria-label="返回主对话"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div className="hik-heading">
          <h2>{item.title}</h2>
          <div>
            <SourceMark />
            <span className="hik-meta-divider" />
            {item.channel}
          </div>
        </div>
        <button
          type="button"
          className="hik-secondary hik-header-action"
          onClick={() => open({ kind: 'source' })}
        >
          <Icon name="chat" size={15} />
          <span>查看原消息</span>
        </button>
        <ContextHelp />
        <EmployeeDetailsButton />
      </header>
      <div className="hik-body">
        <div className="hik-conversation">
          <div className="hik-feed" ref={feed} aria-label="事项会话">
            <div className="hik-transcript">
              {state.turns.map((turn) => {
                const colleague = turn.kind === 'incoming',
                  own = turn.kind === 'private',
                  pending = turn.delivery === 'pending';
                return (
                  <article
                    key={turn.id}
                    className={`hik-bubble-row ${own ? 'hik-own' : ''}`}
                  >
                    {!own &&
                      (colleague ? (
                        <span className={`hik-avatar hik-avatar-${id}`}>
                          {item.person.at(-1)}
                        </span>
                      ) : (
                        <img className="hik-bot" src={employeeIcon} alt="" />
                      ))}
                    <div className="hik-bubble-wrap">
                      <div className="hik-author">
                        <b>{colleague ? item.person : own ? '我' : '财小智'}</b>
                        <span>
                          {colleague
                            ? item.channel
                            : own || turn.delivery === 'private'
                              ? '仅自己可见'
                              : pending
                                ? '待你确认'
                                : turn.delivery === 'sent'
                                  ? '已模拟回传'
                                  : '已更新'}
                        </span>
                      </div>
                      <div
                        className={`hik-bubble ${colleague ? 'hik-inbound' : own ? 'hik-private-text' : 'hik-response'}`}
                      >
                        {editing === turn.id && pending ? (
                          <label className="hik-editor">
                            给{item.person}的回复
                            <textarea
                              autoFocus
                              value={edited}
                              onChange={(event) => {
                                setEdited(event.target.value);
                                draft(
                                  `${storageKey(id)}.edit.${turn.id}`,
                                  event.target.value,
                                );
                              }}
                            />
                          </label>
                        ) : (
                          <p>{turn.text}</p>
                        )}
                        {colleague &&
                          turn.id === state.turns[0]?.id &&
                          !state.forwarded && (
                            <button
                              type="button"
                              className="hik-primary hik-inbound-action"
                              onClick={() =>
                                apply(
                                  forwardOriginal(current.current, autoReply),
                                )
                              }
                            >
                              <Icon name="arrow" size={14} />
                              转交给小智
                            </button>
                          )}
                        {turn.clause && (
                          <button
                            type="button"
                            className="hik-doc-link"
                            onClick={() =>
                              open({ kind: 'clause', clause: turn.clause! })
                            }
                          >
                            <Icon name="file" size={14} />
                            {clauses[turn.clause].name} ·{' '}
                            {clauses[turn.clause].article}
                            <Icon name="chevron" size={12} />
                          </button>
                        )}
                        {turn.reportVersion &&
                          turn.reportVersion === state.report?.revision && (
                            <button
                              type="button"
                              className="hik-report-link"
                              onClick={() => showReport()}
                            >
                              <span className="hik-file-symbol">
                                <Icon name="chart" size={21} />
                              </span>
                              <span>
                                <strong>研发部差旅费用分析</strong>
                                <small>2026 年 11 月 · 查看报告</small>
                              </span>
                              <Icon name="chevron" size={15} />
                            </button>
                          )}
                        {pending && (
                          <div className="hik-approval">
                            <span className="hik-why">
                              {turn.reason || '回复待确认'}
                            </span>
                            <div>
                              {editing === turn.id ? (
                                <button
                                  type="button"
                                  className="hik-secondary"
                                  onClick={() => {
                                    setEditing(null);
                                    draft(
                                      `${storageKey(id)}.edit.${turn.id}`,
                                      '',
                                    );
                                  }}
                                >
                                  取消编辑
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="hik-secondary"
                                  onClick={() => {
                                    setEditing(turn.id);
                                    setEdited(
                                      getDraft(
                                        `${storageKey(id)}.edit.${turn.id}`,
                                      ) || turn.text,
                                    );
                                  }}
                                >
                                  <Icon name="edit" size={13} />
                                  编辑回复
                                </button>
                              )}
                              <button
                                type="button"
                                className="hik-primary"
                                onClick={() => reply(turn)}
                                disabled={editing === turn.id && !edited.trim()}
                              >
                                {turn.reportVersion
                                  ? '确认回传报告'
                                  : '确认回复'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
          <form className="hik-composer" onSubmit={sendPrivate}>
            <div>
              <textarea
                aria-label="与小智私下沟通"
                placeholder="与小智私下沟通…"
                rows={1}
                value={input}
                onChange={(e) => updatePrivate(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                type="submit"
                className="hik-send"
                aria-label="发送给小智"
                disabled={!input.trim()}
              >
                <Icon name="up" size={16} />
              </button>
            </div>
            <small>
              <Icon name="lock" size={12} />
              仅你和小智可见
            </small>
          </form>
        </div>
        {panel && (
          <aside
            className="hik-panel"
            aria-label={
              panel.kind === 'source'
                ? 'HIKLINK 原线程'
                : panel.kind === 'clause'
                  ? '制度条款'
                  : '分析报告'
            }
          >
            <header>
              <h3>
                {panel.kind === 'source'
                  ? '原消息'
                  : panel.kind === 'clause'
                    ? '制度条款'
                    : '分析报告'}
              </h3>
              <button
                type="button"
                ref={panelClose}
                className="hik-icon-button"
                aria-label="关闭详情"
                onClick={close}
              >
                <Icon name="close" size={17} />
              </button>
            </header>
            {panel.kind === 'source' ? (
              <>
                <div className="hik-source-heading">
                  <SourceMark />
                  <h4>{item.channel}</h4>
                  <span>模拟消息</span>
                </div>
                <div className="hik-original-feed" ref={sourceFeed}>
                  {sourceMessages(state).map((message) => (
                    <div
                      className={`hik-original ${message.kind === 'incoming' ? '' : 'hik-delivered'}`}
                      key={message.id}
                    >
                      <b>
                        {message.kind === 'incoming' ? item.person : '财小智'}
                      </b>
                      <p>{message.text}</p>
                      {message.reportVersion && (
                        <button
                          type="button"
                          className="hik-doc-link"
                          onClick={() => showReport(message.reportVersion)}
                        >
                          <Icon name="file" size={14} />
                          查看回传报告 · 第 {message.reportVersion} 版
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {!state.forwarded && (
                  <div className="hik-source-forward">
                    <button
                      type="button"
                      className="hik-primary"
                      onClick={() =>
                        apply(forwardOriginal(current.current, autoReply))
                      }
                    >
                      转交给小智
                    </button>
                  </div>
                )}
                <form
                  className="hik-source-compose"
                  onSubmit={(e) => {
                    e.preventDefault();
                    followup(question);
                  }}
                >
                  <label htmlFor={`hik-src-${id}`}>
                    {item.person}的追问 <small>模拟</small>
                  </label>
                  {availablePrompts.length > 0 && (
                    <div className="hik-prompts">
                      {availablePrompts.map((text) => (
                        <button
                          type="button"
                          key={text}
                          onClick={() => followup(text)}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                  )}
                  <div>
                    <input
                      id={`hik-src-${id}`}
                      value={question}
                      placeholder="输入后续消息"
                      onChange={(e) => updateQuestion(e.target.value)}
                    />
                    <button
                      className="hik-send"
                      type="submit"
                      disabled={!question.trim()}
                      aria-label="加入原线程"
                    >
                      <Icon name="up" size={15} />
                    </button>
                  </div>
                </form>
              </>
            ) : clause ? (
              <article className="hik-clause">
                <span className="hik-kicker">
                  {clause.version} 版 · 财务共享中心
                </span>
                <h3>{clause.name}</h3>
                <h4>
                  {clause.article} · {clause.title}
                </h4>
                <p>{clause.text}</p>
                <div className="hik-citation">
                  <span>数据来源</span>本地合成制度
                </div>
              </article>
            ) : (
              <ReportDetail
                perPerson={
                  !!state.report?.perPerson &&
                  revision >= (state.report.revision > 1 ? 2 : 1)
                }
                revision={revision}
              />
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
