import type { ReactNode } from 'react';
import { Badge, Icon } from './ui';

const resultIcons: Readonly<Record<string, string>> = {
  materials: 'attach',
  audit: 'shield',
  rule: 'shield',
  rules: 'shield',
  knowledge: 'book',
};

export function ResultTypeIcon({ kind }: { kind: string }) {
  return (
    <span className="result-icon" aria-hidden="true">
      <Icon name={resultIcons[kind] ?? 'file'} size={20} />
    </span>
  );
}

interface Props {
  mark: ReactNode;
  title: string;
  subtitle?: string;
  status?: string;
  tone?: string;
  onOpen: () => void;
}

export function ResultSummaryCard({
  mark,
  title,
  subtitle,
  status,
  tone = 'blue',
  onOpen,
}: Props) {
  return (
    <button type="button" className="result-card" onClick={onOpen}>
      {mark}
      <span className="result-text">
        <span className="result-title">
          <strong>{title}</strong>
          {status && <Badge tone={tone}>{status}</Badge>}
        </span>
        {subtitle && <span className="result-subtitle">{subtitle}</span>}
      </span>
      <Icon name="chevron" size={16} className="result-arrow" />
    </button>
  );
}
