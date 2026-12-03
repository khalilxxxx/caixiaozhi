import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ContextHelp } from '../ContextHelp';
import { AddToChatButton, Badge, Button, Icon, Money } from '../ui';
import { WorkDocumentIcon } from '../WorkDocumentIcon';
import { FormField, FormSection } from '../SubmissionFields';
import { SubmissionStages } from '../SubmissionWorkspace';
import hotelSample from '../invoice-samples/SAMPLE-BX-004-v1-mixed-hotel.webp';
import {
  checkFinance,
  financeChanged,
  financeSource,
  writeFinanceState,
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
        <WorkDocumentIcon type={state.kind} size="compact" />
        <span className="fin-card-title">
          <strong>
            {d.destination.trim()}
            {financeNames[state.kind]}
            {state.receipt ? '回执' : '草稿'}
          </strong>
          <small>
            {d.origin || '出发地'}
            <Icon name="arrow" size={12} />
            {d.destination || '目的地'}
          </small>
        </span>
        <Badge
          tone={
            state.receipt
              ? 'success'
              : Object.keys(financeIssues(state)).length
                ? 'warning'
                : 'neutral'
          }
        >
          {financeStatus(state)}
        </Badge>
      </span>
      <span className="fin-card-info">
        <span>
          <small>出差日期</small>
          <b>
            {shortDate(d.startDate)} 至 {shortDate(d.endDate)}
          </b>
        </span>
        <span>
          <small>{state.kind === 'travel' ? '预计预算' : '报销金额'}</small>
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

function ProofLink({ proof }: { proof: FinanceProof }) {
  return (
    <>
      <Icon name="file" size={17} />
      <a
        className="sf-file-name"
        href={
          proof.kind === 'upload'
            ? proof.data
            : proof.sample === 'hangzhou'
              ? 'data:text/plain;charset=utf-8,' +
                encodeURIComponent(
                  '杭州住宿凭证（本地样例）\n住宿地点：杭州\n住宿日期：2026-11-24 至 2026-11-26\n住宿金额：860.00 元\n项目：杭州客户现场联调\n此凭证仅用于本地模拟核对。',
                )
              : hotelSample
        }
        download={proof.name}
        title={'下载' + proof.name}
      >
        <strong>{proof.name}</strong>
      </a>
    </>
  );
}

function useFinanceData(id: FinanceId) {
  const [state, setState] = useState(() => readFinanceState(id));
  const [saveError, setSaveError] = useState('');
  const live = useRef(state);
  const memoryOnly = useRef(false);

  function persist(change: (current: FinanceState) => FinanceState) {
    const before = memoryOnly.current ? live.current : readFinanceState(id);
    const next = change(before);
    if (next === before) {
      live.current = next;
      setState(next);
      return next;
    }
    try {
      writeFinanceState(next);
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

  useEffect(() => {
    function sync() {
      const next = readFinanceState(id);
      live.current = next;
      memoryOnly.current = false;
      setState(next);
      setSaveError('');
    }
    function external(event: StorageEvent) {
      if (event.key === null || event.key === financeStorageKey(id)) sync();
    }
    function local(event: Event) {
      if ((event as CustomEvent<string>).detail === id) sync();
    }
    window.addEventListener('storage', external);
    window.addEventListener(financeChanged, local);
    return () => {
      window.removeEventListener('storage', external);
      window.removeEventListener(financeChanged, local);
    };
  }, [id]);
  return { state, live, saveError, persist };
}
interface DetailProps {
  id: FinanceId;
  onDiscuss?: () => void;
  focusProof?: boolean;
  focusReview?: boolean;
}

function FinanceDocument({
  data,
  onClose,
  onDiscuss,
  onSummary,
  embedded,
  focusProof,
  focusReview,
}: {
  data: ReturnType<typeof useFinanceData>;
  onClose?: () => void;
  onDiscuss?: () => void;
  onSummary?: (message: string) => void;
  embedded?: boolean;
  focusProof?: boolean;
  focusReview?: boolean;
}) {
  const { state, live, persist, saveError } = data;
  const { id, draft: d } = state;
  const travel = state.kind === 'travel';
  const title = financeNames[state.kind];
  const draftHeading = state.receipt ? '提交回执' : title + '草稿';
  const panelId = 'fin-' + id + '-panel';
  const expenseAmountLabel = travel ? '预计预算（元）' : '住宿费（元）';
  const [checked, setChecked] = useState(false);
  const [editingTravel, setEditingTravel] = useState(
    !d.purpose && !d.startDate,
  );
  const travelOverview = travel && !editingTravel && state.step === 'edit';
  const [reviewNotice, setReviewNotice] = useState('');
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState('');
  const issues = financeIssues(state);
  const errors = checked ? issues : {};
  const panelBody = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const proofBlock = useRef<HTMLDivElement>(null);
  function goToProof() {
    const body = panelBody.current,
      block = proofBlock.current;
    if (!body || !block) return;
    body.scrollTop +=
      block.getBoundingClientRect().top - body.getBoundingClientRect().top - 12;
    block
      .querySelector<HTMLButtonElement>('button')
      ?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    const body = panelBody.current;
    if (!body) return;
    const key =
      financeStorageKey(id) +
      '.scroll.' +
      (travelOverview ? 'overview' : state.step);
    try {
      body.scrollTop = Number(sessionStorage.getItem(key)) || 0;
    } catch {
      body.scrollTop = 0;
    }
    const remember = () => {
      try {
        sessionStorage.setItem(key, String(body.scrollTop));
      } catch {
        /* The document remains editable when browser storage is unavailable. */
      }
    };
    body.addEventListener('scroll', remember, { passive: true });
    return () => body.removeEventListener('scroll', remember);
  }, [id, state.step, travelOverview]);
  useEffect(() => {
    if (focusProof && !live.current.draft.proof && !live.current.receipt) {
      const frame = requestAnimationFrame(goToProof);
      return () => cancelAnimationFrame(frame);
    }
    if (focusReview && live.current.step === 'edit') review();
  }, [id, focusProof, focusReview]);
  function updateDraft(patch: Partial<FinanceDraft>) {
    setReviewNotice('');
    const prior = financeStatus(live.current);
    const next = persist((current) => editFinance(current, patch));
    if (prior !== financeStatus(next))
      onSummary?.(title + ' · ' + financeStatus(next));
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
    setReviewNotice('');
    const next = persist(checkFinance);
    if (next.step === 'edit') {
      setEditingTravel(true);
      requestAnimationFrame(() =>
        panelBody.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus(),
      );
    }
  }
  function submit() {
    let filedNow = false;
    const next = persist((current) => {
      const result = confirmFinance(current, new Date(), state.draft);
      filedNow = !current.receipt && !!result.receipt;
      setReviewNotice(
        result === current && !current.receipt
          ? '单据已更新，请重新核对后提交。'
          : '',
      );
      return result;
    });
    if (next.receipt && filedNow) {
      onSummary?.(next.messages.at(-1)!.text);
    }
  }
  const renderingFields = (
    [
      ['origin', '出发城市', 'text'],
      ['destination', '目的城市', 'text'],
      ['startDate', '出发日期', 'date'],
      ['endDate', '返程日期', 'date'],
    ] as const
  ).map(([key, label, type]) => (
    <FormField key={key} label={label} required error={errors[key]}>
      <input
        type={type}
        value={d[key]}
        aria-invalid={!!errors[key]}
        maxLength={50}
        onChange={(e) => updateDraft({ [key]: e.currentTarget.value })}
      />
    </FormField>
  ));

  const source = financeSource(state);
  const amount = !issues.amount ? (
    <Money value={Math.round(Number(d.amount) * 100)} />
  ) : (
    <span className="sf-amount-pending">待填写</span>
  );
  const period = [d.startDate || '待填写', d.endDate || '待填写'].join(' — ');
  const footer = onDiscuss || state.step !== 'done' || onClose;
  const sourceNote = (
    <span className="sf-source-line">
      {source} · {source.includes('主对话') ? '本地单据' : '本地样例'}
    </span>
  );
  const routeFields = (
    <FormSection title={travel ? '出差行程' : '实际行程'}>
      <div className="sf-grid">{renderingFields}</div>
    </FormSection>
  );

  return (
    <aside
      className="fin-panel fin-document"
      id={panelId}
      aria-label={draftHeading}
    >
      {!embedded && (
        <header className="fin-panel-head">
          <div>
            <WorkDocumentIcon type={state.kind} size="small" />
            <h3>{draftHeading}</h3>
          </div>
          {onClose && (
            <button
              type="button"
              autoFocus
              className="icon-btn"
              aria-label="关闭草稿面板"
              onClick={onClose}
            >
              <Icon name="close" size={17} />
            </button>
          )}
        </header>
      )}
      <div className="panel-body fin-document-body" ref={panelBody}>
        <div
          className={'rs-panel sf-panel' + (travel ? '' : ' sf-expense-panel')}
        >
          {(travelOverview || state.step !== 'edit') && (
            <p className="fin-document-source">{sourceNote}</p>
          )}
          {saveError && (
            <p role="alert" className="rs-error">
              {saveError}
            </p>
          )}
          {reviewNotice && (
            <p role="status" className="rs-notice warning">
              {reviewNotice}
            </p>
          )}
          {travel && (
            <SubmissionStages
              stage={
                state.step === 'done' ? 2 : state.step === 'review' ? 1 : 0
              }
            />
          )}
          {travel && state.step === 'edit' && (
            <div className="sf-view-toolbar">
              <div
                className="sf-view-tabs"
                role="tablist"
                aria-label="单据视图"
              >
                {(['单据概览', '编辑单据'] as const).map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    role="tab"
                    aria-selected={editingTravel === Boolean(i)}
                    className={editingTravel === Boolean(i) ? 'active' : ''}
                    onClick={() => setEditingTravel(Boolean(i))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {travelOverview ? (
            <section
              className="sf-overview sf-overview-sheet"
              aria-label="单据概览"
            >
              <div className="sf-sheet-heading">
                <WorkDocumentIcon type="travel" />
                <div>
                  <span>预计预算</span>
                  <h3>{amount}</h3>
                </div>
              </div>
              <div className="sf-overview-purpose">
                <span>出差事由</span>
                <p>{d.purpose || '待填写'}</p>
              </div>
              <div className="sf-overview-section">
                <div className="sf-overview-heading">
                  <h4>出差行程</h4>
                </div>
                <ol className="sf-route-list">
                  <li>
                    <span className="sf-route-index">1</span>
                    <div>
                      <strong>
                        {d.origin || '出发城市待填'}{' '}
                        <Icon name="arrow" size={16} />{' '}
                        {d.destination || '目的城市待填'}
                      </strong>
                      <small>{period}</small>
                    </div>
                  </li>
                </ol>
              </div>
            </section>
          ) : state.step === 'edit' ? (
            <div className="sf-edit-content">
              <div
                className={'sf-fields' + (travel ? '' : ' sf-reimbursement')}
              >
                <FormSection title="基本信息" action={sourceNote}>
                  <div className="sf-grid">
                    <FormField
                      label="单据事由"
                      required
                      wide
                      error={errors.purpose}
                    >
                      <textarea
                        aria-label="单据事由"
                        rows={2}
                        maxLength={300}
                        value={d.purpose}
                        aria-invalid={!!errors.purpose}
                        onChange={(e) =>
                          updateDraft({ purpose: e.currentTarget.value })
                        }
                      />
                    </FormField>
                  </div>
                </FormSection>
                {travel && routeFields}
                <FormSection
                  title={
                    travel
                      ? '费用预算'
                      : issues.amount
                        ? '报销费用'
                        : '报销费用（1）'
                  }
                  action={
                    !travel &&
                    !d.proof && (
                      <Button variant="ghost" icon="attach" onClick={goToProof}>
                        补充凭证
                      </Button>
                    )
                  }
                >
                  <div className="sf-grid">
                    <FormField
                      label={expenseAmountLabel}
                      required
                      error={errors.amount}
                    >
                      <input
                        inputMode="decimal"
                        value={d.amount}
                        maxLength={14}
                        aria-invalid={!!errors.amount}
                        onChange={(e) =>
                          updateDraft({ amount: e.currentTarget.value })
                        }
                      />
                    </FormField>
                  </div>
                  {!travel && !issues.amount && (
                    <div className="sf-totals">
                      <span>报销合计</span>
                      <div>
                        <strong>
                          <small>CNY</small>
                          {formatMoney(d.amount).replace(/ 元$/, '')}
                        </strong>
                      </div>
                    </div>
                  )}
                </FormSection>
                {!travel && routeFields}
                {!travel && (
                  <section
                    className="sf-section sf-document-files"
                    ref={proofBlock}
                    aria-label="住宿凭证"
                  >
                    <div className="sf-files">
                      <div className="sf-files-heading">
                        <h4>住宿凭证</h4>
                        <span className="sf-source-line">
                          {d.proof ? '已添加' : '待补充'}
                        </span>
                        {!d.proof && (
                          <button
                            type="button"
                            className="sf-upload fin-proof-add"
                            disabled={reading}
                            aria-invalid={!!errors.proof}
                            onClick={() => picker.current?.click()}
                          >
                            <Icon name="upload" size={14} />
                            {reading ? '正在读取…' : '添加凭证'}
                          </button>
                        )}
                        <input
                          ref={picker}
                          type="file"
                          className="sf-file-input"
                          aria-label="选择住宿凭证"
                          tabIndex={-1}
                          accept={fileTypes.join(',')}
                          onChange={(e) => {
                            const file = e.currentTarget.files?.[0];
                            e.currentTarget.value = '';
                            void addFile(file);
                          }}
                        />
                      </div>
                      {d.proof ? (
                        <ul className="sf-file-list">
                          <li>
                            <ProofLink proof={d.proof} />
                            <button
                              type="button"
                              className="sf-icon-button"
                              aria-label="移除凭证"
                              disabled={reading}
                              onClick={() => updateDraft({ proof: null })}
                            >
                              <Icon name="close" size={14} />
                            </button>
                          </li>
                        </ul>
                      ) : (
                        (id === 'expense' || id === 'expense-hangzhou') && (
                          <Button
                            variant="link"
                            disabled={reading}
                            onClick={() => {
                              setFileError('');
                              updateDraft({ proof: sampleProof(id) });
                            }}
                          >
                            使用示例凭证
                          </Button>
                        )
                      )}
                      {(fileError || errors.proof) && (
                        <p role="alert" className="sf-error">
                          {fileError || errors.proof}
                        </p>
                      )}
                    </div>
                  </section>
                )}
              </div>
            </div>
          ) : (
            <>
              {state.receipt ? (
                <div className="rs-receipt-state">
                  <span>
                    <Icon name="check" size={26} />
                  </span>
                  <div>
                    <h3>已模拟提交</h3>
                  </div>
                </div>
              ) : (
                <div className="rs-confirm-amount">
                  <span>{title}</span>
                  {amount}
                </div>
              )}
              <dl
                className="rs-definition"
                aria-label={state.receipt ? '回执信息' : '核对单据'}
              >
                {state.receipt && (
                  <>
                    <dt>{travel ? '预计预算' : '报销金额'}</dt>
                    <dd>{amount}</dd>
                    <dt>回执号</dt>
                    <dd>{state.receipt.number}</dd>
                    <dt>提交时间</dt>
                    <dd>
                      {new Date(state.receipt.filedAt).toLocaleString('zh-CN', {
                        hour12: false,
                      })}
                    </dd>
                    <dt>受理结果</dt>
                    <dd>
                      已模拟受理，暂无审批回执{travel ? '。' : '或付款记录。'}
                    </dd>
                  </>
                )}
                <dt>单据事由</dt>
                <dd>{d.purpose}</dd>
                <dt>业务日期</dt>
                <dd>{period}</dd>
                <dt>出差行程</dt>
                <dd>
                  {d.origin} → {d.destination}
                </dd>
                {!travel && d.proof && (
                  <>
                    <dt>住宿凭证</dt>
                    <dd className="fin-proof-value">
                      <ProofLink proof={d.proof} />
                    </dd>
                  </>
                )}
              </dl>
            </>
          )}
          {embedded && (
            <details className="sf-expense-check fin-history">
              <summary>协作记录</summary>
              <ol>
                {state.messages.map((message, index) => (
                  <li key={index}>
                    <b>{message.role === 'user' ? '我' : '小智'}</b>
                    <p>{message.text}</p>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      </div>
      {footer && (
        <footer className="rs-panel-actions sf-primary-actions fin-document-actions">
          {onDiscuss && (
            <>
              <AddToChatButton onClick={onDiscuss} />
              <span className="rs-grow" aria-hidden="true" />
            </>
          )}
          {state.step === 'edit' && (
            <Button variant="primary" disabled={reading} onClick={review}>
              检查并核对 <Icon name="arrow" size={14} />
            </Button>
          )}
          {state.step === 'review' && (
            <>
              <Button
                onClick={() => {
                  setEditingTravel(true);
                  updateDraft({});
                }}
              >
                返回修改
              </Button>
              <Button variant="primary" onClick={submit}>
                确认模拟提交
              </Button>
            </>
          )}
          {state.step === 'done' && onClose && (
            <Button variant="primary" onClick={onClose}>
              完成
            </Button>
          )}
        </footer>
      )}
    </aside>
  );
}

function FinanceMatter({
  id,
  initialMessage,
  onBack,
  onSummary,
  openDraft,
}: Props) {
  const data = useFinanceData(id);
  const { state, live, persist, saveError } = data;
  const title = financeNames[state.kind];
  const [panel, setPanel] = useState(() => openDraft || panelWasOpen(id));
  const feed = useRef<HTMLDivElement>(null);
  const panelTrigger = useRef<HTMLElement | null>(null);
  const panelId = 'fin-' + id + '-panel';
  const status = financeStatus(state);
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
    if (initialMessage?.text.trim() && initialMessage.token) {
      persist((current) =>
        financeMessage(current, initialMessage.text, initialMessage.token),
      );
    }
  }, [initialMessage?.token, initialMessage?.text, id]);

  useEffect(() => {
    const current = feed.current;
    if (current) current.scrollTop = current.scrollHeight;
  }, [state.messages.length]);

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
      onSummary(title + '草稿已更新，' + financeStatus(next) + '。');
    }
  }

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
          className="icon-btn"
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
            <WorkDocumentIcon type={state.kind} size="small" />
            本地样例
            <i />
            {status}
          </small>
        </div>
        <button
          type="button"
          className="btn secondary fin-header-draft"
          aria-label={state.receipt ? '提交回执' : '单据草稿'}
          aria-expanded={panel}
          aria-controls={panelId}
          onClick={() => showPanel(!panel)}
        >
          <Icon name="file" size={14} />
          <span>{state.receipt ? '提交回执' : '单据草稿'}</span>
        </button>
        <ContextHelp />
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
                className="send-button"
                disabled={!state.input.trim()}
              >
                <Icon name="up" size={17} />
              </button>
            </div>
          </form>
        </div>

        {panel && (
          <FinanceDocument
            data={data}
            onClose={() => showPanel(false)}
            onSummary={onSummary}
          />
        )}
      </div>
    </section>
  );
}

function EmbeddedFinanceDetail(props: DetailProps) {
  const data = useFinanceData(props.id);
  return (
    <section className="fin-thread fin-detail-only" aria-label="财务事项内容">
      <FinanceDocument
        data={data}
        embedded
        onDiscuss={props.onDiscuss}
        focusProof={props.focusProof}
        focusReview={props.focusReview}
      />
    </section>
  );
}

export function FinanceDetail(props: DetailProps) {
  return <EmbeddedFinanceDetail key={props.id} {...props} />;
}

export function FinanceThread(props: Props) {
  return <FinanceMatter key={props.id} {...props} />;
}
