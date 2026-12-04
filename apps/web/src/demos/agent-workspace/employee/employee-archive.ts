import { useCallback, useEffect, useRef, useState } from 'react';
import {
  employeeApi,
  errorText,
  type EmployeeItemSummary,
} from './employee-service';

interface Page {
  items: EmployeeItemSummary[];
  total: number;
}
interface Result extends Page {
  key: string;
  busy: boolean;
  error: string;
  offset: number;
}
const empty: Result = {
  key: '',
  items: [],
  total: 0,
  offset: 0,
  busy: false,
  error: '',
};
export function useArchivePage(
  params: string,
  enabled: boolean,
  keepList: boolean,
  version: string,
) {
  const [page, setPage] = useState<Result>(empty);
  const latest = useRef<Result>(empty);
  const request = useRef(0);
  const viewedVersion = useRef('');
  const publish = (next: Result) => {
    latest.current = next;
    setPage(next);
  };
  const read = useCallback(
    async (append: boolean) => {
      const current = latest.current;
      if (
        append &&
        (current.key !== params ||
          current.busy ||
          current.offset >= current.total)
      )
        return;
      const ticket = ++request.current;
      const previous = append ? current : { ...empty, key: params };
      publish({ ...previous, busy: true, error: '' });
      try {
        const search = new URLSearchParams(params);
        search.set('brief', 'true');
        search.set('limit', '30');
        search.set('offset', String(previous.offset));
        const response = await employeeApi<Page>('/archive?' + search);
        if (ticket !== request.current) return;
        const items = new Map(previous.items.map((item) => [item.id, item]));
        for (const item of response.items) items.set(item.id, item);
        publish({
          key: params,
          items: Array.from(items.values()),
          total: response.total,
          offset: previous.offset + response.items.length,
          busy: false,
          error: '',
        });
      } catch (cause) {
        if (ticket === request.current)
          publish({ ...previous, busy: false, error: errorText(cause) });
      }
    },
    [params],
  );
  useEffect(() => {
    if (!keepList) {
      viewedVersion.current = '';
      return;
    }
    if (!enabled) return;
    if (
      viewedVersion.current === version &&
      latest.current.key === params &&
      !latest.current.busy &&
      !latest.current.error
    )
      return;
    const timer = setTimeout(() => {
      viewedVersion.current = version;
      void read(false);
    }, 120);
    return () => {
      clearTimeout(timer);
    };
  }, [enabled, params, read, keepList, version]);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  return {
    ...(page.key === params ? page : { ...empty, busy: enabled }),
    loadMore: () => read(true),
    reload: () => read(false),
  };
}
