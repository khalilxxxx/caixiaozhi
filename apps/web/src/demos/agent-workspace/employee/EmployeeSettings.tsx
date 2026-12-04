import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ScheduledTasksPage } from '../ScheduledTasks';
import { Badge, Button, Icon } from '../ui';
import {
  employeeApi,
  employeeTime,
  errorText,
  refreshEmployee,
  ruleStatusNames,
  type EmployeeRule,
  type EmployeeSnapshot,
} from './employee-service';
import './employee-settings.css';

const tabs = [
  { id: 'rules', title: '工作规则', icon: 'tasks' },
  { id: 'contacts', title: '授权联系人', icon: 'shield' },
  { id: 'schedules', title: '计划与触发', icon: 'clock' },
] as const;
export type SettingsTab = (typeof tabs)[number]['id'];
type Editor = { id?: string; version?: number; text: string; original: string };
export default function EmployeeSettings({
  state,
  initialTab,
  initialRule,
  onClose,
  onOpenConversation,
}: {
  state: EmployeeSnapshot | null;
  initialTab: SettingsTab;
  initialRule?: string;
  onClose: () => void;
  onOpenConversation?: (id: string) => Promise<void>;
}) {
  const [tab, setTab] = useState(initialTab);
  const [selected, setSelected] = useState<string | undefined>(initialRule);
  const [localRule, setLocalRule] = useState<EmployeeRule>();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    el.showModal();
    return () => {
      el.close();
      opener.current?.focus({ preventScroll: true });
    };
  }, []);
  const saved = state?.rules.find((rule) => rule.id === selected);
  const rule =
    localRule?.id === selected &&
    localRule &&
    localRule.version >= (saved?.version ?? 0)
      ? localRule
      : (saved?.pendingPreview ?? saved);
  const dirty = editor && editor.text !== editor.original;
  function leave(action: () => void) {
    if (busy || (dirty && !window.confirm('放弃未保存的规则修改？'))) return;
    setError('');
    setEditor(null);
    setLocalRule(undefined);
    action();
  }
  async function mutate(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      await refreshEmployee();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  async function preview() {
    if (!editor?.text.trim()) return;
    await mutate(async () => {
      const { rule: preview } = await employeeApi<{ rule: EmployeeRule }>(
        '/rules/preview',
        {
          text: editor.text.trim(),
          ruleId: editor.id,
          version: editor.version,
        },
      );
      setEditor(null);
      setSelected(preview.id);
      setLocalRule(preview);
    });
  }
  async function changeRule(action: 'pause' | 'enable', target: EmployeeRule) {
    await mutate(async () => {
      const { rule: next } = await employeeApi<{ rule: EmployeeRule }>(
        '/rules/' + encodeURIComponent(target.id) + '/action',
        { action, version: target.version },
      );
      setLocalRule(next);
    });
  }
  useEffect(() => {
    if (initialRule) {
      setSelected(initialRule);
      setTab('rules');
    }
  }, [initialRule]);
  return (
    <dialog
      ref={dialog}
      className="emg-dialog ew-settings"
      aria-label="管理小智"
      onCancel={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          e.stopPropagation();
          leave(onClose);
        }
      }}
    >
      <header className="emg-header">
        <h2>管理小智</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="关闭管理小智"
          onClick={() => leave(onClose)}
        >
          <Icon name="close" />
        </button>
      </header>
      <div className="emg-layout">
        <nav className="emg-nav" aria-label="管理分类">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() =>
                leave(() => {
                  setTab(item.id);
                  setSelected(undefined);
                })
              }
            >
              <Icon name={item.icon} size={17} />
              <span>{item.title}</span>
            </button>
          ))}
        </nav>
        <div className="emg-body">
          <div className="ew-section-head">
            <h3>{tabs.find((entry) => entry.id === tab)?.title}</h3>
            {tab === 'rules' && (editor || selected) && (
              <Button
                variant="link"
                onClick={() =>
                  leave(() => {
                    if (!editor) setSelected(undefined);
                  })
                }
              >
                {editor && selected ? '返回规则详情' : '返回规则列表'}
              </Button>
            )}
          </div>
          {error && (
            <p role="alert" className="ew-error">
              {error}
            </p>
          )}
          {!state && tab !== 'schedules' && (
            <p role="status">正在等待工作台连接…</p>
          )}
          {state && tab === 'contacts' && (
            <>
              <p className="ew-note">
                允许小智接收和处理以下联系人的 HIKLINK 私聊。
              </p>
              {state.contacts.map((c) => (
                <div key={c.id} className="emg-row">
                  <strong>{c.name}</strong>
                  <button
                    type="button"
                    className="switch"
                    role="switch"
                    aria-label={c.name}
                    aria-checked={c.enabled}
                    disabled={busy}
                    onClick={() =>
                      void mutate(async () => {
                        await employeeApi(
                          '/contacts/' + encodeURIComponent(c.id),
                          { enabled: !c.enabled },
                        );
                      })
                    }
                  />
                </div>
              ))}
              {!state.contacts.length && (
                <p className="ew-empty">暂无可授权联系人</p>
              )}
            </>
          )}
          {tab === 'schedules' && (
            <ScheduledTasksPage
              embedded
              onOpenConversation={onOpenConversation}
            />
          )}
          {state &&
            tab === 'rules' &&
            (editor ? (
              <form
                id="ew-rule-editor"
                onSubmit={(e) => {
                  e.preventDefault();
                  void preview();
                }}
              >
                <label className="ew-field">
                  工作规则内容
                  <textarea
                    autoFocus
                    rows={4}
                    maxLength={4000}
                    value={editor.text}
                    onChange={(e) =>
                      setEditor({ ...editor, text: e.target.value })
                    }
                  />
                </label>
              </form>
            ) : rule ? (
              <div className="ew-rule-detail">
                <div className="ew-section-head">
                  <h4>{rule.text}</h4>
                  <Badge tone={rule.status === 'enabled' ? 'green' : 'neutral'}>
                    {ruleStatusNames[rule.status]}
                  </Badge>
                </div>
                <dl className="ew-facts">
                  {[
                    ['触发条件', rule.trigger],
                    ['适用范围', rule.scope],
                    ['执行动作', rule.action],
                    ['结果送达', rule.destination],
                  ]
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                </dl>

                {(saved?.recentRuns?.length ?? 0) > 0 && (
                  <section>
                    <h4>最近运行</h4>
                    <ol className="ew-history">
                      {saved!.recentRuns!.map((run, i) => (
                        <li key={i}>
                          <time>{employeeTime(run.at)}</time>
                          <p>{run.summary}</p>
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
              </div>
            ) : (
              <div className="ew-rules">
                {state.rules.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="ew-rule-row"
                    onClick={() => {
                      setSelected(r.id);
                      setLocalRule(undefined);
                      setError('');
                    }}
                  >
                    <span className="ew-rule-glyph">
                      <Icon
                        name={r.kind === 'system' ? 'shield' : 'tasks'}
                        size={18}
                      />
                    </span>
                    <span>
                      <strong>{r.text}</strong>
                      <small>{r.action}</small>
                    </span>
                    <Badge tone={r.status === 'enabled' ? 'green' : 'neutral'}>
                      {ruleStatusNames[r.status]}
                    </Badge>
                    <Icon name="chevron" size={15} />
                  </button>
                ))}
                {!state.rules.length && (
                  <p className="ew-empty">暂无工作规则</p>
                )}
              </div>
            ))}
        </div>
      </div>
      {state && tab === 'rules' && (
        <footer className="ew-drawer-footer">
          {state && tab === 'rules' && !editor && !selected && (
            <Button
              icon="plus"
              onClick={() => {
                setEditor({ text: '', original: '' });
                setError('');
              }}
            >
              新增规则
            </Button>
          )}
          {editor ? (
            <Button
              type="submit"
              form="ew-rule-editor"
              variant="primary"
              disabled={busy || !editor.text.trim()}
            >
              {busy ? '正在预览…' : '预览规则'}
            </Button>
          ) : rule ? (
            <div className="ew-detail-actions">
              {rule.status === 'enabled' ? (
                <Button
                  disabled={busy}
                  onClick={() => void changeRule('pause', rule)}
                >
                  暂停规则
                </Button>
              ) : (
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => void changeRule('enable', rule)}
                >
                  确认启用
                </Button>
              )}
              {rule.kind !== 'system' && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    setEditor({
                      id: rule.id,
                      version: rule.version,
                      text: rule.text,
                      original: rule.text,
                    })
                  }
                >
                  编辑规则
                </Button>
              )}
            </div>
          ) : null}
        </footer>
      )}
    </dialog>
  );
}
