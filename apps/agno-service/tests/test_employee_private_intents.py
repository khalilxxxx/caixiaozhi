import asyncio
from datetime import date

import pytest

import config
from employee_intents import infer_intent


@pytest.mark.parametrize(('text', 'expected'), [
    ('12月12日一起看电影吧', 'ignore'),
    ('我明天出发，周一返程，供你参考', 'ignore'),
    ('我和小李一起去北京出差', 'ignore'),
    ('他下周的出差取消了', 'ignore'),
    ('电影改到上海拍了', 'ignore'),
    ('报销款已经到账，谢谢', 'ignore'),
    ('报销分析报告我已经看过了', 'ignore'),
    ('听说他们把下周出差取消了', 'ignore'),
    ('明天聚餐取消了', 'ignore'),
    ('你要取消这次出差吗？', 'ignore'),
    ('这次出差不用取消', 'ignore'),
    ('我得去北京出差，吴侠你不用来', 'ignore'),
    ('我得改到12月9日出发，你不用来', 'ignore'),
    ('我们这次出差取消了', 'cancel'),
    ('一起去上海出差吧', 'trip'),
    ('确定 12 月 8 日出发', 'change'),
])
def test_private_travel_subject_and_scope(monkeypatch, text, expected):
    monkeypatch.setattr(config, 'API_KEY', '')
    intent = asyncio.run(infer_intent(text, True, [], date(2026, 12, 4)))
    assert intent.kind == expected
    if expected == 'change':
        assert intent.day == '2026-12-08'


@pytest.fixture
def assistant(tmp_path, monkeypatch):
    from business import Business
    from employee_work import EmployeeWork
    from store import Store

    monkeypatch.setattr(config, 'API_KEY', '')
    store = Store(tmp_path / 'work.sqlite')
    return EmployeeWork(store, Business(store), None)


@pytest.mark.parametrize(('text', 'answer'), [
    ('不要帮我创建报销草稿', '已停止'),
    ('先别填写我的出差申请', '已停止'),
    ('撤销这笔报销', '核对原单'),
    ('这笔报销是什么', '单号'),
    ('看看这个报销单的进度', '单号'),
    ('这笔报销什么时候到账', '单号'),
    ('报销需要哪些材料', '差旅费用管理办法'),
    ('去北京出差报销需要哪些材料', '入住期间'),
    ('怎么申请出差', '行程日期'),
    ('我不是要创建报销单，只想查一下这笔的进度', '单号'),
    ('我明天准备去上海出差', '你想查询'),
    ('可以新建报销草稿吗', '你想查询'),
    ('我已准备一份费用报销草稿', '你想查询'),
    ('我还没有创建报销单', '你想查询'),
])
def test_owner_questions_and_negations_keep_business_drafts_unchanged(assistant, text, answer):
    before = assistant.store.get_state()['data']['submissions']
    result = asyncio.run(assistant.message(text, 'work1', [], []))
    assert 'item' not in result and 'rule' not in result
    assert answer in result['text']
    assert assistant.store.get_state()['data']['submissions'] == before


@pytest.mark.parametrize(('text', 'kind'), [
    ('帮我建一份费用报销草稿', 'expense'),
    ('我要报销', 'expense'),
    ('帮我新建一份报销单，不用提交', 'expense'),
    ('帮我写一份出差申请', 'travel'),
    ('我要去上海出差', 'travel'),
    ('请新建一份去北京的出差申请', 'travel'),
    ('能帮我准备一份上海出差申请吗', 'travel'),
])
def test_owner_explicitly_requests_draft(assistant, text, kind):
    result = asyncio.run(assistant.message(text, 'work1', [], []))
    draft = assistant.business.get_draft(result['item']['ref']['id'])['draft']
    assert (draft['type'], draft['status']) == (kind, 'draft')


def test_ask_or_decline_followup_does_not_patch_existing_draft(assistant):
    created = asyncio.run(assistant.message('帮我写一份上海出差申请', 'create', [], []))['item']
    original = assistant.business.get_draft(created['ref']['id'])['draft']
    history = [{'itemId': created['id']}]
    for text in ('是不是12月8日出发？', '不要帮我改到12月8日出发', '这份出差申请是什么？'):
        result = asyncio.run(assistant.message(text, 'followup', [created], [], history))
        assert 'item' not in result
        assert assistant.business.get_draft(created['ref']['id'])['draft'] == original
    assert original['title'] in result['text']


def test_owner_lookup_reads_only_own_document(assistant):
    from employee_demo_data import install_examples
    install_examples(assistant.store)
    own = asyncio.run(assistant.message('这笔报销 BX-WX-20261202 是什么', 'own', [], []))
    other = asyncio.run(assistant.message('查询这笔报销 EX-20261116-018', 'other', [], []))
    assert 'BX-WX-20261202' in own['text']
    assert '林悦' not in other['text'] and '未找到' in other['text']


def test_model_cannot_turn_ambiguous_query_into_draft(assistant, monkeypatch):
    import employee_intents
    async def unintended_draft(_text, _history):
        return employee_intents.Instruction(task='draft', instruction='准备报销草稿')
    monkeypatch.setattr(config, 'API_KEY', 'test')
    monkeypatch.setattr(employee_intents, 'interpret_instruction', unintended_draft)
    before = assistant.store.get_state()['data']['submissions']
    result = asyncio.run(assistant.message('刚才那件事呢', 'model', [], []))
    assert 'item' not in result and '明确' in result['text']
    assert assistant.store.get_state()['data']['submissions'] == before



def test_city_cannot_select_lodging_policy_by_itself(assistant):
    from employee_intents import get_clause
    taxi = get_clause(assistant.business, '北京出差，报销打车费需要什么材料？', '北京')
    assert '材料要求' in taxi['clause'] and '600' not in taxi['quote']
    from hiklink_sim import HiklinkSource
    channel = HiklinkSource(assistant.store)
    assistant.hik_source = channel
    channel.send('chenxi', 'dm-chenxi', '北京出差，报销打车费需要什么材料？', 'taxi')
    event, = channel.pending_events()
    asyncio.run(assistant.hik(event, 'taxi', [], []))
    original, reply = channel.messages('chenxi', 'dm-chenxi')
    assert reply['reply_to_id'] == original['id'] and '材料要求' in reply['content']
    assert '600' not in reply['content']
    assert get_clause(assistant.business, '北京出差，报销打车费的限额是多少？', '北京') is None
    assert get_clause(assistant.business, '北京', '北京', context=['打车的目的地是哪个城市？']) is None
    answer = get_clause(assistant.business, '北京', '北京', context=['酒店一晚上限是多少？', '请补充目的地。'])
    assert '住宿费用' in answer['clause'] and '600' in answer['quote']


def test_short_city_follows_only_a_lodging_consultation(monkeypatch):
    monkeypatch.setattr(config, 'API_KEY', '')
    day = date(2026, 12, 4)
    assert asyncio.run(infer_intent('北京', None, ['打车去哪个城市？'], day)).kind == 'ignore'
    assert asyncio.run(infer_intent('北京', None, ['酒店一晚上限是多少？', '请补充目的地。'], day)).kind == 'policy'
