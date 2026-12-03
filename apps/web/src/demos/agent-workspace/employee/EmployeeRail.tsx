import { useCallback, useState, useSyncExternalStore } from 'react';
import { Icon } from '../ui';
import type { MatterId } from './employee-model';
import {
  queueCounts,
  queueGroups,
  readEmployeeQueue,
  subscribeEmployeeQueue,
  type QueueFilter,
  type QueueGroup,
  type QueueItem,
} from './employee-queue';
import './employee-rail.css';

interface Props {
  autoReply: boolean;
  onOpen: (id: MatterId) => void;
  onSettings: () => void;
  onClose: () => void;
}

const groups: QueueGroup[] = ['review', 'todo', 'following', 'done'];
const filters: QueueFilter[] = ['all', ...groups];
const filterNames = { all: '全部状态', ...queueGroups };

function SourceIcon({ id }: { id: MatterId }) {
  if (id === 'travel' || id === 'expense')
    return (
      <span
        className={`er-source-icon er-finance-icon er-${id}`}
        aria-hidden="true"
      >
        <Icon name={id === 'travel' ? 'plane' : 'wallet'} size={17} />
      </span>
    );
  return (
    <span className="er-source-icon er-hik-icon" title="HIKLINK">
      <img src="/agent-assets/hiklink-icon.png" alt="HIKLINK" />
    </span>
  );
}

export function EmployeeRail({
  autoReply,
  onOpen,
  onSettings,
  onClose,
}: Props) {
  const [filter, setFilter] = useState<QueueFilter>('all');
  // The primitive snapshot is stable across saves that only affect the draft's body.
  const snapshot = useCallback(
    () => JSON.stringify(readEmployeeQueue(autoReply)),
    [autoReply],
  );
  const items = JSON.parse(
    useSyncExternalStore(subscribeEmployeeQueue, snapshot, snapshot),
  ) as QueueItem[];
  const counts = queueCounts(items);
  const visibleGroups = groups.filter(
    (group) => counts[group] > 0 && (filter === 'all' || filter === group),
  );
  return (
    <div className="er-inner">
      <header className="er-profile">
        <h2 className="er-sr-only">工作详情</h2>
        <button
          className="er-close"
          type="button"
          aria-label="关闭工作详情"
          onClick={onClose}
        >
          <Icon name="close" size={17} />
        </button>
        <div className="er-profile-line">
          <img
            className="er-avatar"
            src="/agent-assets/xiaozhi-employee.svg"
            alt=""
          />
          <div className="er-profile-info">
            <div className="er-profile-name">
              <h3>你的小智</h3>
              <span>本地样例</span>
            </div>
            <p>吴侠的个人财务助理</p>
          </div>
        </div>
        <button type="button" className="er-settings" onClick={onSettings}>
          <Icon name="settings" size={15} />
          管理小智
        </button>
      </header>
      <div className="er-scroll">
        <section className="er-matters" aria-label="工作事项">
          <div className="er-list-heading">
            <h3>
              工作事项 <span>{items.length}</span>
            </h3>
            <label className="er-filter">
              <select
                aria-label="筛选工作事项状态"
                value={filter}
                onChange={(event) =>
                  setFilter(event.target.value as QueueFilter)
                }
              >
                {filters.map((key) => (
                  <option key={key} value={key}>
                    {key === 'all'
                      ? filterNames[key]
                      : filterNames[key] + ' · ' + counts[key]}
                  </option>
                ))}
              </select>
              <Icon name="chevron" size={12} />
            </label>
          </div>
          {visibleGroups.length ? (
            visibleGroups.map((group) => (
              <section
                key={group}
                className="er-group"
                aria-label={queueGroups[group]}
              >
                <h4>
                  {queueGroups[group]} <span>{counts[group]}</span>
                </h4>
                <ul className="er-list">
                  {items
                    .filter((item) => item.group === group)
                    .map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="er-row"
                          onClick={() => onOpen(item.id)}
                        >
                          <SourceIcon id={item.id} />
                          <span className="er-row-text">
                            <strong>{item.title}</strong>
                            <span className="er-row-detail">
                              <span>{item.source}</span>
                              <span
                                className={`er-state er-state-${item.group}`}
                              >
                                {item.status}
                              </span>
                            </span>
                          </span>
                          <span className="er-row-chevron">
                            <Icon name="chevron" size={13} />
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              </section>
            ))
          ) : (
            <div className="er-empty" role="status">
              当前没有{filterNames[filter]}事项
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
