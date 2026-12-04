"""把现有模拟业务接口的可核实变化投影为数字员工事项。"""
from datetime import datetime
from hashlib import sha256

from submission_defaults import EXPENSE_FIELDS
from employee_rules import ZONE, default_rules, due_slot, matching
from work_decisions import WORK_APPROVER

OWNER = {'id': 'local-wuxia', 'name': WORK_APPROVER}


def stable(prefix, value):
    return prefix + '-' + sha256(value.encode()).hexdigest()[:24]


def ready_to_reimburse(application, today):
    legs = application.get('legs') or []
    ends = [leg.get('arrivalDate') for leg in legs]
    return bool(ends and all(ends) and max(ends) < today.isoformat())


def find_changes(business, items, rules, now):
    data = business.store.get_state()['data']
    queue = business.query_work_inbox(employee=OWNER)
    by_doc = {d['id']: d for d in data.get('auditDocuments', [])}
    docs = {d['id']: d for d in data.get('documents', [])}
    existing = {i['id']: i for i in items}
    approval_items = {i['ref']['id']: i for i in items if i.get('ref', {}).get('type') == 'approval'
                      and i['status'] != 'archived'}
    rules = rules or default_rules()
    changes = []
    for entry in queue['approvals']:
        doc = by_doc[entry['id']]
        matches = matching(rules, 'approval', doc.get('amountCents'))
        if not matches:
            continue
        version = str(doc.get('version', 1))
        active = approval_items.get(doc['id'], {})
        if active.get('origin', {}).get('version') == version:
            continue
        # 再次送审有新的版本与办理记录，第一次办理的归档保持只读。
        event_key = 'approval-' + doc['id'] + '/' + version
        item_id = active.get('id') or stable('approval', event_key)
        summary = entry['reason']
        changes.append({'key': event_key, 'ruleIds': [r['id'] for r in matches],
                        'silent': sum('item' in c for c in changes) >= 3, 'text': f"《{doc['title']}》已流转到你，请核对预审结果并审批。",
                        'item': {'id': item_id, 'source': 'application', 'status': 'attention', 'title': doc['title'],
                                 'summary': summary, 'ref': {'type': 'approval', 'id': doc['id']},
                                 'origin': {'version': version, 'system': doc['system']},
                                 'actionLabel': '审批单据', 'priority': 0 if entry['category'] == 'attention' else 2}})
    for row in queue['returned']:
        doc = docs.get(row['id'])
        matches = matching(rules, 'returned', doc.get('amountCents')) if doc else []
        if not matches:
            continue
        key = 'returned-' + doc['id'] + '-' + str(doc.get('version', 1))
        if key not in existing:
            changes.append({'key': key, 'job': {'kind': 'rule', 'payload': {'event': 'returned', 'doc': doc['id'],
                                                                            'version': doc.get('version', 1),
                                                                            'ruleIds': [r['id'] for r in matches]}}})
    matches = matching(rules, 'trip-end')
    if matches:
        for app in business.query_travel_applications(employee=OWNER)['items']:
            key = 'trip-end-' + app['id']
            if key not in existing and ready_to_reimburse(app, now.date()):
                changes.append({'key': key, 'job': {'kind': 'rule', 'payload': {'event': 'trip-end', 'doc': app['id'], 'ruleIds': [r['id'] for r in matches]}}})
    for rule in rules:
        if rule.get('status') == 'enabled' and rule.get('eventType') == 'schedule':
            slot = due_slot(rule, now)
            if slot:
                changes.append({'key': rule['id'] + '/' + slot,
                                'job': {'kind': 'rule', 'payload': {'event': 'schedule', 'ruleId': rule['id'], 'slot': slot}}})
    receipts = {r['draftId']: r for r in data.get('receipts', {}).values() if r.get('status') == 'accepted' and r.get('draftId')}
    for item in items:
        if item['status'] == 'archived':
            continue
        ref = item.get('ref') or {}
        result, detail = None, ''
        if ref.get('type') == 'approval':
            decided = data.get('handledWorkDocuments', {}).get(ref.get('id'), {})
            if (decided.get('decision') and ref['id'] not in by_doc
                    and int(decided['decision'].get('fromVersion', 0)) >= int(item.get('origin', {}).get('version', 0))):
                result = {'decision': decided['decision'], 'document': decided}
                detail = '本次审批已办理，结果已保存。'
        elif ref.get('type') == 'draft' and ref['id'] in receipts:
            receipt = receipts[ref['id']]
            request = next((r for r in data['submissions']['requests'] if r['id'] == receipt['requestId']), {})
            accepted = docs.get(receipt['businessId'], {})
            result = {'receipt': receipt, 'document': request.get('snapshot', {}),
                      'businessRecord': {k: accepted[k] for k in ('id', 'title', 'version', 'sourceStatus', 'phaseLabel')
                                         if k in accepted}}
            detail = '单据已受理。' + receipt['message']
        elif item.get('action') == 'track-payment':
            doc = docs.get(item.get('origin', {}).get('documentId'), {})
            if doc.get('paymentStatus') in ('已到账', '已支付') or doc.get('phaseLabel') == '已到账':
                detail, result = '业务系统已更新支付结果。', {'document': doc}
        if result:
            changes.append({'key': 'closed/' + item['id'], 'text': detail,
                            'item': {'id': item['id'], 'status': 'archived', 'result': result, 'summary': detail}})
    return changes


