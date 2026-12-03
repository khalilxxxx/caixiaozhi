import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  DUTY_EVENT_OPTIONS,
  DUTY_WEEKDAYS,
  GRANTABLE_ACTIONS,
  MEMORY_CATEGORIES,
  SERVER_LOCKED_ACTIONS,
  digitalEmployeeActions,
  formatDutyTrigger,
  validatePersonalMemoryInput,
  type DutyCategory,
  type DutyEventTriggerId,
  type DutyItem,
  type DutyScheduleFrequency,
  type DutyTriggerType,
  type GrantableActionId,
  type MemoryCategory,
  type PersonalMemoryItem,
} from './digital-employee-model';
import { api } from './runtime-client';
import {
  errorText,
  weekdays,
  type Frequency,
  type ScheduleForm,
} from './schedule-model';
import { Badge, Button, Field, Icon } from './ui';

export function ConfirmDialog({
  title,
  description,
  confirmLabel = '确定',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="schedule-editor de-confirm-dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation();
      }}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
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
          onCancel();
        }
      }}
    >
      <div className="de-confirm-shell">
        <header className="de-confirm-header">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={onCancel}
          >
            <Icon name="close" size={18} />
          </button>
        </header>
        {description && (
          <p id={descId} className="de-confirm-body">
            {description}
          </p>
        )}
        <footer className="de-confirm-footer">
          <Button onClick={onCancel}>{cancelLabel}</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            autoFocus
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </footer>
      </div>
    </dialog>
  );
}

