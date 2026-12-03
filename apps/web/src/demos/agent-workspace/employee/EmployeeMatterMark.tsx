import type { ComponentProps } from 'react';
import { ResultTypeIcon } from '../ResultSummaryCard';
import { WorkDocumentIcon } from '../WorkDocumentIcon';
import type { MatterId } from './employee-model';
import { financeKind, isFinanceId } from './finance-model';

export function EmployeeMatterMark({
  id,
  size = 'compact',
}: {
  id: MatterId;
  size?: ComponentProps<typeof WorkDocumentIcon>['size'];
}) {
  if (isFinanceId(id))
    return <WorkDocumentIcon type={financeKind(id)} size={size} />;
  return <ResultTypeIcon kind={id === 'report' ? 'report' : 'knowledge'} />;
}
