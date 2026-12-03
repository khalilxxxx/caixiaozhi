import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ContextHelp } from './ContextHelp';
import { formatConversationTime } from './conversation-model';
import {
  ConfirmDialog,
  DutyEditorDialog,
  MemoryEditorDialog,
} from './DigitalEmployeeDialogs';
import {
  CollabReviewDrawer,
  DutyDetailDrawer,
  HiklinkReviewDrawer,
} from './DigitalEmployeeDrawers';
import {
  MEMORY_CATEGORIES,
  SERVER_LOCKED_ACTIONS,
  actionDescription,
  actionLabel,
  buildDelegateExpenseDraft,
  digitalEmployeeActions,
  memoryCategoryLabel,
  readDigitalEmployeeDutyScope,
  readDigitalEmployeeTab,
  useDigitalEmployeeStore,
  type DigitalEmployeeTab,
  type DutyItem,
  type MemoryCategory,
  type PersonalMemoryItem,
  type ProposalItem,
} from './digital-employee-model';
import { api } from './runtime-client';
import {
  ScheduleDetailDrawer,
  type ScheduleDetailTab,
} from './ScheduleDetailDrawer';
import { ScheduleEditor } from './ScheduledTasks';
import {
  errorText,
  planLabel,
  RunBadge,
  timestamp,
  type Execution,
  type ScheduledTask,
} from './schedule-model';
import { readSubmissionState, SUBMISSIONS_KEY } from './SubmissionWorkspace';
import { Badge, Button, Empty, Icon } from './ui';
import { useWorkspace } from './workspace';
import './digital-employee.css';
import './schedules.css';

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

function dutyIconName(duty: DutyItem): string {
  if (duty.icon) return duty.icon;
  if (duty.category === 'hiklink') return 'chat';
  if (duty.category === 'approval_collab') return 'shield';
  if (duty.category === 'scheduled') return 'clock';
  return 'plane';
}

