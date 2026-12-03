import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ContextHelp } from '../ContextHelp';
import { EmployeeDetailsButton } from './EmployeeShell';
import { Icon } from '../ui';
import hotelSample from '../invoice-samples/SAMPLE-BX-004-v1-mixed-hotel.webp';
import {
  checkFinance,
  confirmFinance,
  editFinance,
  financeIssues,
  financeMessage,
  financeMatterTitle,
  financeNames,
  financeStatus,
  financeStorageKey,
  formatMoney,
  readFinanceState,
  sampleProof,
} from './finance-model';
import type {
  FinanceDraft,
  FinanceId,
  FinanceProof,
  FinanceState,
} from './finance-model';
import { notifyEmployeeMatterChanged } from './employee-queue';
import './finance.css';

interface Props {
  openDraft?: boolean;
  id: FinanceId;
  onBack: () => void;
  initialMessage?: { text: string; token: string };
  onSummary: (message: string) => void;
}

const employeeAvatar = '/agent-assets/xiaozhi-employee.svg';
const fileTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const maxFileBytes = 1024 * 1024;

function panelWasOpen(id: FinanceId) {
  try {
    return sessionStorage.getItem(financeStorageKey(id) + '.panel') === 'open';
  } catch {
    return false;
  }
}

function FinIcon({ name, small = false }: { name: string; small?: boolean }) {
  return (
    <span className={'fin-doc-icon' + (small ? ' is-small' : '')}>
      <Icon name={name} size={small ? 18 : 24} />
    </span>
  );
}

function FinanceCard({
  state,
  open,
}: {
  state: FinanceState;
  open: () => void;
}) {
  const d = state.draft;
  return (
    <button type="button" className="fin-card" onClick={open}>
      <span className="fin-card-top">
        <FinIcon name={state.id === 'travel' ? 'plane' : 'wallet'} />
        <span className="fin-card-title">
          <strong>
            {d.destination.trim()}
            {financeNames[state.id]}
            {state.receipt ? '回执' : '草稿'}
          </strong>
          <small>
            {d.origin || '出发地'}
            <Icon name="arrow" size={12} />
            {d.destination || '目的地'}
          </small>
        </span>
        <span className={'fin-status ' + (state.receipt ? 'is-done' : '')}>
          {financeStatus(state)}
        </span>
      </span>
      <span className="fin-card-info">
        <span>
          <small>出差日期</small>
          <b>
            {shortDate(d.startDate)} 至 {shortDate(d.endDate)}
          </b>
        </span>
        <span>
          <small>{state.id === 'travel' ? '预计预算' : '报销金额'}</small>
          <b>{formatMoney(d.amount)}</b>
        </span>
      </span>
      <span className="fin-card-link">
        {state.receipt ? '查看回执' : '打开草稿'}
        <Icon name="chevron" size={13} />
      </span>
    </button>
  );
}

function shortDate(value: string) {
  const parts = value.split('-');
  return parts.length === 3
    ? Number(parts[1]) + '月' + Number(parts[2]) + '日'
    : '待填写';
}

function Field({
  title,
  children,
  error,
}: {
  title: string;
  children: ReactNode;
  error?: string;
}) {
  return (
    <label className="fin-field">
      <span>{title}</span>
      {children}
      {error && <small className="fin-error">{error}</small>}
    </label>
  );
}

function ProofLink({ proof }: { proof: FinanceProof }) {
  return (
    <a
      className="fin-attachment"
      href={proof.kind === 'sample' ? hotelSample : proof.data}
      download={proof.name}
    >
      <Icon name="attach" size={15} />
      <span>{proof.name}</span>
      <Icon name="download" size={14} />
    </a>
  );
}

