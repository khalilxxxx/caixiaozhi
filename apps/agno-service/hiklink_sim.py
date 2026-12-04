"""独立的本机 HIKLINK 私聊渠道，消息、发送回执和入站通知在一次事务中提交。"""
from datetime import datetime, timezone
from uuid import uuid4

PEOPLE = {'wuxia': '吴侠', 'chenxi': '陈曦', 'linyue': '林悦', 'zhou': '周经理'}
BOT = 'xiaozhi'
OWNER = 'wuxia'


class HikError(ValueError):
    def __init__(self, text, status=422):
        self.status = status
        super().__init__(text)


class HiklinkSource:
    def __init__(self, store):
        self.store = store
        with store.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS hik_contacts (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS hik_messages (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, thread_id TEXT NOT NULL,
                    sender_id TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL, request_key TEXT NOT NULL,
                    reply_to_id TEXT REFERENCES hik_messages(id), receipt_id TEXT NOT NULL, UNIQUE(sender_id,request_key));
                CREATE INDEX IF NOT EXISTS hik_thread_messages ON hik_messages(thread_id,seq);
                CREATE TABLE IF NOT EXISTS hik_skipped_automatic (
                    message_id TEXT PRIMARY KEY REFERENCES hik_messages(id));
                CREATE TABLE IF NOT EXISTS hik_forwards (
                    request_key TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES hik_messages(id));
                CREATE INDEX IF NOT EXISTS hik_forwards_message ON hik_forwards(message_id);
                CREATE TABLE IF NOT EXISTS hik_incoming (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, message_id TEXT UNIQUE NOT NULL
                    REFERENCES hik_messages(id), trigger TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0);
            """)
            db.executemany('INSERT OR IGNORE INTO hik_contacts(id,enabled) VALUES(?,?)',
                           [(actor, int(actor == 'chenxi')) for actor in PEOPLE if actor != OWNER])

    @staticmethod
    def _thread(actor, thread):
        contact = thread.removeprefix('dm-')
        if actor not in PEOPLE or contact not in PEOPLE or contact == OWNER or thread != 'dm-' + contact:
            raise HikError('私聊不存在。', 404)
        if actor not in (OWNER, contact):
            raise HikError('当前身份无权访问这段私聊。', 403)
        return contact

    def contacts(self):
        with self.store.connect() as db:
            return [{'id': r['id'], 'name': PEOPLE[r['id']], 'enabled': bool(r['enabled'])}
                    for r in db.execute('SELECT * FROM hik_contacts ORDER BY rowid')]

    def set_contact(self, contact_id, enabled):
        if contact_id == OWNER or contact_id not in PEOPLE:
            raise HikError('联系人不存在。', 404)
        with self.store.connect() as db:
            db.execute('UPDATE hik_contacts SET enabled=? WHERE id=?', (int(enabled), contact_id))
        return {'id': contact_id, 'name': PEOPLE[contact_id], 'enabled': enabled}

    def state(self, actor):
        if actor not in PEOPLE:
            raise HikError('请选择有效联系人。', 404)
        with self.store.connect() as db:
            threads = []
            for contact in [c for c in PEOPLE if c != OWNER and actor in (OWNER, c)]:
                thread = 'dm-' + contact
                row = db.execute('SELECT content,created_at FROM hik_messages WHERE thread_id=? ORDER BY seq DESC LIMIT 1',
                                 (thread,)).fetchone()
                other = contact if actor == OWNER else OWNER
                threads.append({'id': thread, 'contactId': contact, 'name': PEOPLE[other],
                                'latest': row['content'] if row else '', 'updatedAt': row['created_at'] if row else None})
            return {'actor': actor, 'actors': [{'id': a, 'name': name} for a, name in PEOPLE.items()], 'threads': threads}

    @staticmethod
    def _message(row):
        return {k: row[k] for k in ('id', 'seq', 'thread_id', 'sender_id', 'content', 'created_at', 'reply_to_id', 'receipt_id')} | {
            'sender_name': '吴侠的小智' if row['sender_id'] == BOT else PEOPLE[row['sender_id']]}

    def messages(self, actor, thread):
        self._thread(actor, thread)
        with self.store.connect() as db:
            rows = db.execute("""SELECT m.*, EXISTS(SELECT 1 FROM hik_forwards f WHERE f.message_id=m.id)
                                      OR EXISTS(SELECT 1 FROM hik_incoming i WHERE i.message_id=m.id AND i.trigger='forwarded')
                                      AS forwarded
                                 FROM hik_messages m WHERE m.thread_id=? ORDER BY m.seq""", (thread,))
            return [self._message(r) | ({'forwarded': bool(r['forwarded'])} if actor == OWNER else {}) for r in rows]

    def context_before(self, thread_id, message_id):
        """只读取已经获准承接的历史；单条转交不授予读取整段私聊的权限。"""
        with self.store.connect() as db:
            target = db.execute("""SELECT m.seq,i.trigger FROM hik_messages m JOIN hik_incoming i ON i.message_id=m.id
                                   WHERE m.thread_id=? AND m.id=?""", (thread_id, message_id)).fetchone()
            if not target or target['trigger'] != 'authorized':
                return []
            rows = db.execute("""SELECT m.content FROM hik_messages m WHERE m.thread_id=? AND m.seq<?
                                  AND EXISTS(SELECT 1 FROM hik_incoming i
                                             WHERE i.message_id=coalesce(m.reply_to_id,m.id))
                                  ORDER BY m.seq DESC LIMIT 4""", (thread_id, target['seq'])).fetchall()
            return [r['content'] for r in reversed(rows)]

    @classmethod
    def _delivery(cls, row):
        return {'message': cls._message(row), 'receipt': {'id': row['receipt_id'], 'status': 'delivered',
                'channel': 'hiklink_sim', 'thread_id': row['thread_id'], 'message_id': row['id'],
                'source_url': f"/hiklink.html?as=wuxia&thread={row['thread_id']}&message={row['id']}", 'delivered_at': row['created_at']}}

    @staticmethod
    def _incoming(db, message, trigger):
        db.execute('INSERT OR IGNORE INTO hik_incoming(id,message_id,trigger) VALUES(?,?,?)',
                   ('in-' + message, message, trigger))

    def _write(self, sender, thread, content, key, reply_to=None, require_authorized=False):
        contact = self._thread(OWNER if sender == BOT else sender, thread)
        content = content.strip()
        if not content or len(content) > 8000 or not key or len(key) > 300:
            raise HikError('消息须为 1 至 8000 字，且有有效的发送编号。')
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            existing = db.execute('SELECT * FROM hik_messages WHERE sender_id=? AND request_key=?', (sender, key)).fetchone()
            if existing:
                if (thread, content, reply_to) != (existing['thread_id'], existing['content'], existing['reply_to_id']):
                    raise HikError('发送编号已关联其他消息。', 409)
                return self._delivery(existing)
            enabled = db.execute('SELECT enabled FROM hik_contacts WHERE id=?', (contact,)).fetchone()[0]
            if require_authorized and not enabled:
                raise HikError('该私聊的自动协作授权已撤销。', 403)
            if sender == BOT:
                original = db.execute('SELECT sender_id FROM hik_messages WHERE thread_id=? AND id=?', (thread, reply_to)).fetchone()
                if not original or original['sender_id'] != contact:
                    raise HikError('原私聊消息不存在。', 404)
            message_id = 'msg-' + uuid4().hex
            db.execute('INSERT INTO hik_messages(id,thread_id,sender_id,content,created_at,request_key,reply_to_id,receipt_id) VALUES(?,?,?,?,?,?,?,?)',
                       (message_id, thread, sender, content, datetime.now(timezone.utc).isoformat(), key, reply_to, 'hs-' + uuid4().hex))
            if sender == contact and enabled:
                self._incoming(db, message_id, 'authorized')
            return self._delivery(db.execute('SELECT * FROM hik_messages WHERE id=?', (message_id,)).fetchone())

    def receipt_for(self, key):
        with self.store.connect() as db:
            row = db.execute('SELECT * FROM hik_messages WHERE sender_id=? AND request_key=?', (BOT, key)).fetchone()
            return self._delivery(row) if row else None

    def send(self, actor, thread, content, request_id):
        self._thread(actor, thread)
        return self._write(actor, thread, content, request_id)

    def reply(self, *, thread_id, message_id, content, idempotency_key, require_authorized=False):
        return self._write(BOT, thread_id, content, idempotency_key, message_id, require_authorized)

    @staticmethod
    def _release_forward(db, message_id):
        release = db.execute('DELETE FROM hik_skipped_automatic WHERE message_id=? AND EXISTS '
                             '(SELECT 1 FROM hik_forwards WHERE message_id=?)', (message_id, message_id))
        if release.rowcount:
            db.execute("UPDATE hik_incoming SET id=?,trigger='forwarded',processed=0 WHERE message_id=?",
                       ('forward-' + message_id, message_id))

    def mark_revoked(self, db, event_id):
        # 和员工任务的终态一起记录，随后个人转交可取得独立、唯一的事件编号。
        row = db.execute('SELECT message_id FROM hik_incoming WHERE id=?', (event_id,)).fetchone()
        if row:
            db.execute('INSERT OR IGNORE INTO hik_skipped_automatic VALUES(?)', (row[0],))
            self._release_forward(db, row[0])

    def forward(self, actor, thread, message_id, request_id=None):
        contact = self._thread(actor, thread)
        if actor != OWNER:
            raise HikError('只有吴侠可将收到的消息转交给小智。', 403)
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            original = db.execute('SELECT sender_id FROM hik_messages WHERE id=? AND thread_id=?', (message_id, thread)).fetchone()
            if not original or original['sender_id'] != contact:
                raise HikError('请选择对方发来的私聊消息。', 404)
            key = request_id or 'forward:' + message_id
            recorded = db.execute('SELECT message_id FROM hik_forwards WHERE request_key=?', (key,)).fetchone()
            if recorded and recorded['message_id'] != message_id:
                raise HikError('转交编号已关联其他消息。', 409)
            db.execute('INSERT OR IGNORE INTO hik_forwards(request_key,message_id) VALUES(?,?)', (key, message_id))
            self._release_forward(db, message_id)
            self._incoming(db, message_id, 'forwarded')
            db.execute("UPDATE hik_incoming SET trigger='forwarded' WHERE message_id=? AND processed=0", (message_id,))
            return {'messageId': message_id, 'status': 'received'}

    def pending_events(self):
        with self.store.connect() as db:
            rows = db.execute("""SELECT i.seq,i.id,i.trigger,m.thread_id,m.id AS message_id,m.sender_id,m.content,m.created_at
                                 FROM hik_incoming i JOIN hik_messages m ON m.id=i.message_id
                                 WHERE i.processed=0 ORDER BY i.seq LIMIT 100""")
            return [dict(r) | {'sender_name': PEOPLE[r['sender_id']],
                    'source_url': f"/hiklink.html?as=wuxia&thread={r['thread_id']}&message={r['message_id']}"} for r in rows]

    def finish_event(self, event_id):
        with self.store.connect() as db:
            db.execute('UPDATE hik_incoming SET processed=1 WHERE id=?', (event_id,))
