from datetime import datetime

import pytest

from employee_rules import ZONE, due_slot, matching, parse_rule


@pytest.mark.parametrize(('query', 'days', 'hour', 'minute'), [
    ('每周一、三、五下午三点半汇总我的待报销', [0, 2, 4], 15, 30),
    ('每周一和每周四上午九点十五分整理待办', [0, 3], 9, 15),
    ('每星期二至星期五 16:45 汇总待审批', [1, 2, 3, 4], 16, 45),
    ('每周一三五晚上八点汇总我的工作事项', [0, 2, 4], 20, 0),
    ('每周一三点汇总待办', [0], 3, 0),
    ('工作日整理报销', [0, 1, 2, 3, 4], 9, 0),
    ('每日 00:20 整理报销', list(range(7)), 0, 20),
    ('每天中午十二点整理待办', list(range(7)), 12, 0),
])
def test_preview_matches_scheduled_slots(query, days, hour, minute):
    rule = parse_rule(query)
    assert rule['schedule'] == {'weekdays': days, 'hour': hour, 'minute': minute, 'timezone': 'Asia/Shanghai'}
    assert f'{hour:02}:{minute:02}' in rule['trigger']
    for index in range(7):
        now = datetime(2026, 12, 7 + index, hour, minute, tzinfo=ZONE)
        assert bool(due_slot(rule, now)) == (index in days)


@pytest.mark.parametrize(('query', 'cents', 'below', 'at', 'above'), [
    ('审批金额超过1万元时提醒我', 1000000, False, False, True),
    ('金额至少 5,000.50 元的报销被退回时提醒我', 500050, False, True, True),
    ('金额在3000元以内的审批提醒我', 300000, True, True, False),
    ('审批金额不超过两千元时提醒我', 200000, True, True, False),
    ('审批金额低于500元提醒我', 50000, True, False, False),
    ('审批金额不小于500元提醒我', 50000, False, True, True),
    ('审批金额≥5000元提醒我', 500000, False, True, True),
])
def test_money_condition_controls_runtime_not_only_preview(query, cents, below, at, above):
    rule = {**parse_rule(query), 'status': 'enabled'}
    assert rule['condition']['amountCents'] == cents
    assert [bool(matching([rule], rule['eventType'], value)) for value in (cents - 1, cents, cents + 1)] == [below, at, above]
    assert not matching([rule], rule['eventType'], None)


@pytest.mark.parametrize('query', [
    '每周五下午汇总待办', '每周五下班前汇总待办', '每周三不定时汇总待办',
    '每周一上午九点和周五下午三点汇总待办', '每天10点左右汇总报销', '每周五15:90汇总报销',
    '每周五汇总超过3000元的报销', '审批金额约5000元时提醒我',
    '审批超过五天提醒我', '审批金额超过100美元时提醒我', '审批金额大于300且小于600元时提醒我',
    '审批金额超过1.234元提醒我', '大额报销被退回时提醒我',
    '每周一上午十点把待报销汇总发邮件给我', '每周三下午三点汇总待办发给陈晓',
    '报销退回时提醒王丽', '每天九点定时提交报销', '每周二为待审批单支付',
    '每周四汇总待办并打款', '每周三上午九点生成报销草稿', '报销被退回时生成分析报告',
    '每周三上午九点生成上周的差旅费用分析报告',
    '审批金额超过3000元且只看研发部时提醒我', '明天下午四点汇总审批待办',
    '汇总每天的待审批并一键通过', '报销被退回时只提醒我，不要准备草稿',
])
def test_unsupported_or_incomplete_requests_require_clarification(query):
    with pytest.raises(ValueError):
        parse_rule(query)


def test_default_returned_and_policy_rules_remain_available():
    assert parse_rule('我的报销被退回时提醒我')['eventType'] == 'returned'
    manual = parse_rule('私聊咨询差标时先拟回复，请我核对')
    assert manual['action'] == '先拟回复，请我核对'
    assert manual['destination'] == '你的小智'
    assert parse_rule('差标咨询不要自动回复')['action'] == '先拟回复，请我核对'
    assert parse_rule('行程结束时准备报销草稿')['eventType'] == 'trip-end'


def test_rejected_rule_edit_leaves_active_version_unchanged(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    import config
    from store import Store

    monkeypatch.setattr(config, 'API_KEY', '')
    monkeypatch.setattr(config, 'DATA_DIR', tmp_path / 'default')
    from server import create_app
    with TestClient(create_app(Store(tmp_path / 'rules.sqlite'))) as client:
        url = '/api/local/employee/rules'
        original = client.post(url + '/preview', json={'text': '每周一、三下午三点汇总待报销'}).json()['rule']
        enabled = client.post(url + '/' + original['id'] + '/action',
                              json={'action': 'enable', 'version': original['version']}).json()['rule']
        rejected = client.post(url + '/preview', json={'text': '每周三下午给经理发报销汇总邮件',
                               'ruleId': enabled['id'], 'version': enabled['version']})
        assert rejected.status_code == 422 and '接收位置' in rejected.json()['message']
        state = client.get('/api/local/employee/state').json()
        actual = next(rule for rule in state['rules'] if rule['id'] == enabled['id'])
        assert actual['text'] == original['text'] and actual['version'] == enabled['version']
        assert actual['status'] == 'enabled' and not actual.get('pendingPreview')
