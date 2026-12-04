import asyncio
from types import SimpleNamespace

import pytest

from employee_service import EmployeeService, EmployeeError
from store import Store


class Source:
    def __init__(self):
        self.incoming = []
        self.people = [{'id': 'chenxi', 'name': '陈曦', 'enabled': True}]

    def pending_events(self, limit=50):
        return self.incoming[:limit]

    def finish_event(self, event_id):
        self.incoming = [event for event in self.incoming if event['id'] != event_id]

    def contacts(self):
        return self.people

    def set_contact(self, contact_id, enabled):
        self.people[0]['enabled'] = enabled
        return self.people[0]


class Work:
    def __init__(self):
        self.discovered = []
        self.calls = []

    def background(self, items, rules, contacts):
        return self.discovered

    def recovered_reply(self, key):
        return None

    def preview(self, text):
        return dict(text=text, trigger='每日', scope='本人', action='整理')

    def message(self, text, request_id, items, rules, context=()):
        self.calls.append(request_id)
        return {'text': '已记录', 'item': dict(id='item-1', title=text, source='custom',
                status='attention', action='confirm', summary='等待核对')}

    def action(self, item, action, text, request_id):
        return {'item': dict(id=item['id'], status='archived', summary='已完成', action=None,
                             result='归档原文', history=[{'text': '本人确认'}]), 'text': '已归档'}

    def hik(self, event, request_id, items, rules):
        return {'item': dict(id=event['id'], title='收到转交', source='hiklink', status='attention',
                             origin={'thread_id': event['thread_id']}, summary=event['content']), 'text': '收到消息'}

    def run_rule(self, payload, request_id, items, rules):
        self.calls.append(request_id)
        return {'item': dict(id='weekly-report', title='部门周报', source='custom', status='archived', summary=payload['summary'])}


@pytest.fixture
def env(tmp_path):
    store = Store(tmp_path / 'employee.db', {'data': {}, 'tasks': []})
    work, hik = Work(), Source()
    service = EmployeeService(store, work, hik, defaults=[{'id': 'builtin-approval', 'text': '待我审批', 'kind': 'system'}])
    return SimpleNamespace(store=store, work=work, hik=hik, service=service)


def test_message_replay_and_restart(env):
    svc = env.service
    first = asyncio.run(svc.command('message', 'r-one', {'text': '差旅事项'}))
    assert first['status'] == 'done' and first['item']['id'] == 'item-1'
    other = EmployeeService(env.store, env.work, env.hik)
    assert asyncio.run(other.command('message', 'r-one', {'text': '差旅事项'})) == first
    assert env.work.calls == ['r-one']
    assert [m['role'] for m in other.state()['messages']] == ['user', 'assistant', 'assistant']
    with pytest.raises(EmployeeError, match='请求编号'):
        asyncio.run(other.command('message', 'r-one', {'text': '其他内容'}))


def test_archive_readonly_and_incremental_notifications(env):
    svc = env.service
    asyncio.run(svc.command('message', 'r1', {'text': '差旅事项'}))
    cursor = svc.state()['cursor']
    with pytest.raises(EmployeeError) as exc:
        asyncio.run(svc.command('action', 'wrong', {'id': 'item-1', 'action': 'confirm', 'version': 0}))
    assert exc.value.status == 409
    done = asyncio.run(svc.command('action', 'r2', {'id': 'item-1', 'action': 'confirm', 'version': 1}))
    assert done['item']['status'] == 'archived'
    assert svc.state()['items'] == []
    assert [item['id'] for item in svc.archive('本人确认', 'custom')] == ['item-1']
    assert svc.archive('', 'application') == []
    assert svc.item('item-1')['result'] == '归档原文'
    with pytest.raises(EmployeeError):
        asyncio.run(svc.command('action', 'other', {'id': 'item-1', 'action': 'confirm'}))
    events = svc.events(cursor)
    assert events['events'] and all(event['seq'] > cursor for event in events['events'])
    assert svc.events(events['cursor'])['events'] == []


def test_high_frequency_archive_fetches_card_summaries_then_one_detail(env):
    svc = env.service
    for i in range(35):
        env.work.discovered = [{'key': str(i), 'silent': i != 1, 'text': '本次已办',
            'item': {'id': 'card-' + str(i), 'source': 'hiklink', 'status': 'archived',
                     'title': str(i), 'summary': '已回复', 'result': {'reply': '归档正文'},
                     'origin': {'senderName': '陈曦', 'question': '原文'}}}]
        asyncio.run(svc.tick())
    state = svc.state()
    assert state['hikArchivedToday'] == 35
    assert [c['id'] for c in state['archivedCards']] == ['card-1']
    first = svc.archive_page('归档正文', 'hiklink', brief=True, limit=30)
    second = svc.archive_page('归档正文', 'hiklink', brief=True, limit=30, offset=30)
    assert first['total'] == second['total'] == 35
    assert len(first['items']) == 30 and len(second['items']) == 5
    assert len({c['id'] for c in first['items'] + second['items']}) == 35
    assert all('result' not in c and 'history' not in c for c in first['items'] + state['archivedCards'])
    assert svc.item(first['items'][0]['id'])['result']['reply'] == '归档正文'


