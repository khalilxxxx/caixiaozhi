"""吴侠的数字员工。外部回复、草稿和业务结果均由相应的本地业务服务产生。"""
import config
import asyncio
from calendar import monthrange
from datetime import date, datetime, timedelta
import re
import json

from business import draft_snapshot_token
from business_analytics import business_options, query_board
from employee_applications import OWNER, find_changes, prepare_application, stable
from employee_intents import (DOCUMENT_KIND, LOOKUP, POLICY_QUESTION, STOP_DRAFT, draft_instruction,
                              explicit_day, get_clause, infer_intent, named_city)
from document_search import DOCUMENT_NUMBER
from employee_rules import ZONE, default_rules, matching, parse_rule


def history(kind, text, at=None):
    return {'kind': kind, 'text': text, **({'at': at} if at else {})}


def closed(item, summary, result, entries):
    return {**item, 'status': 'archived', 'summary': summary, 'result': result, 'history': entries}


def report_for(text, today):
    options = business_options()
    ids = [d['id'] for d in options['departments'] if d['name'] in text]
    if not ids and (requested := re.search(r'([\u4e00-\u9fff]{2,5}部)(?:门)?(?:上|本|的|[0-9])', text)):
        if requested[1] not in ('全部', '各部'):
            raise ValueError('当前席位没有这个部门的分析权限，或部门名称不明确。')
    ids = ids or options['defaultScope']['departmentIds']
    month = re.search(r'(?:(20\d\d)年)?(1[0-2]|0?[1-9])月', text)
    if month:
        start = date(int(month[1] or today.year), int(month[2]), 1)
    elif re.search(r'上(?:个)?月', text):
        start = (today.replace(day=1) - timedelta(days=1)).replace(day=1)
    else:
        start = today.replace(day=1)
    end = start.replace(day=monthrange(start.year, start.month)[1])
    system = 'travel' if re.search('出差|差旅', text) else 'expense'
    board = query_board(system, start.isoformat(), end.isoformat(), ids)
    title = f"{start.year} 年 {start.month} 月{board['departmentLabel']}{'差旅' if system == 'travel' else '费用'}分析"
    coverage = board['coverage']
    if board['coverageStatus'] == 'outside':
        raise ValueError(f"当前台账覆盖 {coverage['startDate']} 至 {coverage['endDate']}，没有所选期间的可用数据。")
    summary = '，'.join(f"{m['label']} {m['value']:,}{m['unit']}" for m in board['metrics']) + '。'
    if board['coverageStatus'] == 'partial':
        summary += f"台账仅覆盖 {coverage['startDate']} 至 {coverage['endDate']}，本期数据不完整。"
    return {'title': title, 'summary': summary, 'source': board['source'], 'period': f'{start} 至 {end}',
            'metrics': board['metrics'], 'coverage': coverage}


