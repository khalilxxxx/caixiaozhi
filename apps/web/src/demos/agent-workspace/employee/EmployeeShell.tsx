import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Icon } from '../ui';
import { DetailPanelHeader } from '../DetailPanelHeader';
import { isFinanceId } from './finance-model';
import { EmployeeRail } from './EmployeeRail';
import type { EmployeePanel, MatterId } from './employee-model';
import type { QueueItem } from './employee-queue';

const wideScreen = '(min-width: 1100px)';
const subscribeWidth = (notify: () => void) => {
  const query = window.matchMedia(wideScreen);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};
const RailControl = createContext<{ open: boolean; toggle: () => void } | null>(
  null,
);
export function EmployeeDetailsButton() {
  const rail = useContext(RailControl);
  if (!rail || rail.open) return null;
  return (
    <button
      type="button"
      className="ed-details-button"
      aria-label="打开工作详情"
      aria-expanded={false}
      onClick={rail.toggle}
    >
      <Icon name="layout" size={17} />
      <span>工作详情</span>
    </button>
  );
}
interface Props {
  panel?: EmployeePanel;
  renderDetail: (attach: () => void) => ReactNode;
  onJoin: (id: MatterId) => void;
  panelTitle: string;
  items: QueueItem[];
  autoCount: number;
  todayCount: number;
  onOpen: (id: EmployeePanel) => void;
  onBack: () => void;
  onDismiss: () => void;
  onSettings: () => void;
  backToDigest: boolean;
  children: ReactNode;
}
export function EmployeeShell({
  panel,
  renderDetail,
  onJoin,
  panelTitle,
  items,
  autoCount,
  todayCount,
  onOpen,
  onBack,
  onDismiss,
  onSettings,
  backToDigest,
  children,
}: Props) {
  const wide = useSyncExternalStore(
    subscribeWidth,
    () => window.matchMedia(wideScreen).matches,
  );
  const [desktopList, setDesktopList] = useState(true);
  const [mobileList, setMobileList] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const open = !!panel || (wide ? desktopList : mobileList);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!wide && open && !node.open) node.showModal();
    else if ((wide || !open) && node.open) node.close();
  }, [wide, open]);
  useLayoutEffect(() => {
    if (panel)
      root.current
        ?.querySelector<HTMLElement>('#employee-panel-title')
        ?.focus({ preventScroll: true });
  }, [panel, wide]);
  useEffect(() => {
    if (wide) setMobileList(false);
  }, [wide]);
  function openList() {
    if (wide) setDesktopList(true);
    else setMobileList(true);
  }
  function closeList() {
    if (wide) setDesktopList(false);
    else setMobileList(false);
    requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLButtonElement>('.ed-details-button')
        ?.focus(),
    );
  }
  function goBack() {
    openList();
    onBack();
  }
  function dismiss() {
    if (!panel) {
      closeList();
      return;
    }
    if (!wide) setMobileList(false);
    onDismiss();
  }
  function attach() {
    if (!panel || panel === 'auto-replies') return;
    onJoin(panel);
    if (!wide) dismiss();
  }
  const surface =
    panel && isFinanceId(panel)
      ? 'submission'
      : panel === 'report'
        ? 'report'
        : '';
  const content = (
    <>
      <div className="emp-rail-overview" hidden={!!panel}>
        <EmployeeRail
          items={items}
          autoCount={autoCount}
          todayCount={todayCount}
          onAuto={() => onOpen('auto-replies')}
          onOpen={onOpen}
          onClose={closeList}
          onSettings={onSettings}
        />
      </div>
      {panel && (
        <>
          <DetailPanelHeader
            title={panelTitle}
            titleId="employee-panel-title"
            help
            onClose={dismiss}
            back={
              backToDigest || !wide
                ? {
                    label: backToDigest ? '返回自动回复' : '返回工作事项',
                    onClick: goBack,
                  }
                : undefined
            }
          />
          <div key={panel} className="panel-body emp-detail-content">
            {renderDetail(attach)}
          </div>
        </>
      )}
    </>
  );
  return (
    <RailControl.Provider value={{ open, toggle: openList }}>
      <div
        ref={root}
        className={
          'ed-layout' +
          (wide && open ? ' ed-with-rail' : '') +
          (panel ? ' ed-show-detail' : '')
        }
      >
        <div className="ed-conversation">{children}</div>
        {wide ? (
          <aside
            className={
              panel
                ? 'ed-rail emp-detail inline-detail ' +
                  (surface ? surface + '-detail' : '')
                : 'ed-rail'
            }
            hidden={!open}
            aria-label={panel ? panelTitle : '工作详情'}
            onKeyDown={(e) => {
              if (
                panel &&
                e.key === 'Escape' &&
                !e.defaultPrevented &&
                !(e.target instanceof Element && e.target.closest('dialog'))
              ) {
                e.stopPropagation();
                goBack();
              }
            }}
          >
            {content}
          </aside>
        ) : (
          <dialog
            ref={dialog}
            className={
              'ed-rail-dialog' +
              (panel
                ? ' emp-detail detail-dialog ' +
                  (surface ? surface + '-dialog' : '')
                : '')
            }
            aria-label={panel ? panelTitle : '工作详情'}
            onCancel={(e) => {
              if (e.target === e.currentTarget) {
                e.preventDefault();
                if (panel) goBack();
                else closeList();
              }
            }}
            onClick={(e) => {
              if (e.target !== e.currentTarget) return;
              const r = e.currentTarget.getBoundingClientRect();
              if (
                e.clientX < r.left ||
                e.clientX > r.right ||
                e.clientY < r.top ||
                e.clientY > r.bottom
              )
                dismiss();
            }}
          >
            {content}
          </dialog>
        )}
      </div>
    </RailControl.Provider>
  );
}
