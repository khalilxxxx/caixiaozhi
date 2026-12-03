import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ScheduledTasksPage } from '../ScheduledTasks';
import { Icon } from '../ui';
import type {
  EmployeeState,
  ManagementSection,
  ReportPriority,
} from './employee-model';
import './employee-settings.css';

const sections = [
  { id: 'duties', label: '工作职责', icon: 'tasks' },
  { id: 'schedules', label: '计划与触发', icon: 'clock' },
  { id: 'memory', label: '记忆与偏好', icon: 'book' },
  { id: 'connections', label: '连接与授权', icon: 'shield' },
] as const;

interface Props {
  state: EmployeeState;
  onChange: (patch: Partial<EmployeeState>) => void;
  onClose: () => void;
  onOpenConversation?: (id: string) => Promise<void>;
  initialSection?: ManagementSection;
}

function Toggle({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="emg-row">
      <div>
        <strong id={id}>{label}</strong>
        <p id={id + '-description'}>{detail}</p>
      </div>
      <button
        type="button"
        className="switch"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        aria-describedby={id + '-description'}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}

export default function EmployeeSettings({
  state,
  onChange,
  onClose,
  onOpenConversation,
  initialSection = 'duties',
}: Props) {
  const [section, setSection] = useState(initialSection);
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const title = useId();
  const current = sections.find((item) => item.id === section)!;
  useLayoutEffect(() => {
    const target = dialog.current!;
    const opener = document.activeElement;
    target.showModal();
    return () => {
      target.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    setSection(initialSection);
  }, [initialSection]);
  useLayoutEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [section]);
  return (
    <dialog
      className="emg-dialog"
      ref={dialog}
      aria-labelledby={title}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const box = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < box.left ||
          e.clientX > box.right ||
          e.clientY < box.top ||
          e.clientY > box.bottom
        )
          onClose();
      }}
    >
      <header className="emg-header">
        <h2 id={title}>管理小智</h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="关闭管理小智"
          onClick={onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="emg-layout">
        <nav className="emg-nav" aria-label="管理分类">
          {sections.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-current={item.id === section ? 'page' : undefined}
              onClick={() => setSection(item.id)}
            >
              <Icon name={item.icon} size={17} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="emg-body" ref={body}>
          <h3 className="emg-section-title">{current.label}</h3>
          {section === 'duties' && (
            <>
              <Toggle
                label="差旅与报销"
                detail="主动提示已有的差旅申请、报销草稿和待补凭证。暂停后仍可继续办理已有草稿。"
                checked={state.financeDuty}
                onChange={(financeDuty) => onChange({ financeDuty })}
              />
              <Toggle
                label="HIKLINK 消息协作"
                detail="自动承接指定的私聊、群咨询和分析交办。暂停后仍可处理已承接的事项。"
                checked={state.hikDuty}
                onChange={(hikDuty) => onChange({ hikDuty })}
              />
            </>
          )}
          {section === 'schedules' && (
            <>
              <ScheduledTasksPage
                embedded
                onOpenConversation={onOpenConversation}
              />
              <section className="emg-events">
                <h4>本地事项触发</h4>
                <dl className="emg-facts">
                  <div>
                    <dt>差旅草稿</dt>
                    <dd>
                      {state.financeDuty ? '提示已有草稿及待补凭证' : '职责已暂停'}
                    </dd>
                  </div>
                  <div>
                    <dt>指定消息</dt>
                    <dd>
                      HIKLINK 样例会话 ·{' '}
                      {state.hikDuty ? '按消息来源承接' : '职责已暂停'}
                    </dd>
                  </div>
                </dl>
              </section>
            </>
          )}
          {section === 'memory' && (
            <>
              <div className="emg-row">
                <div>
                  <label htmlFor={title + '-priority'}>优先汇报</label>
                  <p>有多项更新时优先汇报的事项。</p>
                </div>
                <select
                  id={title + '-priority'}
                  value={state.priority}
                  onChange={(e) =>
                    onChange({ priority: e.target.value as ReportPriority })
                  }
                >
                  <option value="report">分析报告</option>
                  <option value="expense">差旅报销</option>
                </select>
              </div>
              <div className="emg-memory">
                <label htmlFor={title + '-memory'}>工作备注</label>
                <textarea
                  id={title + '-memory'}
                  rows={4}
                  value={state.memory}
                  onChange={(e) => onChange({ memory: e.target.value })}
                  placeholder="记录常用信息或表达习惯"
                  aria-describedby={title + '-memory-source'}
                />
                <small id={title + '-memory-source'}>
                  来源：本人维护 · 保存在当前浏览器
                </small>
              </div>
            </>
          )}
          {section === 'connections' && (
            <>
              <h4 className="emg-connection">
                <img src="/agent-assets/hiklink-icon.png" width={22} height={22} alt="" />
                HIKLINK <span>本地样例</span>
              </h4>
              <dl className="emg-facts">
                <div>
                  <dt>读取范围</dt>
                  <dd>陈曦私聊、项目交付群、研发管理群中的样例消息</dd>
                </div>
                <div>
                  <dt>自动承接</dt>
                  <dd>
                    {state.hikDuty
                      ? '已启用。普通群消息由本人转交。'
                      : '消息协作职责已暂停。'}
                  </dd>
                </div>
                <div>
                  <dt>模拟回传</dt>
                  <dd>
                    回复保存在本地原消息下。例外咨询、支付时间和分析报告须经本人核对。
                  </dd>
                </div>
              </dl>
              <Toggle
                label="常见制度咨询自动回复"
                detail="对已承接的常见制度咨询自动模拟回传。关闭后新回复逐条确认，已有待确认答复仍由你处理。"
                checked={state.autoReply}
                onChange={(autoReply) => onChange({ autoReply })}
              />
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