function FinanceMatter({
  id,
  initialMessage,
  onBack,
  onSummary,
  openDraft,
}: Props) {
  const travel = id === 'travel';
  const title = financeNames[id];
  const [state, setState] = useState(() => readFinanceState(id));
  const live = useRef(state);
  const memoryOnly = useRef(false);
  const [panel, setPanel] = useState(() => openDraft || panelWasOpen(id));
  const [checked, setChecked] = useState(false);
  const [fileError, setFileError] = useState('');
  const [reading, setReading] = useState(false);
  const [saveError, setSaveError] = useState('');
  const summary = useRef(onSummary);
  summary.current = onSummary;
  const feed = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const panelTrigger = useRef<HTMLElement | null>(null);
  const panelBody = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const panelId = 'fin-' + id + '-panel';
  const d = state.draft;
  const errors = checked ? financeIssues(state) : {};
  const status = financeStatus(state);
  const draftHeading = state.receipt ? '提交回执' : title + '草稿';
  const expenseAmountLabel = travel ? '预计预算（元）' : '住宿费（元）';

  function persist(change: (current: FinanceState) => FinanceState) {
    const before = memoryOnly.current ? live.current : readFinanceState(id);
    const next = change(before);
    if (next === before) return next;
    try {
      localStorage.setItem(financeStorageKey(id), JSON.stringify(next));
      notifyEmployeeMatterChanged(id);
      memoryOnly.current = false;
      setSaveError('');
    } catch {
      memoryOnly.current = true;
      setSaveError('浏览器未能保存，请检查可用空间并重试。');
      if (next.receipt && !before.receipt) return before;
    }
    live.current = next;
    setState(next);
    return next;
  }

  function showPanel(open: boolean) {
    if (open && document.activeElement instanceof HTMLElement)
      panelTrigger.current = document.activeElement;
    setPanel(open);
    try {
      sessionStorage.setItem(
        financeStorageKey(id) + '.panel',
        open ? 'open' : 'closed',
      );
    } catch {
      /* Draft persists separately. */
    }
    if (!open)
      requestAnimationFrame(() => {
        const target = panelTrigger.current?.isConnected
          ? panelTrigger.current
          : feed.current?.querySelector<HTMLButtonElement>('.fin-card');
        target?.focus();
      });
  }

  useEffect(() => {
    const change = (event: StorageEvent) => {
      if (event.key !== financeStorageKey(id)) return;
      const next = readFinanceState(id);
      live.current = next;
      setState(next);
    };
    window.addEventListener('storage', change);
    return () => window.removeEventListener('storage', change);
  }, [id]);

  useEffect(() => {
    if (initialMessage?.text.trim() && initialMessage.token) {
      persist((current) =>
        financeMessage(current, initialMessage.text, initialMessage.token),
      );
    }
  }, [initialMessage?.token, initialMessage?.text, id]);

  useEffect(() => {
    if (panel) closeButton.current?.focus();
  }, [panel]);
  useEffect(() => {
    panelBody.current?.scrollTo({ top: 0 });
  }, [state.step]);
  useEffect(() => {
    const current = feed.current;
    if (current) current.scrollTop = current.scrollHeight;
  }, [state.messages.length]);

  function updateDraft(patch: Partial<FinanceDraft>) {
    const prior = financeStatus(live.current);
    const next = persist((current) => editFinance(current, patch));
    if (prior !== financeStatus(next))
      summary.current(title + ' · ' + financeStatus(next));
  }
  function send(event: FormEvent) {
    event.preventDefault();
    const text = live.current.input.trim();
    if (!text) return;
    const previous = live.current;
    const next = persist((current) => ({
      ...financeMessage(current, text),
      input: '',
    }));
    if (
      previous.draft !== next.draft &&
      JSON.stringify(previous.draft) !== JSON.stringify(next.draft)
    ) {
      summary.current(title + '草稿已更新，' + financeStatus(next) + '。');
    }
  }

  async function addFile(file?: File) {
    if (!file) return;
    setFileError('');
    if (
      !file.size ||
      file.size > maxFileBytes ||
      !fileTypes.includes(file.type)
    ) {
      setFileError('请选择不超过 1 MB 的 PDF、PNG、JPG 或 WebP 文件。');
      return;
    }
    setReading(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === 'string'
            ? resolve(reader.result)
            : reject(new Error());
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      updateDraft({ proof: { kind: 'upload', name: file.name, data } });
    } catch {
      setFileError('读取文件失败，请重新选择。');
    } finally {
      setReading(false);
    }
  }

  function review() {
    setChecked(true);
    const next = persist(checkFinance);
    if (next.step === 'edit') {
      requestAnimationFrame(() =>
        panelBody.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus(),
      );
    }
  }
  function submit() {
    const before = live.current;
    const next = persist(confirmFinance);
    if (next.receipt && !before.receipt)
      summary.current(next.messages.at(-1)!.text);
  }
  const renderingFields = (
    [
      ['origin', '出发城市', 'text'],
      ['destination', '目的城市', 'text'],
      ['startDate', '出发日期', 'date'],
      ['endDate', '返程日期', 'date'],
    ] as const
  ).map(([key, label, type]) => (
    <Field key={key} title={label} error={errors[key]}>
      <input
        type={type}
        value={d[key]}
        aria-invalid={!!errors[key]}
        maxLength={50}
        onChange={(e) => updateDraft({ [key]: e.currentTarget.value })}
      />
    </Field>
  ));

  return (
    <section
      className={'fin-thread' + (panel ? ' fin-panel-open' : '')}
      aria-label={title + '事项'}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && panel) {
          event.stopPropagation();
          showPanel(false);
        }
      }}
    >
      <header className="fin-top">
        <button
          type="button"
          className="fin-icon-button"
          aria-label="返回主对话"
          onClick={() => {
            showPanel(false);
            onBack();
          }}
        >
          <Icon name="back" />
        </button>
        <div className="fin-title">
          <h2>{financeMatterTitle(state)}</h2>
          <small>
            <Icon name={travel ? 'plane' : 'wallet'} size={13} />
            本地样例
            <i />
            {status}
          </small>
        </div>
        <button
          type="button"
          className="fin-secondary fin-header-draft"
          aria-label={state.receipt ? '提交回执' : '单据草稿'}
          aria-expanded={panel}
          aria-controls={panelId}
          onClick={() => showPanel(!panel)}
        >
          <Icon name="file" size={14} />
          <span>{state.receipt ? '提交回执' : '单据草稿'}</span>
        </button>
        <ContextHelp />
        <EmployeeDetailsButton />
      </header>
      {saveError && (
        <div role="alert" className="fin-save-error">
          {saveError}
        </div>
      )}
      <div className="fin-work">
        <div className="fin-chat">
          <div
            className="fin-feed"
            ref={feed}
            role="log"
            aria-label="事项对话记录"
          >
            <div className="fin-transcript">
              {state.messages.map((message, index) => (
                <article
                  key={index}
                  className={
                    'fin-turn ' +
                    (message.role === 'user' ? 'fin-user' : 'fin-bot')
                  }
                >
                  {message.role === 'assistant' && (
                    <img src={employeeAvatar} alt="" className="fin-avatar" />
                  )}
                  <div className="fin-turn-content">
                    <small>{message.role === 'user' ? '我' : '财小智'}</small>
                    <p>{message.text}</p>
                    {index === 0 && (
                      <FinanceCard state={state} open={() => showPanel(true)} />
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
          <form className="fin-composer" onSubmit={send}>
            <div>
              <textarea
                rows={1}
                value={state.input}
                aria-label="给财小智发消息"
                placeholder="就这个事项问小智…"
                onChange={(e) => {
                  const input = e.currentTarget.value;
                  persist((current) => ({ ...current, input }));
                }}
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
                aria-label="发送给小智"
                className="fin-send"
                disabled={!state.input.trim()}
              >
                <Icon name="up" size={17} />
              </button>
            </div>
          </form>
        </div>

        {panel && (
          <aside
            className="fin-panel"
            id={panelId}
            role="region"
            aria-label={draftHeading}
          >
            <header className="fin-panel-head">
              <div>
                <FinIcon name={travel ? 'plane' : 'wallet'} small />
                <h3>{draftHeading}</h3>
              </div>
              <button
                type="button"
                ref={closeButton}
                className="fin-icon-button"
                aria-label="关闭草稿面板"
                onClick={() => showPanel(false)}
              >
                <Icon name="close" size={17} />
              </button>
            </header>
            {!state.receipt && (
              <div className="fin-step-track">
                <span className={state.step === 'edit' ? 'active' : 'complete'}>
                  <Icon
                    name={state.step === 'edit' ? 'file' : 'check'}
                    size={14}
                  />
                  填写单据
                </span>
                <Icon name="chevron" size={12} />
                <span className={state.step === 'review' ? 'active' : ''}>
                  <Icon name="shield" size={14} />
                  核对提交
                </span>
              </div>
            )}
            <div className="fin-panel-body" ref={panelBody}>
              {state.step === 'edit' ? (
                <>
                  <h4>行程信息</h4>
                  <div className="fin-grid">{renderingFields}</div>
                  <Field title="出差事由" error={errors.purpose}>
                    <textarea
                      aria-label="出差事由"
                      value={d.purpose}
                      rows={2}
                      maxLength={300}
                      aria-invalid={!!errors.purpose}
                      onChange={(e) =>
                        updateDraft({ purpose: e.currentTarget.value })
                      }
                    />
                  </Field>
                  <h4>{travel ? '费用预算' : '费用明细'}</h4>
                  <Field title={expenseAmountLabel} error={errors.amount}>
                    <input
                      inputMode="decimal"
                      value={d.amount}
                      maxLength={14}
                      aria-invalid={!!errors.amount}
                      onChange={(e) =>
                        updateDraft({ amount: e.currentTarget.value })
                      }
                    />
                  </Field>
                  {!travel && (
                    <div className="fin-proof">
                      <div className="fin-proof-heading">
                        <b>住宿凭证</b>
                        <small>{d.proof ? '已添加' : '待补充'}</small>
                      </div>
                      <input
                        className="fin-file-input"
                        type="file"
                        ref={picker}
                        aria-label="选择住宿凭证"
                        accept={fileTypes.join(',')}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void addFile(file);
                        }}
                      />
                      {d.proof ? (
                        <>
                          <ProofLink proof={d.proof} />
                          <button
                            type="button"
                            className="fin-text"
                            disabled={reading}
                            onClick={() => updateDraft({ proof: null })}
                          >
                            移除凭证
                          </button>
                        </>
                      ) : (
                        <div className="fin-file-actions">
                          <button
                            type="button"
                            className="fin-secondary"
                            disabled={reading}
                            onClick={() => picker.current?.click()}
                            aria-invalid={!!errors.proof}
                          >
                            <Icon name="attach" size={15} />
                            {reading ? '正在读取…' : '添加凭证'}
                          </button>
                          <button
                            type="button"
                            className="fin-text"
                            disabled={reading}
                            onClick={() => {
                              setFileError('');
                              updateDraft({ proof: sampleProof() });
                            }}
                          >
                            使用示例凭证
                          </button>
                        </div>
                      )}
                      {(fileError || errors.proof) && (
                        <p role="alert" className="fin-error">
                          {fileError || errors.proof}
                        </p>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  {state.receipt ? (
                    <div className="fin-done">
                      <span>
                        <Icon name="check" size={23} />
                      </span>
                      <div>
                        <h4>已模拟提交</h4>
                        <small>本地模拟业务回执</small>
                      </div>
                    </div>
                  ) : (
                    <div className="fin-check-ok">
                      <Icon name="check" size={17} />
                      填写格式检查通过
                    </div>
                  )}
                  <h4>{state.receipt ? '回执信息' : '单据信息'}</h4>
                  <dl className="fin-facts">
                    {state.receipt && (
                      <>
                        <dt>回执号</dt>
                        <dd>{state.receipt.number}</dd>
                        <dt>提交时间</dt>
                        <dd>
                          {new Date(state.receipt.filedAt).toLocaleString(
                            'zh-CN',
                            { hour12: false },
                          )}
                        </dd>
                      </>
                    )}
                    <dt>单据类型</dt>
                    <dd>{title}</dd>
                    <dt>出差行程</dt>
                    <dd>
                      {d.origin} → {d.destination}
                    </dd>
                    <dt>出发日期</dt>
                    <dd>{d.startDate}</dd>
                    <dt>返程日期</dt>
                    <dd>{d.endDate}</dd>
                    <dt>出差事由</dt>
                    <dd>{d.purpose}</dd>
                    <dt>{travel ? '预计预算' : '住宿费'}</dt>
                    <dd>
                      <b>{formatMoney(d.amount)}</b>
                    </dd>
                    {!travel && d.proof && (
                      <>
                        <dt>住宿凭证</dt>
                        <dd>
                          <ProofLink proof={d.proof} />
                        </dd>
                      </>
                    )}
                  </dl>
                </>
              )}
            </div>
            <footer className="fin-panel-actions">
              {state.step === 'edit' && (
                <>
                  <small>
                    <Icon name="file" size={13} />
                    {saveError ? '待保存' : '草稿保存在本机'}
                  </small>
                  <button
                    type="button"
                    className="fin-primary"
                    onClick={review}
                    disabled={reading}
                  >
                    检查并核对
                    <Icon name="arrow" size={14} />
                  </button>
                </>
              )}
              {state.step === 'review' && (
                <>
                  <button
                    type="button"
                    className="fin-secondary"
                    onClick={() => updateDraft({})}
                  >
                    返回修改
                  </button>
                  <button
                    type="button"
                    className="fin-primary"
                    onClick={submit}
                  >
                    确认模拟提交
                  </button>
                </>
              )}
              {state.step === 'done' && (
                <button
                  type="button"
                  className="fin-primary"
                  onClick={() => showPanel(false)}
                >
                  完成
                </button>
              )}
            </footer>
          </aside>
        )}
      </div>
    </section>
  );
}

export function FinanceThread(props: Props) {
  return <FinanceMatter key={props.id} {...props} />;
}
