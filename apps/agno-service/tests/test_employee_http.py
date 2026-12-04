"""通过真实 FastAPI 装配、SQLite 和模拟器核对数字员工的异步闭环。"""
import time

from fastapi.testclient import TestClient

import config
from store import Store

BASE = '/api/local/employee'


def until(read, check, timeout=9):
    deadline = time.monotonic() + timeout
    while True:
        value = read()
        if check(value):
            return value
        if time.monotonic() > deadline:
            raise AssertionError(f'等待后台投递超时，最终结果 {str(value)[:300]}')
        time.sleep(.06)


def test_messages_native_draft_and_archive_survive_service_restart(tmp_path, monkeypatch):
    monkeypatch.setattr(config, 'API_KEY', '')
    monkeypatch.setattr(config, 'DATA_DIR', tmp_path / 'app-default')
    from server import create_app

    store = Store(tmp_path / 'work.sqlite3')
    request = {'text': '请记录：周五跟进部门预算确认', 'requestId': 'web-1'}
    with TestClient(create_app(store)) as browser:
        assert browser.post(BASE + '/messages', json=request).json()['status'] == 'queued'
        # 这里只读持久库，不访问工作台 HTTP；后台必须独立完成。
        def completed():
            with store.connect() as db:
                row = db.execute("SELECT result FROM employee_jobs WHERE id='user:web-1' AND status='done'").fetchone()
                return row and row[0]
        until(completed, bool)
        replay = browser.post(BASE + '/messages', json=request).json()
        assert replay['status'] == 'done'
        item = replay['item']
        assert item['action'] == 'finish'
        payload = {'requestId': 'finish-1', 'version': item['version'], 'action': 'finish'}
        assert browser.post(BASE + f"/items/{item['id']}/action", json=payload).json()['status'] == 'queued'
        until(lambda: browser.get(BASE + '/archive', params={'source': 'custom', 'q': '预算确认'}).json()['items'], bool)
        create = {'requestId': 'draft-1', 'text': '我要去上海出差'}
        assert browser.post(BASE + '/messages', json=create).status_code == 200
        draft_result = until(lambda: browser.post(BASE + '/messages', json=create).json(), lambda r: r.get('status') == 'done')
        ref = draft_result['item']['ref']
        assert ref['type'] == 'draft'
        assert browser.post('/api/local/business/draft', json={'id': ref['id']}).json()['draft']['applicant'] == '吴侠'
    with TestClient(create_app(Store(store.path))) as reopened:
        archive = reopened.get(BASE + '/items/' + item['id']).json()['item']
        assert archive['status'] == 'archived' and archive['history']
        assert reopened.post(BASE + f"/items/{item['id']}/action", json={**payload,'requestId':'late'}).status_code == 409
        assert reopened.post(BASE + '/messages', json=request).json() == replay


