import { useEffect, useId, useRef, useState } from 'react';
import {
  GRANTABLE_ACTIONS,
  MEMORY_CATEGORIES,
  SERVER_LOCKED_ACTIONS,
  digitalEmployeeActions,
  validatePersonalMemoryInput,
  type DutyCategory,
  type DutyItem,
  type DutyTriggerType,
  type GrantableActionId,
  type MemoryCategory,
  type PersonalMemoryItem,
} from './digital-employee-model';
import { Badge, Button, Field, Icon } from './ui';

export function DutyEditorDialog({
  item,
  onClose,
  onSaved,
}: {
  item: DutyItem | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const initial = useRef({
    name: item?.name ?? '',
    category: (item?.category ?? 'finance_personal') as DutyCategory,
    triggerType: (item?.triggerType ?? 'hybrid') as DutyTriggerType,
    triggerLabel: item?.triggerLabel ?? '业务事件触发 · 每日 09:00 检查',
    schedulePlan: item?.schedulePlan ?? '每天 09:00',
    goalSummary: item?.goalSummary ?? '',
    grantedActions: (item?.grantedActions ?? [
      'read_business_data',
      'prepare_submission_draft',
    ]) as GrantableActionId[],
    enabled: item?.enabled ?? true,
  });
  const [form, setForm] = useState(initial.current);
  const [error, setError] = useState('');
  const changed = JSON.stringify(form) !== JSON.stringify(initial.current);

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  const close = () => {
    if (!changed || window.confirm('有未保存的职责配置，确定放弃吗？')) {
      onClose();
    }
  };

  const toggleAction = (actionId: GrantableActionId) => {
    setForm((current) => ({
      ...current,
      grantedActions: current.grantedActions.includes(actionId)
        ? current.grantedActions.filter((id) => id !== actionId)
        : [...current.grantedActions, actionId],
    }));
  };

  return (
    <dialog
      ref={ref}
      className="schedule-editor de-modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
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
          close();
        }
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!form.name.trim()) {
            setError('请填写职责名称。');
            return;
          }
          if (!form.goalSummary.trim()) {
            setError('请填写长期负责的具体目标与范围。');
            return;
          }
          digitalEmployeeActions.saveDuty({
            id: item?.id,
            ...form,
          });
          onSaved(item ? `已更新职责「${form.name.trim()}」` : `已创建职责「${form.name.trim()}」`);
        }}
      >
        <header>
          <h2 id={titleId}>{item ? '编辑持续职责' : '新建持续职责'}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={close}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="schedule-form-body">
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
                  const triggerType = e.target.value as DutyTriggerType;
                  setForm((prev) => ({
                    ...prev,
                    triggerType,
                    triggerLabel:
                      triggerType === 'event'
                        ? '业务事件实时触发'
                        : triggerType === 'schedule'
                          ? prev.schedulePlan || '每天 09:00'
                          : `业务事件 · ${prev.schedulePlan || '每日 09:00 检查'}`,
                  }));
                }}
              >
                <option value="hybrid">事件触发 + 定期检查</option>
                <option value="event">业务事件触发</option>
                <option value="schedule">定时计划触发</option>
              </select>
            </Field>
          </div>

          <Field label="触发条件说明">
            <input
              required
              maxLength={80}
              value={form.triggerLabel}
              placeholder="例如：出差结束后触发 · 每日 09:00 复查"
              onChange={(e) =>
                setForm((prev) => ({ ...prev, triggerLabel: e.target.value }))
              }
            />
          </Field>

          <Field label="职责目标与处理范围">
            <textarea
              required
              rows={3}
              maxLength={600}
              value={form.goalSummary}
              placeholder="说明这项职责需要持续关注的对象、判断条件及准备的成果"
              onChange={(e) => {
                setError('');
                setForm((prev) => ({ ...prev, goalSummary: e.target.value }));
              }}
            />
          </Field>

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
              <Icon name="lock" size={15} />
              <strong>服务端固定需本人确认（不可自动执行）</strong>
            </div>
            <ul>
              {SERVER_LOCKED_ACTIONS.map((locked) => (
                <li key={locked.id}>{locked.label}</li>
              ))}
            </ul>
          </div>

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

          {error && (
            <p className="schedule-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer>
          <Button onClick={close}>取消</Button>
          <Button type="submit" variant="primary">
            保存职责
          </Button>
        </footer>
      </form>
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
  const changed = JSON.stringify(form) !== JSON.stringify(initial.current);

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  const close = () => {
    if (!changed || window.confirm('有未保存的记忆内容，确定放弃吗？')) {
      onClose();
    }
  };

  return (
    <dialog
      ref={ref}
      className="schedule-editor de-modal de-memory-modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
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
          close();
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
          onSaved(item ? `已更新记忆「${form.title.trim()}」` : `已保存个人记忆「${form.title.trim()}」`);
        }}
      >
        <header>
          <h2 id={titleId}>{item ? '编辑个人记忆' : '新增个人记忆'}</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={close}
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
          <Button onClick={close}>取消</Button>
          <Button type="submit" variant="primary">
            保存记忆
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
