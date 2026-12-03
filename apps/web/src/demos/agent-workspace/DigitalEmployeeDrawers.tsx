import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { formatConversationTime } from './conversation-model';
import { ConfirmDialog } from './DigitalEmployeeDialogs';
import {
  SERVER_LOCKED_ACTIONS,
  actionLabel,
  digitalEmployeeActions,
  type CollabRequestItem,
  type DutyItem,
  type HiklinkMessageItem,
} from './digital-employee-model';
import { Badge, Button, Icon } from './ui';

function RightDrawerShell({
  title,
  subtitle,
  badge,
  onClose,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: { text: string; tone: string };
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const closed = useRef(false);
  const [drawerToast, setDrawerToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const trigger = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onToast = (event: Event) => {
      const text = (event as CustomEvent<{ text?: string }>).detail?.text;
      if (!text) return;
      setDrawerToast(text);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setDrawerToast(''), 3300);
    };
    window.addEventListener('caixiaozhi-toast', onToast);
    return () => {
      window.removeEventListener('caixiaozhi-toast', onToast);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const requestClose = () => {
    if (closed.current) return;
    closed.current = true;
    onClose();
  };

  return (
    <dialog
      ref={ref}
      className="detail-dialog schedule-detail-drawer de-drawer"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={(event) => {
        if (event.target !== ref.current) return;
        const rect = ref.current.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        ) {
          requestClose();
        }
      }}
    >
      <header className="schedule-detail-heading de-drawer-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {(subtitle || badge) && (
            <div className="schedule-detail-meta">
              {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
              {subtitle && <span>{subtitle}</span>}
            </div>
          )}
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="关闭详情"
          onClick={requestClose}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
      {drawerToast && (
        <div className="de-drawer-toast" role="status">
          {drawerToast}
        </div>
      )}
      <div className="schedule-detail-scroll de-drawer-scroll">{children}</div>
      {footer && <footer className="de-drawer-footer">{footer}</footer>}
    </dialog>
  );
}

const runStatusMeta: Record<
  DutyItem['runs'][number]['status'],
  { label: string; tone: string }
> = {
  completed: { label: '已完成', tone: 'green' },
  awaiting_confirmation: { label: '待我确认', tone: 'amber' },
  blocked_by_policy: { label: '策略暂停', tone: 'neutral' },
  failed: { label: '执行失败', tone: 'red' },
};