def test_offline_discovery_and_crash_after_enqueue_are_idempotent(env):
    env.hik.incoming = [dict(id='incoming', thread_id='t', message_id='m', sender_id='chenxi', content='请核对', trigger='forwarded')]
    env.work.discovered = [{'key': 'slot-2026-12-04', 'job': {'kind': 'rule', 'payload': {'summary': '已整理三项'}}}]
    asyncio.run(env.service.tick())
    later = EmployeeService(env.store, env.work, env.hik)
    env.hik.incoming = [dict(id='incoming', thread_id='t', message_id='m', sender_id='chenxi', content='请核对', trigger='forwarded')]
    asyncio.run(later.tick())
    assert len(env.work.calls) == 1
    assert [item['id'] for item in later.state()['items']] == ['incoming']
    assert later.archive('', 'custom')[0]['id'] == 'weekly-report'
    assert len(later.state()['messages']) == 1


def test_rule_consent_and_versions(env):
    svc = env.service
    draft = asyncio.run(svc.preview('每天整理我的报销'))
    assert draft['status'] == 'draft'
    enabled = svc.change_rule(draft['id'], 'enable', draft['version'])
    assert enabled['status'] == 'enabled'
    with pytest.raises(EmployeeError) as exc:
        svc.change_rule(draft['id'], 'pause', draft['version'])
    assert exc.value.status == 409
    assert svc.change_rule(draft['id'], 'pause', enabled['version'])['status'] == 'paused'


def test_rules_edit_preserves_live_version_and_system_rules_only_toggle(env):
    svc = env.service
    current = asyncio.run(svc.preview('每日整理报销'))
    enabled = svc.change_rule(current['id'], 'enable', current['version'])
    replacement = asyncio.run(svc.preview('工作日整理报销', current['id'], enabled['version']))
    in_effect = next(rule for rule in svc.state()['rules'] if rule['id'] == current['id'])
    assert in_effect['status'] == 'enabled' and in_effect['text'] == '每日整理报销'
    assert in_effect['pendingPreview'] == replacement
    edited = svc.change_rule(current['id'], 'enable', replacement['version'])
    assert edited['text'] == '工作日整理报销'
    system = next(rule for rule in svc.state()['rules'] if rule['id'] == 'builtin-approval')
    paused = svc.change_rule(system['id'], 'pause', system['version'])
    restarted = EmployeeService(env.store, env.work, env.hik, defaults=[{'id': 'builtin-approval', 'text': '待我审批', 'kind': 'system'}])
    assert next(rule for rule in restarted.state()['rules'] if rule['id'] == system['id'])['status'] == 'paused'
    with pytest.raises(EmployeeError):
        asyncio.run(svc.preview('改掉内置职责', paused['id'], paused['version']))


def test_fastapi_accepts_then_notifies_without_duplicate_actions(env):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from employee_routes import register_employee_routes

    app = FastAPI()
    register_employee_routes(app, env.service)
    with TestClient(app) as client:
        payload = {'text': '核对周报', 'requestId': 'from-web'}
        assert client.post('/api/local/employee/messages', json=payload).json()['status'] == 'queued'
        assert client.post('/api/local/employee/messages', json=payload).json()['status'] == 'queued'
        assert client.post('/api/local/employee/messages', json={**payload, 'text': '不同'}).status_code == 409
        asyncio.run(env.service.tick())
        state = client.get('/api/local/employee/state').json()
        assert len(state['messages']) == 3
        assert state['messages'][1]['kind'] == 'ack'
        assert client.get('/api/local/employee/events', params={'after': state['cursor']}).json()['events'] == []
        assert client.get('/api/local/employee/items/item-1').json()['item']['title'] == '核对周报'
        assert client.get('/api/local/employee/archive', params={'from': 'bad'}).status_code == 422


def test_lost_worker_lease_replays_key_and_fences_stale_completion(env):
    first = env.service
    first.enqueue('message', 'recover', {'text': '查询事项'})
    abandoned = first._claim()
    second = EmployeeService(env.store, env.work, env.hik)
    assert second._claim() is None
    with env.store.connect() as db:
        db.execute("UPDATE employee_jobs SET lease=0 WHERE id=?", (abandoned['id'],))
    asyncio.run(second.tick())
    first._finish(abandoned, {'text': '迟到的结果'})
    assert env.work.calls == ['recover']
    assert [m['text'] for m in second.state()['messages'] if m.get('kind') != 'ack'] == ['查询事项', '已记录']