def test_private_chat_authorization_offline_delivery_and_manual_confirmation(tmp_path, monkeypatch):
    monkeypatch.setattr(config, 'API_KEY', '')
    monkeypatch.setattr(config, 'DATA_DIR', tmp_path / 'defaults')
    from server import create_app

    store = Store(tmp_path / 'company.sqlite3')
    sim = '/api/local/hiklink-sim'
    with TestClient(create_app(store)) as client:
        def send(person, text, key):
            payload = {'actor': person, 'content': text, 'requestId': key}
            response = client.post(f'{sim}/threads/dm-{person}/messages', json=payload)
            assert response.is_success, response.text
            return response.json()['message']
        def source(person):
            return client.get(f'{sim}/threads/dm-{person}/messages', params={'actor': person}).json()['messages']

        policy = '北京出差住宿标准是多少？'
        inbound = send('chenxi', policy, 'question')
        assert send('chenxi', policy, 'question')['id'] == inbound['id']
        # HIKLINK 页面独立询问并收到回传，期间未读取员工 state/events。
        delivered = until(lambda: source('chenxi'), lambda rows: any(
            row.get('reply_to_id') == inbound['id'] and '600' in row['content'] for row in rows))
        answers = [row for row in delivered if row.get('reply_to_id') == inbound['id']]
        assert len(answers) == 1 and answers[0].get('receipt_id')
        replay_forward = {'actor': 'wuxia', 'messageId': inbound['id'], 'requestId': 'forward-answered'}
        assert client.post(sim + '/threads/dm-chenxi/forward', json=replay_forward).is_success
        client.portal.call(client.app.state.employee.tick)
        assert len([m for m in source('chenxi') if m['reply_to_id'] == inbound['id']]) == 1
        entry = until(lambda: client.get(BASE + '/archive', params={'q': policy}).json()['items'], bool)[0]
        archived = client.get(BASE + '/items/' + entry['id']).json()['item']
        assert archived['result']['receipt']['id'] == answers[0]['receipt_id']
        assert not any(m.get('itemId') == archived['id'] for m in client.get(BASE + '/state').json()['messages'])

        restricted = send('linyue', '我的酒店费用超标了可以直接报吗？', 'review')
        service = client.app.state.employee
        # 在后台循环中完成一个确定的扫描屏障，无需依赖硬编码的等待时间。
        client.portal.call(service.tick)
        assert not any(item.get('origin', {}).get('messageId') == restricted['id']
                       for item in client.get(BASE + '/state').json()['items'])
        consent = {'actor': 'wuxia', 'messageId': restricted['id'], 'requestId': 'owner-forward'}
        for _ in range(2):
            assert client.post(sim + '/threads/dm-linyue/forward', json=consent).is_success
        def pending():
            return [i for i in client.get(BASE + '/state').json()['items'] if
                    i.get('origin', {}).get('messageId') == restricted['id']]
        review = until(pending, bool)[0]
        reply = '请提供住宿账单与超标说明。'
        confirm = {'action': 'reply', 'text': reply, 'requestId': 'owner-reply', 'version': review['version']}
        path = BASE + f"/items/{review['id']}/action"
        assert client.post(path, json=confirm).is_success
        assert client.post(path, json=confirm).is_success
        returned = until(lambda: source('linyue'), lambda rows: any(r['content'] == reply for r in rows))
        assert len([r for r in returned if r['content'] == reply]) == 1
        result = until(lambda: client.get(BASE + '/items/' + review['id']).json()['item'],
                       lambda i: i['status'] == 'archived')
        assert result['origin']['question'] == restricted['content']
        assert result['result']['reply'] == reply
        assert result['result']['receipt']['id']
        assert client.post(path, json={**confirm, 'requestId': 'after-archive'}).status_code == 409


def test_restart_after_delivery_recovers_original_receipt_after_revocation(tmp_path, monkeypatch):
    import asyncio
    import employee_work
    from business import Business
    from employee_rules import default_rules
    from employee_service import EmployeeService
    from employee_work import EmployeeWork
    from hiklink_sim import HiklinkSource

    monkeypatch.setattr(config, 'API_KEY', '')
    store = Store(tmp_path / 'after-send.sqlite3')
    source = HiklinkSource(store)
    work = EmployeeWork(store, Business(store), None)
    work.hik_source = source
    svc = EmployeeService(store, work, source, defaults=default_rules())
    source.send('chenxi', 'dm-chenxi', '北京出差住宿标准是多少？', 'crash-input')
    event = source.pending_events()[0]
    asyncio.run(svc.discover())
    job = svc._claim('hik:' + event['id'])
    prepared = asyncio.run(svc._run(job))
    receipt = prepared['item']['result']['receipt']['id']
    # 外部消息已送达，但进程在本地归档事务之前终止。
    with store.connect() as db:
        db.execute('UPDATE employee_jobs SET owner_pid=2147483647 WHERE id=?', (job['id'],))
    source.set_contact('chenxi', False)
    old_clause = employee_work.get_clause
    def revised(*args):
        clause = old_clause(*args)
        return {**clause, 'quote': '已更新的制度版本'} if clause else None
    monkeypatch.setattr(employee_work, 'get_clause', revised)
    reopened = EmployeeService(store, work, source, defaults=default_rules())
    asyncio.run(reopened.tick())
    actual = reopened.archive(source='hiklink')
    assert len(actual) == 1
    assert actual[0]['result']['receipt']['id'] == receipt
    assert actual[0]['result']['reply'] == prepared['item']['result']['reply']
    assert actual[0]['result']['basis'] == prepared['item']['result']['basis']
    assert sum(bool(m['reply_to_id']) for m in source.messages('chenxi', 'dm-chenxi')) == 1


