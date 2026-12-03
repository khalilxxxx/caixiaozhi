import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { formatConversationTime } from './conversation-model';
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
          aria-label="关闭抽屉"
          onClick={requestClose}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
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
  blocked_by_policy: { label: '已按策略暂停', tone: 'neutral' },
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
  useEffect(() => setTab(initialTab), [initialTab, duty.id]);

  return (
    <RightDrawerShell
      title={duty.name}
      subtitle={duty.triggerLabel}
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
              onNotify(duty.enabled ? `已暂停「${duty.name}」` : `已启用「${duty.name}」`);
            }}
          >
            {duty.enabled ? '暂停职责' : '启用职责'}
          </Button>
        </>
      }
    >
      <div className="schedule-detail-tabs" role="tablist" aria-label="职责视图">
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
                <dt>触发方式</dt>
                <dd>{duty.triggerLabel}</dd>
              </div>
              {duty.schedulePlan && (
                <div>
                  <dt>定期复查</dt>
                  <dd>{duty.schedulePlan} · 北京时间</dd>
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
                onClick={() => {
                  if (window.confirm(`确定删除职责「${duty.name}」？`)) {
                    digitalEmployeeActions.deleteDuty(duty.id);
                    onNotify(`已删除职责「${duty.name}」`);
                    onClose();
                  }
                }}
              >
                删除此职责
              </Button>
            </section>
          )}
        </div>
      ) : (
        <div role="tabpanel" className="de-drawer-panel">
          {duty.runs.length === 0 ? (
            <p className="de-muted-note">暂无执行记录，可点击下方「立即执行一次」。</p>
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

  return (
    <RightDrawerShell
      title={item.recognizedTitle}
      subtitle={`${item.channelName} · ${item.senderRole} · 本地模拟通道`}
      badge={{
        text: isSent
          ? '已模拟回复'
          : isRestricted
            ? '权限受限'
            : '待核对回复',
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
              {isSent ? '已确认回复' : '核对并回复（本地模拟）'}
            </Button>
          )}
        </>
      }
    >
      <div className="de-drawer-panel">
        <div
          className={`de-permission-banner ${isRestricted ? 'is-restricted' : 'is-passed'}`}
          role="status"
        >
          <Icon name={isRestricted ? 'alert' : 'shield'} size={16} />
          <div>
            <strong>{isRestricted ? '接收人数据权限未通过' : '接收人数据权限已核验'}</strong>
            <p>{item.permissionNote}</p>
          </div>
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
          <h3>任务处理进展</h3>
          <ul className="de-step-list">
            {item.steps.map((step) => (
              <li key={step.label}>
                <Icon name="check" size={14} />
                <span>{step.label}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <div className="de-section-bar">
            <h3>{item.deliverableTitle}</h3>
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
                  <strong className="de-driver-amount">{driver.amount}</strong>
                  <small>{driver.share}%</small>
                </div>
              ))}
            </div>
          )}
          <p className="de-source-footnote">数据来源：{item.dataSourceLabel}</p>
        </section>

        <section>
          <div className="de-section-bar">
            <h3>{isRestricted ? '建议拒答话术（未附带敏感数据）' : '回复草稿'}</h3>
            {!isSent && (
              <Button
                variant="ghost"
                icon="spark"
                onClick={() => {
                  digitalEmployeeActions.applyConciseStyle(item.id);
                  setDraft(item.conciseReplyDraft);
                  onNotify('已按个人沟通偏好切换为精简版回复草稿');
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
              digitalEmployeeActions.updateHiklinkDraft(item.id, e.target.value);
            }}
          />
          <p className="de-source-footnote">
            {isSent && item.sentAt
              ? `已于 ${formatConversationTime(item.sentAt)} 确认写入本地模拟回复记录，未接入生产 HIKLINK 外发接口。`
              : isRestricted
                ? '由于权限校验未通过，系统已禁用直接发送；如需回复请先脱敏确认。'
                : '发送前可自由修改措辞；确认后以「吴侠的数字工作分身（本人已核对）」标识输出。'}
          </p>
          {feedback && (
            <p className="de-inline-feedback" role="status">
              {feedback}
            </p>
          )}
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
              ? '等待对方分身回传'
              : item.status === 'returned_rereviewed'
                ? '重审完成 · 待审批'
                : '已完成审批',
        tone:
          item.status === 'returned_rereviewed' || item.status === 'completed'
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
            打开我的工作审单抽屉
          </Button>
          {item.status === 'draft_pending' ? (
            <Button
              variant="primary"
              icon="send"
              onClick={() => {
                digitalEmployeeActions.sendCollabRequest(item.id, note);
                onNotify(`已向 ${item.applicantName} 分身发送结构化补料清单`);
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
            `协同 ${item.applicantName} 分身补料`,
            '自动重审并交付人工审批',
          ].map((label, index) => (
            <li
              key={label}
              className={
                index < stageIndex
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

        <section>
          <h3>单据与缺失材料清单</h3>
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
              <dt>预审初检</dt>
              <dd>
                <Badge tone="amber">
                  {item.beforeReview.statusLabel} · {item.beforeReview.score} 分
                </Badge>{' '}
                {item.beforeReview.issue}
              </dd>
            </div>
          </dl>
          <ul className="de-missing-list">
            {item.missingItems.map((missing) => (
              <li key={missing}>
                <Icon name="alert" size={14} />
                <span>{missing}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3>结构化补料请求内容</h3>
          <textarea
            className="de-reply-textarea"
            rows={4}
            value={note}
            disabled={item.status !== 'draft_pending'}
            aria-label="结构化补料请求内容"
            onChange={(e) => setNote(e.target.value)}
          />
          {item.status === 'sent_waiting' && (
            <p className="de-source-footnote">
              已发出结构化补料请求，正在持续跟踪 {item.applicantName} 分身回传材料。
            </p>
          )}
        </section>

        {item.returnedAttachments.length > 0 && item.afterReview && (
          <section>
            <h3>已回传材料与自动重审对比</h3>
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
            <div className="de-rereview-card">
              <div className="de-rereview-scores">
                <div>
                  <small>补料前</small>
                  <strong>{item.beforeReview.score} 分</strong>
                </div>
                <Icon name="arrow" size={16} />
                <div className="is-improved">
                  <small>重审后</small>
                  <strong>{item.afterReview.score} 分</strong>
                </div>
              </div>
              <p>{item.afterReview.conclusion}</p>
            </div>
          </section>
        )}
      </div>
    </RightDrawerShell>
  );
}
