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
import { EmployeeRail } from './EmployeeRail';
import type { MatterId } from './employee-model';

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
      onClick={rail.toggle}
      title="打开工作详情"
      aria-label="打开工作详情"
      aria-expanded={false}
    >
      <Icon name="layout" size={17} />
      <span>工作详情</span>
    </button>
  );
}

export function EmployeeShell({
  autoReply,
  onOpen,
  onSettings,
  children,
}: {
  autoReply: boolean;
  onOpen: (id: MatterId) => void;
  onSettings: () => void;
  children: ReactNode;
}) {
  const wide = useSyncExternalStore(
    subscribeWidth,
    () => window.matchMedia(wideScreen).matches,
  );
  const [visible, setVisible] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const open = wide ? visible : mobileOpen;
  useLayoutEffect(() => {
    if (!wide && mobileOpen && !dialog.current?.open)
      dialog.current?.showModal();
    else if (dialog.current?.open) dialog.current.close();
  }, [wide, mobileOpen]);
  useEffect(() => {
    if (wide) setMobileOpen(false);
  }, [wide]);
  useEffect(() => {
    const navigate = () => setMobileOpen(false);
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  function openDetails() {
    if (!wide) {
      setMobileOpen(true);
      return;
    }
    setVisible(true);
    requestAnimationFrame(() =>
      container.current
        ?.querySelector<HTMLButtonElement>('.ed-rail .er-close')
        ?.focus(),
    );
  }
  function close() {
    if (wide) setVisible(false);
    else setMobileOpen(false);
    requestAnimationFrame(() =>
      container.current
        ?.querySelector<HTMLButtonElement>('.ed-details-button')
        ?.focus(),
    );
  }
  const panel = (
    <EmployeeRail
      autoReply={autoReply}
      onOpen={(id) => {
        setMobileOpen(false);
        onOpen(id);
      }}
      onSettings={() => {
        setMobileOpen(false);
        onSettings();
      }}
      onClose={close}
    />
  );
  return (
    <RailControl.Provider
      value={{
        open,
        toggle: openDetails,
      }}
    >
      <div
        ref={container}
        className={'ed-layout' + (wide && visible ? ' ed-with-rail' : '')}
      >
        <div className="ed-conversation">{children}</div>
        {wide ? (
          visible && (
            <aside className="ed-rail" aria-label="工作详情">
              {panel}
            </aside>
          )
        ) : (
          <dialog
            className="ed-rail-dialog"
            ref={dialog}
            aria-label="工作详情"
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
            onClick={(e) => {
              if (e.target !== e.currentTarget) return;
              const bounds = e.currentTarget.getBoundingClientRect();
              if (
                e.clientX < bounds.left ||
                e.clientX > bounds.right ||
                e.clientY < bounds.top ||
                e.clientY > bounds.bottom
              )
                close();
            }}
          >
            {mobileOpen && panel}
          </dialog>
        )}
      </div>
    </RailControl.Provider>
  );
}