def test_confirmed_reply_can_recover_after_an_item_version_has_changed(tmp_path):
    import asyncio
    from business import Business
    from employee_service import EmployeeService
    from employee_work import EmployeeWork
    from hiklink_sim import HiklinkSource

    store = Store(tmp_path / 'manual-reply.sqlite3')
    source = HiklinkSource(store)
    work = EmployeeWork(store, Business(store), None)
    work.hik_source = source
    svc = EmployeeService(store, work, source)
    message = source.send('chenxi', 'dm-chenxi', '酒店超标能直接报销吗？', 'manual-in')['message']
    asyncio.run(svc.tick())
    item = next(i for i in svc.state()['items'] if i.get('origin', {}).get('messageId') == message['id'])
    action = {'id': item['id'], 'action': 'reply', 'text': '请提供账单，我来核实。', 'version': item['version']}
    svc.enqueue('action', 'manual-key', action)
    job = svc._claim('user:manual-key')
    sent = asyncio.run(svc._run(job))
    with store.connect() as db:
        db.execute('UPDATE employee_jobs SET owner_pid=2147483647 WHERE id=?', (job['id'],))
        svc._save_item(db, {'id': item['id'], 'summary': '还在等待业务回执。'})
    source.set_contact('chenxi', False)
    reopened = EmployeeService(store, work, source)
    asyncio.run(reopened.tick())
    restored = reopened.item(item['id'])
    assert restored['status'] == 'archived'
    assert restored['result']['receipt']['id'] == sent['item']['result']['receipt']['id']
    replies = [m for m in source.messages('wuxia', 'dm-chenxi') if m['reply_to_id'] == message['id']]
    assert len(replies) == 1 and replies[0]['content'] == action['text']


def test_forward_after_revoked_automatic_message_runs_once(tmp_path, monkeypatch):
    import asyncio
    from business import Business
    from employee_rules import default_rules
    from employee_service import EmployeeService
    from employee_work import EmployeeWork
    from hiklink_sim import HiklinkSource

    monkeypatch.setattr(config, 'API_KEY', '')
    store = Store(tmp_path / 'revoked-inbox.sqlite3')
    channel = HiklinkSource(store)
    work = EmployeeWork(store, Business(store), None)
    work.hik_source = channel
    service = EmployeeService(store, work, channel, defaults=default_rules())
    for index, before_skip in enumerate((False, True)):
        channel.set_contact('chenxi', True)
        msg = channel.send('chenxi', 'dm-chenxi', '北京出差住宿标准是多少？', 'in-' + str(index))['message']
        asyncio.run(service.discover())  # 自动任务已入员工库
        channel.set_contact('chenxi', False)
        if before_skip:
            channel.forward('wuxia', 'dm-chenxi', msg['id'])
        asyncio.run(service.tick())
        assert not any(m['reply_to_id'] == msg['id'] for m in channel.messages('wuxia', 'dm-chenxi'))
        channel.forward('wuxia', 'dm-chenxi', msg['id'])
        asyncio.run(service.tick())
        channel.forward('wuxia', 'dm-chenxi', msg['id'])
        asyncio.run(service.tick())
        answers = [m for m in channel.messages('wuxia', 'dm-chenxi') if m['reply_to_id'] == msg['id']]
        assert len(answers) == 1 and '600' in answers[0]['content']
