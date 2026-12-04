"""本机数字员工的事项、归档与持久化工作队列。"""
import asyncio
import inspect
import json
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from store import now


OWNER_ID = 'local-wuxia'
# 列表只读卡片元信息。归档中的文档快照和回执在打开一项时读取。
ARCHIVE_CARD_SQL = '''json_object(
    'id', a.id, 'source', a.source, 'status', 'archived', 'archivedAt', a.archived,
    'title', json_extract(a.snapshot, '$.title'), 'summary', substr(json_extract(a.snapshot, '$.summary'), 1, 160),
    'version', json_extract(a.snapshot, '$.version'), 'updatedAt', a.archived,
    'ref', json_extract(a.snapshot, '$.ref'), 'origin', json_object('senderName', json_extract(a.snapshot, '$.origin.senderName'))
)'''


class EmployeeError(ValueError):
    def __init__(self, message, status=422):
        super().__init__(message)
        self.status = status


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


async def invoke(function, *args):
    if inspect.iscoroutinefunction(function):
        return await function(*args)
    result = await asyncio.to_thread(function, *args)
    return await result if inspect.isawaitable(result) else result


class EmployeeService:
    lease_seconds = 120

    def __init__(self, store, work, hik, defaults=()):
        self.store, self.work, self.hik = store, work, hik
        self.wake = asyncio.Event()
        with store.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS employee_items (
                    id TEXT PRIMARY KEY, status TEXT NOT NULL, source TEXT NOT NULL,
                    updated TEXT NOT NULL, body TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS employee_archive (
                    id TEXT PRIMARY KEY, source TEXT NOT NULL, archived TEXT NOT NULL, snapshot TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS employee_archive_date ON employee_archive(archived);
                CREATE INDEX IF NOT EXISTS employee_archive_source_date ON employee_archive(source, archived);
                CREATE TABLE IF NOT EXISTS employee_messages (
                    seq INTEGER PRIMARY KEY, body TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS employee_rules (
                    id TEXT PRIMARY KEY, body TEXT NOT NULL, pending TEXT);
                CREATE TABLE IF NOT EXISTS employee_events (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS employee_jobs (
                    id TEXT PRIMARY KEY, request_id TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
                    ready REAL NOT NULL DEFAULT 0, token TEXT, lease REAL, result TEXT);
                CREATE INDEX IF NOT EXISTS employee_jobs_due ON employee_jobs(status,ready);
                CREATE TABLE IF NOT EXISTS employee_message_jobs (
                    seq INTEGER PRIMARY KEY REFERENCES employee_messages(seq), job_id TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS employee_msg_origin ON employee_message_jobs(job_id);
                CREATE TABLE IF NOT EXISTS employee_rule_runs (
                    rule_id TEXT NOT NULL REFERENCES employee_rules(id), job_id TEXT NOT NULL,
                    stamp TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(rule_id,job_id));
                CREATE INDEX IF NOT EXISTS employee_rule_recent ON employee_rule_runs(rule_id,stamp DESC);
            """)
            db.execute('BEGIN IMMEDIATE')
            for table in ('employee_items', 'employee_archive', 'employee_messages', 'employee_rules',
                          'employee_events', 'employee_jobs', 'employee_rule_runs'):
                if not any(row[1] == 'owner_id' for row in db.execute(f'PRAGMA table_info({table})')):
                    db.execute(f"ALTER TABLE {table} ADD COLUMN owner_id TEXT NOT NULL DEFAULT '{OWNER_ID}' "
                               f"CHECK(owner_id='{OWNER_ID}')")
            if not any(row[1] == 'owner_pid' for row in db.execute('PRAGMA table_info(employee_jobs)')):
                db.execute('ALTER TABLE employee_jobs ADD COLUMN owner_pid INTEGER')
            for row in db.execute("SELECT DISTINCT owner_pid FROM employee_jobs WHERE status='running' AND owner_pid>0"):
                try:
                    os.kill(row[0], 0)
                except ProcessLookupError:
                    db.execute("UPDATE employee_jobs SET lease=0 WHERE status='running' AND owner_pid=?", (row[0],))
                except PermissionError:
                    pass  # 另一个系统账户的进程可能仍然存活，等待租约到期。
            for fields in defaults:
                rule = {**fields, 'status': 'enabled', 'kind': 'system', 'version': 1}
                db.execute('INSERT OR IGNORE INTO employee_rules(id,body) VALUES(?,?)',
                           (rule['id'], encode(rule)))

    @staticmethod
    def _event(db, kind, **refs):
        db.execute('INSERT INTO employee_events(body) VALUES(?)', (encode({'kind': kind, **refs}),))

    def _message(self, db, role, text, job_id, kind=None, **refs):
        message = {'id': 'em-' + uuid4().hex, 'role': role, 'text': text, 'at': now(), **refs}
        if kind:
            message['kind'] = kind
        seq = db.execute('INSERT INTO employee_messages(body) VALUES(?)', (encode(message),)).lastrowid
        db.execute('INSERT INTO employee_message_jobs VALUES(?,?)', (seq, job_id))
        self._event(db, 'message', messageId=message['id'], **refs)
        return message

    @staticmethod
    def _items(db):
        return [json.loads(r[0]) for r in db.execute(
            "SELECT body FROM employee_items WHERE status!='archived' ORDER BY updated DESC,id")]

    @staticmethod
    def _rules(db):
        result = []
        for row in db.execute('SELECT body,pending FROM employee_rules ORDER BY rowid'):
            rule = json.loads(row[0])
            if row[1]:
                rule['pendingPreview'] = json.loads(row[1])
            history = [json.loads(entry[0]) for entry in db.execute(
                'SELECT body FROM employee_rule_runs WHERE rule_id=? ORDER BY stamp DESC,rowid DESC LIMIT 5', (rule['id'],))]
            rule['recentRuns'] = history
            if history:
                rule['lastRun'] = history[0]
            result.append(rule)
        return result

    def state(self):
        with self.store.connect() as db:
            db.execute('BEGIN')
            cursor = db.execute('SELECT COALESCE(MAX(seq),0) FROM employee_events').fetchone()[0]
            day = datetime.now(ZoneInfo('Asia/Shanghai')).replace(hour=0, minute=0, second=0, microsecond=0)
            hik_today = db.execute("SELECT COUNT(*) FROM employee_archive WHERE source='hiklink' "
                                   "AND archived>=? AND archived<?",
                                   (day.astimezone(timezone.utc).isoformat(), (day + timedelta(days=1)).astimezone(timezone.utc).isoformat())).fetchone()[0]
            cards = db.execute(f"SELECT {ARCHIVE_CARD_SQL} FROM employee_archive a WHERE a.id IN "
                               "(SELECT json_extract(body,'$.itemId') FROM employee_messages WHERE owner_id=? "
                               "AND json_extract(body,'$.itemId') IS NOT NULL)", (OWNER_ID,))
            return dict(ownerId=OWNER_ID, hikArchivedToday=hik_today, archivedCards=[json.loads(r[0]) for r in cards],
                        messages=[json.loads(r[0]) for r in db.execute('SELECT body FROM employee_messages ORDER BY seq')],
                        items=self._items(db), rules=self._rules(db), contacts=self.hik.contacts(), cursor=cursor)

    def _context(self):
        with self.store.connect() as db:
            db.execute('BEGIN')
            return self._items(db), self._rules(db)

    def events(self, after):
        with self.store.connect() as db:
            rows = db.execute('SELECT seq,body FROM employee_events WHERE seq>? ORDER BY seq LIMIT 200', (after,)).fetchall()
        return {'events': [{'seq': row[0], **json.loads(row[1])} for row in rows],
                'cursor': rows[-1][0] if rows else after}

    @staticmethod
    def _item(db, item_id):
        row = db.execute('SELECT snapshot FROM employee_archive WHERE id=?', (item_id,)).fetchone()
        if not row:
            row = db.execute('SELECT body FROM employee_items WHERE id=?', (item_id,)).fetchone()
        if not row:
            raise EmployeeError('事项不存在。', 404)
        return json.loads(row[0])

    def item(self, item_id):
        with self.store.connect() as db:
            return self._item(db, item_id)

    def archive(self, query='', source='', start=None, end=None):
        return self.archive_page(query, source, start, end)['items']

    def archive_page(self, query='', source='', start=None, end=None, *, brief=False, limit=None, offset=0):
        sql = ' FROM employee_archive a WHERE 1=1'
        params = []
        if source:
            sql += ' AND source=?'
            params.append(source)
        if query.strip():
            sql += ' AND instr(lower(snapshot),lower(?))>0'
            params.append(query.strip())
        for bound, is_end in ((start, False), (end, True)):
            if not bound:
                continue
            instant = datetime.fromisoformat(bound)
            if not instant.tzinfo:
                instant = instant.replace(tzinfo=ZoneInfo('Asia/Shanghai'))
            op = '<=' if is_end else '>='
            if is_end and len(bound) == 10:
                instant += timedelta(days=1)
                op = '<'
            sql += f' AND julianday(archived){op}julianday(?)'
            params.append(instant.isoformat())
        with self.store.connect() as db:
            db.execute('BEGIN')
            total = db.execute('SELECT COUNT(*)' + sql, params).fetchone()[0]
            field = ARCHIVE_CARD_SQL if brief else 'a.snapshot'
            rows = db.execute('SELECT ' + field + sql + ' ORDER BY a.archived DESC,a.id LIMIT ? OFFSET ?',
                              [*params, limit if limit is not None else -1, offset])
            return {'items': [json.loads(r[0]) for r in rows], 'total': total}

    def _save_item(self, db, patch):
        item_id = patch['id']
        row = db.execute('SELECT body FROM employee_items WHERE id=?', (item_id,)).fetchone()
        previous = json.loads(row[0]) if row else {}
        stamp = now()
        item = {**previous, **patch, 'version': previous.get('version', 0) + 1, 'updatedAt': stamp}
        if item.get('source') not in ('application', 'hiklink', 'custom') or item.get('status') not in ('active', 'attention', 'archived'):
            raise EmployeeError('事项来源或状态无效。')
        if not item.get('title') or 'summary' not in item:
            raise EmployeeError('事项缺少标题或摘要。')
        entries = patch.get('history', [])
        if not entries and item.get('summary'):
            entries = [{'text': item['summary']}]
        history = list(previous.get('history', []))
        for entry in entries:
            event = dict(entry) if isinstance(entry, dict) else {'text': str(entry)}
            if not event.get('text') or event in history:
                continue
            history.append({'at': stamp, **event})
        item['history'] = history
        receipt = item.get('receipt') or (item['result'].get('receipt') if isinstance(item.get('result'), dict) else None)
        if item['status'] == 'archived' and isinstance(receipt, dict) and receipt.get('status') in ('unknown', 'pending', 'uncertain'):
            item.update(status='attention', summary='回执待核实。')
        if item['status'] == 'archived':
            item.pop('action', None)
            item.pop('actionLabel', None)
            item['archivedAt'] = stamp
            db.execute('INSERT INTO employee_archive(id,source,archived,snapshot) VALUES(?,?,?,?)', (item_id, item['source'], stamp, encode(item)))
        db.execute('INSERT OR REPLACE INTO employee_items(id,status,source,updated,body) VALUES(?,?,?,?,?)',
                   (item_id, item['status'], item['source'], stamp, encode(item)))
        self._event(db, 'archive' if item['status'] == 'archived' else 'item', itemId=item_id)
        return item

    def _save_rule(self, db, fields):
        rule = {**fields, 'id': 'rule-' + uuid4().hex, 'status': 'draft', 'version': 1, 'updatedAt': now()}
        db.execute('INSERT INTO employee_rules(id,body) VALUES(?,?)', (rule['id'], encode(rule)))
        self._event(db, 'rule', ruleId=rule['id'])
        return rule

    @staticmethod
    def _rule_row(db, rule_id, version):
        row = db.execute('SELECT body,pending FROM employee_rules WHERE id=?', (rule_id,)).fetchone()
        if not row:
            raise EmployeeError('规则不存在。', 404)
        rule = json.loads(row[0])
        if version is not None and rule['version'] != version:
            raise EmployeeError('规则已有更新，请重新核对。', 409)
        return rule, json.loads(row[1]) if row[1] else None

    async def preview(self, text, rule_id=None, version=None):
        if rule_id:
            with self.store.connect() as db:
                current, _ = self._rule_row(db, rule_id, version)
                if current.get('kind') == 'system':
                    raise EmployeeError('内置职责仅支持启用或暂停。', 409)
        fields = await invoke(self.work.preview, text)
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            if not rule_id:
                return self._save_rule(db, fields)
            current, _ = self._rule_row(db, rule_id, version)
            current['version'] += 1
            pending = {**fields, 'id': rule_id, 'status': 'draft', 'version': current['version']}
            db.execute('UPDATE employee_rules SET body=?,pending=? WHERE id=?', (encode(current), encode(pending), rule_id))
            self._event(db, 'rule', ruleId=rule_id)
            return pending

    def change_rule(self, rule_id, action, version=None):
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            current, pending = self._rule_row(db, rule_id, version)
            if action not in ('enable', 'pause'):
                raise EmployeeError('规则操作无效。')
            status = 'enabled' if action == 'enable' else 'paused'
            if current['status'] == status and not pending:
                return current
            active = pending if pending and action == 'enable' else current
            stamp = now()
            rule = {**active, 'version': current['version'] + 1, 'status': status, 'updatedAt': stamp}
            if status == 'enabled':
                rule['enabledAt'] = stamp
            db.execute('UPDATE employee_rules SET body=?,pending=NULL WHERE id=?', (encode(rule), rule_id))
            self._event(db, 'rule', ruleId=rule_id)
        self.wake.set()
        return rule

    def contact(self, contact_id, enabled):
        self.hik.set_contact(contact_id, enabled)
        contact = next((person for person in self.hik.contacts() if person['id'] == contact_id), None)
        if not contact:
            raise EmployeeError('联系人不存在。', 404)
        with self.store.connect() as db:
            self._event(db, 'contact', contactId=contact_id)
        return contact

    @staticmethod
    def _response(row):
        if row['status'] == 'failed':
            failure = json.loads(row['result'])
            raise EmployeeError(failure['message'], failure['status'])
        return json.loads(row['result']) if row['result'] else dict(requestId=row['request_id'], status=row['status'])

    def enqueue(self, kind, request_id, payload):
        key, serialized = 'user:' + request_id, encode(payload)
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT * FROM employee_jobs WHERE id=?', (key,)).fetchone()
            if row:
                if row['kind'] != kind or row['payload'] != serialized:
                    raise EmployeeError('请求编号已用于其他操作。', 409)
                return self._response(row)
            if kind == 'action':
                self._writable(db, payload)
            if kind == 'message':
                self._message(db, 'user', payload['text'], key)
                self._message(db, 'assistant', '收到，我来核对这项工作。', key, kind='ack')
            elif kind == 'action' and payload.get('text'):
                self._message(db, 'user', payload['text'], key, itemId=payload['id'])
            db.execute('INSERT INTO employee_jobs(id,request_id,kind,payload) VALUES(?,?,?,?)',
                       (key, request_id, kind, serialized))
        self.wake.set()
        return {'requestId': request_id, 'status': 'queued'}

    @staticmethod
    def _writable(db, payload):
        item = EmployeeService._item(db, payload['id'])
        if item['status'] == 'archived':
            raise EmployeeError('事项已归档，只可查看。', 409)
        if payload.get('version') is not None and payload['version'] != item['version']:
            raise EmployeeError('事项已有更新，请重新核对。', 409)
        return item

    def _ingest(self, key, kind, payload):
        with self.store.connect() as db:
            db.execute('INSERT OR IGNORE INTO employee_jobs(id,request_id,kind,payload) VALUES(?,?,?,?)',
                       (key, key, kind, encode(payload)))

    async def discover(self):
        for event in self.hik.pending_events():
            self._ingest('hik:' + event['id'], 'hik', event)
            self.hik.finish_event(event['id'])
        items, rules = self._context()
        found = await invoke(self.work.background, items, rules, self.hik.contacts())
        for change in found:
            key = 'bg:' + change['key']
            job = change.get('job')
            if job:
                self._ingest(key, job['kind'], job['payload'])
            else:
                self._ingest(key, 'publish', {k: v for k, v in change.items() if k != 'key'})

    def _claim(self, key=None):
        stamp = time.time()
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            if db.execute("SELECT 1 FROM employee_jobs WHERE status='running' AND lease>? LIMIT 1", (stamp,)).fetchone():
                return None
            sql = """SELECT * FROM employee_jobs WHERE ((status='queued' AND ready<=?) OR
                     (status='running' AND lease<=?))"""
            params = [stamp, stamp]
            if key:
                sql += ' AND id=?'
                params.append(key)
            row = db.execute(sql + ' ORDER BY rowid LIMIT 1', params).fetchone()
            if not row:
                return None
            token = uuid4().hex
            db.execute("UPDATE employee_jobs SET status='running',token=?,lease=?,owner_pid=?,attempts=attempts+1 WHERE id=?",
                       (token, stamp + self.lease_seconds, os.getpid(), row['id']))
            return {**dict(row), 'token': token, 'attempts': row['attempts'] + 1}

    async def _keep_lease(self, job):
        while True:
            await asyncio.sleep(self.lease_seconds / 3)
            with self.store.connect() as db:
                db.execute("UPDATE employee_jobs SET lease=? WHERE id=? AND status='running' AND token=?",
                           (time.time() + self.lease_seconds, job['id'], job['token']))

    def conversation_before(self, job_id):
        with self.store.connect() as db:
            rows = db.execute("""
                SELECT m.body FROM employee_messages m
                JOIN employee_message_jobs link ON link.seq=m.seq
                JOIN employee_jobs origin ON origin.id=link.job_id
                WHERE origin.rowid < (SELECT rowid FROM employee_jobs WHERE id=?)
                  AND origin.kind IN ('message','action') AND m.owner_id=? AND coalesce(json_extract(m.body,'$.kind'),'')!='ack'
                ORDER BY origin.rowid DESC,m.seq DESC LIMIT 12
            """, (job_id, OWNER_ID)).fetchall()
        return [json.loads(row[0]) for row in reversed(rows)]

    async def _run(self, job):
        kind, request_id, payload = job['kind'], job['request_id'], json.loads(job['payload'])
        if kind == 'publish':
            return payload
        items, rules = self._context()
        if kind == 'message':
            return await invoke(self.work.message, payload['text'], request_id, items, rules, self.conversation_before(job['id']))
        if kind == 'action':
            if payload['action'] == 'reply':
                recovered = self.work.recovered_reply('employee-confirmed:' + request_id)
                if recovered:
                    return recovered
            with self.store.connect() as db:
                item = self._writable(db, payload)
            return await invoke(self.work.action, item, payload['action'], payload.get('text', ''), request_id)
        if kind == 'hik':
            recovered = self.work.recovered_reply('employee-auto:' + payload['message_id'])
            if recovered:
                return recovered
            if payload.get('trigger') == 'authorized':
                authorized = any(person['id'] == payload.get('sender_id') and person['enabled']
                                 for person in self.hik.contacts())
                if not authorized:
                    return {'revokedHikEvent': payload['id']}
            try:
                return await invoke(self.work.hik, payload, request_id, items, rules)
            except ValueError as error:
                if getattr(error, 'status', None) == 403 and payload.get('trigger') == 'authorized':
                    return {'revokedHikEvent': payload['id']}
                raise
        if kind == 'rule':
            if payload.get('ruleId') and not any(rule['id'] == payload['ruleId'] and rule['status'] == 'enabled'
                                                for rule in rules):
                return {}
            return await invoke(self.work.run_rule, payload, request_id, items, rules)
        raise EmployeeError('不能执行此类任务。')

    @staticmethod
    def _owns(db, job):
        return db.execute("SELECT 1 FROM employee_jobs WHERE id=? AND status='running' AND token=?",
                          (job['id'], job['token'])).fetchone() is not None

    def _record_rules(self, db, job, change, status, summary):
        payload = json.loads(job['payload'])
        ids = set(change.get('ruleIds', [])) | set(payload.get('ruleIds', []))
        if payload.get('ruleId'):
            ids.add(payload['ruleId'])
        for rule_id in ids:
            if not db.execute('SELECT 1 FROM employee_rules WHERE id=?', (rule_id,)).fetchone():
                continue
            stamp = now()
            record = {'at': stamp, 'status': status, 'summary': summary}
            if change.get('item'):
                record['itemId'] = change['item']['id']
            db.execute('INSERT OR REPLACE INTO employee_rule_runs(rule_id,job_id,stamp,body) VALUES(?,?,?,?)',
                       (rule_id, job['id'], stamp, encode(record)))
            self._event(db, 'rule', ruleId=rule_id)

    def _finish(self, job, change):
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            if not self._owns(db, job):
                return
            outcome = {'status': 'done', 'requestId': job['request_id']}
            if change.get('revokedHikEvent'):
                self.hik.mark_revoked(db, change['revokedHikEvent'])
            refs = {}
            if change.get('item'):
                archived = db.execute('SELECT snapshot FROM employee_archive WHERE id=?',
                                      (change['item']['id'],)).fetchone()
                if archived:
                    outcome['item'] = json.loads(archived[0])
                    change = {}
                else:
                    item = self._save_item(db, change['item'])
                    refs['itemId'] = item['id']
                    outcome['item'] = item
            if change.get('rule'):
                rule = self._save_rule(db, change['rule'])
                refs['ruleId'] = rule['id']
                outcome['rule'] = rule
            if change.get('text') and not change.get('silent'):
                outcome['message'] = self._message(db, 'assistant', change['text'], job['id'], **refs)
            if change:
                summary = change.get('text') or change.get('item', {}).get('summary', '')
                self._record_rules(db, job, change, 'completed', summary)
            db.execute("UPDATE employee_jobs SET status='done',lease=NULL,token=NULL,result=? WHERE id=?",
                       (encode(outcome), job['id']))

    def _fail(self, job, error):
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            if not self._owns(db, job):
                return
            terminal = isinstance(error, ValueError) or job['attempts'] >= 3
            if not terminal:
                db.execute("UPDATE employee_jobs SET status='queued',token=NULL,lease=NULL,ready=? WHERE id=?",
                           (time.time() + 2 ** job['attempts'], job['id']))
                return
            message = str(error)[:500] if isinstance(error, ValueError) else '任务暂未完成，请稍后重新办理。'
            status = getattr(error, 'status', 422 if isinstance(error, ValueError) else 503)
            retryable = not isinstance(error, ValueError) or status >= 500
            result = {'message': message, 'status': status, 'retryable': retryable}
            db.execute("UPDATE employee_jobs SET status='failed',token=NULL,lease=NULL,result=? WHERE id=?",
                       (encode(result), job['id']))
            payload = json.loads(job['payload'])
            refs = {'itemId': payload['id']} if job['kind'] == 'action' else {}
            if retryable:
                refs['retryRequestId'] = job['id']
            self._message(db, 'assistant', message, job['id'], **refs)
            self._record_rules(db, job, {}, 'failed', message)

    def retry(self, job_id):
        with self.store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT * FROM employee_jobs WHERE id=?', (job_id,)).fetchone()
            if not row:
                raise EmployeeError('找不到需要恢复的任务。', 404)
            if row['status'] != 'failed':
                return self._response(row)
            if not json.loads(row['result']).get('retryable'):
                raise EmployeeError('请根据办理反馈重新核对。', 409)
            db.execute("UPDATE employee_jobs SET status='queued',attempts=0,ready=0,result=NULL WHERE id=?", (job_id,))
            for saved in db.execute('SELECT m.seq,m.body FROM employee_messages m JOIN employee_message_jobs l '
                                    'ON l.seq=m.seq WHERE l.job_id=?', (job_id,)):
                message = json.loads(saved['body'])
                if message.pop('retryRequestId', None):
                    db.execute('UPDATE employee_messages SET body=? WHERE seq=?', (encode(message), saved['seq']))
                    self._event(db, 'message', messageId=message['id'])
        self.wake.set()
        return {'requestId': row['request_id'], 'status': 'queued'}

    async def process_one(self, key=None):
        job = self._claim(key)
        if not job:
            return False
        heartbeat = asyncio.create_task(self._keep_lease(job))
        try:
            result = await self._run(job)
            self._finish(job, result or {})
            if job['kind'] == 'action':
                self.wake.set()
        except asyncio.CancelledError:
            # 进程停止后，另一执行器可用相同请求编号恢复并核对已有回执。
            with self.store.connect() as db:
                db.execute("UPDATE employee_jobs SET lease=0 WHERE id=? AND token=?", (job['id'], job['token']))
            raise
        except Exception as error:
            logging.getLogger(__name__).warning('员工任务执行失败 (%s)', type(error).__name__)
            self._fail(job, error)
        finally:
            heartbeat.cancel()
            await asyncio.gather(heartbeat, return_exceptions=True)
        return True

    async def command(self, kind, request_id, payload):
        initial = self.enqueue(kind, request_id, payload)
        if initial['status'] != 'done':
            await self.process_one('user:' + request_id)
        return self.enqueue(kind, request_id, payload)

    async def tick(self):
        try:
            await self.discover()
        finally:
            for _ in range(30):
                if not await self.process_one():
                    break

    async def listen(self):
        while True:
            self.wake.clear()
            try:
                await self.tick()
            except Exception:
                logging.getLogger(__name__).exception('员工监听本轮暂未完成')
            try:
                await asyncio.wait_for(self.wake.wait(), timeout=2)
            except TimeoutError:
                pass