def prepare_application(business, payload, rules):
    event, doc_id = payload['event'], payload['doc']
    kind = 'expense'
    if event == 'trip-end':
        rows = business.query_travel_applications(employee=OWNER)['items']
        app = next((r for r in rows if r['id'] == doc_id and ready_to_reimburse(r, datetime.now(ZONE).date())), None)
        if not app or not matching(rules, event):
            return {}
        key = 'trip-end-' + doc_id
        title = app['title'] + ' · 费用报销'
        initial = {'title': title, 'purpose': app['title'], 'applicationId': doc_id, 'legs': app['legs'],
                   'applicationLink': {'id': doc_id, 'key': app['key'], 'employeeId': OWNER['id']}}
        summary = f"「{app['title']}」行程已结束，我已准备报销草稿，请补充实际费用和凭证。"
        message = summary
    else:
        data = business.store.get_state()['data']
        doc = next((d for d in data['documents'] if d['id'] == doc_id), None)
        row = next((r for r in business.query_work_inbox('returned', employee=OWNER)['returned'] if r['id'] == doc_id), None)
        if not row or not doc or not matching(rules, event, doc.get('amountCents')) or doc.get('version', 1) != payload['version']:
            return {}
        if doc.get('documentType') == 'personal':
            kind = 'personal'
        key = 'returned-' + doc_id + '-' + str(payload['version'])
        title = doc['title'] + ' · 补充报销材料'
        expenses = [{**{k: e[k] for k in EXPENSE_FIELDS if k in e},
                     'amount': f"{e['amountCents'] / 100:.2f}"} for e in doc.get('expenses', []) if isinstance(e.get('amountCents'), int)]
        initial = {'title': title, 'purpose': doc['title'], 'returnedDocumentId': doc_id, 'returnedDocumentVersion': payload['version'], 'expenses': expenses}
        summary = row['reason'] or '请核对退回意见后补件。'
        message = f"《{doc['title']}》已退回。{summary}"
    draft = business.new_draft(kind, instance_id=stable(kind, key), employee=OWNER, initial=initial)['draft']
    return {'text': message, 'item': {'id': key, 'title': title, 'source': 'application', 'status': 'attention',
            'summary': summary, 'actionLabel': '补充报销材料', 'ref': {'type': 'draft', 'id': draft['id']},
            'origin': {'documentId': doc_id, 'event': event}, 'history': [{'text': doc_id + ' · ' + summary}]}}
