import asyncio
from datetime import date
import pytest

import config
from business import Business, BusinessError
from employee_work import EmployeeWork
from store import Store


def run(value):
    return asyncio.run(value)


class Channel:
    def __init__(self):
        self.sent = {}

    def receipt_for(self, key):
        return self.sent.get(key)

    def reply(self, *, thread_id, message_id, content, idempotency_key, require_authorized=False):
        return self.sent.setdefault(idempotency_key, {'receipt': {'id': 'receipt-' + message_id,
            'channel': 'hiklink_sim', 'thread_id': thread_id, 'delivered_at': '2026-12-04T09:00:00Z'}})


@pytest.fixture
def work(tmp_path, monkeypatch):
    monkeypatch.setattr(config, 'API_KEY', '')
    store = Store(tmp_path / 'employee.sqlite3')
    work = EmployeeWork(store, Business(store), None)
    work.hik_source = Channel()
    return work


def inbound(work, text, key='1', items=()):
    event = {'id': key, 'trigger': 'authorized', 'thread_id': 'dm-chenxi', 'message_id': key,
             'sender_id': 'chenxi', 'sender_name': '陈曦', 'content': text, 'created_at': '2026-12-04T06:00:00Z'}
    return run(work.hik(event, key, items, []))


def test_private_chat_filters_and_preserves_evidence(work):
    assert not inbound(work, '周末一起看电影吧')
    assert not inbound(work, '我不去北京出差了')
    assert not inbound(work, '听说他们下周去北京出差')
    policy = inbound(work, '北京出差住宿标准是多少？')['item']
    assert policy['status'] == 'archived' and '600' in policy['summary']
    assert policy['result']['receipt']['id'] == 'receipt-1'
    review = inbound(work, '我的酒店费用超标了可以直接报吗？', '2')['item']
    assert review['status'] == 'attention' and review['action'] == 'reply'
    assert len(work.hik_source.sent) == 1
    done = run(work.action(review, 'reply', '请附专项说明，由财务核对。', 'action-1'))['item']
    assert done['status'] == 'archived' and len(work.hik_source.sent) == 2


def test_trip_creates_one_business_draft_and_follows_up(work):
    a = inbound(work, '下周一起去北京出差吧')['item']
    b = inbound(work, '下周一起去北京出差吧')['item']
    assert a['ref'] == b['ref']
    draft = work.business.get_draft(a['ref']['id'])['draft']
    assert draft['applicant'] == '吴侠' and draft['legs'][0]['arrivalCity'] == '北京'
    assert not draft['legs'][0]['departureDate']
    assert draft['legs'][0]['arrivalDate'] == ''
    assert isinstance(draft['legs'][0]['transport'], str)
    c = inbound(work, '确定12月8日出发', '2', [a])['item']
    assert c['id'] == a['id']
    assert work.business.get_draft(c['ref']['id'])['draft']['legs'][0]['departureDate'] == '2026-12-08'


def test_rule_preview_and_business_scope(work):
    rule = run(work.preview('每周五下午三点汇总我的待报销事项'))
    assert rule['eventType'] == 'schedule' and rule['schedule']['hour'] == 15
    assert rule['schedule']['weekdays'] == [4]
    returned = run(work.preview('我的报销被退回时提醒我'))
    assert returned['eventType'] == 'returned'
    with pytest.raises(ValueError):
        run(work.preview('每秒帮我自动批准所有报销'))
    updates = run(work.background([], [], []))
    assert any(e.get('item', {}).get('ref', {}).get('type') == 'approval' for e in updates)
    assert 'EX-20261116-018' not in str(updates)  # 林悦的退回件不能推给吴侠


