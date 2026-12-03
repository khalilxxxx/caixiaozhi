import { ContextHelp } from '../ContextHelp';
import { Icon } from '../ui';
import type { EmployeeState, ReportPriority } from './employee-model';

interface Props {
  state: EmployeeState;
  onBack: () => void;
  onSchedules: () => void;
  setAutoReply: (value: boolean) => void;
  setPriority: (value: ReportPriority) => void;
}

export default function EmployeeSettings({
  state,
  onBack,
  onSchedules,
  setAutoReply,
  setPriority,
}: Props) {
  return (
    <>
      <header className="emp-header">
        <div className="emp-header-title">
          <button
            type="button"
            className="emp-icon-button"
            aria-label="返回你的小智"
            onClick={onBack}
          >
            <Icon name="back" size={19} />
          </button>
          <h1>管理小智</h1>
        </div>
        <ContextHelp />
      </header>
      <div className="emp-settings-scroll">
        <div className="emp-settings-body">
          <section>
            <h2>职责与计划</h2>
            <div className="emp-setting-row">
              <span className="emp-setting-icon">
                <Icon name="wallet" size={18} />
              </span>
              <div>
                <strong>差旅与报销</strong>
                <p>准备出差申请，跟进行程结束后的报销材料。</p>
              </div>
            </div>
            <div className="emp-setting-row">
              <span className="emp-setting-icon">
                <img src="/agent-assets/hiklink-icon.png" alt="" />
              </span>
              <div>
                <strong>HIKLINK 消息协作</strong>
                <p>承接指定会话中的同事咨询和分析交办。</p>
              </div>
            </div>
            <div className="emp-setting-row">
              <span className="emp-setting-icon">
                <Icon name="clock" size={18} />
              </span>
              <div>
                <strong>定时任务</strong>
                <p>管理已有计划、启停状态和执行记录。</p>
              </div>
              <button
                className="emp-text-action"
                type="button"
                onClick={onSchedules}
              >
                查看定时任务 <Icon name="chevron" size={15} />
              </button>
            </div>
          </section>
          <section>
            <h2>授权与回复</h2>
            <div className="emp-setting-row">
              <div>
                <strong id="emp-automatic-label">常见制度咨询自动回复</strong>
                <p>
                  仅用于示例会话。关闭后，新答复须由你确认；超标事项和报告始终先给你核对。
                </p>
              </div>
              <button
                className="emp-switch"
                type="button"
                role="switch"
                aria-labelledby="emp-automatic-label"
                aria-checked={state.autoReply}
                onClick={() => setAutoReply(!state.autoReply)}
              >
                <span />
              </button>
            </div>
          </section>
          <section>
            <h2>记忆与偏好</h2>
            <div className="emp-setting-row">
              <div>
                <label htmlFor="emp-priority">
                  <strong>优先汇报</strong>
                </label>
                <p>小智在主对话中优先展示这类事项。</p>
              </div>
              <select
                id="emp-priority"
                value={state.priority}
                onChange={(e) => setPriority(e.target.value as ReportPriority)}
              >
                <option value="report">分析报告</option>
                <option value="expense">差旅报销</option>
              </select>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
