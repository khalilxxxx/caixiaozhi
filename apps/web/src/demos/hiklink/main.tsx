import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

interface Person { id: string; name: string }
interface Thread { id: string; contactId: string; name: string; latest: string; updatedAt: string | null }
interface Overview { actor: string; actors: Person[]; threads: Thread[] }
interface Message {
  id: string; seq: number; thread_id: string; sender_id: string; sender_name: string;
  content: string; created_at: string; reply_to_id: string | null; receipt_id: string; forwarded?: boolean;
}
interface Location { actor: string; thread: string; message: string }
interface Snapshot { actor: string; thread: string; overview: Overview; messages: Message[] }
const owner = 'wuxia';
const source = '/api/local/hiklink-sim';
const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });

function locationFromUrl(): Location {
  const params = new URLSearchParams(window.location.search);
  return { actor: params.get('as') || owner, thread: params.get('thread') || '', message: params.get('message') || '' };
}
function writeLocation(location: Location) {
  const url = new URL(window.location.href);
  url.searchParams.set('as', location.actor);
  if (location.thread) url.searchParams.set('thread', location.thread); else url.searchParams.delete('thread');
  if (location.message) url.searchParams.set('message', location.message); else url.searchParams.delete('message');
  window.history.replaceState(null, '', url);
}
async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(source + path, {
    signal, cache: 'no-store', method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.message || '本地私聊服务暂时无法连接。');
  return data as T;
}
function Avatar({ id, name }: Person) {
  return id === 'xiaozhi'
    ? <img className="avatar bot" src="/agent-assets/xiaozhi-employee.svg" alt="" />
    : <span aria-hidden="true" className={'avatar avatar-' + id}>{name.slice(0, 1)}</span>;
}
function App() {
  const [location, setLocation] = useState(locationFromUrl);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState('');
  const [version, setVersion] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [operations, setOperations] = useState<Record<string, boolean>>({});
  const [results, setResults] = useState<Record<string, string>>({});
  const [help, setHelp] = useState(false);
  const helpPanel = useRef<HTMLDetailsElement>(null);
  const requestKeys = useRef(new Map<string, { content: string; key: string }>());
  const activeOperations = useRef(new Set<string>());
  const stream = useRef<HTMLDivElement>(null);
  const anchor = useRef('');
  const stickToEnd = useRef(true);
  const active = snapshot?.actor === location.actor &&
    (!location.thread || snapshot.thread === location.thread) ? snapshot : null;
  const overview = snapshot?.actor === location.actor ? snapshot.overview : null;
  const thread = active?.overview.threads.find((item) => item.id === active.thread);
  const draftKey = location.actor + '/' + (thread?.id || location.thread);
  const content = drafts[draftKey] || '';
  const refresh = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function sync() {
      try {
        const state = await request<Overview>('/state?actor=' + encodeURIComponent(location.actor), undefined, controller.signal);
        const target = location.thread || state.threads[0]?.id || '';
        if (!state.threads.some((item) => item.id === target)) {
          setSnapshot({ actor: location.actor, overview: state, thread: '', messages: [] });
          throw new Error('当前身份无法查看此私聊。请选择一段会话。');
        }
        const response = await request<{ messages: Message[] }>('/threads/' + encodeURIComponent(target) +
          '/messages?actor=' + encodeURIComponent(location.actor), undefined, controller.signal);
        if (controller.signal.aborted) return;
        setSnapshot({ actor: location.actor, overview: state, thread: target, messages: response.messages });
        setLoadError('');
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : '消息读取失败。');
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(sync, 1400);
      }
    }
    void sync();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [location.actor, location.thread, version]);

  const go = (actor: string, nextThread = '') => {
    const next = { actor, thread: nextThread, message: '' };
    stickToEnd.current = true;
    anchor.current = '';
    setLoadError('');
    setLocation(next);
    writeLocation(next);
  };
  const last = active?.messages.at(-1)?.id;
  useLayoutEffect(() => {
    if (!active) return;
    if (location.message && anchor.current !== location.message) {
      const item = document.getElementById('row-' + location.message);
      if (item) {
        item.scrollIntoView({ block: 'center' });
        anchor.current = location.message;
        stickToEnd.current = false;
      }
    } else if (stickToEnd.current && stream.current) {
      stream.current.scrollTop = stream.current.scrollHeight;
    }
  }, [last, location.message, active?.thread]);

  async function act(kind: 'send' | 'forward', messageId?: string) {
    if (!thread) return;
    const text = content.trim();
    if (kind === 'send' && !text) return;
    const key = kind === 'send' ? draftKey : draftKey + '/' + messageId;
    if (activeOperations.current.has(key)) return;
    activeOperations.current.add(key);
    setOperations((old) => ({ ...old, [key]: true }));
    setResults((old) => ({ ...old, [draftKey]: '' }));
    try {
      const path = '/threads/' + encodeURIComponent(thread.id);
      if (kind === 'send') {
        const previous = requestKeys.current.get(key);
        const attempt = previous?.content === text ? previous : { content: text, key: crypto.randomUUID() };
        requestKeys.current.set(key, attempt);
        await request(path + '/messages', { actor: location.actor, content: text, requestId: attempt.key });
        requestKeys.current.delete(key);
        setDrafts((old) => old[draftKey]?.trim() === text ? { ...old, [draftKey]: '' } : old);
        stickToEnd.current = true;
      } else {
        await request(path + '/forward', { actor: location.actor, messageId, requestId: crypto.randomUUID() });
        setSnapshot((old) => old?.actor === owner && old.thread === thread.id
          ? { ...old, messages: old.messages.map((m) => m.id === messageId ? { ...m, forwarded: true } : m) }
          : old);
        setResults((old) => ({ ...old, [draftKey]: '已转交小智。' }));
      }
      refresh();
    } catch (error) {
      setResults((old) => ({ ...old, [draftKey]: error instanceof Error ? error.message : '操作失败，请重试。' }));
    } finally {
      activeOperations.current.delete(key);
      setOperations((old) => ({ ...old, [key]: false }));
    }
  }

  return <main className="hik-app">
    <header className="topbar">
      <div className="brand"><img src="/agent-assets/hiklink-icon.png" alt="" /><strong>HIKLINK</strong><span>本机模拟器</span></div>
      <label className="identity">当前身份
        <select aria-label="当前身份" value={location.actor} onChange={(e) => go(e.target.value)}>
          {(overview?.actors || [{ id: location.actor, name: location.actor === owner ? '吴侠' : location.actor }]).map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}
        </select>
      </label>
    </header>
    <div className="layout">
      <aside className="sidebar">
        <h1>私聊</h1>
        <nav aria-label="私聊列表">{overview?.threads.map((t) =>
          <button key={t.id} className={'thread' + (thread?.id === t.id ? ' selected' : '')}
            aria-label={'与' + t.name + '的私聊'} aria-current={thread?.id === t.id ? 'page' : undefined}
            onClick={() => go(location.actor, t.id)}>
            <Avatar id={location.actor === owner ? t.contactId : owner} name={t.name} />
            <span className="preview"><strong>{t.name}</strong><span>{t.latest || '暂无消息'}</span></span>
            {t.updatedAt && <time>{time.format(new Date(t.updatedAt))}</time>}
          </button>)}</nav>
      </aside>
      <section className="conversation" aria-label="私聊消息">
        <header className="chat-header"><h2>{thread?.name || '私聊消息'}</h2>
          {thread && <span>私聊</span>}</header>
        {loadError && <div role="alert" className="notice">{loadError} <button onClick={location.actor !== owner && !overview ? () => go(owner) : refresh}>{location.actor !== owner && !overview ? '返回吴侠' : '重试'}</button></div>}
        <div className="stream" ref={stream} onScroll={() => {
          const el = stream.current;
          if (el) stickToEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < 55;
        }}>
          {!active && !loadError && <p className="empty">正在读取私聊…</p>}
          {active && !active.messages.length && <p className="empty">暂无消息</p>}
          {active && location.message && !active.messages.some((m) => m.id === location.message) && <p role="status" className="notice">此会话中未找到所引用的消息。</p>}
          {active?.messages.map((m, i, list) => {
            const own = m.sender_id === location.actor;
            const day = date.format(new Date(m.created_at));
            const quote = m.reply_to_id ? list.find((row) => row.id === m.reply_to_id) : null;
            const forwardKey = draftKey + '/' + m.id;
            return <div key={m.id} id={'row-' + m.id}>
              {(i === 0 || date.format(new Date(list[i - 1]!.created_at)) !== day) && <div className="date">{day}</div>}
              <article className={'message' + (own ? ' own' : '') + (m.id === location.message ? ' anchored' : '')}>
                <Avatar id={m.sender_id} name={m.sender_name} />
                <div className="body"><div className="meta"><strong>{m.sender_name}</strong><time dateTime={m.created_at}>{time.format(new Date(m.created_at))}</time></div>
                  <div className="bubble">
                    {quote && <a className="quote" href={'#row-' + quote.id}>{quote.sender_name}：{quote.content}</a>}
                    <div>{m.content}</div>
                  </div>
                  <div className="message-actions">
                    {own && m.receipt_id && <span title={m.receipt_id}>已送达</span>}
                    {location.actor === owner && m.sender_id === thread?.contactId &&
                      <button disabled={!!operations[forwardKey] || !!m.forwarded}
                        onClick={() => void act('forward', m.id)}>{m.forwarded ? '已转交' : '转交小智'}</button>}
                  </div>
                </div>
              </article>
            </div>;
          })}
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void act('send'); }}>
          {results[draftKey] && <div role="status" className="feedback">{results[draftKey]}</div>}
          <textarea aria-label="消息内容" placeholder="输入消息…" maxLength={8000} value={content}
            disabled={!thread} onChange={(e) => setDrafts((old) => ({ ...old, [draftKey]: e.target.value }))}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void act('send'); } }} />
          <button type="submit" disabled={!thread || !content.trim() || !!operations[draftKey]}>发送</button>
        </form>
      </section>
    </div>
    <details ref={helpPanel} className="help" onToggle={(e) => setHelp(e.currentTarget.open)}>
      <summary>使用指引</summary>{help && <div><p>各窗口可分别选择身份。吴侠可将收到的私聊转交小智，回复会在原会话中显示。</p><p>Enter 发送，Shift + Enter 换行。</p><button onClick={() => { if (helpPanel.current) { helpPanel.current.open = false; helpPanel.current.querySelector('summary')?.focus(); } }}>关闭</button></div>}
    </details>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
