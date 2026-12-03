import { useEffect, useMemo, useState } from 'react';
import { formatConversationTime } from './conversation-model';
import { DutyEditorDialog, MemoryEditorDialog } from './DigitalEmployeeDialogs';
import {
  CollabReviewDrawer,
  DutyDetailDrawer,
  HiklinkReviewDrawer,
} from './DigitalEmployeeDrawers';
import {
  MEMORY_CATEGORIES,
  SERVER_LOCKED_ACTIONS,
  actionLabel,
  digitalEmployeeActions,
  memoryCategoryLabel,
  readDigitalEmployeeTab,
  useDigitalEmployeeStore,
  type DigitalEmployeeTab,
  type DutyItem,
  type GrantableActionId,
  type MemoryCategory,
  type PersonalMemoryItem,
  type ProposalItem,
} from './digital-employee-model';
import { ScheduledTasksPage } from './ScheduledTasks';
import { Badge, Button, Empty, Icon } from './ui';
import { useWorkspace } from './workspace';
import './digital-employee.css';

export interface ExternalDigitalEmployeeDrawer {
  kind: 'hiklink' | 'collab';
  id: string;
  nonce: number;
}

const tabs: { id: DigitalEmployeeTab; label: string }[] = [
  { id: 'overview', label: '工作概览' },
  { id: 'duties', label: '职责与计划' },
  { id: 'inbox', label: '协同收件箱' },
  { id: 'memory', label: '个人记忆' },
  { id: 'grants', label: '授权管理' },
];

const categoryLabels: Record<DutyItem['category'], string> = {
  finance_personal: '个人财务',
  hiklink: 'HIKLINK 协同',
  approval_collab: '审单补料',
  scheduled: '定时巡检',
};

const dutyStatusMeta: Record<
  DutyItem['lastStatus'],
  { label: string; tone: string }
> = {
  idle: { label: '待触发', tone: 'neutral' },
  completed: { label: '已完成', tone: 'green' },
  awaiting_confirmation: { label: '待我确认', tone: 'amber' },
  blocked_by_policy: { label: '策略暂停', tone: 'neutral' },
  failed: { label: '执行失败', tone: 'red' },
};