type UnifiedDutyRow =
  | { kind: 'duty'; id: string; enabled: boolean; duty: DutyItem }
  | { kind: 'schedule'; id: string; enabled: boolean; schedule: ScheduledTask };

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

  // Unified Duties & Scheduled Tasks state
  const [dutyScope, setDutyScope] = useState<
    'all' | 'continuous' | 'scheduled' | 'paused'
  >(() => readDigitalEmployeeDutyScope(window.location.hash));
  const [dutyQuery, setDutyQuery] = useState('');
  const [editingDuty, setEditingDuty] = useState<{
    item: DutyItem | null;
    defaultMode?: 'duty' | 'schedule';
  } | null>(null);
  const [dutyDrawer, setDutyDrawer] = useState<{
    id: string;
    tab: 'details' | 'history';
  } | null>(null);

  // Real backend scheduled tasks (/api/local/schedules)
  const [schedules, setSchedules] = useState<ScheduledTask[]>([]);
  const [schedulesLoading, setSchedulesLoading] = useState(true);
  const [schedulesError, setSchedulesError] = useState('');
  const [schedulePendingId, setSchedulePendingId] = useState<string | null>(
    null,
  );
  const [scheduleActionError, setScheduleActionError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [scheduleDetail, setScheduleDetail] = useState<{
    id: string;
    tab: ScheduleDetailTab;
  } | null>(null);
  const [editingSchedule, setEditingSchedule] = useState<ScheduledTask | null>(
    null,
  );
  const [deletingSchedule, setDeletingSchedule] =
    useState<ScheduledTask | null>(null);
  const scheduleGen = useRef(0);

  // Inbox filters & drawers
  const [inboxFilter, setInboxFilter] = useState<'all' | 'hiklink' | 'collab'>(
    'all',
  );
  const [hiklinkDrawerId, setHiklinkDrawerId] = useState<string | null>(null);
  const [collabDrawerId, setCollabDrawerId] = useState<string | null>(null);

  // Memory filters & dialogs
  const [memoryCat, setMemoryCat] = useState<'all' | MemoryCategory>('all');
  const [memoryQuery, setMemoryQuery] = useState('');
  const [editingMemory, setEditingMemory] = useState<{
    item: PersonalMemoryItem | null;
  } | null>(null);
  const [deletingMemory, setDeletingMemory] =
    useState<PersonalMemoryItem | null>(null);

  // Grants filter & revoke confirmation
  const [grantQuery, setGrantQuery] = useState('');
  const [revokingDuty, setRevokingDuty] = useState<DutyItem | null>(null);

  const loadSchedules = useCallback(async () => {
    const request = ++scheduleGen.current;
    try {
      const result = await api<{ items: ScheduledTask[] }>('/schedules');
      if (scheduleGen.current === request) {
        setSchedules(result.items ?? []);
        setSchedulesError('');
      }
    } catch (cause) {
      if (scheduleGen.current === request) {
        setSchedulesError(errorText(cause));
      }
    } finally {
      if (scheduleGen.current === request) {
        setSchedulesLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSchedules();
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadSchedules();
    }, 5000);
    return () => {
      window.clearInterval(timer);
      scheduleGen.current++;
    };
  }, [loadSchedules]);

  useEffect(() => {
    const sync = () => {
      setTab(readDigitalEmployeeTab(window.location.hash));
      if (
        window.location.hash.replace(/^#/, '').split('?')[0] === 'schedules'
      ) {
        setDutyScope('scheduled');
      }
    };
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
      next === 'overview'
        ? '#digital-employee'
        : `#digital-employee?tab=${next}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  };

  const runScheduleAction = async (
    item: ScheduledTask,
    kind: 'toggle' | 'run' | 'delete',
  ) => {
    if (schedulePendingId) return;
    if (kind === 'delete') {
      setDeletingSchedule(item);
      return;
    }
    setSchedulePendingId(item.id);
    setScheduleActionError(null);
    if (kind === 'run') {
      setScheduleDetail({ id: item.id, tab: 'history' });
    }
    const path = `/schedules/${encodeURIComponent(item.id)}`;
    try {
      if (kind === 'toggle') {
        const result = await api<{ item: ScheduledTask }>(
          path,
          { version: item.version, enabled: !item.enabled },
          'PATCH',
        );
        setSchedules((prev) =>
          prev.map((t) => (t.id === item.id ? { ...t, ...result.item } : t)),
        );
      } else {
        const { run } = await api<{ run: Execution }>(`${path}/run`, {});
        setSchedules((prev) =>
          prev.map((t) =>
            t.id === item.id
              ? { ...t, lastRun: run, running: run.status === 'running' }
              : t,
          ),
        );
      }
      await loadSchedules();
      w.notify(
        kind === 'run'
          ? `已开始执行「${item.name}」`
          : item.enabled
            ? `已暂停「${item.name}」`
            : `已启用「${item.name}」`,
      );
    } catch (cause) {
      setScheduleActionError({ id: item.id, message: errorText(cause) });
      void loadSchedules();
    } finally {
      setSchedulePendingId(null);
    }
  };

  const confirmDeleteSchedule = async () => {
    const item = deletingSchedule;
    if (!item || schedulePendingId) return;
    setDeletingSchedule(null);
    setSchedulePendingId(item.id);
    setScheduleActionError(null);
    try {
      await api(
        `/schedules/${encodeURIComponent(item.id)}?version=${item.version}`,
        undefined,
        'DELETE',
      );
      setSchedules((prev) => prev.filter((t) => t.id !== item.id));
      if (scheduleDetail?.id === item.id) setScheduleDetail(null);
      w.notify(`已删除定时计划「${item.name}」`);
    } catch (cause) {
      setScheduleActionError({ id: item.id, message: errorText(cause) });
      void loadSchedules();
    } finally {
      setSchedulePendingId(null);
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
    () =>
      store.duties.filter((d) => d.enabled).length +
      schedules.filter((s) => s.enabled).length,
    [store.duties, schedules],
  );
  const totalDutiesCount = store.duties.length + schedules.length;
  const activeMemoriesCount = useMemo(
    () => store.memories.filter((m) => m.enabled).length,
    [store.memories],
  );
  const totalInboxCount =
    store.hiklinkMessages.length + store.collaborations.length;
  const waitingCollabCount = useMemo(
    () =>
      store.collaborations.filter((c) => c.status === 'sent_waiting').length,
    [store.collaborations],
  );

  const openProposalTarget = (proposal: ProposalItem) => {
    if (proposal.targetKind === 'submission') {
      const built = buildDelegateExpenseDraft(proposal.targetId);
      if (built) {
        w.updateData(SUBMISSIONS_KEY, (prev: unknown) => {
          const current = readSubmissionState({ [SUBMISSIONS_KEY]: prev });
          if (current.drafts[built.draft.id]) return current;
          return {
            ...current,
            drafts: { ...current.drafts, [built.draft.id]: built.draft },
          };
        });
        w.openPanel({
          kind: 'submission',
          id: built.draft.id,
          title: built.draft.title,
          data: { view: 'edit', delegateNotice: built.notice },
        });
        return;
      }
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
      void loadSchedules();
      setScanning(false);
      w.notify('已完成业务巡检');
    }, 320);
  };

  const unifiedRows = useMemo<UnifiedDutyRow[]>(() => {
    const q = dutyQuery.trim().toLowerCase();
    const dutyRows: UnifiedDutyRow[] = store.duties
      .filter((d) => {
        if (dutyScope === 'scheduled') return false;
        if (dutyScope === 'paused' && d.enabled) return false;
        if (!q) return true;
        return `${d.name} ${d.goalSummary} ${d.triggerLabel} ${d.triggerPrimary ?? ''}`
          .toLowerCase()
          .includes(q);
      })
      .map((duty) => ({
        kind: 'duty',
        id: duty.id,
        enabled: duty.enabled,
        duty,
      }));

    const schedRows: UnifiedDutyRow[] = schedules
      .filter((s) => {
        if (dutyScope === 'continuous') return false;
        if (dutyScope === 'paused' && s.enabled) return false;
        if (!q) return true;
        return `${s.name} ${s.prompt} ${planLabel(s)}`
          .toLowerCase()
          .includes(q);
      })
      .map((schedule) => ({
        kind: 'schedule',
        id: schedule.id,
        enabled: schedule.enabled,
        schedule,
      }));

    return [...dutyRows, ...schedRows];
  }, [store.duties, schedules, dutyScope, dutyQuery]);

  const filteredMemories = useMemo(() => {
    const q = memoryQuery.trim().toLowerCase();
    return store.memories.filter((m) => {
      if (memoryCat !== 'all' && m.category !== memoryCat) return false;
      if (!q) return true;
      return `${m.title} ${m.content}`.toLowerCase().includes(q);
    });
  }, [store.memories, memoryCat, memoryQuery]);

  const grantGroups = useMemo(() => {
    const q = grantQuery.trim().toLowerCase();
    return store.duties
      .map((duty) => {
        const matchedActions = duty.grantedActions.filter((act) => {
          if (!q) return true;
          return `${duty.name} ${actionLabel(act)} ${actionDescription(act)} ${duty.triggerPrimary ?? duty.triggerLabel}`
            .toLowerCase()
            .includes(q);
        });
        return { duty, matchedActions };
      })
      .filter(({ matchedActions }) => matchedActions.length > 0);
  }, [store.duties, grantQuery]);

  const activeDutyDetail = dutyDrawer
    ? (store.duties.find((d) => d.id === dutyDrawer.id) ?? null)
    : null;
  const activeScheduleDetail = scheduleDetail
    ? (schedules.find((s) => s.id === scheduleDetail.id) ?? null)
    : null;
  const activeHiklink = hiklinkDrawerId
    ? (store.hiklinkMessages.find((m) => m.id === hiklinkDrawerId) ?? null)
    : null;
  const activeCollab = collabDrawerId
    ? (store.collaborations.find((c) => c.id === collabDrawerId) ?? null)
    : null;

  return (
    <div className="de-page">
      <header className="de-header">
        <div className="de-header-identity">
          <div className="de-delegate-avatar" aria-hidden="true">
            <span>{store.profile.name.slice(0, 1)}</span>
            <i className="de-delegate-mark">
              <Icon name="spark" size={10} />
            </i>
          </div>
          <div className="de-header-copy">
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
              <span>
                最近巡检 {formatConversationTime(store.profile.lastScanAt)}
              </span>
            </div>
          </div>
        </div>
        <div className="de-header-actions">
          <ContextHelp />
          <Button icon="refresh" disabled={scanning} onClick={handleScan}>
            {scanning ? '巡检中…' : '立即巡检'}
          </Button>
          {tab === 'duties' && (
            <Button
              variant="primary"
              icon="plus"
              onClick={() =>
                setEditingDuty({
                  item: null,
                  defaultMode: dutyScope === 'scheduled' ? 'schedule' : 'duty',
                })
              }
            >
              新建职责
            </Button>
          )}
          {tab === 'memory' && (
            <Button
              variant="primary"
              icon="plus"
              onClick={() => setEditingMemory({ item: null })}
            >
              新增记忆
            </Button>
          )}
        </div>
      </header>

      {store.profile.paused && (
        <div className="de-pause-banner" role="status">
          <Icon name="pause" size={16} />
          <span>
            全局主动执行已暂停，所有持续监听与自动准备均已停止；已有草稿与记录保持不变。
          </span>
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

      <div className="de-tabs-wrap">
        <nav className="cap-center-tabs de-tabs" aria-label="我的数字员工视图">
          {tabs.map((item) => {
            const isOverview = item.id === 'overview';
            const badgeCount = isOverview
              ? pendingProposals.length
              : item.id === 'duties'
                ? totalDutiesCount
                : item.id === 'inbox'
                  ? totalInboxCount
                  : item.id === 'memory'
                    ? store.memories.length
                    : 0;
            const hasPendingMemory =
              item.id === 'memory' && store.pendingMemories.length > 0;
            return (
              <button
                key={item.id}
                type="button"
                className="de-tab-btn"
                aria-current={tab === item.id ? 'page' : undefined}
                onClick={() => switchTab(item.id)}
              >
                <span>{item.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`de-tab-count${isOverview ? '' : ' is-neutral'}`}
                  >
                    {badgeCount}
                  </span>
                )}
                {hasPendingMemory && (
                  <span
                    className="de-tab-dot"
                    title={`${store.pendingMemories.length} 条待确认记忆`}
                    aria-label={`${store.pendingMemories.length} 条待确认记忆`}
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {tab === 'overview' && (
        <div className="de-overview-shell">
          <div className="de-summary-strip" aria-label="运行指标">
            <button
              type="button"
              className="de-summary-item"
              onClick={() => switchTab('overview')}
            >
              <span>待我确认</span>
              <strong
                className={pendingProposals.length > 0 ? 'is-accent' : ''}
              >
                {pendingProposals.length}
              </strong>
            </button>
            <button
              type="button"
              className="de-summary-item"
              onClick={() => switchTab('inbox')}
            >
              <span>正在跟踪</span>
              <strong>
                {trackingProposals.length + waitingCollabCount + 1}
              </strong>
            </button>
            <button
              type="button"
              className="de-summary-item"
              onClick={() => switchTab('duties')}
            >
              <span>运行中职责</span>
              <strong>{activeDutiesCount}</strong>
            </button>
            <button
              type="button"
              className="de-summary-item"
              onClick={() => switchTab('memory')}
            >
              <span>生效记忆</span>
              <strong>{activeMemoriesCount}</strong>
              {store.pendingMemories.length > 0 && (
                <em className="de-summary-sub">
                  {store.pendingMemories.length} 待入库
                </em>
              )}
            </button>
            <button
              type="button"
              className="de-summary-item"
              onClick={() => switchTab('grants')}
            >
              <span>近 7 日已完成</span>
              <strong>{store.completedWeekCount}</strong>
            </button>
          </div>

          <div className="de-overview-grid">
            <div className="de-overview-main">
              <section className="de-section">
                <div className="de-section-head">
                  <h2>待我确认</h2>
                  <small>{pendingProposals.length} 项</small>
                </div>
                {pendingProposals.length > 0 ? (
                  <div className="de-proposal-list">
                    {pendingProposals.map((proposal, index) => (
                      <article key={proposal.id} className="de-proposal-card">
                        <div className="de-proposal-top">
                          <div className="de-proposal-title-group">
                            <span
                              className="de-proposal-icon"
                              data-kind={proposal.storyKind}
                            >
                              <Icon
                                name={
                                  proposal.storyKind === 'travel_reimbursement'
                                    ? 'plane'
                                    : proposal.storyKind === 'hiklink_task'
                                      ? 'chat'
                                      : proposal.storyKind ===
                                          'collab_supplement'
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

                        <p className="de-proposal-summary">
                          {proposal.summary}
                        </p>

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
                              variant={index === 0 ? 'primary' : 'secondary'}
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
                  <small>{trackingProposals.length + 1} 项</small>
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
                      <strong>
                        EX-20261116-018 · 北京客户拜访报销补票跟进
                      </strong>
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
                  <h2>最近自动动态</h2>
                  <Button variant="link" onClick={() => switchTab('grants')}>
                    授权边界
                  </Button>
                </div>
                <ul className="de-activity-list">
                  {store.activities.slice(0, 6).map((activity) => (
                    <li key={activity.id} className="de-activity-row">
                      <span
                        className={`de-activity-dot tone-${activity.tone}`}
                      />
                      <div className="de-activity-copy">
                        <p>{activity.text}</p>
                        <small>
                          {activity.dutyName} ·{' '}
                          {formatConversationTime(activity.time)}
                        </small>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </aside>
          </div>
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
                  placeholder="搜索职责、计划或触发条件"
                  onChange={(e) => setDutyQuery(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="icon-btn schedule-refresh"
                aria-label="刷新职责与计划"
                title="刷新职责与计划"
                disabled={schedulesLoading}
                onClick={() => void loadSchedules()}
              >
                <Icon name="refresh" size={16} />
              </button>
            </div>
          </div>

          {schedulesError && (
            <div className="schedule-error" role="alert">
              <span>定时计划加载失败：{schedulesError}</span>
              <Button variant="ghost" onClick={() => void loadSchedules()}>
                重试
              </Button>
            </div>
          )}

          {scheduleActionError &&
            scheduleActionError.id !== activeScheduleDetail?.id && (
              <p className="schedule-error" role="alert">
                {scheduleActionError.message}
              </p>
            )}

          {unifiedRows.length > 0 ? (
            <div className="schedule-table-wrap">
              <table className="schedule-table de-duty-table">
                <thead>
                  <tr>
                    <th>职责 / 计划</th>
                    <th>触发条件</th>
                    <th>授权与范围</th>
                    <th>最近运行</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {unifiedRows.map((row) => {
                    if (row.kind === 'duty') {
                      const { duty } = row;
                      const status = dutyStatusMeta[duty.lastStatus];
                      return (
                        <tr
                          key={`duty-${duty.id}`}
                          className="schedule-item"
                          onClick={() =>
                            setDutyDrawer({ id: duty.id, tab: 'details' })
                          }
                        >
                          <td>
                            <div className="schedule-identity">
                              <span
                                className={`schedule-symbol de-duty-symbol is-${duty.category}`}
                              >
                                <Icon name={dutyIconName(duty)} size={18} />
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
                                  <span aria-hidden="true">·</span>
                                  <span>持续职责</span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="schedule-mobile-label">
                              触发条件
                            </span>
                            <div className="de-trigger-cell">
                              <strong>
                                {duty.triggerPrimary || duty.triggerLabel}
                              </strong>
                              {duty.triggerSecondary && (
                                <small>{duty.triggerSecondary}</small>
                              )}
                            </div>
                          </td>
                          <td>
                            <span className="schedule-mobile-label">
                              授权与范围
                            </span>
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
                            <span className="schedule-mobile-label">
                              最近运行
                            </span>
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
                                variant="secondary"
                                icon="refresh"
                                onClick={() => {
                                  digitalEmployeeActions.runDutyNow(duty.id);
                                  w.notify(`已执行「${duty.name}」`);
                                }}
                              >
                                立即执行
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
                    }

                    const { schedule } = row;
                    return (
                      <tr
                        key={`schedule-${schedule.id}`}
                        className="schedule-item"
                        onClick={() =>
                          setScheduleDetail({
                            id: schedule.id,
                            tab: 'details',
                          })
                        }
                      >
                        <td>
                          <div className="schedule-identity">
                            <span className="schedule-symbol de-duty-symbol is-scheduled">
                              <Icon
                                name={
                                  schedule.kind === 'audit' ? 'tasks' : 'clock'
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
                                  setScheduleDetail({
                                    id: schedule.id,
                                    tab: 'details',
                                  });
                                }}
                              >
                                {schedule.name}
                              </button>
                              <div className="schedule-kind">
                                <span>
                                  {schedule.kind === 'audit'
                                    ? '整理我的工作'
                                    : '自定义 Agent'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>定时计划</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="schedule-mobile-label">
                            触发条件
                          </span>
                          <div className="de-trigger-cell">
                            <strong>{planLabel(schedule)}</strong>
                            <small>
                              {schedule.nextRunAt
                                ? `下次 ${timestamp(schedule.nextRunAt)}`
                                : '已暂停调度'}
                            </small>
                          </div>
                        </td>
                        <td>
                          <span className="schedule-mobile-label">
                            授权与范围
                          </span>
                          <div className="de-inline-tags">
                            <span className="de-mini-tag">
                              {schedule.kind === 'audit'
                                ? '预审待办单据'
                                : '定时会话执行'}
                            </span>
                            <span className="de-mini-tag">服务端调度</span>
                          </div>
                        </td>
                        <td>
                          <span className="schedule-mobile-label">
                            最近运行
                          </span>
                          <button
                            type="button"
                            className="schedule-recent"
                            onClick={(e) => {
                              e.stopPropagation();
                              setScheduleDetail({
                                id: schedule.id,
                                tab: 'history',
                              });
                            }}
                          >
                            {schedule.lastRun ? (
                              <>
                                <RunBadge status={schedule.lastRun.status} />
                                <time dateTime={schedule.lastRun.startedAt}>
                                  {timestamp(schedule.lastRun.startedAt)}
                                </time>
                              </>
                            ) : (
                              <span>暂无记录</span>
                            )}
                          </button>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="schedule-row-actions">
                            <Button
                              variant="secondary"
                              icon="refresh"
                              disabled={
                                schedulePendingId !== null || schedule.running
                              }
                              onClick={() =>
                                void runScheduleAction(schedule, 'run')
                              }
                            >
                              {schedule.running ? '执行中' : '立即执行'}
                            </Button>
                            <button
                              type="button"
                              className="switch"
                              role="switch"
                              disabled={schedulePendingId !== null}
                              aria-label={`启停 ${schedule.name}`}
                              aria-checked={schedule.enabled}
                              onClick={() =>
                                void runScheduleAction(schedule, 'toggle')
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
              <Empty title="未找到匹配的职责或定时计划">
                {(dutyQuery || dutyScope !== 'all') && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setDutyQuery('');
                      setDutyScope('all');
                    }}
                  >
                    清除筛选
                  </Button>
                )}
              </Empty>
            </div>
          )}

          <div className="schedule-footer">
            <span>
              共 {totalDutiesCount} 项职责与计划 · {activeDutiesCount} 项运行中
            </span>
            <span>北京时间 UTC+8</span>
          </div>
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
                              ? '已回复'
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
                          {sent
                            ? '查看记录'
                            : restricted
                              ? '查看拦截详情'
                              : '核对并回复'}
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
                            {collab.applicantDepartment}） ·{' '}
                            {collab.amountLabel}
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
                            ? '等待对方回传'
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
                          查看单据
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
                      variant="secondary"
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
                      <span>
                        更新于 {formatConversationTime(mem.updatedAt)}
                      </span>
                    </div>
                  </div>
                  <div className="de-memory-controls">
                    <button
                      type="button"
                      className="switch"
                      role="switch"
                      aria-label={`启停记忆 ${mem.title}`}
                      aria-checked={mem.enabled}
                      onClick={() =>
                        digitalEmployeeActions.toggleMemory(mem.id)
                      }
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
                      onClick={() => setDeletingMemory(mem)}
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
              <h2>服务端固定需本人确认</h2>
              <small>硬性确认边界 · 不可配置关闭</small>
            </div>
            <div className="de-locked-grid">
              {SERVER_LOCKED_ACTIONS.map((item) => (
                <article key={item.id} className="de-locked-card">
                  <div className="de-locked-card-head">
                    <Icon name="lock" size={15} />
                    <strong>{item.label}</strong>
                  </div>
                  <small>{item.scope}</small>
                  <p>{item.reason}</p>
                </article>
              ))}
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
            {grantGroups.length > 0 ? (
              <div className="de-grant-groups">
                {grantGroups.map(({ duty, matchedActions }) => (
                  <article key={duty.id} className="de-grant-group-card">
                    <header className="de-grant-group-head">
                      <div className="de-grant-group-title">
                        <span
                          className={`schedule-symbol de-duty-symbol is-${duty.category}`}
                        >
                          <Icon name={dutyIconName(duty)} size={17} />
                        </span>
                        <div>
                          <strong>{duty.name}</strong>
                          <small>
                            {duty.triggerPrimary || duty.triggerLabel}
                            {duty.triggerSecondary
                              ? ` · ${duty.triggerSecondary}`
                              : ''}
                          </small>
                        </div>
                      </div>
                      <div className="de-grant-group-actions">
                        <Badge tone={duty.enabled ? 'green' : 'neutral'}>
                          {duty.enabled ? '生效中' : '已暂停'}
                        </Badge>
                        {duty.grantedActions.length > 1 && (
                          <Button
                            variant="ghost"
                            onClick={() => setRevokingDuty(duty)}
                          >
                            全部回收
                          </Button>
                        )}
                      </div>
                    </header>
                    <ul className="de-grant-action-list">
                      {matchedActions.map((actionId) => (
                        <li key={actionId} className="de-grant-action-row">
                          <div>
                            <strong>{actionLabel(actionId)}</strong>
                            <small>{actionDescription(actionId)}</small>
                          </div>
                          <Button
                            variant="link"
                            onClick={() => {
                              digitalEmployeeActions.revokeGrant(
                                duty.id,
                                actionId,
                              );
                              w.notify(
                                `已回收「${duty.name}」的「${actionLabel(actionId)}」授权`,
                              );
                            }}
                          >
                            回收授权
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            ) : (
              <div className="de-card-box">
                <Empty title="当前暂无已授予的自动操作" />
              </div>
            )}
          </section>
        </div>
      )}

      {editingDuty && (
        <DutyEditorDialog
          item={editingDuty.item}
          defaultMode={editingDuty.defaultMode}
          onClose={() => setEditingDuty(null)}
          onSaved={(msg) => {
            setEditingDuty(null);
            w.notify(msg);
          }}
          onScheduleSaved={(msg) => {
            setEditingDuty(null);
            void loadSchedules();
            w.notify(msg);
          }}
        />
      )}

      {editingSchedule && (
        <ScheduleEditor
          item={editingSchedule}
          onClose={() => setEditingSchedule(null)}
          onSaved={() => {
            setEditingSchedule(null);
            void loadSchedules();
            w.notify('定时计划已保存');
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

      {activeScheduleDetail && scheduleDetail && (
        <ScheduleDetailDrawer
          key={activeScheduleDetail.id}
          task={activeScheduleDetail}
          tab={scheduleDetail.tab}
          onTabChange={(nextTab) =>
            setScheduleDetail({ id: activeScheduleDetail.id, tab: nextTab })
          }
          onClose={() => setScheduleDetail(null)}
          onEdit={() => {
            setScheduleDetail(null);
            setEditingSchedule(activeScheduleDetail);
          }}
          onAction={(kind) =>
            void runScheduleAction(activeScheduleDetail, kind)
          }
          pending={schedulePendingId !== null}
          error={
            scheduleActionError?.id === activeScheduleDetail.id
              ? scheduleActionError.message
              : undefined
          }
          onOpenConversation={onOpenConversation}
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

      {deletingMemory && (
        <ConfirmDialog
          title={`删除个人记忆「${deletingMemory.title}」？`}
          description="删除后数字员工在对话和起草回复时将不再参考这条偏好，无法恢复。"
          confirmLabel="确认删除"
          danger
          onCancel={() => setDeletingMemory(null)}
          onConfirm={() => {
            const target = deletingMemory;
            setDeletingMemory(null);
            digitalEmployeeActions.deleteMemory(target.id);
            w.notify(`已删除记忆「${target.title}」`);
          }}
        />
      )}

      {deletingSchedule && (
        <ConfirmDialog
          title={`删除定时计划「${deletingSchedule.name}」？`}
          description="后续计划将停止执行，已生成的历史会话仍会保留。"
          confirmLabel="确认删除"
          danger
          onCancel={() => setDeletingSchedule(null)}
          onConfirm={() => void confirmDeleteSchedule()}
        />
      )}

      {revokingDuty && (
        <ConfirmDialog
          title={`回收「${revokingDuty.name}」全部授权？`}
          description={`将撤销该职责下的全部 ${revokingDuty.grantedActions.length} 项自动执行权限，仅保留发现异常时提醒。`}
          confirmLabel="确认回收"
          danger
          onCancel={() => setRevokingDuty(null)}
          onConfirm={() => {
            const target = revokingDuty;
            setRevokingDuty(null);
            digitalEmployeeActions.revokeAllDutyGrants(target.id);
            w.notify(`已回收「${target.name}」的全部自动操作授权`);
          }}
        />
      )}
    </div>
  );
}