def test_unrelated_event_is_silent_and_unknown_receipts_remain_open(env):
    env.work.hik = lambda *args: None
    env.hik.incoming = [dict(id='irrelevant', thread_id='t', message_id='m', sender_id='chenxi', content='今晚聚餐', trigger='authorized')]
    env.work.discovered = [dict(key='result', silent=True, text='本地提交', item=dict(
        id='pending', source='application', title='报销提交', status='archived', summary='回执查询中',
        result={'receipt': {'status': 'unknown'}}))]
    asyncio.run(env.service.tick())
    assert env.service.state()['messages'] == []
    assert env.service.item('pending')['status'] == 'attention'
    assert env.service.archive() == []


def test_enabling_records_start_and_archives_search_by_local_date(env):
    svc = env.service
    rule = asyncio.run(svc.preview('每天中午整理报销'))
    enabled = svc.change_rule(rule['id'], 'enable', rule['version'])
    assert enabled['enabledAt']
    with env.store.connect() as db:
        db.execute("INSERT INTO employee_archive(id,source,archived,snapshot) VALUES('midnight','custom',?,?)",
                   ('2026-12-03T17:20:00+00:00', '{"id":"midnight","source":"custom"}'))
    assert svc.archive(start='2026-12-04', end='2026-12-04')[0]['id'] == 'midnight'
    assert svc.archive(end='2026-12-03') == []


def test_context_orders_previous_replies_and_excludes_future_requests(env):
    svc = env.service
    seen = {}
    def read_context(text, request_id, items, rules, context):
        seen[request_id] = [(m['role'], m['text']) for m in context]
        return {'text': '答复' + text}
    env.work.message = read_context
    for i in range(3):
        svc.enqueue('message', 'rapid' + str(i), {'text': str(i)})
    asyncio.run(svc.tick())
    assert seen['rapid0'] == []
    assert seen['rapid1'] == [('user', '0'), ('assistant', '答复0')]
    assert seen['rapid2'][-1] == ('assistant', '答复1')
    assert ('user', '2') not in seen['rapid2']


def test_rule_run_and_recoverable_failures_are_persistent(env):
    svc = env.service
    env.work.discovered = [{'key': 'signed', 'ruleIds': ['builtin-approval'], 'item': {
        'id': 'a', 'title': '核对付款', 'status': 'attention', 'source': 'application', 'summary': '待核对'}}]
    asyncio.run(svc.tick())
    rule = next(r for r in svc.state()['rules'] if r['id'] == 'builtin-approval')
    assert rule['lastRun']['itemId'] == 'a' and rule['lastRun']['status'] == 'completed'
    assert rule['recentRuns'] == [rule['lastRun']]
    def unavailable(*args):
        raise ConnectionError('temporary')
    env.work.message = unavailable
    svc.enqueue('message', 'outage', {'text': '请跟进'})
    for _ in range(3):
        with env.store.connect() as db:
            db.execute("UPDATE employee_jobs SET ready=0 WHERE id='user:outage'")
        asyncio.run(svc.process_one())
    failure = svc.state()['messages'][-1]
    assert failure['retryRequestId']
    env.work.message = lambda *args: {'text': '已恢复'}
    svc.retry(failure['retryRequestId'])
    asyncio.run(svc.tick())
    assert svc.state()['messages'][-1]['text'] == '已恢复'
    assert not any('retryRequestId' in m for m in svc.state()['messages'])


def test_owner_is_persisted_and_ack_precedes_work(env):
    env.service.enqueue('message', 'quick', {'text': '请帮我整理周报'})
    env.service.enqueue('message', 'quick', {'text': '请帮我整理周报'})
    state = env.service.state()
    assert state['ownerId'] == 'local-wuxia'
    assert [m.get('kind') for m in state['messages']] == [None, 'ack']
    with env.store.connect() as db:
        assert db.execute('SELECT owner_id FROM employee_messages LIMIT 1').fetchone()[0] == state['ownerId']
        assert db.execute('SELECT owner_id FROM employee_jobs LIMIT 1').fetchone()[0] == state['ownerId']


def test_offline_restart_immediately_reclaims_jobs_of_an_exited_process(env):
    env.service.enqueue('message', 'abrupt-restart', {'text': '恢复离线工作'})
    job = env.service._claim()
    with env.store.connect() as db:
        db.execute("UPDATE employee_jobs SET owner_pid=2147483647 WHERE id=?", (job['id'],))
    reopened = EmployeeService(env.store, env.work, env.hik)
    asyncio.run(reopened.tick())
    assert env.work.calls == ['abrupt-restart']
    assert reopened.state()['messages'][-1]['text'] == '已记录'


def test_late_source_update_cannot_reopen_or_publish_archived_work(env):
    svc = env.service
    env.work.discovered = [dict(key='first', text='已完成回传', item=dict(
        id='once', title='已答复的事项', source='hiklink', status='archived', summary='当时的答复'))]
    asyncio.run(svc.tick())
    original = svc.item('once')
    env.work.discovered = [dict(key='stale-update', text='误报待审批', item=dict(
        id='once', status='attention', summary='过时的摘要'))]
    asyncio.run(svc.tick())
    assert svc.state()['items'] == []
    assert svc.item('once') == original
    assert [m['text'] for m in svc.state()['messages']] == ['已完成回传']