def test_completed_trip_and_returned_expense_use_native_documents(work):
    from employee_demo_data import install_examples
    install_examples(work.store)
    updates = run(work.background([], [], []))
    cases = [change['job']['payload'] for change in updates if change.get('job')]
    cases = {p['event']: p for p in cases}
    trip = run(work.run_rule(cases['trip-end'], 'test-trip', [], []))['item']
    assert work.business.get_draft(trip['ref']['id'])['draft']['applicationId'] == 'TA-WX-20261201'
    returned = run(work.run_rule(cases['returned'], 'test-return', [], []))['item']
    draft = work.business.get_draft(returned['ref']['id'])['draft']
    assert draft['type'] == 'personal' and draft['expenses'][0]['amount'] == '82.00'
    assert draft['returnedDocumentId'] == 'BX-WX-20261202'
    assert draft['expenses'][0]['transport'] == '出租车'
    with pytest.raises(BusinessError) as exc:
        work.business.submit_draft(draft['id'], draft['version'], 'empty-proof')
    assert any(issue['path'] == 'files' for issue in exc.value.details['check']['issues'])
    files = [{'id': 'uploaded-proof', 'name': '交通发票.pdf', 'type': 'application/pdf', 'size': 80}]
    draft = work.business.update_draft(draft['id'], {'files': files})['draft']
    with pytest.raises(BusinessError):
        work.business.submit_draft(draft['id'], draft['version'], 'missing-upload')
    work.store.add_file(files[0], 'uploaded-proof.pdf')
    result = work.business.submit_draft(draft['id'], draft['version'], 'round-trip-submit')
    assert result['receipt']['businessId'] == 'BX-WX-20261202'
    assert result['document']['sourceStatus'] == '已补件受理'
    changes = run(work.background([returned], [], []))
    archive = next(change['item'] for change in changes if change.get('key') == 'closed/' + returned['id'])
    assert archive['status'] == 'archived'
    assert archive['result']['receipt']['id'] == result['receipt']['id']
    assert archive['result']['businessRecord']['sourceStatus'] == '已补件受理'
    assert archive['result']['businessRecord']['version'] == 2


def test_report_uses_period_and_real_business_coverage(work):
    from employee_work import report_for
    report = report_for('帮我整理研发部上月的差旅分析', date(2026, 12, 4))
    assert report['title'] == '2026 年 11 月研发部差旅分析'
    assert any(m['id'] == 'travelAmount' and m['value'] > 0 for m in report['metrics'])
    assert '不完整' in report['summary']
    with pytest.raises(ValueError):
        report_for('汇总研发部本月差旅', date(2026, 12, 4))


def test_return_date_updates_return_leg_only(work):
    item = inbound(work, '下周一起去北京出差')['item']
    inbound(work, '确定12月8日出发', '2', [item])
    inbound(work, '12月10日返程', '3', [item])
    legs = work.business.get_draft(item['ref']['id'])['draft']['legs']
    assert legs[0]['departureDate'] == '2026-12-08'
    assert legs[-1]['isReturn'] and legs[-1]['departureDate'] == '2026-12-10'
    assert legs[-1]['arrivalCity'] == '杭州'


def test_reopening_older_employee_draft_completes_native_fields(work):
    item = inbound(work, '下周一起去北京出差')['item']
    draft_id = item['ref']['id']
    def simulate_previous_release(state):
        draft = state['data']['submissions']['drafts'][draft_id]
        draft['legs'][0].pop('arrivalDate')
        draft['legs'][0]['transport'] = '火车'
    work.store.mutate(simulate_previous_release)
    draft = Business(Store(work.store.path)).get_draft(draft_id)['draft']
    assert draft['legs'][0]['arrivalDate'] == ''
    assert draft['legs'][0]['transport'] == '火车'


def test_manual_hiklink_handoff_records_progress_without_sending_a_reply(work):
    item = inbound(work, '我的酒店费用超标了可以直接报吗？')['item']
    owned = run(work.action(item, 'takeover', '', 'takeover'))['item']
    assert owned['status'] == 'active'
    note = run(work.action(owned, 'note', '已同陈曦电话确认住宿日期。', 'note'))['item']
    assert note['status'] == 'active' and '电话' in note['history'][0]['text']
    done = run(work.action(note, 'finish', '双方已核对，陈曦已补齐材料。', 'finish'))['item']
    assert done['status'] == 'archived' and '已补齐材料' in done['result']['handlingNote']
    assert not work.hik_source.sent


def test_resubmitted_approval_keeps_the_prior_archive_separate(work):
    change = next(c for c in run(work.background([], [], [])) if c.get('item', {}).get('ref', {}).get('type') == 'approval')
    first = change['item']
    doc_id = first['ref']['id']
    def resubmit(state):
        data = state['data']
        doc = next(d for d in data['auditDocuments'] if d['id'] == doc_id)
        data.setdefault('handledWorkDocuments', {})[doc_id] = {
            'decision': {'decision': 'return', 'fromVersion': int(first['origin']['version'])}}
        doc['version'] = int(first['origin']['version']) + 2
    work.store.mutate(resubmit)
    second = next(c['item'] for c in run(work.background([], [], []))
                  if c.get('item', {}).get('ref') == first['ref'])
    assert second['id'] != first['id'] and second['status'] == 'attention'
    assert not any(c['key'] == 'closed/' + second['id'] for c in run(work.background([second], [], [])))