export function DutyDetailDrawer({
  duty,
  initialTab = 'details',
  onClose,
  onEdit,
  onNotify,
}: {
  duty: DutyItem;
  initialTab?: 'details' | 'history';
  onClose: () => void;
  onEdit: () => void;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'details' | 'history'>(initialTab);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => setTab(initialTab), [initialTab, duty.id]);

  return (
    <RightDrawerShell
      title={duty.name}
      subtitle={duty.triggerPrimary || duty.triggerLabel}
      badge={{
        text: duty.enabled ? '运行中' : '已暂停',
        tone: duty.enabled ? 'green' : 'neutral',
      }}
      onClose={onClose}
      footer={
        <>
          <Button
            icon="refresh"
            onClick={() => {
              digitalEmployeeActions.runDutyNow(duty.id);
              setTab('history');
              onNotify(`已触发「${duty.name}」即时巡检`);
            }}
          >
            立即执行一次
          </Button>
          <Button
            icon="edit"
            onClick={() => {
              onClose();
              onEdit();
            }}
          >
            编辑职责与授权
          </Button>
          <Button
            variant={duty.enabled ? 'secondary' : 'primary'}
            onClick={() => {
              digitalEmployeeActions.toggleDuty(duty.id);
              onNotify(
                duty.enabled
                  ? `已暂停「${duty.name}」`
                  : `已启用「${duty.name}」`,
              );
            }}
          >
            {duty.enabled ? '暂停职责' : '启用职责'}
          </Button>
        </>
      }
    >
      <div
        className="schedule-detail-tabs"
        role="tablist"
        aria-label="职责视图"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'details'}
          onClick={() => setTab('details')}
        >
          职责与授权
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          onClick={() => setTab('history')}
        >
          执行记录 ({duty.runs.length})
        </button>
      </div>

      {tab === 'details' ? (
        <div role="tabpanel" className="de-drawer-panel">
          <section>
            <h3>职责目标</h3>
            <p className="schedule-detail-prompt">{duty.goalSummary}</p>
          </section>

          <section>
            <h3>触发与范围</h3>
            <dl className="schedule-detail-fields">
              <div>
                <dt>触发条件</dt>
                <dd>{duty.triggerPrimary || duty.triggerLabel}</dd>
              </div>
              {(duty.triggerSecondary || duty.schedulePlan) && (
                <div>
                  <dt>复查频率</dt>
                  <dd>
                    {duty.schedulePlan
                      ? `${duty.schedulePlan} · 北京时间`
                      : duty.triggerSecondary}
                  </dd>
                </div>
              )}
              <div>
                <dt>当前状态</dt>
                <dd>{duty.enabled ? '持续监听中' : '已暂停'}</dd>
              </div>
              <div>
                <dt>最近执行</dt>
                <dd>
                  {duty.lastRunAt
                    ? formatConversationTime(duty.lastRunAt)
                    : '尚未执行'}
                </dd>
              </div>
            </dl>
          </section>

          <section>
            <h3>已授予的操作权限</h3>
            {duty.grantedActions.length > 0 ? (
              <ul className="de-grant-chip-list">
                {duty.grantedActions.map((actionId) => (
                  <li key={actionId}>
                    <span>{actionLabel(actionId)}</span>
                    <button
                      type="button"
                      className="btn link"
                      onClick={() => {
                        digitalEmployeeActions.revokeGrant(duty.id, actionId);
                        onNotify(`已回收「${actionLabel(actionId)}」授权`);
                      }}
                    >
                      回收
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="de-muted-note">
                当前未勾选自动执行动作，仅在发现异常时生成提醒。
              </p>
            )}
          </section>

          <section>
            <h3>强制人工确认边界</h3>
            <ul className="de-locked-list">
              {SERVER_LOCKED_ACTIONS.map((item) => (
                <li key={item.id}>
                  <Icon name="lock" size={14} />
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          </section>

          {!duty.builtIn && (
            <section>
              <Button
                variant="danger"
                icon="trash"
                onClick={() => setConfirmDelete(true)}
              >
                删除此职责
              </Button>
            </section>
          )}
        </div>
      ) : (
        <div role="tabpanel" className="de-drawer-panel">
          {duty.runs.length === 0 ? (
            <p className="de-muted-note">
              暂无执行记录，可点击下方「立即执行一次」。
            </p>
          ) : (
            <ul className="de-history-list">
              {duty.runs.map((run) => {
                const meta = runStatusMeta[run.status];
                return (
                  <li key={run.id} className="de-history-row">
                    <div className="de-history-top">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      <small>
                        {run.trigger === 'event'
                          ? '事件触发'
                          : run.trigger === 'scheduled'
                            ? '定时触发'
                            : run.trigger === 'simulated'
                              ? '模拟触发'
                              : '手动执行'}
                        {' · '}
                        {formatConversationTime(run.startedAt)}
                      </small>
                    </div>
                    <p>{run.summary}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title={`删除职责「${duty.name}」？`}
          description="删除后将停止该职责的后续监听，已生成的草稿与历史记录不受影响。"
          confirmLabel="确认删除"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            digitalEmployeeActions.deleteDuty(duty.id);
            onNotify(`已删除职责「${duty.name}」`);
            onClose();
          }}
        />
      )}
    </RightDrawerShell>
  );
}

export function HiklinkReviewDrawer({
  item,
  onClose,
  onContinueInChat,
  onOpenBoard,
  onNotify,
}: {
  item: HiklinkMessageItem;
  onClose: () => void;
  onContinueInChat: (prompt: string) => void;
  onOpenBoard: () => void;
  onNotify: (msg: string) => void;
}) {
  const [draft, setDraft] = useState(item.replyDraft);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    setDraft(item.replyDraft);
    setFeedback('');
  }, [item.id, item.replyDraft]);

  const isRestricted = item.permissionStatus === 'restricted';
  const isSent = item.replyStatus === 'sent_simulated';

  const summaryHeadline = item.metrics
    .slice(0, 2)
    .map((m) => `${m.label} ${m.value}`)
    .join(' · ');

  return (
    <RightDrawerShell
      title={item.recognizedTitle}
      subtitle={`${item.channelName} · ${item.senderRole} · 本地模拟通道`}
      badge={{
        text: isSent ? '已回复' : isRestricted ? '权限受限' : '待核对回复',
        tone: isSent ? 'green' : isRestricted ? 'red' : 'blue',
      }}
      onClose={onClose}
      footer={
        <>
          <Button
            icon="chat"
            onClick={() => {
              onClose();
              onContinueInChat(item.chatPrompt);
            }}
          >
            转入对话继续分析
          </Button>
          {!isRestricted && (
            <Button
              variant="primary"
              icon="send"
              disabled={isSent || !draft.trim()}
              onClick={() => {
                digitalEmployeeActions.updateHiklinkDraft(item.id, draft);
                const result = digitalEmployeeActions.sendHiklinkReply(item.id);
                setFeedback(result.message);
                onNotify(result.message);
              }}
            >
              {isSent ? '已回复' : '确认并回复'}
            </Button>
          )}
        </>
      }
    >
      <div className="de-drawer-panel">
        <div
          className={`de-permission-strip ${isRestricted ? 'is-restricted' : 'is-passed'}`}
          role="status"
        >
          <Icon name={isRestricted ? 'alert' : 'shield'} size={15} />
          <span>
            <strong>
              {isRestricted ? '接收人权限未通过' : '接收人权限已核验'}
            </strong>
            {' · '}
            {item.permissionNote}
          </span>
        </div>

        <section>
          <h3>HIKLINK 原消息</h3>
          <blockquote className="de-source-quote">
            <div className="de-source-quote-meta">
              <strong>
                {item.senderName}（{item.senderDepartment} · {item.senderRole}）
              </strong>
              <span>{formatConversationTime(item.receivedAt)}</span>
            </div>
            <p>{item.content}</p>
          </blockquote>
        </section>

        <section>
          <div className="de-section-bar">
            <h3>
              {isRestricted ? '建议拒答话术（不含敏感明细）' : '回复草稿'}
            </h3>
            {!isSent && (
              <Button
                variant="ghost"
                icon="spark"
                onClick={() => {
                  digitalEmployeeActions.applyConciseStyle(item.id);
                  setDraft(item.conciseReplyDraft);
                  onNotify('已按个人沟通偏好切换为精简版草稿');
                }}
              >
                按偏好精简
              </Button>
            )}
          </div>
          <textarea
            className="de-reply-textarea"
            rows={7}
            value={draft}
            disabled={isSent}
            aria-label="HIKLINK 回复草稿"
            onChange={(e) => {
              setDraft(e.target.value);
              digitalEmployeeActions.updateHiklinkDraft(
                item.id,
                e.target.value,
              );
            }}
          />
          <p className="de-source-footnote">
            {isSent && item.sentAt
              ? `已于 ${formatConversationTime(item.sentAt)} 确认写入回复记录（本地模拟通道，未外发至生产环境）。`
              : isRestricted
                ? '权限校验未通过，系统已禁止直接外发；如需回复请先人工脱敏确认。'
                : '发送前可自由修改；确认后将以「吴侠的数字员工（本人已核对）」标识输出。'}
          </p>
          {feedback && (
            <p className="de-inline-feedback" role="status">
              {feedback}
            </p>
          )}
        </section>

        <section>
          <details className="de-drawer-details">
            <summary className="de-drawer-summary">
              <div className="de-drawer-summary-copy">
                <strong>{item.deliverableTitle}</strong>
                {summaryHeadline && <small>{summaryHeadline}</small>}
              </div>
              <Icon name="down" size={15} />
            </summary>
            <div className="de-drawer-details-body">
              <div className="de-metric-grid">
                {item.metrics.map((metric) => (
                  <div key={metric.label} className="de-metric-box">
                    <small>{metric.label}</small>
                    <strong>{metric.value}</strong>
                    {metric.delta && <span>{metric.delta}</span>}
                  </div>
                ))}
              </div>
              {item.topDrivers.length > 0 && (
                <div className="de-driver-list">
                  <div className="de-driver-head">
                    <span>11 月研发部差旅费核心人员分布</span>
                    <small>占比</small>
                  </div>
                  {item.topDrivers.map((driver) => (
                    <div key={driver.name} className="de-driver-row">
                      <span className="de-driver-name">{driver.name}</span>
                      <div className="de-driver-bar" aria-hidden="true">
                        <span style={{ width: `${driver.share}%` }} />
                      </div>
                      <strong className="de-driver-amount">
                        {driver.amount}
                      </strong>
                      <small>{driver.share}%</small>
                    </div>
                  ))}
                </div>
              )}
              <div className="de-details-footer">
                <span className="de-source-footnote">
                  数据来源：{item.dataSourceLabel}
                </span>
                {!isRestricted && (
                  <Button
                    variant="link"
                    icon="chart"
                    onClick={() => {
                      onClose();
                      onOpenBoard();
                    }}
                  >
                    查看财务看板
                  </Button>
                )}
              </div>
            </div>
          </details>
        </section>

        <section>
          <details className="de-drawer-details">
            <summary className="de-drawer-summary">
              <div className="de-drawer-summary-copy">
                <strong>处理过程</strong>
                <small>已完成 {item.steps.length} 步校验与分析</small>
              </div>
              <Icon name="down" size={15} />
            </summary>
            <div className="de-drawer-details-body">
              <ul className="de-step-list">
                {item.steps.map((step) => (
                  <li key={step.label}>
                    <Icon name="check" size={14} />
                    <span>{step.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </section>
      </div>
    </RightDrawerShell>
  );
}

export function CollabReviewDrawer({
  item,
  onClose,
  onOpenWorkAudit,
  onNotify,
}: {
  item: CollabRequestItem;
  onClose: () => void;
  onOpenWorkAudit: (workDocumentId: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [note, setNote] = useState(item.requestNote);
  useEffect(() => setNote(item.requestNote), [item.id, item.requestNote]);

  const isResolved =
    item.status === 'returned_rereviewed' || item.status === 'completed';
  const stageIndex =
    item.status === 'draft_pending'
      ? 0
      : item.status === 'sent_waiting'
        ? 1
        : 2;

  return (
    <RightDrawerShell
      title={`${item.workDocumentId} · 补料协同`}
      subtitle={`${item.documentTitle} · 申请人：${item.applicantName}（${item.applicantDepartment}）`}
      badge={{
        text:
          item.status === 'draft_pending'
            ? '待确认发起'
            : item.status === 'sent_waiting'
              ? '等待对方回传'
              : item.status === 'returned_rereviewed'
                ? '重审完成 · 待审批'
                : '已完成审批',
        tone: isResolved
          ? 'green'
          : item.status === 'sent_waiting'
            ? 'blue'
            : 'amber',
      }}
      onClose={onClose}
      footer={
        <>
          <Button
            icon="tasks"
            onClick={() => {
              onClose();
              onOpenWorkAudit(item.workDocumentId);
            }}
          >
            查看单据
          </Button>
          {item.status === 'draft_pending' ? (
            <Button
              variant="primary"
              icon="send"
              onClick={() => {
                digitalEmployeeActions.sendCollabRequest(item.id, note);
                onNotify(
                  `已向 ${item.applicantName} 的数字员工发送结构化补料清单`,
                );
              }}
            >
              确认发起补料请求
            </Button>
          ) : item.status === 'returned_rereviewed' ? (
            <Button
              variant="primary"
              icon="check"
              onClick={() => {
                onClose();
                onOpenWorkAudit(item.workDocumentId);
              }}
            >
              前往核对并审批
            </Button>
          ) : null}
        </>
      }
    >
      <div className="de-drawer-panel">
        <ol className="de-collab-stages" aria-label="补料协同进度">
          {[
            '发现缺材并起草清单',
            `协同 ${item.applicantName} 补料`,
            '自动重审并交付审批',
          ].map((label, index) => (
            <li
              key={label}
              className={
                index < stageIndex || item.status === 'completed'
                  ? 'is-done'
                  : index === stageIndex
                    ? 'is-current'
                    : ''
              }
            >
              <span className="de-stage-dot">{index + 1}</span>
              <span>{label}</span>
            </li>
          ))}
        </ol>

        {isResolved && item.afterReview && (
          <section>
            <h3>自动重审结论与已回传材料</h3>
            <div className="de-rereview-card">
              <div className="de-rereview-scores">
                <div>
                  <small>初检评分</small>
                  <strong>{item.beforeReview.score} 分</strong>
                </div>
                <Icon name="arrow" size={16} />
                <div className="is-improved">
                  <small>重审评分</small>
                  <strong>{item.afterReview.score} 分</strong>
                </div>
                <Badge tone="green">{item.afterReview.statusLabel}</Badge>
              </div>
              <p>{item.afterReview.conclusion}</p>
            </div>
            {item.returnedAttachments.length > 0 && (
              <ul className="de-returned-files">
                {item.returnedAttachments.map((file) => (
                  <li key={file.name}>
                    <Icon name="file" size={16} />
                    <div>
                      <strong>{file.name}</strong>
                      <small>
                        {file.summary} · {file.receivedAt}
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section>
          <h3>{isResolved ? '单据与原缺项核对' : '单据与缺失材料清单'}</h3>
          <dl className="schedule-detail-fields">
            <div>
              <dt>报销单号</dt>
              <dd>{item.workDocumentId}</dd>
            </div>
            <div>
              <dt>报销金额</dt>
              <dd>{item.amountLabel}</dd>
            </div>
            <div>
              <dt>申请人</dt>
              <dd>
                {item.applicantName} · {item.applicantDepartment}
              </dd>
            </div>
            <div>
              <dt>预审状态</dt>
              <dd>
                {isResolved && item.afterReview ? (
                  <>
                    <Badge tone="green">
                      已重审 · {item.afterReview.score} 分
                    </Badge>{' '}
                    原初检 {item.beforeReview.score} 分问题已消除
                  </>
                ) : (
                  <>
                    <Badge tone="amber">
                      {item.beforeReview.statusLabel} ·{' '}
                      {item.beforeReview.score} 分
                    </Badge>{' '}
                    {item.beforeReview.issue}
                  </>
                )}
              </dd>
            </div>
          </dl>
          <ul className={`de-missing-list${isResolved ? ' is-resolved' : ''}`}>
            {item.missingItems.map((missing, idx) => {
              const matchedFile = isResolved
                ? item.returnedAttachments[idx]
                : undefined;
              return (
                <li key={missing}>
                  <Icon name={isResolved ? 'check' : 'alert'} size={14} />
                  <span className="de-missing-text">{missing}</span>
                  {isResolved && (
                    <span className="de-resolved-ref">
                      已补充{matchedFile ? ` · ${matchedFile.name}` : ''}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h3>
            {item.status === 'draft_pending'
              ? '结构化补料请求内容'
              : '已发出的补料请求'}
          </h3>
          {item.status === 'draft_pending' ? (
            <textarea
              className="de-reply-textarea"
              rows={4}
              value={note}
              aria-label="结构化补料请求内容"
              onChange={(e) => setNote(e.target.value)}
            />
          ) : (
            <blockquote className="de-source-quote">
              <div className="de-source-quote-meta">
                <strong>发送至：{item.applicantName} 的数字员工</strong>
                {item.sentAt && (
                  <span>{formatConversationTime(item.sentAt)}</span>
                )}
              </div>
              <p>{item.requestNote}</p>
            </blockquote>
          )}
          {item.status === 'sent_waiting' && (
            <p className="de-source-footnote">
              已发出结构化补料请求，正在持续跟踪 {item.applicantName} 回传材料。
            </p>
          )}
        </section>
      </div>
    </RightDrawerShell>
  );
}