export function DutyEditorDialog({
  item,
  defaultMode = 'duty',
  onClose,
  onSaved,
  onScheduleSaved,
}: {
  item: DutyItem | null;
  defaultMode?: 'duty' | 'schedule';
  onClose: () => void;
  onSaved: (message: string) => void;
  onScheduleSaved?: (message: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const canSwitchMode = !item && Boolean(onScheduleSaved);
  const [mode, setMode] = useState<'duty' | 'schedule'>(
    item ? 'duty' : defaultMode,
  );

  const initialDuty = useRef({
    name: item?.name ?? '',
    category: (item?.category ?? 'finance_personal') as DutyCategory,
    triggerType: (item?.triggerType ?? 'hybrid') as DutyTriggerType,
    eventTriggers: (item?.eventTriggers ?? [
      'trip_ended',
    ]) as DutyEventTriggerId[],
    scheduleFrequency: (item?.scheduleFrequency ??
      'daily') as DutyScheduleFrequency,
    scheduleTime: item?.scheduleTime ?? '09:00',
    scheduleWeekdays: item?.scheduleWeekdays ?? [1],
    goalSummary: item?.goalSummary ?? '',
    grantedActions: (item?.grantedActions ?? [
      'read_business_data',
      'prepare_submission_draft',
    ]) as GrantableActionId[],
    enabled: item?.enabled ?? true,
  });

  const initialSchedule = useRef<ScheduleForm>({
    name: '',
    kind: 'audit',
    prompt: '',
    frequency: 'daily',
    time: '09:00',
    weekdays: [1],
    date: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
    enabled: true,
  });

  const [form, setForm] = useState(initialDuty.current);
  const [schedForm, setSchedForm] = useState<ScheduleForm>(
    initialSchedule.current,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const changed =
    mode === 'duty'
      ? JSON.stringify(form) !== JSON.stringify(initialDuty.current)
      : JSON.stringify(schedForm) !== JSON.stringify(initialSchedule.current);

  const computedTrigger = useMemo(
    () =>
      formatDutyTrigger({
        triggerType: form.triggerType,
        eventTriggers: form.eventTriggers,
        scheduleFrequency: form.scheduleFrequency,
        scheduleTime: form.scheduleTime,
        scheduleWeekdays: form.scheduleWeekdays,
      }),
    [
      form.triggerType,
      form.eventTriggers,
      form.scheduleFrequency,
      form.scheduleTime,
      form.scheduleWeekdays,
    ],
  );

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  const requestClose = () => {
    if (saving) return;
    if (!changed) {
      onClose();
      return;
    }
    setConfirmDiscard(true);
  };

  const toggleAction = (actionId: GrantableActionId) => {
    setForm((current) => ({
      ...current,
      grantedActions: current.grantedActions.includes(actionId)
        ? current.grantedActions.filter((id) => id !== actionId)
        : [...current.grantedActions, actionId],
    }));
  };

  const toggleEventTrigger = (eventId: DutyEventTriggerId) => {
    setError('');
    setForm((current) => ({
      ...current,
      eventTriggers: current.eventTriggers.includes(eventId)
        ? current.eventTriggers.filter((id) => id !== eventId)
        : [...current.eventTriggers, eventId],
    }));
  };

  const toggleDutyWeekday = (dayNum: number) => {
    setError('');
    setForm((current) => ({
      ...current,
      scheduleWeekdays: current.scheduleWeekdays.includes(dayNum)
        ? current.scheduleWeekdays.filter((d) => d !== dayNum)
        : [...current.scheduleWeekdays, dayNum].sort((a, b) => a - b),
    }));
  };

  const showEvents =
    form.triggerType === 'event' || form.triggerType === 'hybrid';
  const showSchedule =
    form.triggerType === 'schedule' || form.triggerType === 'hybrid';

  return (
    <dialog
      ref={ref}
      className={`schedule-editor de-modal${mode === 'duty' ? ' de-duty-modal' : ''}`}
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
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (saving) return;
          if (mode === 'schedule') {
            if (!schedForm.name.trim()) {
              setError('请填写定时任务名称。');
              return;
            }
            if (
              schedForm.frequency === 'weekly' &&
              !schedForm.weekdays.length
            ) {
              setError('请至少选择一个执行日。');
              return;
            }
            setSaving(true);
            setError('');
            try {
              await api('/schedules', schedForm, 'POST');
              onScheduleSaved?.(`已创建定时任务「${schedForm.name.trim()}」`);
            } catch (cause) {
              setError(errorText(cause));
            } finally {
              setSaving(false);
            }
            return;
          }

          if (!form.name.trim()) {
            setError('请填写职责名称。');
            return;
          }
          if (showEvents && form.eventTriggers.length === 0) {
            setError('请至少选择一个监听事件。');
            return;
          }
          if (
            showSchedule &&
            form.scheduleFrequency === 'weekly' &&
            form.scheduleWeekdays.length === 0
          ) {
            setError('请至少选择一个每周复查日。');
            return;
          }
          if (!form.goalSummary.trim()) {
            setError('请填写长期负责的具体目标与范围。');
            return;
          }
          digitalEmployeeActions.saveDuty({
            id: item?.id,
            name: form.name,
            category: form.category,
            triggerType: form.triggerType,
            eventTriggers: showEvents ? form.eventTriggers : [],
            scheduleFrequency: showSchedule
              ? form.scheduleFrequency
              : undefined,
            scheduleTime: showSchedule ? form.scheduleTime : undefined,
            scheduleWeekdays:
              showSchedule && form.scheduleFrequency === 'weekly'
                ? form.scheduleWeekdays
                : undefined,
            triggerLabel: computedTrigger.triggerLabel,
            triggerPrimary: computedTrigger.triggerPrimary,
            triggerSecondary: computedTrigger.triggerSecondary,
            schedulePlan: computedTrigger.schedulePlan,
            goalSummary: form.goalSummary,
            grantedActions: form.grantedActions,
            enabled: form.enabled,
          });
          onSaved(
            item
              ? `已更新职责「${form.name.trim()}」`
              : `已创建职责「${form.name.trim()}」`,
          );
        }}
      >
        <header>
          <div className="de-modal-title-group">
            <h2 id={titleId}>
              {item
                ? '编辑持续职责'
                : mode === 'schedule'
                  ? '新建定时计划'
                  : '新建持续职责'}
            </h2>
            {canSwitchMode && (
              <div
                className="schedule-scopes de-modal-mode"
                role="group"
                aria-label="创建类型"
              >
                <button
                  type="button"
                  aria-pressed={mode === 'duty'}
                  onClick={() => {
                    setError('');
                    setMode('duty');
                  }}
                >
                  持续职责
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'schedule'}
                  onClick={() => {
                    setError('');
                    setMode('schedule');
                  }}
                >
                  定时计划
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            disabled={saving}
            onClick={requestClose}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        {mode === 'duty' ? (
          <div className="schedule-form-body de-duty-modal-body">
            <div className="de-duty-col-main">
              <Field label="职责名称">
                <input
                  autoFocus
                  required
                  maxLength={60}
                  value={form.name}
                  placeholder="例如：研发部差旅费用月度波动关注"
                  onChange={(e) => {
                    setError('');
                    setForm((prev) => ({ ...prev, name: e.target.value }));
                  }}
                />
              </Field>

              <div className="schedule-form-grid">
                <Field label="业务领域">
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        category: e.target.value as DutyCategory,
                      }))
                    }
                  >
                    <option value="finance_personal">个人财务事务</option>
                    <option value="hiklink">HIKLINK 消息协同</option>
                    <option value="approval_collab">审单与补料协同</option>
                    <option value="scheduled">定时巡检与报告</option>
                  </select>
                </Field>
                <Field label="触发方式">
                  <select
                    value={form.triggerType}
                    onChange={(e) => {
                      setError('');
                      setForm((prev) => ({
                        ...prev,
                        triggerType: e.target.value as DutyTriggerType,
                      }));
                    }}
                  >
                    <option value="hybrid">事件触发 + 定期复查</option>
                    <option value="event">业务事件触发</option>
                    <option value="schedule">定期巡检触发</option>
                  </select>
                </Field>
              </div>

              {showEvents && (
                <fieldset className="de-trigger-fieldset">
                  <legend>监听事件</legend>
                  <div className="de-event-chips">
                    {DUTY_EVENT_OPTIONS.map((opt) => {
                      const active = form.eventTriggers.includes(opt.id);
                      return (
                        <label
                          key={opt.id}
                          className={`de-event-chip${active ? ' is-selected' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleEventTrigger(opt.id)}
                          />
                          <span>{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              {showSchedule && (
                <>
                  <div className="schedule-form-grid">
                    <Field label="复查频率">
                      <select
                        value={form.scheduleFrequency}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            scheduleFrequency: e.target
                              .value as DutyScheduleFrequency,
                          }))
                        }
                      >
                        <option value="daily">每天</option>
                        <option value="weekdays">工作日（周一至周五）</option>
                        <option value="weekly">每周指定日</option>
                      </select>
                    </Field>
                    <Field label="执行时间 · 北京时间">
                      <input
                        type="time"
                        required
                        value={form.scheduleTime}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            scheduleTime: e.target.value,
                          }))
                        }
                      />
                    </Field>
                  </div>
                  {form.scheduleFrequency === 'weekly' && (
                    <fieldset className="schedule-weekdays">
                      <legend>执行日</legend>
                      {DUTY_WEEKDAYS.map((day, idx) => (
                        <label key={day}>
                          <input
                            type="checkbox"
                            checked={form.scheduleWeekdays.includes(idx + 1)}
                            onChange={() => toggleDutyWeekday(idx + 1)}
                          />
                          <span>周{day}</span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                </>
              )}

              <div className="de-trigger-preview" aria-live="polite">
                <span>触发摘要</span>
                <strong>
                  {computedTrigger.triggerPrimary} ·{' '}
                  {computedTrigger.triggerSecondary}
                </strong>
              </div>

              <Field label="职责目标与处理范围">
                <textarea
                  required
                  rows={3}
                  maxLength={600}
                  value={form.goalSummary}
                  placeholder="说明这项职责需要持续关注的对象、判断条件及准备的成果"
                  onChange={(e) => {
                    setError('');
                    setForm((prev) => ({
                      ...prev,
                      goalSummary: e.target.value,
                    }));
                  }}
                />
              </Field>

              <label className="schedule-enabled">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                />
                保存后立即启用此职责
              </label>
            </div>

            <div className="de-duty-col-grants">
              <fieldset className="de-action-fieldset">
                <legend>允许自动执行的操作（按项授权）</legend>
                <div className="de-action-grid">
                  {GRANTABLE_ACTIONS.map((action) => {
                    const checked = form.grantedActions.includes(action.id);
                    return (
                      <label
                        key={action.id}
                        className={`de-action-choice${checked ? ' is-selected' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAction(action.id)}
                        />
                        <span>
                          <strong>
                            {action.label}
                            {action.risk === 'medium' && (
                              <Badge tone="amber">含对外协同</Badge>
                            )}
                          </strong>
                          <small>{action.description}</small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="de-locked-note">
                <div className="de-locked-note-head">
                  <Icon name="lock" size={14} />
                  <strong>服务端固定需本人确认</strong>
                </div>
                <ul>
                  {SERVER_LOCKED_ACTIONS.map((locked) => (
                    <li key={locked.id}>{locked.label}</li>
                  ))}
                </ul>
              </div>
            </div>

            {error && (
              <p className="schedule-error de-modal-full-error" role="alert">
                {error}
              </p>
            )}
          </div>
        ) : (
          <div className="schedule-form-body">
            <Field label="计划名称">
              <input
                autoFocus
                required
                maxLength={60}
                value={schedForm.name}
                placeholder="例如：每天整理我的工作"
                onChange={(e) => {
                  setError('');
                  setSchedForm((prev) => ({ ...prev, name: e.target.value }));
                }}
              />
            </Field>
            <Field label="执行类型">
              <select
                value={schedForm.kind}
                onChange={(e) =>
                  setSchedForm((prev) => ({
                    ...prev,
                    kind: e.target.value as ScheduleForm['kind'],
                  }))
                }
              >
                <option value="audit">整理我的工作</option>
                <option value="agent">自定义 Agent 任务</option>
              </select>
            </Field>
            {schedForm.kind === 'agent' ? (
              <Field label="执行内容">
                <textarea
                  required
                  maxLength={4000}
                  rows={4}
                  value={schedForm.prompt}
                  placeholder="例如：查询待我处理的差旅申请，汇总超标事项和需要补充的材料"
                  onChange={(e) =>
                    setSchedForm((prev) => ({
                      ...prev,
                      prompt: e.target.value,
                    }))
                  }
                />
              </Field>
            ) : (
              <div className="schedule-action-summary">
                <Icon name="tasks" size={18} />
                <span>预审待本人审核的单据，汇总需关注和待核实事项。</span>
              </div>
            )}
            <div className="schedule-form-grid">
              <Field label="执行频率">
                <select
                  value={schedForm.frequency}
                  onChange={(e) =>
                    setSchedForm((prev) => ({
                      ...prev,
                      frequency: e.target.value as Frequency,
                    }))
                  }
                >
                  <option value="daily">每天</option>
                  <option value="weekdays">工作日（周一至周五）</option>
                  <option value="weekly">每周</option>
                  <option value="once">仅一次</option>
                </select>
              </Field>
              <Field label="执行时间 · 北京时间">
                <input
                  type="time"
                  required
                  value={schedForm.time}
                  onChange={(e) =>
                    setSchedForm((prev) => ({ ...prev, time: e.target.value }))
                  }
                />
              </Field>
            </div>
            {schedForm.frequency === 'weekly' && (
              <fieldset className="schedule-weekdays">
                <legend>执行日</legend>
                {weekdays.map((day, index) => (
                  <label key={day}>
                    <input
                      type="checkbox"
                      checked={schedForm.weekdays.includes(index + 1)}
                      onChange={(e) =>
                        setSchedForm((prev) => ({
                          ...prev,
                          weekdays: e.target.checked
                            ? [...prev.weekdays, index + 1].sort()
                            : prev.weekdays.filter(
                                (value) => value !== index + 1,
                              ),
                        }))
                      }
                    />
                    <span>{day}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {schedForm.frequency === 'once' && (
              <Field label="执行日期 · 北京时间">
                <input
                  type="date"
                  required
                  value={schedForm.date}
                  onChange={(e) =>
                    setSchedForm((prev) => ({ ...prev, date: e.target.value }))
                  }
                />
              </Field>
            )}
            <label className="schedule-enabled">
              <input
                type="checkbox"
                checked={schedForm.enabled}
                onChange={(e) =>
                  setSchedForm((prev) => ({
                    ...prev,
                    enabled: e.target.checked,
                  }))
                }
              />
              保存后立即启用此定时计划
            </label>
            <p className="schedule-form-note">
              由本机服务端按北京时间调度，超过计划时间 15
              分钟的任务将跳过本次执行。
            </p>
            {error && (
              <p className="schedule-error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        <footer>
          <Button disabled={saving} onClick={requestClose}>
            取消
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving
              ? '保存中…'
              : mode === 'schedule'
                ? '保存定时计划'
                : '保存职责'}
          </Button>
        </footer>
      </form>

      {confirmDiscard && (
        <ConfirmDialog
          title="放弃未保存的配置？"
          description="当前修改尚未保存，关闭后不会保留已填写内容。"
          confirmLabel="放弃修改"
          cancelLabel="继续编辑"
          danger
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={() => {
            setConfirmDiscard(false);
            onClose();
          }}
        />
      )}
    </dialog>
  );
}

export function MemoryEditorDialog({
  item,
  onClose,
  onSaved,
  onGoRules,
}: {
  item: PersonalMemoryItem | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onGoRules: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const initial = useRef({
    category: (item?.category ?? 'communication') as MemoryCategory,
    title: item?.title ?? '',
    content: item?.content ?? '',
    enabled: item?.enabled ?? true,
  });
  const [form, setForm] = useState(initial.current);
  const [validation, setValidation] = useState<ReturnType<
    typeof validatePersonalMemoryInput
  > | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const changed = JSON.stringify(form) !== JSON.stringify(initial.current);

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  const requestClose = () => {
    if (!changed) {
      onClose();
      return;
    }
    setConfirmDiscard(true);
  };

  return (
    <dialog
      ref={ref}
      className="schedule-editor de-modal de-memory-modal"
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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const result = digitalEmployeeActions.saveMemory({
            id: item?.id,
            ...form,
          });
          if (!result.ok) {
            setValidation(result);
            return;
          }
          onSaved(
            item
              ? `已更新记忆「${form.title.trim()}」`
              : `已保存个人记忆「${form.title.trim()}」`,
          );
        }}
      >
        <header>
          <h2 id={titleId}>{item ? '编辑个人记忆' : '新增个人记忆'}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={requestClose}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="schedule-form-body">
          <Field label="记忆分类">
            <select
              value={form.category}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  category: e.target.value as MemoryCategory,
                }))
              }
            >
              {MEMORY_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="记忆标题">
            <input
              autoFocus
              required
              maxLength={60}
              value={form.title}
              placeholder="例如：给管理层汇报优先写核心结论与 Top 3 贡献人"
              onChange={(e) => {
                setValidation(null);
                setForm((prev) => ({ ...prev, title: e.target.value }));
              }}
            />
          </Field>

          <Field label="具体偏好或经验内容">
            <textarea
              required
              rows={4}
              maxLength={600}
              value={form.content}
              placeholder="记录你的表达风格、常用统计口径、协作联系人习惯等；合规审核阈值请到规则中心维护"
              onChange={(e) => {
                setValidation(null);
                setForm((prev) => ({ ...prev, content: e.target.value }));
              }}
            />
          </Field>

          <label className="schedule-enabled">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, enabled: e.target.checked }))
              }
            />
            启用此条记忆（对话与起草回复时自动参考）
          </label>

          <p className="schedule-form-note">
            个人记忆仅用于表达偏好、口径习惯与工作经验，不替代企业财务制度，也不保存密码、令牌或审核拦截规则。
          </p>

          {validation && !validation.ok && (
            <div className="de-boundary-alert" role="alert">
              <Icon name="alert" size={16} />
              <div>
                <p>{validation.message}</p>
                {validation.destination === '#rules' && (
                  <Button
                    variant="link"
                    onClick={() => {
                      onClose();
                      onGoRules();
                    }}
                  >
                    前往规则中心配置个人规则
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        <footer>
          <Button onClick={requestClose}>取消</Button>
          <Button type="submit" variant="primary">
            保存记忆
          </Button>
        </footer>
      </form>

      {confirmDiscard && (
        <ConfirmDialog
          title="放弃未保存的记忆内容？"
          description="当前编辑内容尚未保存，关闭后将不会保留。"
          confirmLabel="放弃修改"
          cancelLabel="继续编辑"
          danger
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={() => {
            setConfirmDiscard(false);
            onClose();
          }}
        />
      )}
    </dialog>
  );
}
