import pytest
from hiklink_sim import HiklinkSource
from store import Store


def test_private_delivery_replay_and_revocation(tmp_path):
    source = HiklinkSource(Store(tmp_path / 'work.db'))
    source.set_contact('chenxi', True)
    posted = source.send('chenxi', 'dm-chenxi', '北京住宿标准是多少', 'same')
    assert source.send('chenxi', 'dm-chenxi', '北京住宿标准是多少', 'same') == posted
    event, = source.pending_events()
    assert event['message_id'] == posted['message']['id']
    with pytest.raises(ValueError):
        source.messages('linyue', 'dm-chenxi')
    source.set_contact('chenxi', False)
    args = dict(thread_id='dm-chenxi', message_id=event['message_id'], content='制度答复', idempotency_key='answer')
    with pytest.raises(ValueError):
        source.reply(**args, require_authorized=True)
    delivery = source.reply(**args)
    assert source.reply(**args) == delivery
    assert len(source.messages('wuxia', 'dm-chenxi')) == 2
    source.finish_event(event['id'])
    assert not source.pending_events()


def test_forward_status_scope_and_retry_key(tmp_path):
    source = HiklinkSource(Store(tmp_path / 'work.db'))
    first = source.send('linyue', 'dm-linyue', '这笔费用怎么报？', 'm1')['message']['id']
    second = source.send('linyue', 'dm-linyue', '上海住宿费有上限吗？', 'm2')['message']['id']
    response = source.forward('wuxia', 'dm-linyue', first, 'request1')
    assert source.forward('wuxia', 'dm-linyue', first, 'request1') == response
    with pytest.raises(ValueError, match='已关联其他消息'):
        source.forward('wuxia', 'dm-linyue', second, 'request1')
    renewed = HiklinkSource(source.store)
    assert [m['forwarded'] for m in renewed.messages('wuxia', 'dm-linyue')] == [True, False]
    assert all('forwarded' not in m for m in renewed.messages('linyue', 'dm-linyue'))
    assert len(renewed.pending_events()) == 1


def test_agent_context_includes_only_assigned_messages(tmp_path):
    source = HiklinkSource(Store(tmp_path / 'work.db'))
    source.set_contact('chenxi', False)
    source.send('chenxi', 'dm-chenxi', '未委托给小智的私聊', 'pre')
    source.send('wuxia', 'dm-chenxi', '吴侠的私人答复', 'self')
    source.set_contact('chenxi', True)
    first = source.send('chenxi', 'dm-chenxi', '这次出差住宿标准是多少？', 'one')['message']['id']
    assert source.context_before('dm-chenxi', first) == []
    source.reply(thread_id='dm-chenxi', message_id=first, content='请补充目的地。', idempotency_key='clarify')
    second = source.send('chenxi', 'dm-chenxi', '北京', 'two')['message']['id']
    assert source.context_before('dm-chenxi', second) == ['这次出差住宿标准是多少？', '请补充目的地。']
    source.set_contact('chenxi', False)
    third = source.send('chenxi', 'dm-chenxi', '请帮我看这条', 'three')['message']['id']
    source.forward('wuxia', 'dm-chenxi', third)
    assert source.context_before('dm-chenxi', third) == []


def test_channel_receipts_only_confirm_committed_local_delivery(tmp_path):
    source = HiklinkSource(Store(tmp_path / 'receipts.db'))
    sent = source.send('chenxi', 'dm-chenxi', '消息一', 'one')
    original = sent['message']['id']
    with pytest.raises(ValueError, match='其他消息'):
        source.send('chenxi', 'dm-chenxi', '改过的消息', 'one')
    assert source.receipt_for('one') is None  # 机器人回执与本人的发送编号隔离
    with pytest.raises(ValueError, match='原私聊消息不存在'):
        source.reply(thread_id='dm-linyue', message_id=original, content='错误线程', idempotency_key='wrong')
    assert source.receipt_for('wrong') is None
    source.send('wuxia', 'dm-chenxi', '本人回答', 'self')
    delivery = source.reply(thread_id='dm-chenxi', message_id=original, content='机器人回答',
                            idempotency_key='reply', require_authorized=True)
    source.set_contact('chenxi', False)
    assert source.reply(thread_id='dm-chenxi', message_id=original, content='机器人回答',
                        idempotency_key='reply', require_authorized=True) == delivery
    assert delivery['receipt']['channel'] == 'hiklink_sim'
    assert delivery['receipt']['message_id'] == delivery['message']['id']
    assert delivery['message']['reply_to_id'] == original
    assert HiklinkSource(source.store).receipt_for('reply') == delivery
    assert [event['message_id'] for event in source.pending_events()] == [original]