export function DigitalEmployeePage({
  onOpenConversation,
  onContinueInChat,
  externalDrawer,
}: {
  onOpenConversation: (id: string) => Promise<void>;
  onContinueInChat: (prompt: string) => void;
  externalDrawer?: ExternalDigitalEmployeeDrawer | null;
}) {
  const w = useWorkspace();
  const store = useDigitalEmployeeStore();

  const [tab, setTab] = useState<DigitalEmployeeTab>(() =>
    readDigitalEmployeeTab(window.location.hash),
  );
  const [scanning, setScanning] = useState(false);

  // Duties filters & dialogs
  const [dutyScope, setDutyScope] = useState<
    'all' | 'continuous' | 'scheduled' | 'enabled' | 'paused'
  >('all');
  const [dutyQuery, setDutyQuery] = useState('');
  const [editingDuty, setEditingDuty] = useState<{ item: DutyItem | null } | null>(
    null,
  );
  const [dutyDrawer, setDutyDrawer] = useState<{
    id: string;
    tab: 'details' | 'history';
  } | null>(null);

  // Inbox filters & drawers
  const [inboxFilter, setInboxFilter] = useState<'all' | 'hiklink' | 'collab'>(
    'all',
  );
  const [hiklinkDrawerId, setHiklinkDrawerId] = useState<string | null>(null);
  const [collabDrawerId, setCollabDrawerId] = useState<string | null>(null);

  // Memory filters & dialog
  const [memoryCat, setMemoryCat] = useState<'all' | MemoryCategory>('all');
  const [memoryQuery, setMemoryQuery] = useState('');
  const [editingMemory, setEditingMemory] = useState<{
    item: PersonalMemoryItem | null;
  } | null>(null);

  // Grants filter
  const [grantQuery, setGrantQuery] = useState('');

  useEffect(() => {
    const sync = () => setTab(readDigitalEmployeeTab(window.location.hash));
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    if (!externalDrawer) return;
    if (externalDrawer.kind === 'hiklink') {
      setHiklinkDrawerId(externalDrawer.id);
      setCollabDrawerId(null);
    } else if (externalDrawer.kind === 'collab') {
      setCollabDrawerId(externalDrawer.id);
      setHiklinkDrawerId(null);
    }
  }, [externalDrawer]);

  const switchTab = (next: DigitalEmployeeTab) => {
    setTab(next);
    const targetHash =
      next === 'overview' ? '#digital-employee' : `#digital-employee?tab=${next}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  };

  const pendingProposals = useMemo(
    () => store.proposals.filter((p) => p.status === 'pending'),
    [store.proposals],
  );
  const trackingProposals = useMemo(
    () => store.proposals.filter((p) => p.status === 'deferred'),
    [store.proposals],
  );
  const activeDutiesCount = useMemo(
    () => store.duties.filter((d) => d.enabled).length,
    [store.duties],
  );
  const waitingCollabCount = useMemo(
    () =>
      store.collaborations.filter((c) => c.status === 'sent_waiting').length,
    [store.collaborations],
  );

  const openProposalTarget = (proposal: ProposalItem) => {
    if (proposal.targetKind === 'submission') {
      w.openPanel({
        kind: 'submission',
        id: proposal.targetId,
        title: '差旅报销草稿',
      });
      return;
    }
    if (proposal.targetKind === 'audit') {
      w.openPanel({
        kind: 'audit',
        id: proposal.targetId,
        title: '待办单据',
      });
      return;
    }
    if (proposal.targetKind === 'hiklink') {
      setHiklinkDrawerId(proposal.targetId);
      return;
    }
    if (proposal.targetKind === 'collab') {
      setCollabDrawerId(proposal.targetId);
    }
  };

  const openWorkAuditDrawer = (workDocumentId: string) => {
    w.openPanel({
      kind: 'audit',
      id: workDocumentId,
      title: '待办单据',
    });
  };

  const handleScan = () => {
    if (scanning) return;
    if (store.profile.paused) {
      w.notify('数字员工当前已暂停，请先在「授权管理」恢复运行。');
      return;
    }
    setScanning(true);
    window.setTimeout(() => {
      digitalEmployeeActions.runManualScan();
      setScanning(false);
      w.notify('已完成业务巡检');
    }, 360);
  };

  const filteredDuties = useMemo(() => {
    const q = dutyQuery.trim().toLowerCase();
    return store.duties.filter((d) => {
      if (dutyScope === 'scheduled') return false;
      if (dutyScope === 'enabled' && !d.enabled) return false;
      if (dutyScope === 'paused' && d.enabled) return false;
      if (!q) return true;
      return `${d.name} ${d.goalSummary} ${d.triggerLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [store.duties, dutyScope, dutyQuery]);

  const filteredMemories = useMemo(() => {
    const q = memoryQuery.trim().toLowerCase();
    return store.memories.filter((m) => {
      if (memoryCat !== 'all' && m.category !== memoryCat) return false;
      if (!q) return true;
      return `${m.title} ${m.content}`.toLowerCase().includes(q);
    });
  }, [store.memories, memoryCat, memoryQuery]);

  const grantRows = useMemo(() => {
    const q = grantQuery.trim().toLowerCase();
    const rows: {
      key: string;
      dutyId: string;
      dutyName: string;
      dutyEnabled: boolean;
      triggerLabel: string;
      actionId: GrantableActionId;
      actionName: string;
    }[] = [];
    for (const duty of store.duties) {
      for (const actionId of duty.grantedActions) {
        const actionName = actionLabel(actionId);
        if (
          q &&
          !`${duty.name} ${actionName} ${duty.triggerLabel}`
            .toLowerCase()
            .includes(q)
        ) {
          continue;
        }
        rows.push({
          key: `${duty.id}:${actionId}`,
          dutyId: duty.id,
          dutyName: duty.name,
          dutyEnabled: duty.enabled,
          triggerLabel: duty.triggerLabel,
          actionId,
          actionName,
        });
      }
    }
    return rows;
  }, [store.duties, grantQuery]);

  const activeDutyDetail = dutyDrawer
    ? store.duties.find((d) => d.id === dutyDrawer.id) ?? null
    : null;
  const activeHiklink = hiklinkDrawerId
    ? store.hiklinkMessages.find((m) => m.id === hiklinkDrawerId) ?? null
    : null;
  const activeCollab = collabDrawerId
    ? store.collaborations.find((c) => c.id === collabDrawerId) ?? null
    : null;

  return (
    <div className="de-page">
      <header className="de-header">
        <div className="de-header-identity">
          <div className="de-header-title-row">
            <h1>我的数字员工</h1>
            <span
              className={`de-status-pill ${store.profile.paused ? 'is-paused' : 'is-running'}`}
            >
              <span className="de-status-dot" aria-hidden="true" />
              {store.profile.paused ? '已暂停' : '运行中'}
            </span>
          </div>
          <div className="de-header-meta">
            <span>
              {store.profile.name} · {store.profile.department}（
              {store.profile.company}）
            </span>
            <span aria-hidden="true">·</span>
            <span>最近巡检 {formatConversationTime(store.profile.lastScanAt)}</span>
          </div>
        </div>
        <div className="de-header-actions">
          <Button
            icon="refresh"
            disabled={scanning}
            onClick={handleScan}
          >
            {scanning ? '巡检中…' : '立即巡检'}
          </Button>
          <Button
            variant="primary"
            icon="plus"
            onClick={() => setEditingDuty({ item: null })}
          >
            新建职责
          </Button>
        </div>
      </header>

      {store.profile.paused && (
        <div className="de-pause-banner" role="status">
          <Icon name="pause" size={16} />
          <span>全局主动执行已暂停，所有事件监听与自动备单均已停止；已有草稿与记录保持不变。</span>
          <Button
            variant="link"
            onClick={() => {
              digitalEmployeeActions.togglePaused();
              w.notify('已恢复数字员工运行');
            }}
          >
            恢复运行
          </Button>
        </div>
      )}

      <section className="de-kpi-strip" aria-label="运行指标">
        <button
          type="button"
          className="de-kpi-card"
          onClick={() => switchTab('overview')}
        >
          <span>待我确认</span>
          <strong className={pendingProposals.length > 0 ? 'is-accent' : ''}>
            {pendingProposals.length}
          </strong>
        </button>
        <button
          type="button"
          className="de-kpi-card"
          onClick={() => switchTab('inbox')}
        >
          <span>正在跟踪</span>
          <strong>{trackingProposals.length + waitingCollabCount + 1}</strong>
        </button>
        <button
          type="button"
          className="de-kpi-card"
          onClick={() => switchTab('duties')}
        >
          <span>已启用职责</span>
          <strong>{activeDutiesCount}</strong>
        </button>
        <button
          type="button"
          className="de-kpi-card"
          onClick={() => switchTab('memory')}
        >
          <span>近 7 日已完成</span>
          <strong>{store.completedWeekCount}</strong>
        </button>
      </section>

      <nav className="cap-center-tabs de-tabs" aria-label="我的数字员工视图">
        {tabs.map((item) => {
          const count =
            item.id === 'overview'
              ? pendingProposals.length
              : item.id === 'inbox'
                ? store.hiklinkMessages.filter(
                    (m) => m.replyStatus === 'pending_review',
                  ).length +
                  store.collaborations.filter(
                    (c) =>
                      c.status === 'draft_pending' ||
                      c.status === 'returned_rereviewed',
                  ).length
                : item.id === 'memory'
                  ? store.pendingMemories.length
                  : 0;
          return (
            <button
              key={item.id}
              type="button"
              className="de-tab-btn"
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => switchTab(item.id)}
            >
              <span>{item.label}</span>
              {count > 0 && <span className="de-tab-count">{count}</span>}
            </button>
          );
        })}
      </nav>

      {tab === 'overview' && (
        <div className="de-overview-grid">
          <div className="de-overview-main">
            <section className="de-section">
              <div className="de-section-head">
                <h2>待我确认</h2>
                <small>{pendingProposals.length} 项</small>
              </div>
              {pendingProposals.length > 0 ? (
                <div className="de-proposal-list">
                  {pendingProposals.map((proposal) => (
                    <article key={proposal.id} className="de-proposal-card">
                      <div className="de-proposal-top">
                        <div className="de-proposal-title-group">
                          <span className="de-proposal-icon" data-kind={proposal.storyKind}>
                            <Icon
                              name={
                                proposal.storyKind === 'travel_reimbursement'
                                  ? 'plane'
                                  : proposal.storyKind === 'hiklink_task'
                                    ? 'chat'
                                    : proposal.storyKind === 'collab_supplement'
                                      ? 'tasks'
                                      : 'file'
                              }
                              size={17}
                            />
                          </span>
                          <div>
                            <h3>{proposal.title}</h3>
                            <p className="de-proposal-meta">
                              <span>{proposal.dutyName}</span>
                              <span>·</span>
                              <span>{proposal.meta}</span>
                            </p>
                          </div>
                        </div>
                        <div className="de-proposal-right">
                          {proposal.amountLabel && (
                            <strong className="de-amount">
                              {proposal.amountLabel}
                            </strong>
                          )}
                          <Badge tone={proposal.badgeTone}>
                            {proposal.badgeText}
                          </Badge>
                        </div>
                      </div>

                      <p className="de-proposal-summary">{proposal.summary}</p>

                      {proposal.breakdown && (
                        <dl className="de-breakdown-grid">
                          {proposal.breakdown.map((row) => (
                            <div key={row.label}>
                              <dt>{row.label}</dt>
                              <dd>{row.amount}</dd>
                            </div>
                          ))}
                        </dl>
                      )}

                      {proposal.missingNote && (
                        <p className="de-missing-inline">
                          <Icon name="alert" size={14} />
                          <span>{proposal.missingNote}</span>
                        </p>
                      )}

                      <footer className="de-proposal-footer">
                        <small>
                          {proposal.sourceLabel} ·{' '}
                          {formatConversationTime(proposal.updatedAt)}
                        </small>
                        <div className="de-proposal-actions">
                          <Button
                            variant="ghost"
                            onClick={() => {
                              digitalEmployeeActions.setProposalStatus(
                                proposal.id,
                                'deferred',
                              );
                              w.notify('已移入稍后处理');
                            }}
                          >
                            稍后处理
                          </Button>
                          <Button
                            variant="primary"
                            onClick={() => openProposalTarget(proposal)}
                          >
                            {proposal.primaryActionLabel}
                          </Button>
                        </div>
                      </footer>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="de-card-box">
                  <Empty title="暂无待你确认的事项">
                    <Button icon="refresh" onClick={handleScan}>
                      立即巡检
                    </Button>
                  </Empty>
                </div>
              )}
            </section>

            <section className="de-section">
              <div className="de-section-head">
                <h2>正在跟踪</h2>
                <small>
                  {trackingProposals.length + 1} 项
                </small>
              </div>
              <div className="de-tracking-list">
                {trackingProposals.map((item) => (
                  <div key={item.id} className="de-tracking-row">
                    <div>
                      <strong>{item.title}</strong>
                      <small>{item.summary}</small>
                    </div>
                    <div className="de-tracking-right">
                      <Badge tone={item.badgeTone}>{item.badgeText}</Badge>
                      <Button
                        variant="link"
                        onClick={() => openProposalTarget(item)}
                      >
                        查看
                      </Button>
                    </div>
                  </div>
                ))}
                <div className="de-tracking-row">
                  <div>
                    <strong>EX-20261116-018 · 北京客户拜访报销补票跟进</strong>
                    <small>
                      单据已退回，持续关注是否上传新住宿发票；上传后将自动提醒重新提交。
                    </small>
                  </div>
                  <div className="de-tracking-right">
                    <Badge tone="neutral">持续监听</Badge>
                    <Button
                      variant="link"
                      onClick={() =>
                        w.openPanel({
                          kind: 'document',
                          id: 'expense/expense_claim/EX-20261116-018',
                          title: '北京客户拜访',
                        })
                      }
                    >
                      查看单据
                    </Button>
                  </div>
                </div>
              </div>
            </section>
          </div>

          <aside className="de-overview-side">
            <section className="de-card-box">
              <div className="de-section-head">
                <h2>最新动态</h2>
              </div>
              <ul className="de-activity-list">
                {store.activities.slice(0, 8).map((activity) => (
                  <li key={activity.id} className="de-activity-row">
                    <span className={`de-activity-dot tone-${activity.tone}`} />
                    <div className="de-activity-copy">
                      <p>{activity.text}</p>
                      <small>
                        {activity.dutyName} · {formatConversationTime(activity.time)}
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="de-card-box">
              <div className="de-section-head">
                <h2>运行摘要</h2>
                <Button variant="link" onClick={() => switchTab('grants')}>
                  授权台账
                </Button>
              </div>
              <dl className="de-summary-kv">
                <div>
                  <dt>生效记忆</dt>
                  <dd>
                    {store.memories.filter((m) => m.enabled).length} 条
                    {store.pendingMemories.length > 0 && (
                      <Button
                        variant="link"
                        onClick={() => switchTab('memory')}
                      >
                        {store.pendingMemories.length} 条待确认
                      </Button>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>已授权操作</dt>
                  <dd>{grantRows.length} 项（按职责生效）</dd>
                </div>
                <div>
                  <dt>协同通道</dt>
                  <dd>HIKLINK 本地模拟通道</dd>
                </div>
                <div>
                  <dt>安全底线</dt>
                  <dd>提交报销、正式审批、敏感外发固定需本人确认</dd>
                </div>
              </dl>
            </section>
          </aside>
        </div>
      )}

      {tab === 'duties' && (
        <div className="de-duties-view">
          <div className="schedule-toolbar">
            <div className="schedule-scopes" role="group" aria-label="职责筛选">
              {(
                [
                  ['all', '全部'],
                  ['continuous', '事件与持续职责'],
                  ['scheduled', '定时计划'],
                  ['enabled', '已启用'],
                  ['paused', '已暂停'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={dutyScope === id}
                  onClick={() => setDutyScope(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="schedule-toolbar-actions">
              <label className="schedule-search">
                <Icon name="search" size={15} />
                <input
                  value={dutyQuery}
                  placeholder="搜索职责名称或触发条件"
                  onChange={(e) => setDutyQuery(e.target.value)}
                />
              </label>
            </div>
          </div>

          {dutyScope !== 'scheduled' && (
            <section className="de-section">
              <div className="de-section-head">
                <h2>事件与持续职责</h2>
                <small>{filteredDuties.length} 项</small>
              </div>
              {filteredDuties.length > 0 ? (
                <div className="schedule-table-wrap">
                  <table className="schedule-table de-duty-table">
                    <thead>
                      <tr>
                        <th>职责名称</th>
                        <th>触发条件</th>
                        <th>已授权操作</th>
                        <th>最近运行</th>
                        <th>状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDuties.map((duty) => {
                        const status = dutyStatusMeta[duty.lastStatus];
                        return (
                          <tr
                            key={duty.id}
                            className="schedule-item"
                            onClick={() =>
                              setDutyDrawer({ id: duty.id, tab: 'details' })
                            }
                          >
                            <td>
                              <div className="schedule-identity">
                                <span className="schedule-symbol">
                                  <Icon
                                    name={
                                      duty.category === 'hiklink'
                                        ? 'chat'
                                        : duty.category === 'approval_collab'
                                          ? 'shield'
                                          : 'delegate'
                                    }
                                    size={18}
                                  />
                                </span>
                                <div className="schedule-labels">
                                  <button
                                    type="button"
                                    className="schedule-open"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDutyDrawer({
                                        id: duty.id,
                                        tab: 'details',
                                      });
                                    }}
                                  >
                                    {duty.name}
                                  </button>
                                  <div className="schedule-kind">
                                    <span>{categoryLabels[duty.category]}</span>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className="schedule-mobile-label">触发条件</span>
                              <span>{duty.triggerLabel}</span>
                            </td>
                            <td>
                              <span className="schedule-mobile-label">已授权操作</span>
                              <div className="de-inline-tags">
                                {duty.grantedActions.slice(0, 2).map((act) => (
                                  <span key={act} className="de-mini-tag">
                                    {actionLabel(act)}
                                  </span>
                                ))}
                                {duty.grantedActions.length > 2 && (
                                  <span className="de-mini-tag">
                                    +{duty.grantedActions.length - 2}
                                  </span>
                                )}
                                {duty.grantedActions.length === 0 && (
                                  <span className="schedule-muted">仅提醒</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span className="schedule-mobile-label">最近运行</span>
                              <button
                                type="button"
                                className="schedule-recent"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDutyDrawer({ id: duty.id, tab: 'history' });
                                }}
                              >
                                <Badge tone={status.tone}>{status.label}</Badge>
                                {duty.lastRunAt && (
                                  <time>
                                    {formatConversationTime(duty.lastRunAt)}
                                  </time>
                                )}
                              </button>
                            </td>
                            <td onClick={(e) => e.stopPropagation()}>
                              <div className="schedule-row-actions">
                                <Button
                                  variant="ghost"
                                  onClick={() => {
                                    digitalEmployeeActions.runDutyNow(duty.id);
                                    w.notify(`已执行「${duty.name}」`);
                                  }}
                                >
                                  执行
                                </Button>
                                <button
                                  type="button"
                                  className="switch"
                                  role="switch"
                                  aria-label={`启停 ${duty.name}`}
                                  aria-checked={duty.enabled}
                                  onClick={() =>
                                    digitalEmployeeActions.toggleDuty(duty.id)
                                  }
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="de-card-box">
                  <Empty title="未找到匹配的持续职责" />
                </div>
              )}
            </section>
          )}

          {(dutyScope === 'all' || dutyScope === 'scheduled') && (
            <section className="de-section de-embedded-schedules">
              <div className="de-section-head">
                <h2>定时任务计划（原自动化）</h2>
                <small>由本机服务端按北京时间调度</small>
              </div>
              <ScheduledTasksPage onOpenConversation={onOpenConversation} />
            </section>
          )}
        </div>
      )}

      {tab === 'inbox' && (
        <div className="de-inbox-view">
          <div className="schedule-toolbar">
            <div className="schedule-scopes" role="group" aria-label="协同类型">
              {(
                [
                  ['all', '全部协同'],
                  ['hiklink', 'HIKLINK 消息'],
                  ['collab', '补料协同'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={inboxFilter === id}
                  onClick={() => setInboxFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="de-channel-chip">
              <Icon name="shield" size={14} />
              <span>HIKLINK 本地模拟通道 · 发送前校验接收人数据权限</span>
            </div>
          </div>

          {(inboxFilter === 'all' || inboxFilter === 'hiklink') && (
            <section className="de-section">
              <div className="de-section-head">
                <h2>HIKLINK 工作消息</h2>
                <small>{store.hiklinkMessages.length} 条</small>
              </div>
              <div className="de-inbox-list">
                {store.hiklinkMessages.map((msg) => {
                  const restricted = msg.permissionStatus === 'restricted';
                  const sent = msg.replyStatus === 'sent_simulated';
                  return (
                    <article
                      key={msg.id}
                      className="de-inbox-card"
                      onClick={() => setHiklinkDrawerId(msg.id)}
                    >
                      <div className="de-inbox-head">
                        <div className="de-inbox-sender">
                          <span className="de-mini-avatar">
                            {msg.senderName.slice(0, 1)}
                          </span>
                          <div>
                            <strong>
                              {msg.senderName} · {msg.senderRole}
                            </strong>
                            <small>
                              {msg.channelName} ·{' '}
                              {formatConversationTime(msg.receivedAt)}
                            </small>
                          </div>
                        </div>
                        <div className="de-inbox-badges">
                          <Badge tone={restricted ? 'red' : 'green'}>
                            {restricted ? '接收人权限受限' : '权限已核验'}
                          </Badge>
                          <Badge
                            tone={sent ? 'green' : restricted ? 'red' : 'blue'}
                          >
                            {sent
                              ? '已模拟回复'
                              : restricted
                                ? '已拦截外发'
                                : '待核对回复'}
                          </Badge>
                        </div>
                      </div>
                      <p className="de-inbox-quote">“{msg.content}”</p>
                      <div className="de-inbox-deliverable">
                        <Icon name="chart" size={15} />
                        <span>{msg.deliverableTitle}</span>
                        <Button
                          variant="link"
                          onClick={(e) => {
                            e.stopPropagation();
                            setHiklinkDrawerId(msg.id);
                          }}
                        >
                          {sent ? '查看记录' : restricted ? '查看拦截详情' : '核对并回复'}
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {(inboxFilter === 'all' || inboxFilter === 'collab') && (
            <section className="de-section">
              <div className="de-section-head">
                <h2>审单补料协同</h2>
                <small>{store.collaborations.length} 项</small>
              </div>
              <div className="de-inbox-list">
                {store.collaborations.map((collab) => (
                  <article
                    key={collab.id}
                    className="de-inbox-card"
                    onClick={() => setCollabDrawerId(collab.id)}
                  >
                    <div className="de-inbox-head">
                      <div className="de-inbox-sender">
                        <span className="de-mini-avatar is-collab">
                          <Icon name="tasks" size={16} />
                        </span>
                        <div>
                          <strong>
                            {collab.workDocumentId} · {collab.documentTitle}
                          </strong>
                          <small>
                            申请人：{collab.applicantName}（
                            {collab.applicantDepartment}） · {collab.amountLabel}
                          </small>
                        </div>
                      </div>
                      <Badge
                        tone={
                          collab.status === 'returned_rereviewed' ||
                          collab.status === 'completed'
                            ? 'green'
                            : collab.status === 'sent_waiting'
                              ? 'blue'
                              : 'amber'
                        }
                      >
                        {collab.status === 'draft_pending'
                          ? '待确认发起'
                          : collab.status === 'sent_waiting'
                            ? '等待对方分身回传'
                            : collab.status === 'returned_rereviewed'
                              ? '重审完成 · 待审批'
                              : '已完成'}
                      </Badge>
                    </div>
                    <p className="de-inbox-quote">
                      缺失项：{collab.missingItems.join('；')}
                    </p>
                    <div className="de-inbox-deliverable">
                      <Icon name="shield" size={15} />
                      <span>
                        {collab.afterReview
                          ? `已回传 ${collab.returnedAttachments.length} 份材料，重审评分 ${collab.beforeReview.score} → ${collab.afterReview.score} 分`
                          : `初审评分 ${collab.beforeReview.score} 分 · ${collab.beforeReview.statusLabel}`}
                      </span>
                      <div
                        className="de-proposal-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          variant="ghost"
                          onClick={() =>
                            openWorkAuditDrawer(collab.workDocumentId)
                          }
                        >
                          审单抽屉
                        </Button>
                        <Button
                          variant="link"
                          onClick={() => setCollabDrawerId(collab.id)}
                        >
                          查看协同
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {tab === 'memory' && (
        <div className="de-memory-view">
          {store.pendingMemories.length > 0 && (
            <section className="de-pending-memory-box">
              <div className="de-section-head">
                <h2>对话提炼的待确认记忆</h2>
                <small>{store.pendingMemories.length} 条</small>
              </div>
              {store.pendingMemories.map((pending) => (
                <div key={pending.id} className="de-pending-memory-row">
                  <div>
                    <div className="de-memory-head">
                      <Badge tone="blue">
                        {memoryCategoryLabel(pending.category)}
                      </Badge>
                      <strong>{pending.title}</strong>
                    </div>
                    <p>{pending.content}</p>
                    <small>{pending.sourceLabel}</small>
                  </div>
                  <div className="de-proposal-actions">
                    <Button
                      variant="ghost"
                      onClick={() => {
                        digitalEmployeeActions.decidePendingMemory(
                          pending.id,
                          false,
                        );
                        w.notify('已忽略该条待确认记忆');
                      }}
                    >
                      忽略
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => {
                        digitalEmployeeActions.decidePendingMemory(
                          pending.id,
                          true,
                        );
                        w.notify('已确认入库并生效');
                      }}
                    >
                      确认入库
                    </Button>
                  </div>
                </div>
              ))}
            </section>
          )}

          <div className="schedule-toolbar">
            <div className="schedule-scopes" role="group" aria-label="记忆分类">
              <button
                type="button"
                aria-pressed={memoryCat === 'all'}
                onClick={() => setMemoryCat('all')}
              >
                全部
              </button>
              {MEMORY_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={memoryCat === cat.id}
                  onClick={() => setMemoryCat(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <div className="schedule-toolbar-actions">
              <label className="schedule-search">
                <Icon name="search" size={15} />
                <input
                  value={memoryQuery}
                  placeholder="搜索记忆标题或内容"
                  onChange={(e) => setMemoryQuery(e.target.value)}
                />
              </label>
              <Button
                variant="primary"
                icon="plus"
                onClick={() => setEditingMemory({ item: null })}
              >
                新增记忆
              </Button>
            </div>
          </div>

          {filteredMemories.length > 0 ? (
            <div className="de-memory-list">
              {filteredMemories.map((mem) => (
                <article
                  key={mem.id}
                  className={`de-memory-card${mem.enabled ? '' : ' is-disabled'}`}
                >
                  <div className="de-memory-main">
                    <div className="de-memory-head">
                      <Badge tone="neutral">
                        {memoryCategoryLabel(mem.category)}
                      </Badge>
                      <h3>{mem.title}</h3>
                    </div>
                    <p>{mem.content}</p>
                    <div className="de-memory-meta">
                      <span>
                        {mem.source === 'chat_confirmed'
                          ? '对话确认沉淀'
                          : '本人维护'}
                      </span>
                      <span>·</span>
                      <span>已参考 {mem.hitCount} 次</span>
                      <span>·</span>
                      <span>更新于 {formatConversationTime(mem.updatedAt)}</span>
                    </div>
                  </div>
                  <div className="de-memory-controls">
                    <button
                      type="button"
                      className="switch"
                      role="switch"
                      aria-label={`启停记忆 ${mem.title}`}
                      aria-checked={mem.enabled}
                      onClick={() => digitalEmployeeActions.toggleMemory(mem.id)}
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`编辑 ${mem.title}`}
                      onClick={() => setEditingMemory({ item: mem })}
                    >
                      <Icon name="edit" size={16} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`删除 ${mem.title}`}
                      onClick={() => {
                        if (window.confirm(`确定删除记忆「${mem.title}」？`)) {
                          digitalEmployeeActions.deleteMemory(mem.id);
                          w.notify('已删除记忆');
                        }
                      }}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="de-card-box">
              <Empty title="暂无匹配的个人记忆" />
            </div>
          )}
        </div>
      )}

      {tab === 'grants' && (
        <div className="de-grants-view">
          <section className="de-brake-card">
            <div>
              <h2>全局主动执行</h2>
              <p>
                关闭后立即暂停所有持续职责的事件监听与自动准备，待确认草稿与历史记录保持不变。
              </p>
            </div>
            <div className="de-brake-control">
              <Badge tone={store.profile.paused ? 'amber' : 'green'}>
                {store.profile.paused ? '已暂停' : '运行中'}
              </Badge>
              <button
                type="button"
                className="switch"
                role="switch"
                aria-label="全局主动执行开关"
                aria-checked={!store.profile.paused}
                onClick={() => {
                  digitalEmployeeActions.togglePaused();
                  w.notify(
                    store.profile.paused
                      ? '已恢复数字员工运行'
                      : '已暂停数字员工主动执行',
                  );
                }}
              />
            </div>
          </section>

          <section className="de-section">
            <div className="de-section-head">
              <h2>已授予操作权限台账</h2>
              <label className="schedule-search">
                <Icon name="search" size={15} />
                <input
                  value={grantQuery}
                  placeholder="按职责或操作名称筛选"
                  onChange={(e) => setGrantQuery(e.target.value)}
                />
              </label>
            </div>
            {grantRows.length > 0 ? (
              <div className="schedule-table-wrap">
                <table className="schedule-table de-grant-table">
                  <thead>
                    <tr>
                      <th>所属职责</th>
                      <th>已授操作</th>
                      <th>触发条件</th>
                      <th>职责状态</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grantRows.map((row) => (
                      <tr key={row.key}>
                        <td>
                          <strong>{row.dutyName}</strong>
                        </td>
                        <td>{row.actionName}</td>
                        <td className="schedule-muted">{row.triggerLabel}</td>
                        <td>
                          <Badge tone={row.dutyEnabled ? 'green' : 'neutral'}>
                            {row.dutyEnabled ? '生效中' : '已暂停'}
                          </Badge>
                        </td>
                        <td>
                          <Button
                            variant="link"
                            onClick={() => {
                              digitalEmployeeActions.revokeGrant(
                                row.dutyId,
                                row.actionId,
                              );
                              w.notify(
                                `已回收「${row.dutyName}」的「${row.actionName}」授权`,
                              );
                            }}
                          >
                            回收授权
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="de-card-box">
                <Empty title="当前暂无已授予的自动操作" />
              </div>
            )}
          </section>

          <section className="de-section">
            <div className="de-section-head">
              <h2>服务端固定需本人确认</h2>
              <small>不可通过前端配置关闭</small>
            </div>
            <div className="de-locked-grid">
              {SERVER_LOCKED_ACTIONS.map((item) => (
                <article key={item.id} className="de-locked-card">
                  <div className="de-locked-card-head">
                    <Icon name="lock" size={16} />
                    <strong>{item.label}</strong>
                  </div>
                  <small>{item.scope}</small>
                  <p>{item.reason}</p>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}

      {editingDuty && (
        <DutyEditorDialog
          item={editingDuty.item}
          onClose={() => setEditingDuty(null)}
          onSaved={(msg) => {
            setEditingDuty(null);
            w.notify(msg);
          }}
        />
      )}

      {editingMemory && (
        <MemoryEditorDialog
          item={editingMemory.item}
          onClose={() => setEditingMemory(null)}
          onSaved={(msg) => {
            setEditingMemory(null);
            w.notify(msg);
          }}
          onGoRules={() => w.navigate('rules')}
        />
      )}

      {activeDutyDetail && dutyDrawer && (
        <DutyDetailDrawer
          duty={activeDutyDetail}
          initialTab={dutyDrawer.tab}
          onClose={() => setDutyDrawer(null)}
          onEdit={() => setEditingDuty({ item: activeDutyDetail })}
          onNotify={w.notify}
        />
      )}

      {activeHiklink && (
        <HiklinkReviewDrawer
          item={activeHiklink}
          onClose={() => setHiklinkDrawerId(null)}
          onContinueInChat={onContinueInChat}
          onOpenBoard={() => w.navigate('analysis')}
          onNotify={w.notify}
        />
      )}

      {activeCollab && (
        <CollabReviewDrawer
          item={activeCollab}
          onClose={() => setCollabDrawerId(null)}
          onOpenWorkAudit={openWorkAuditDrawer}
          onNotify={w.notify}
        />
      )}
    </div>
  );
}
