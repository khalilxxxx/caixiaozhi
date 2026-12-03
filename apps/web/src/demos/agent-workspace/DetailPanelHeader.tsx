import type { ReactNode } from 'react';
import { ContextHelp } from './ContextHelp';
import { Icon } from './ui';

interface Props {
  title: string;
  titleId?: string;
  caption?: ReactNode;
  onClose: () => void;
  help?: boolean;
  back?: { label: string; onClick: () => void };
}

/** Shared header for a conversation card opened inline or in a modal drawer. */
export function DetailPanelHeader({
  title,
  titleId = 'panel-title',
  caption,
  onClose,
  help,
  back,
}: Props) {
  const heading = caption ?? (
    <h2 id={titleId} tabIndex={-1}>
      {title}
    </h2>
  );
  return (
    <header className="panel-header">
      {back ? (
        <div className="detail-panel-caption">
          <button
            type="button"
            className="icon-btn"
            aria-label={back.label}
            title={back.label}
            onClick={back.onClick}
          >
            <Icon name="back" size={18} />
          </button>
          {heading}
        </div>
      ) : (
        heading
      )}
      <div>
        {help && <ContextHelp />}
        <button
          type="button"
          className="icon-btn"
          aria-label="关闭详情"
          onClick={onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
    </header>
  );
}
