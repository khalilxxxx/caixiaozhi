import { useState } from 'react';
import { Badge, Button, Icon } from '../ui';
import { EmployeeMatterMark } from './EmployeeMatterMark';
import type { MatterId } from './employee-model';
import {
  queueCounts,
  queueStatusTone,
  type QueueGroup,
  type QueueItem,
} from './employee-queue';
import './employee-rail.css';

interface Props {
  items: QueueItem[];
  autoCount: number;
  todayCount: number;
  onAuto: () => void;
  onOpen: (id: MatterId) => void;
  onSettings: () => void;
  onClose: () => void;
}

type QueueFilter = 'all' | QueueGroup;
const queueGroups = {
  todo: '待办理',
  review: '待我确认',
  following: '正在处理',
  done: '最近已办',
};
const groups: QueueGroup[] = ['review', 'todo', 'following', 'done'];
const filters: QueueFilter[] = ['all', ...groups];
const filterNames = { all: '全部状态', ...queueGroups };

export function EmployeeRail({
  items,
  autoCount,
  todayCount,
  onAuto,
  onOpen,
  onSettings,
  onClose,
}: Props) {
  const [filter, setFilter] = useState<QueueFilter>('all');
  const counts = queueCounts(items);
  const visibleGroups = groups.filter(
    (group) => counts[group] > 0 && (filter === 'all' || filter === group),
  );
  return (
    <div className="er-inner">
      <header className="er-profile">
        <h2 className="er-sr-only">工作详情</h2>
        <button
          className="er-close icon-btn"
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
              <Badge>本地样例</Badge>
            </div>
            <p>吴侠的个人财务助理</p>
            <small className="er-work-status">
              {items.some((i) => i.status === '正在汇总明细')
                ? '正在整理差旅报告'
                : counts.review
                  ? counts.review + ' 件待你确认'
                  : counts.following
                    ? counts.following + ' 件跟进中'
                    : '暂无待确认事项'}
            </small>
          </div>
        </div>
        <Button icon="settings" onClick={onSettings}>
          管理小智
        </Button>
      </header>
      <div className="er-scroll">
        <button type="button" className="er-digest" onClick={onAuto}>
          <img src="/agent-assets/hiklink-icon.png" alt="" />
          <span>HIKLINK 自动回复</span>
          <small>
            {todayCount ? '今日 ' + todayCount : '共 ' + autoCount} 条
          </small>
          <Icon name="chevron" size={13} />
        </button>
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
                          <EmployeeMatterMark id={item.id} size="regular" />
                          <span className="er-row-text">
                            <strong>{item.title}</strong>
                            <span className="er-row-detail">
                              <span>{item.source}</span>
                              <Badge tone={queueStatusTone(item)}>
                                {item.status}
                              </Badge>
                            </span>
                          </span>
                          <span className="er-row-chevron">
                            <Icon name="chevron" size={15} />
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
