import { useEffect, useRef, useState } from 'react';
import { AddToChatButton, Badge, Button, Field, Icon, Section } from '../ui';
import { EmployeeMatterMark } from './EmployeeMatterMark';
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
  persistHik,
  reportVersionView,
  sourceMessages,
  type HikId,
  type HikState,
} from './hik-model';
export { applyHikInstruction } from './hik-model';
import '../business-analysis-results.css';
import '../analytics-report.css';
import '../work-document-details.css';
import '../work-inbox.css';
import './hik.css';

const sourceIcon = '/agent-assets/hiklink-icon.png';
const money = (v: number) =>
  new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(v);
function useHikState(id: HikId, autoReply: boolean, autoAccept: boolean) {
  const [state, setState] = useState(
    () => saved(id) ?? createHikThread(id, autoReply, autoAccept),
  );
  const current = useRef(state);
  const [error, setError] = useState('');
  useEffect(() => {
    function sync() {
      const next = saved(id);
      if (next) {
        current.current = next;
        setState(next);
      }
    }
    function changed(event: Event) {
      if ((event as CustomEvent).detail === id) sync();
    }
    function storage(event: StorageEvent) {
      if (event.key === storageKey(id)) sync();
    }
    window.addEventListener('caixiaozhi-employee-matter-changed', changed);
    window.addEventListener('storage', storage);
    sync();
    return () => {
      window.removeEventListener('caixiaozhi-employee-matter-changed', changed);
      window.removeEventListener('storage', storage);
    };
  }, [id]);
  function mutate(reducer: (old: HikState) => HikState) {
    const before = saved(id) ?? current.current;
    const next = reducer(before);
    if (next === before) return false;
    try {
      persistHik(next);
      current.current = next;
      setState(next);
      setError('');
      return true;
    } catch {
      setError('浏览器未能保存本次操作，请检查可用空间并重试。');
      return false;
    }
  }
  return { state, mutate, error };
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
  byDepartment = false,
}: {
  perPerson: boolean;
  byDepartment?: boolean;
  revision: number;
}) {
  const data = reportFigures();
  return (
    <article
      className="hik-report ba-report-paper"
      aria-label={'研发部差旅费用分析，第 ' + revision + ' 版'}
    >
      <header className="ba-report-cover hd-report-cover">
        <span className="ba-report-byline hik-kicker">
          <Icon name="chart" size={17} />
          财务分析报告 · 第 {revision} 版
        </span>
        <p className="ba-scope-line">
          <span>研发部</span>
          <span>2026 年 11 月 1 日至 30 日</span>
        </p>
      </header>
      <div className="hd-report-inner">
        <dl className="ba-source-metrics">
          <div>
            <dt>差旅费用合计</dt>
            <dd>¥{money(data.total)}</dd>
          </div>
          <div>
            <dt>差旅行程</dt>
            <dd>
              {data.trips} <small>笔</small>
            </dd>
          </div>
        </dl>
        <h4>一、费用构成</h4>
        <table className="as-table ar-data-table">
          <thead>
            <tr>
              <th>费用类别</th>
              <th className="number">金额（元）</th>
              <th className="number">占比</th>
            </tr>
          </thead>
          <tbody>
            {data.byCategory.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="number">{money(row.amount)}</td>
                <td className="number">
                  {((row.amount / data.total) * 100).toFixed(1)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {byDepartment ? (
          <>
            <h4>二、按部门拆分</h4>
            <table className="as-table ar-data-table">
              <thead>
                <tr>
                  <th>部门</th>
                  <th className="number">行程</th>
                  <th className="number">差旅费用（元）</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>研发部</td>
                  <td className="number">{data.trips} 笔</td>
                  <td className="number">{money(data.total)}</td>
                </tr>
              </tbody>
            </table>
            <p className="hik-muted">
              现有明细只覆盖研发部，其他部门尚无明细。
            </p>
          </>
        ) : (
          <>
            <h4>二、费用说明</h4>
            <p>
              住宿费合计 {money(data.lodging)} 元，占差旅费用的{' '}
              {((data.lodging / data.total) * 100).toFixed(1)}%。
            </p>
          </>
        )}
        {perPerson && (
          <>
            <h4>住宿费用按人拆分</h4>
            <p>
              {data.lodgers} 人产生住宿费，人均 {money(data.average)} 元。
            </p>
            <table className="as-table ar-data-table">
              <thead>
                <tr>
                  <th>出差人</th>
                  <th className="number">住宿费（元）</th>
                </tr>
              </thead>
              <tbody>
                {data.lodgingByPerson.map((row) => (
                  <tr key={row.person}>
                    <td>{row.person}</td>
                    <td className="number">{money(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hik-muted">
              同一人多次入住合并计算。人均金额按实际产生住宿费的人数计算。
            </p>
          </>
        )}
        <footer className="ba-section-foot">
          <span className="ba-source">
            <Icon name="link" size={13} />
            研发部 11 月差旅明细 · 本地样例
          </span>
        </footer>
      </div>
    </article>
  );
}

interface DetailProps {
  id: HikId;
  autoReply: boolean;
  autoAccept?: boolean;
  onDiscuss?: () => void;
}
interface ReplyEditor {
  id: string;
  text: string;
  original: string;
}
function readEditor(id: HikId): ReplyEditor | null {
  try {
    const value = JSON.parse(getDraft(`${storageKey(id)}.detail-editor`));
    return value &&
      ['id', 'text', 'original'].every((k) => typeof value[k] === 'string')
      ? value
      : null;
  } catch {
    return null;
  }
}
export function HikDetail(props: DetailProps) {
  return <MatterDetail key={props.id} {...props} />;
}
function MatterDetail({
  id,
  autoReply,
  autoAccept = true,
  onDiscuss,
}: DetailProps) {
  const item = hikCases[id];
  const { state, mutate, error } = useHikState(id, autoReply, autoAccept);
  const original = sourceMessages(state);
  const nextQuestion = item.questions.find(
    (text) =>
      !original.some((turn) => turn.kind === 'incoming' && turn.text === text),
  );
  const pending = state.turns.filter((turn) => turn.delivery === 'pending');
  const sent = original.filter((turn) => turn.delivery === 'sent');
  const [selected, setSelected] = useState('');
  const [editor, setEditor] = useState<ReplyEditor | null>(() =>
    readEditor(id),
  );
  const [notice, setNotice] = useState('');
  const [editReport, setEditReport] = useState(false);
  const [instruction, setInstruction] = useState(() =>
    getDraft(`${storageKey(id)}.report-edit`),
  );
  const sourceRef = useRef<HTMLDetailsElement>(null);
  const target =
    pending.find((turn) => turn.id === selected) ??
    pending.at(-1) ??
    sent.at(-1);
  const sourceQuestion = target?.questionId
    ? original.find(
        (turn) => turn.kind === 'incoming' && turn.id === target.questionId,
      )
    : target &&
      state.turns
        .slice(
          0,
          state.turns.findIndex((turn) => turn.id === target.id),
        )
        .filter((turn) => turn.kind === 'incoming')
        .at(-1);
  const isDraft = target?.delivery === 'pending';
  const report = state.report;
  const reviewingReport = !!report && target?.reportVersion === report.revision;
  const waiting =
    target?.expectsDetails ?? target?.text.startsWith('这次出差去哪个城市');
  const status = !state.forwarded
    ? '待转交'
    : isDraft
      ? report
        ? '已生成 · 待核对回传'
        : '草稿待确认'
      : sent.length
        ? waiting
          ? '已模拟回传 · 待对方补充'
          : '已模拟回传'
        : '跟进中';
  const currentEditor = editor?.id === target?.id && isDraft ? editor : null;
  function updateEdit(next: ReplyEditor | null) {
    setEditor(next);
    draft(`${storageKey(id)}.detail-editor`, next ? JSON.stringify(next) : '');
  }
  function openSource() {
    if (sourceRef.current) {
      sourceRef.current.open = true;
      sourceRef.current.scrollIntoView({ block: 'nearest' });
      sourceRef.current.querySelector('summary')?.focus();
    }
  }
  function updateInstruction(text: string) {
    setInstruction(text);
    draft(`${storageKey(id)}.report-edit`, text);
  }
  function revise(text: string) {
    if (!text.trim()) return;
    let feedback = '';
    const changed = mutate((current) => {
      const next = askPrivately(current, text, autoReply);
      const last = next.turns.at(-1);
      feedback =
        last?.delivery === 'private'
          ? last.text
          : `报告已更新至第 ${next.report?.revision} 版，请重新核对。`;
      return next;
    });
    if (changed) {
      updateInstruction('');
      setEditReport(false);
      setNotice(feedback);
    }
  }
  function send() {
    if (!target || !isDraft) return;
    const changed = mutate((current) => {
      const latest = current.turns.find((turn) => turn.id === target.id);
      return latest?.text === target.text && latest.delivery === 'pending'
        ? acceptReply(current, target.id)
        : current;
    });
    if (changed) {
      setNotice('已模拟回传至' + item.channel + '。');
      updateEdit(null);
    } else setNotice('请重新核对当前草稿和回传状态。');
  }
  function saveEdit() {
    if (!currentEditor?.text.trim()) return;
    const changed = mutate((current) => {
      const latest = current.turns.find((turn) => turn.id === currentEditor.id);
      return latest?.text === currentEditor.original &&
        latest.delivery === 'pending'
        ? editReply(current, currentEditor.id, currentEditor.text)
        : current;
    });
    if (changed) {
      updateEdit(null);
      setNotice('草稿已保存，等待确认回传。');
    } else setNotice('草稿已有更新，请取消编辑后核对最新文字。');
  }
  return (
    <article
      className={'hik-detail hd-detail' + (report ? ' hd-report-detail' : '')}
      aria-label={item.title}
    >
      <div className={'hd-source-line' + (report ? ' ar-report-toolbar' : '')}>
        <div className="hd-matter-state">
          <EmployeeMatterMark id={id} size="compact" />
          <Badge
            tone={
              !state.forwarded
                ? 'neutral'
                : isDraft
                  ? 'amber'
                  : sent.length && !waiting
                    ? 'green'
                    : 'blue'
            }
          >
            {status}
          </Badge>
        </div>
        {onDiscuss && <AddToChatButton onClick={onDiscuss} />}
      </div>
      <dl className="wd-fields hd-fields">
        <div>
          <dt>接收对象</dt>
          <dd>{item.channel}</dd>
        </div>
        <div>
          <dt>发起人</dt>
          <dd>{item.person}</dd>
        </div>
        <div>
          <dt>消息来源</dt>
          <dd className="hd-source">
            <SourceMark />
            <span>本地样例</span>
          </dd>
        </div>
      </dl>
      {state.forwarded && !report && sourceQuestion && (
        <Section title="同事原文">
          <p className="hd-original">{sourceQuestion.text}</p>
        </Section>
      )}
      {!state.forwarded ? (
        <Section title="待转交的原消息">
          <p className="hd-quote">
            {original.filter((t) => t.kind === 'incoming').at(-1)?.text}
          </p>
          <Button
            type="button"
            variant="primary"
            onClick={() =>
              mutate((current) => forwardOriginal(current, autoReply))
            }
          >
            转交给小智
          </Button>
        </Section>
      ) : (
        <>
          {report && (
            <section className="hd-report-section">
              <ReportDetail {...reportVersionView(state)} />
              {editReport ? (
                <form
                  className="hd-edit-report"
                  onSubmit={(e) => {
                    e.preventDefault();
                    revise(instruction);
                  }}
                >
                  <Field label="报告修改要求">
                    <textarea
                      autoFocus
                      value={instruction}
                      onChange={(e) => updateInstruction(e.target.value)}
                      placeholder="填写需要调整的内容或统计口径"
                    />
                  </Field>
                  <small>仅你和小智可见</small>
                  <div className="hd-actions">
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={() => setEditReport(false)}
                    >
                      收起
                    </Button>
                    <Button
                      variant="primary"
                      type="submit"
                      disabled={!instruction.trim()}
                    >
                      更新报告
                    </Button>
                  </div>
                </form>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  icon="edit"
                  onClick={() => setEditReport(true)}
                >
                  修改报告
                </Button>
              )}
            </section>
          )}
          {target && (
            <Section
              title={
                report
                  ? '随报告回传的说明'
                  : isDraft
                    ? '拟回复内容'
                    : '已回传的回复'
              }
              action={
                pending.length > 1 ? (
                  <select
                    aria-label="选择待确认回复"
                    value={target.id}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    {pending.map((turn, index) => (
                      <option key={turn.id} value={turn.id}>
                        回复 {index + 1} / {pending.length}
                      </option>
                    ))}
                  </select>
                ) : undefined
              }
            >
              {currentEditor ? (
                <div className="hd-edit-reply">
                  <Field label="回复文字">
                    <textarea
                      autoFocus
                      value={currentEditor.text}
                      onChange={(e) =>
                        updateEdit({ ...currentEditor, text: e.target.value })
                      }
                    />
                  </Field>
                  <div className="hd-actions">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => updateEdit(null)}
                    >
                      取消编辑
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      disabled={!currentEditor.text.trim()}
                      onClick={saveEdit}
                    >
                      保存草稿
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="hd-quote">{target.text}</p>
              )}
              {target.clause && (
                <details className="hd-citation wi-rule">
                  <summary>
                    <strong>回复依据</strong>
                    <small>
                      《{clauses[target.clause].name}》
                      {clauses[target.clause].article}
                    </small>
                    <Icon name="down" size={15} />
                  </summary>
                  <p>{clauses[target.clause].text}</p>
                  <small className="wd-source">
                    <Icon name="link" size={13} />
                    {clauses[target.clause].version} 版 · 财务共享中心 ·
                    本地合成制度
                  </small>
                </details>
              )}
              {isDraft && !currentEditor && (
                <>
                  {target.reason && !report && (
                    <p className="hd-reason">{target.reason}</p>
                  )}
                  <div className="hd-actions">
                    <Button
                      type="button"
                      variant="ghost"
                      icon="edit"
                      onClick={() => {
                        setNotice('');
                        updateEdit({
                          id: target.id,
                          text: target.text,
                          original: target.text,
                        });
                      }}
                    >
                      编辑回复
                    </Button>
                    <Button type="button" variant="primary" onClick={send}>
                      {reviewingReport ? '确认模拟回传报告' : '确认模拟回传'}
                    </Button>
                  </div>
                </>
              )}
              {!isDraft && (
                <Button variant="secondary" type="button" onClick={openSource}>
                  查看原消息
                </Button>
              )}
            </Section>
          )}
        </>
      )}
      {error && (
        <p className="hd-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="hd-notice" role="status">
          {notice}
        </p>
      )}
      <div className="hd-records">
        <details ref={sourceRef} className="wi-rule">
          <summary>
            <strong>原消息</strong>
            <small>{item.channel}</small>
            <Icon name="down" size={15} />
          </summary>
          <div className="hd-source-list">
            {original.map((turn) => (
              <div key={turn.id}>
                <b>
                  {turn.kind === 'incoming'
                    ? item.person
                    : turn.replyMode === 'auto'
                      ? '小智 · 自动模拟回传'
                      : '小智 · 模拟回传'}
                </b>
                <p>{turn.text}</p>
                {turn.reportVersion && (
                  <details className="hd-archived wi-rule">
                    <summary>
                      <strong>回传报告 · 第 {turn.reportVersion} 版</strong>
                      <Icon name="down" size={15} />
                    </summary>
                    <ReportDetail
                      {...reportVersionView(state, turn.reportVersion)}
                    />
                  </details>
                )}
              </div>
            ))}
          </div>
          {nextQuestion && (
            <Button
              variant="link"
              type="button"
              onClick={() => {
                const updated = mutate((current) =>
                  receiveQuestion(
                    current,
                    nextQuestion,
                    autoReply,
                    autoAccept,
                    'sample:' + nextQuestion,
                  ),
                );
                if (updated) setNotice('已收到' + item.person + '的后续消息。');
              }}
            >
              模拟接收同事追问
            </Button>
          )}
        </details>
        <details className="wi-rule">
          <summary>
            <strong>协作记录</strong>
            <small>仅你和小智可见</small>
            <Icon name="down" size={15} />
          </summary>
          <div className="hd-source-list">
            {state.turns.filter((t) => t.kind !== 'incoming').length ? (
              state.turns
                .filter((t) => t.kind !== 'incoming')
                .map((turn) => (
                  <div key={turn.id}>
                    <b>
                      {turn.kind === 'private'
                        ? '我 · 私下要求'
                        : turn.delivery === 'superseded'
                          ? '小智 · 旧版已更新'
                          : turn.delivery === 'pending'
                            ? '小智 · 待核对'
                            : turn.delivery === 'sent'
                              ? '小智 · 已模拟回传'
                              : '小智 · 私下回复'}
                    </b>
                    <p>{turn.text}</p>
                  </div>
                ))
            ) : (
              <p>尚无协作记录</p>
            )}
          </div>
        </details>
      </div>
    </article>
  );
}