class EmployeeWork:
    def __init__(self, store, business, runtime):
        self.store, self.business, self.runtime = store, business, runtime
        self.hik_source = None
        with store.connect() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS employee_reply_intents (
                owner_id TEXT NOT NULL, request_key TEXT NOT NULL, snapshot TEXT NOT NULL,
                PRIMARY KEY(owner_id,request_key))""")
        self._scan = None

    @property
    def channel(self):
        if self.hik_source is None:
            from hiklink_sim import HiklinkSource
            self.hik_source = HiklinkSource(self.store)
        return self.hik_source

    def recovered_reply(self, key):
        delivery = self.channel.receipt_for(key)
        if not delivery:
            return None
        with self.store.connect() as db:
            row = db.execute('SELECT snapshot FROM employee_reply_intents WHERE owner_id=? AND request_key=?',
                             (OWNER['id'], key)).fetchone()
        if row:
            change = json.loads(row[0])
            change['item']['result']['receipt'] = delivery['receipt']
            return change
        return None

    def deliver_reply(self, key, origin, change, require_authorized=False):
        recovered = self.recovered_reply(key)
        if recovered:
            return recovered
        # 固定发出前的制度依据、原问题与产物；进程中断时由已送达回执恢复同一份归档。
        with self.store.connect() as db:
            db.execute('INSERT OR IGNORE INTO employee_reply_intents VALUES(?,?,?)',
                       (OWNER['id'], key, json.dumps(change, ensure_ascii=False)))
            frozen = json.loads(db.execute('SELECT snapshot FROM employee_reply_intents WHERE owner_id=? AND request_key=?',
                                           (OWNER['id'], key)).fetchone()[0])
        reply = frozen['item']['result']['reply']
        if reply != change['item']['result']['reply']:
            raise ValueError('原回复尚无送达回执，内容已有变化，请重新核对。')
        delivery = self.channel.reply(thread_id=origin['threadId'], message_id=origin['messageId'],
                                      content=reply, idempotency_key=key, require_authorized=require_authorized)
        frozen['item']['result']['receipt'] = delivery['receipt']
        return frozen

    async def preview(self, text):
        return parse_rule(text)

    async def background(self, items, rules, contacts):
        now = datetime.now(ZONE)
        with self.store.connect() as db:
            revision = db.execute('SELECT revision FROM workspace WHERE id=1').fetchone()[0]
        marker = (revision, now.strftime('%Y%m%d%H%M'), tuple((r['id'], r.get('version'), r.get('status')) for r in rules),
                  tuple((i['id'], i.get('version'), i.get('status')) for i in items))
        if self._scan and self._scan[0] == marker:
            return self._scan[1]
        changes = await asyncio.to_thread(find_changes, self.business, items, rules, now)
        self._scan = (marker, changes)
        return changes

    async def run_rule(self, payload, request_id, items, rules):
        if payload['event'] != 'schedule':
            return prepare_application(self.business, payload, rules or default_rules())
        rule = next((r for r in rules if r['id'] == payload['ruleId'] and r['status'] == 'enabled'), None)
        if not rule:
            return {}
        day = datetime.fromisoformat(payload['slot']).date()
        if rule.get('mode') == 'board':
            result = report_for(rule['text'], day)
        else:
            result = self.inbox(rule['text'], items)
        title = result.get('title', '工作摘要')
        return {'text': result['summary'], 'item': {'id': stable('schedule', request_id), 'source': 'custom',
                'status': 'archived', 'title': title, 'summary': result['summary'], 'result': result,
                'origin': {'ruleId': rule['id'], 'slot': payload['slot']},
                'history': [history('schedule', rule['text']), history('result', result['summary'])]}}

    def inbox(self, text, items):
        active = [i for i in items if i['status'] != 'archived']
        if '报销' in text:
            active = [i for i in active if '报销' in i['title'] or '报销' in i.get('summary', '')]
        if '审批' in text or '待审' in text:
            active = [i for i in active if (i.get('ref') or {}).get('type') == 'approval']
        summary = f'共有 {len(active)} 件待跟进工作。'
        if active:
            summary += '\n' + '\n'.join('· ' + i['title'] for i in active[:8])
        return {'title': '个人工作摘要', 'summary': summary, 'items': [{'title': i['title'], 'status': i['status']} for i in active]}

    def trip(self, text, key, intent, existing=None):
        if existing:
            draft = self.business.get_draft(existing['ref']['id'])['draft']
            if draft['status'] != 'draft':
                return None
            legs = draft.get('legs') or []
            outbound = next((leg for leg in legs if not leg.get('isReturn')), {})
            returning = bool(re.search(r'返程|回程|返回|回杭州', text))
            before = next((leg for leg in legs if leg.get('isReturn')), {}) if returning else outbound
            patch = {'id': before.get('id') or stable('leg', draft['id'] + ('/return' if returning else '/out'))}
            if returning and not before:
                patch.update(isReturn=True, departureCity=outbound.get('arrivalCity', ''),
                             arrivalCity=outbound.get('departureCity', ''))
            if intent.city and (not returning or not before):
                patch['arrivalCity'] = intent.city
            if intent.day:
                date_field = 'arrivalDate' if re.search(r'抵达|到达', text) and not re.search(r'出发|返程', text) else 'departureDate'
                patch[date_field] = intent.day
            if any(before.get(k) != v for k, v in patch.items()):
                self.business.update_agent_draft(draft['id'], {'legs': [patch]}, draft_snapshot_token(draft))
            return draft['id']
        leg = {'id': stable('leg', key), 'arrivalCity': intent.city, 'departureDate': intent.day}
        return self.business.new_draft('travel', instance_id=stable('travel', key), employee=OWNER,
            initial={'title': (intent.city or '') + '出差申请', 'purpose': '', 'legs': [leg]})['draft']['id']

    async def hik(self, event, request_id, items, rules):
        text = event['content'].strip()
        thread, message = event['thread_id'], event['message_id']
        day = datetime.fromisoformat(event['created_at']).astimezone(ZONE).date()
        related = [i for i in items if i.get('origin', {}).get('threadId') == thread]
        trips = [i for i in related if i['status'] != 'archived' and (i.get('ref') or {}).get('type') == 'draft']
        previous = max(trips, key=lambda i: i.get('updatedAt', '')) if trips else None
        context = self.channel.context_before(thread, message) if hasattr(self.channel, 'context_before') else []
        intent = await infer_intent(text, previous, context, day)
        if intent.kind == 'ignore':
            if event.get('trigger') == 'forwarded':
                return {'text': '已查看你转交的消息，尚未识别到明确的财务工作。可以在这里说明需要我处理什么。'}
            return {}
        origin = {'threadId': thread, 'messageId': message, 'senderName': event['sender_name'], 'question': text}
        entries = [history('incoming', event['sender_name'] + '：' + text, event['created_at'])]
        item = {'id': stable('hik', message), 'source': 'hiklink', 'origin': origin, 'status': 'attention',
                'history': entries, 'title': event['sender_name'] + '的财务咨询'}
        if intent.kind in ('cancel', 'change') and not previous:
            return {}
        if intent.kind == 'cancel':
            summary = '对方提到取消出差，请核对现有草稿。'
            return {'text': summary, 'item': {**previous, 'summary': summary, 'history': entries,
                    'action': 'cancel-trip', 'actionLabel': '确认取消跟进'}}
        if intent.kind in ('trip', 'change'):
            if intent.kind == 'trip' and not intent.city:
                summary = '出差目的地还不明确，请核对私聊原文。'
                return {'text': summary, 'item': {**item, 'summary': summary, 'action': 'takeover', 'actionLabel': '自行接手'}}
            if previous and intent.kind == 'trip':
                current = self.business.get_draft(previous['ref']['id'])['draft']
                if re.search(r'另一次|另外|另一趟|下次|再去', text) or not any(leg.get('arrivalCity') == intent.city for leg in current.get('legs', [])):
                    previous = None
            draft_id = self.trip(text, message, intent, previous)
            if not draft_id:
                return {'text': '相关草稿已提交，请核对行程变更。', 'item': {**item, 'summary': text, 'action': 'takeover', 'actionLabel': '自行接手'}}
            title = self.business.get_draft(draft_id)['draft']['title']
            sender = event['sender_name']
            if previous:
                summary = f'{sender}补充了行程安排：“{text}”。我已更新《{title}》，请核对。'
            else:
                summary = f'{sender}希望与你安排出差：“{text}”。我已准备《{title}》草稿，请核对行程和事由。'
            return {'text': summary, 'item': {**item, 'id': previous['id'] if previous else item['id'], 'title': title,
                    'summary': summary, 'ref': {'type': 'draft', 'id': draft_id}, 'actionLabel': '核对出差申请',
                    'history': entries + [history('draft', summary)]}}
        clause = get_clause(self.business, text, intent.city or named_city(text), context=context)
        answer = (clause['quote'] + '\n依据：《' + clause['title'] + '》' + clause['clause'] + '（' + clause['version'] + '）。') if clause else ''
        policies = matching(rules or default_rules(), 'hik-policy')
        auto = policies and not any('核对' in rule['action'] for rule in policies)
        if intent.kind == 'policy' and answer and auto:
            result = {'reply': answer, 'basis': clause}
            change = {'silent': True, 'ruleIds': [r['id'] for r in policies],
                      'item': closed(item, answer, result, entries + [history('reply', '吴侠的小智：' + answer)])}
            return self.deliver_reply('employee-auto:' + message, origin, change, event.get('trigger') == 'authorized')
        if intent.kind == 'report':
            report = report_for(text, day)
            item['title'] = report['title']
            result = {**report, 'proposedReply': report['summary']}
        else:
            result = {'basis': clause, 'proposedReply': answer or '我先核对一下具体情况和适用的制度，再答复你。'}
        summary = f"请核对给{event['sender_name']}的答复。"
        return {'text': summary, 'ruleIds': [r['id'] for r in policies] if intent.kind == 'policy' else [],
                'item': {**item, 'summary': summary, 'action': 'reply', 'actionLabel': '核对回复', 'result': result}}

    async def action(self, item, action, text, request_id):
        if item['status'] == 'archived':
            raise ValueError('事项已归档。')
        allowed = item.get('action')
        result = dict(item.get('result') or {})
        if action == 'reply' and allowed == 'reply':
            reply = text.strip() or result['proposedReply']
            origin = item['origin']
            result.update(reply=reply)
            summary = '已回传给' + origin['senderName'] + '。'
            change = {'text': summary, 'item': closed(item, summary, result,
                      [history('confirmed', '吴侠确认回传'), history('reply', '吴侠的小智：' + reply)])}
            return self.deliver_reply('employee-confirmed:' + request_id, origin, change)
        if action == 'takeover' and allowed in ('reply', 'takeover'):
            return {'text': '已交由你跟进。', 'item': {**item, 'status': 'active', 'summary': '本人跟进中。',
                    'action': 'finish', 'actionLabel': '确认办结', 'history': [history('handoff', '吴侠接手办理')]}}
        if action == 'note' and item['status'] == 'active' and allowed == 'finish':
            note = text.strip()
            if not note:
                raise ValueError('请填写办理进展。')
            return {'text': '已记下你的办理进展。', 'item': {**item, 'summary': note,
                    'history': [history('note', '吴侠：' + note)]}}
        if action == allowed and action in ('finish', 'cancel-trip'):
            summary = text.strip() or ('本人已确认取消行程跟进，保留原草稿。' if action == 'cancel-trip' else '本人已确认办结。')
            if action == 'finish':
                result['handlingNote'] = summary
            return {'text': summary, 'item': closed(item, summary, result, [history('confirmed', '吴侠确认：' + summary)])}
        raise ValueError('当前状态不支持这项操作。')

    def document_answer(self, text, current):
        numbers = {value.upper() for value in DOCUMENT_NUMBER.findall(text.lower())}
        if numbers:
            data = self.store.get_state()['data']
            docs = [d for d in data.get('documents', []) if d['id'].upper() in numbers and
                    (d.get('applicantId') == OWNER['id'] or any(f.get('label') == '申请人' and
                     f.get('value') == OWNER['name'] for f in d.get('details', [])))]
            if docs:
                result = self.business.query_documents(document_ids=[d['key'] for d in docs])
                if result['unavailableSources']:
                    return {'text': '关联业务系统暂时不可用，请稍后再查。'}
                if result['items']:
                    return {'text': '\n'.join(d['title'] + '（' + d['id'] + '） · ' +
                                 (d.get('sourceStatus') or d.get('phaseLabel') or '状态待核对') for d in result['items'])}
            return {'text': '当前可查询的本人单据中未找到该编号，请核对单号。'}
        if current and current.get('ref', {}).get('type') == 'draft':
            draft = self.business.get_draft(current['ref']['id'])['draft']
            matches = ('报销' not in text or draft['type'] in ('expense', 'personal')) and (
                not re.search(r'出差申请|差旅申请', text) or draft['type'] == 'travel')
            if matches:
                label = '出差申请' if draft['type'] == 'travel' else '费用报销'
                state = '未提交草稿' if draft['status'] == 'draft' else current.get('summary', '请核对单据状态')
                return {'text': f"当前关联的是{label}《{draft['title']}》，{state}。"}
        return {'text': '请提供要查询的本人单号，或关联对应的工作事项。'}

    async def message(self, text, request_id, items, rules, context=None):
        original = text
        # 对上一条工作继续补充时，仅带入本人明确关联的当前事项。
        context = context or []
        previous_ref = next((m['itemId'] for m in reversed(context) if m.get('itemId')), None)
        current = next((i for i in items if i['id'] == previous_ref and i['status'] != 'archived'), None)
        stopped = STOP_DRAFT.search(text)
        policy = POLICY_QUESTION.search(text)
        inquiry = LOOKUP.search(text) and DOCUMENT_KIND.search(text)
        create_kind = draft_instruction(text)
        if not stopped and re.search(r'每周|每星期|每[天日]|工作日|每当|每次|自动提醒|退回时|(?:以后|今后).{0,24}(?:提醒|通知|跟进|汇总)', text):
            return {'text': '请核对这条工作规则，确认后生效。', 'rule': await self.preview(text)}
        if policy:
            if re.search(r'(?:怎么|如何)(?:申请出差|申请差旅|填写出差申请)', text):
                return {'text': '在智能提单中选择出差申请，填写出差事由、出发地、目的地与行程日期，核对后提交。'}
            clause = get_clause(self.business, text, named_city(text))
            return {'text': (clause['quote'] + '\n《' + clause['title'] + '》' + clause['clause'] + ' · ' + clause['version'])
                    if clause else '请补充适用城市或具体费用类型，我需要核对对应的制度条款。'}
        if inquiry and not re.search(r'跟到|跟踪|持续跟进', text):
            if re.search(r'这笔|这张|这份|这单|这个|本单|到账|是什么|什么意思|单号', text) or DOCUMENT_NUMBER.search(text.lower()):
                return self.document_answer(text, current)
            return {'text': self.inbox(text, items)['summary']}
        if stopped:
            if re.search(r'撤回|撤销|作废', text):
                return {'text': '撤回前需核对原单，请打开原工作事项或提供单号。'}
            return {'text': '已停止本次制单。' + ('已有草稿可在原工作事项中查看。' if current else '')}
        asks_question = re.search(r'[？?]|吗[。！!\s]*$|是否|能否|可否|为什么|如何|怎么', text)
        if current and current.get('ref', {}).get('type') == 'draft' and not (asks_question or create_kind) and re.search(r'改到|改去|改为|出发|确定.*[月日号]', text):
            source_draft = self.business.get_draft(current['ref']['id'])['draft']
            if source_draft.get('type') == 'travel' and source_draft['status'] == 'draft':
                from employee_intents import Intent
                day = explicit_day(text, datetime.now(ZONE).date())
                city = named_city(text)
                if day or city:
                    self.trip(text, request_id, Intent(kind='change', day=day, city=city), current)
                    summary = '已按补充内容更新原出差申请，请核对。'
                    return {'text': summary, 'item': {**current, 'summary': summary, 'history': [history('instruction', text)]}}
        now = datetime.now(ZONE)
        if re.search(r'有哪些|待办|我的工作|待报销|待审|进展|进度', text) and not re.search('跟到|跟踪', text):
            return {'text': self.inbox(text, items)['summary']}
        result, item = {}, {'id': stable('custom', request_id), 'source': 'custom', 'status': 'attention',
                            'history': [history('instruction', '吴侠：' + text)]}
        if re.search(r'分析|汇总|报告', text) and re.search(r'差旅|费用|报销', text):
            result = report_for(text, now.date())
            return {'text': result['summary'], 'item': closed({**item, 'title': result['title']}, result['summary'], result, item['history'] + [history('report', result['summary'])])}
        if re.search(r'跟到|跟踪|跟进|盯着|留意', text) and re.search(r'到账|支付', text):
            docs = self.store.get_state()['data'].get('documents', [])
            matches = [d for d in docs if d['id'] in text and (d.get('applicantId') == OWNER['id'] or
                       any(f.get('value') == OWNER['name'] and f.get('label') == '申请人' for f in d.get('details', [])))]
            if len(matches) != 1:
                return {'text': '请告诉我需要跟进到到账的本人单号，例如「跟到到账 单号」。'}
            doc = matches[0]
            return {'text': '我会跟进这笔单据的支付结果。', 'item': {**item, 'title': doc['title'], 'status': 'active',
                    'summary': '等待业务系统付款回执。', 'action': 'track-payment', 'origin': {'documentId': doc['id']}}}
        if create_kind:
            kind = create_kind
            from employee_intents import Intent
            city = named_city(text)
            if kind == 'travel':
                draft_id = self.trip(text, request_id, Intent(kind='trip', city=city, day=explicit_day(text, now.date())))
            else:
                draft_id = self.business.new_draft(kind, instance_id=stable(kind, request_id), employee=OWNER,
                            initial={'title': (city or '') + '费用报销'})['draft']['id']
            summary = '已准备未提交草稿，请核对后继续填写。'
            return {'text': summary, 'item': {**item, 'title': self.business.get_draft(draft_id)['draft']['title'],
                    'summary': summary, 'ref': {'type': 'draft', 'id': draft_id}, 'actionLabel': '核对草稿'}}
        if re.search(r'跟进|交办|记录|提醒我', text):
            return {'text': '已记录这项交办，办理结束后可确认办结。', 'item': {**item, 'title': text[:44], 'status': 'active',
                    'summary': text, 'action': 'finish', 'actionLabel': '确认办结'}}
        if config.API_KEY:
            from employee_intents import interpret_instruction
            command = await interpret_instruction(original, context)
            if command.task == 'clarify':
                return {'text': command.instruction}
            if command.task == 'rule':
                return {'text': '请核对规则预览，确认后启用。', 'rule': await self.preview(command.instruction)}
            if command.task == 'inbox':
                return {'text': self.inbox(command.instruction, items)['summary']}
            if command.task == 'report':
                r = report_for(command.instruction, now.date())
                return {'text': r['summary'], 'item': closed({**item, 'title': r['title']}, r['summary'], r, item['history'])}
            if command.task == 'policy':
                basis = get_clause(self.business, command.instruction, named_city(command.instruction))
                if basis:
                    return {'text': basis['quote'] + '\n《' + basis['title'] + '》' + basis['clause']}
            if command.task == 'draft':
                return {'text': '需要新建出差申请还是费用报销草稿？请明确需要我准备的单据。'}
        if DOCUMENT_KIND.search(text):
            return {'text': '你想查询哪笔单据，还是准备一份新的草稿？'}
        return {'text': '请告诉我具体单据、行程或需要汇总的数据。' if config.API_KEY
                else '这项工作需要进一步理解；当前未配置语义模型。已接入的制度查询、出差草稿和定时提醒仍可办理。'}
