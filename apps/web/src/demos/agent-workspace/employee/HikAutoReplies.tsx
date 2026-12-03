import { useEffect, useState } from 'react';
import { Button, Icon } from '../ui';
import { EmployeeMatterMark } from './EmployeeMatterMark';
import '../work-document-details.css';
import { readAutoReplies, type HikAutoReply, type HikId } from './hik-model';
import './hik.css';

interface AutoReplyProps {
  records?: readonly HikAutoReply[];
  onOpen?: (id: HikId) => void;
}

const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function HikAutoReplies({ records, onOpen }: AutoReplyProps) {
  const [saved, setSaved] = useState<HikAutoReply[]>(() =>
    records ? [] : readAutoReplies(),
  );
  useEffect(() => {
    if (records) return;
    const refresh = () => setSaved(readAutoReplies());
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener('caixiaozhi-employee-matter-changed', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('caixiaozhi-employee-matter-changed', refresh);
    };
  }, [records]);
  const list = records ?? saved;
  return (
    <section className="ha-panel" aria-label="HIKLINK 自动回复">
      <p className="wd-source ha-origin">
        <Icon name="link" size={13} />
        本地模拟回传记录
      </p>
      {!list.length && <p className="ha-empty">暂无自动回复记录。</p>}
      <div className="ha-records">
        {list.map((record) => (
          <details key={record.id}>
            <summary>
              <span className="ha-matter-mark">
                <EmployeeMatterMark id={record.matter} size="compact" />
              </span>
              <span className="ha-name">{record.person}</span>
              {record.sentAt ? (
                <time dateTime={record.sentAt}>
                  {timeFormat.format(new Date(record.sentAt))}
                </time>
              ) : (
                <span className="ha-time">时间未记录</span>
              )}
              <span className="ha-question">
                {record.question || '原问题未记录'}
              </span>
              <span className="ha-answer">{record.text}</span>
              <Icon name="down" size={15} className="ha-disclosure-arrow" />
            </summary>
            <dl className="wd-fields">
              <div>
                <dt>来源会话</dt>
                <dd>{record.channel}</dd>
              </div>
              <div>
                <dt>同事原文</dt>
                <dd>{record.question || '未记录'}</dd>
              </div>
              <div>
                <dt>自动回复</dt>
                <dd>{record.text}</dd>
              </div>
              <div>
                <dt>回复依据</dt>
                <dd>{record.basis || '未记录'}</dd>
              </div>
            </dl>
            {onOpen && (
              <Button variant="link" onClick={() => onOpen(record.matter)}>
                查看原会话
                <Icon name="chevron" size={13} />
              </Button>
            )}
          </details>
        ))}
      </div>
    </section>
  );
}
