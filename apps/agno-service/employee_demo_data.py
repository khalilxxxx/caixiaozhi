"""独立员工联调库的源系统业务样本；通过启动器显式载入，不写员工事项或会话。"""
from employee_applications import OWNER


def install_examples(store):
    def install(state):
        data = state['data']
        if data.get('employeeSourceExamples') == 2:
            return
        documents = data['documents']
        existing = {doc['id'] for doc in documents}
        travel_id = 'TA-WX-20261201'
        if travel_id not in existing:
            documents.append({
                'key': 'travel/travel_application/' + travel_id, 'id': travel_id, 'typeId': 'travel_application',
                'typeLabel': '差旅申请', 'source': {'id': 'travel', 'label': '差旅系统'}, 'synthetic': True,
                'title': '上海项目验收', 'applicantId': OWNER['id'], 'status': 'completed', 'sourceStatus': '已审批',
                'version': 1, 'phase': 'closed', 'phaseLabel': '审批通过', 'updatedAt': '2026-12-01T16:00:00+08:00',
                'summary': [{'label': '行程', 'value': '杭州 → 上海 → 杭州'}],
                'details': [{'label': '申请人', 'value': OWNER['name']}, {'label': '事由', 'value': '上海项目验收'}],
                'steps': [{'id': 'approved', 'label': '审批通过', 'status': 'done', 'actors': ['周经理']}],
                'legs': [{'id': 'wx-sh-out', 'departureCity': '杭州', 'arrivalCity': '上海', 'departureDate': '2026-12-01',
                          'arrivalDate': '2026-12-01', 'transport': '火车-二等座'},
                         {'id': 'wx-sh-back', 'departureCity': '上海', 'arrivalCity': '杭州', 'departureDate': '2026-12-02',
                          'arrivalDate': '2026-12-02', 'transport': '火车-二等座', 'isReturn': True}],
            })
        returned_id = 'BX-WX-20261202'
        if returned_id not in existing:
            documents.append({
                'key': 'expense/expense_claim/' + returned_id, 'id': returned_id, 'typeId': 'expense_claim',
                'typeLabel': '个人费用报销', 'documentType': 'personal', 'source': {'id': 'expense', 'label': '费用报销系统'}, 'synthetic': True,
                'title': '市内客户拜访', 'applicantId': OWNER['id'], 'version': 1, 'status': 'needs_action',
                'sourceStatus': '已退回', 'phase': 'approval', 'phaseLabel': '待补交通凭证', 'updatedAt': '2026-12-02T17:00:00+08:00',
                'requiredSupplement': 'attachment', 'current': {'label': '补齐交通凭证', 'actors': [OWNER['name']]},
                'amount': {'label': '报销金额', 'value': '¥82.00', 'currency': 'CNY'}, 'amountCents': 8200,
                'summary': [{'label':'申请人','value':OWNER['name']}],
                'details': [{'label': '申请人', 'value': OWNER['name']}, {'label': '退回原因', 'value': '请补充市内交通发票。'}],
                'expenses': [{'id': 'wx-visiting-fare', 'name': '出租车', 'transport': '出租车', 'categoryId': 'taxi', 'currency': 'CNY',
                              'date': '2026-12-01', 'reason': '客户拜访', 'amountCents': 8200}],
                'steps': [{'id': 'review', 'label': '财务退回', 'status': 'returned', 'actors':['财务审核']},
                          {'id': 'correct', 'label': '补充凭证', 'status': 'current', 'actors':[OWNER['name']]}],
            })
        elif data.get('employeeSourceExamples') == 1:
            # 老版本安装的同一源单只补充已知字段，保留已办理结果与个人修改。
            previous = next(d for d in documents if d['id'] == returned_id)
            if previous.get('synthetic') and previous.get('version') == 1:
                previous.setdefault('requiredSupplement', 'attachment')
                drafts = data['submissions']['drafts'].values()
                sources = [previous] + [d for d in drafts if d.get('returnedDocumentId') == returned_id
                                         and d.get('status') == 'draft' and d.get('version') == 1]
                for source in sources:
                    for line in source.get('expenses', []):
                        if line.get('id') == 'wx-visiting-fare' and not line.get('transport'):
                            line['transport'] = '出租车'
        data['employeeSourceExamples'] = 2
    store.mutate(install, only_if_changed=True)
