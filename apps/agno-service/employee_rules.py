"""个人工作规则：展示的预览与实际执行使用同一个结构。"""
from datetime import datetime
from decimal import Decimal
import re
from zoneinfo import ZoneInfo

ZONE = ZoneInfo('Asia/Shanghai')
EVENTS = {'approval': '审批流转到我', 'returned': '我的报销被退回', 'trip-end': '已批准的出差行程结束',
          'hik-policy': '已授权私聊收到制度咨询'}
ACTIONS = {'approval': '提醒我核对审批', 'returned': '准备补件并提醒我', 'trip-end': '准备未提交报销草稿',
           'hik-policy': '按已核实的制度答复'}
DIGITS = '零一二三四五六七八九'


def default_rules():
    return [{'id': 'builtin-' + key, 'kind': 'system', 'eventType': key, 'text': label, 'trigger': label,
             'action': ACTIONS[key], 'scope': '本人授权的私聊' if key == 'hik-policy' else '本人的业务事项',
             'destination': 'HIKLINK 原私聊' if key == 'hik-policy' else '你的小智', 'status': 'enabled', 'version': 1}
            for key, label in EVENTS.items()]


def number(token):
    token = token.replace('两', '二')
    if token.isdigit():
        return int(token)
    if re.fullmatch('[零一二三四五六七八九]+', token):
        return int(''.join(str(DIGITS.index(c)) for c in token))
    if re.fullmatch('[一二三四五六七八九]?十[一二三四五六七八九]?', token):
        head, tail = token.split('十')
        return (DIGITS.index(head) if head else 1) * 10 + (DIGITS.index(tail) if tail else 0)
    raise ValueError('请用明确的数字填写执行时刻。')


WEEK = r'(?:每(?:个)?(?:周|星期|礼拜)|星期|礼拜|周)'
DAY = r'[一二三四五六日天]'
REPEAT = re.compile(r'每(?:个)?(?:工作日|星期|礼拜|周|天|日)|工作日')
DAY_LIST = re.compile(r'每(?:个)?(?:周|星期|礼拜)(?:的)?(?:星期|周)?(' + DAY + r')'
                      r'((?:[、,，和及与至到—~～/-]\s*(?:' + WEEK + r')?' + DAY + r')*)')
CLOCK_NUMBER = r'(?:\d+|[零一二两三四五六七八九十]+)'
PERIOD = r'凌晨|早上|早晨|早间|上午|中午|午后|下午|傍晚|晚上|晚间|夜里'
CLOCK = re.compile(r'(?P<period>' + PERIOD + r')?\s*(?P<hour>' + CLOCK_NUMBER + r')\s*'
                   r'(?:(?:[:：]\s*(?P<clock_minute>\d+))|(?:点|时)\s*'
                   r'(?:(?P<fraction>一刻|三刻|半)|(?P<minute>' + CLOCK_NUMBER + r')分?)?)(?:钟|整)?')


def schedule(text):
    if re.search(r'隔周|每隔|每两周|双周|单周|每月|每季度|每小时|每分钟|每秒|节假日|法定假|调休|除.{0,8}(?:之外|以外|外)', text):
        raise ValueError('目前可按每天、周一至周五或指定星期重复，请说明执行日和时刻。')
    if not REPEAT.search(text):
        if re.search(r'明天|后天|本周|下周|星期[一二三四五六天日]|(?:上午|下午|晚上)|(?<!\d)\d{1,2}(?:点|[:：]\d+)', text):
            raise ValueError('事件可在发生时触发，定时规则可按日或周重复。请明确触发方式。')
        return None
    normalized = text.replace(' ', '')
    weekly = DAY_LIST.search(normalized)
    if weekly:
        days = '一二三四五六日'
        previous = days.index(weekly[1].replace('天', '日'))
        selected = {previous}
        for separator, day in re.findall(r'([、,，和及与至到—~～/-])(?:' + WEEK + r')?(' + DAY + r')', weekly[2]):
            current = days.index(day.replace('天', '日'))
            if separator in '至到—~～-':
                selected.update((previous + i) % 7 for i in range((current - previous) % 7 + 1))
            else:
                selected.add(current)
            previous = current
        remainder = normalized[:weekly.start()] + normalized[weekly.end():]
        extra = re.match(r'([一二三四五六日天]+)(?=' + PERIOD + r'|整理|汇总|统计|提醒|生成|查看)', normalized[weekly.end():])
        if extra:
            selected.update(days.index(d.replace('天', '日')) for d in extra[1])
            remainder = normalized[:weekly.start()] + normalized[weekly.end() + len(extra[1]):]
        weekdays = sorted(selected)
    elif '工作日' in normalized:
        weekdays = list(range(5))
        remainder = re.sub(r'(?:每(?:个)?)?工作日', '', normalized, count=1)
    elif re.search(r'每(?:个)?(?:日|天)', normalized):
        weekdays = list(range(7))
        remainder = re.sub(r'每(?:个)?(?:日|天)', '', normalized, count=1)
    else:
        raise ValueError('请列出执行的星期，例如「每周一、三、五」。')
    if REPEAT.search(remainder) or re.search(WEEK + DAY, remainder):
        raise ValueError('请将同一时刻的星期列在一起，不同时刻请分别建立规则。')
    clocks = list(CLOCK.finditer(remainder))
    if len(clocks) > 1:
        raise ValueError('每条规则可设置一个执行时刻，请把不同时刻分开设置。')
    leftover = CLOCK.sub('', remainder)
    if re.search(PERIOD + r'|不定时|有空时|有时间时|某个时间|晚些时候|清晨|早晚|中午|上班|下班|午夜|正午|点半|[0-9]+[:：]|(?:点|时)(?:前|后|左右)|[0-9]+分', leftover):
        raise ValueError('请给出具体的执行时刻，例如「下午三点」或「15:30」。')
    hour, minute = 9, 0
    if clocks:
        clock = clocks[0]
        if re.match(r'之前|之后|以前|以后|前|后|左右|[.点:：]\d', remainder[clock.end():]):
            raise ValueError('请给出确切的执行时刻。')
        hour = number(clock['hour'])
        minutes = clock['clock_minute'] or clock['minute']
        minute = number(minutes) if minutes else {'一刻': 15, '半': 30, '三刻': 45}.get(clock['fraction'], 0)
        period = clock['period']
        if period in ('晚上', '晚间', '夜里') and hour == 12:
            raise ValueError('请明确是哪一天的零点，例如「每周六 00:00」。')
        if (period and not 1 <= hour <= 12) or hour > 23 or minute > 59:
            raise ValueError('请填写有效执行时间。')
        if period in ('午后', '下午', '傍晚', '晚上', '晚间', '夜里') and hour < 12:
            hour += 12
        elif period == '中午' and hour in (1, 2):
            hour += 12
        elif period == '凌晨' and hour == 12:
            hour = 0
    return {'weekdays': weekdays, 'hour': hour, 'minute': minute, 'timezone': ZONE.key}


COMPARISONS = {
    '超过': ('lower', False), '大于': ('lower', False), '高于': ('lower', False), '>': ('lower', False),
    '不少于': ('lower', True), '不低于': ('lower', True), '至少': ('lower', True), '达到': ('lower', True),
    '不小于': ('lower', True), '大于等于': ('lower', True), '>=': ('lower', True), '≥': ('lower', True), '以上': ('lower', True),
    '低于': ('upper', False), '小于': ('upper', False), '少于': ('upper', False), '不到': ('upper', False), '<': ('upper', False),
    '不超过': ('upper', True), '不高于': ('upper', True), '至多': ('upper', True), '最多': ('upper', True),
    '不大于': ('upper', True), '不得超过': ('upper', True), '小于等于': ('upper', True), '<=': ('upper', True), '≤': ('upper', True), '以下': ('upper', True), '以内': ('upper', True),
}
COMPARATOR = '|'.join(map(re.escape, sorted(COMPARISONS, key=len, reverse=True)))
VALUE = r'(?:[¥￥]\s*)?(?:人民币)?(?P<value>\d{1,3}(?:[,，]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|[零一二两三四五六七八九十]+)(?P<scale>万|千|百)?(?:元|块钱|块)?'
MONEY_HINT = re.compile(r'金额|大额|小额|[¥￥$€]|(?:\d|[一二两三四五六七八九十百千万])(?:人民币|元|块钱)|' + COMPARATOR)


def amount_condition(text, event):
    if not MONEY_HINT.search(text):
        return None, ''
    if event not in ('approval', 'returned'):
        raise ValueError('金额筛选适用于审批流转或报销退回事件。请调整触发条件。')
    compact = re.sub(r'\s+', '', text)
    bounds = list(re.finditer(r'(?P<op>' + COMPARATOR + ')' + VALUE, compact))
    suffix = list(re.finditer(VALUE + r'(?P<op>以上|以下|以内)', compact))
    if len(bounds) + len(suffix) != 1 or re.search(r'美元|港币|港元|欧元|日元|[A-Z]{3}|含本数|含等于|[（(](?:含|不含)', compact):
        raise ValueError('请给出一个人民币金额条件，例如「审批金额不少于 5000 元」。')
    match = (bounds or suffix)[0]
    left, right = compact[:match.start()], compact[match.end():]
    if (re.search(r'\d|[百千万亿]|之间|等于|' + COMPARATOR, left + right)
            or re.search(r'(?:不|并非|不能|不得|不应)$', left)
            or re.match(r'[零一二两三四五六七八九十]|天|小时|分钟|秒|笔|张|人|公里|个|次|[%％]', right)):
        raise ValueError('每条规则支持一个人民币金额上下限，请明确比较方式和完整金额。')
    value = match['value'].replace(',', '').replace('，', '')
    if re.fullmatch('[零一二两三四五六七八九十]+', value):
        value = str(number(value))
    amount = Decimal(value) * {None: 1, '百': 100, '千': 1000, '万': 10000}[match['scale']]
    cents = amount * 100
    if cents != cents.to_integral_value() or cents > 2**53 - 1:
        raise ValueError('请以人民币元填写可精确到分的金额。')
    direction, inclusive = COMPARISONS[match['op']]
    condition = {'amountCents': int(cents), 'inclusive': inclusive}
    if direction == 'upper':
        condition['limit'] = 'upper'
    symbol = ('不超过' if inclusive else '小于') if direction == 'upper' else ('不少于' if inclusive else '超过')
    return condition, '且金额' + symbol + format(amount, 'f') + '元'


def parse_rule(text):
    if re.search(r'邮件|邮箱|短信|微信|钉钉|飞书|webhook|群发|(?:发|推送|通知|提醒|抄送|同步)(?:送)?(?:给|到|至|去)?'
                 r'(?:负责人|老板|领导|经理|同事|部门|财务部|客户|群|团队|其他人|他们)|(?:发给|发送给|推送到|发送至|抄送给)(?!我(?:本人)?(?:$|[。！,，；;\s]))', text):
        raise ValueError('可在「你的小智」汇报，或在已授权的 HIKLINK 原私聊答复制度咨询。请选择接收位置。')
    if re.search(r'(?:通知|提醒)(?!我|本人|规则|时|事项|[。！,，；;\s]|$)[\u4e00-\u9fff]', text):
        raise ValueError('个人工作规则可提醒本人。请明确是否在「你的小智」接收。')
    if re.search(r'提交|付款|支付|打款|转账|审批通过|同意审批|通过审批|(?:自动|代我|替我|帮我|定时|直接|批量)(?:.{0,6})(?:审批|核准|批准)|'
                 r'(?<!已)批准(?!的)|(?:批量|全部|一键)(?:通过|同意)|上传|删除|驳回|撤回|导出|报账|开票|下载|写入', text):
        raise ValueError('当前规则可提醒本人、准备草稿或生成摘要。提交、审批和支付需本人办理。')
    timing = schedule(text)
    if timing:
        event = 'schedule'
        condition, _ = amount_condition(text, event)
        if re.search(r'被退回|退回时|流转到我|行程结束|出差结束|私聊|到账|补件|(?:新建|创建|准备|填写|生成).{0,12}(?:申请单|报销单|草稿)', text):
            raise ValueError('定时规则支持个人待办摘要或费用分析。需要在业务变化时办理，请单独建立事件规则。')
        if not re.search(r'报销|待办|工作事项|待审|审批|差旅|费用', text):
            raise ValueError('请说明要整理的业务，例如「每周五汇总我的待报销事项」。')
        board = re.search(r'(差旅|费用).*(分析|报告)|(?:分析|报告).*(?:差旅|费用)', text)
        totals = re.search(r'(?:汇总|统计).{0,12}(?:差旅费用|费用总额|费用合计)', text)
        board = bool(board or (totals and not re.search(r'待办|待审|待报销', text)))
        if board and re.search(r'(?:我的|本人|个人).{0,10}(?:差旅|费用)|(?:差旅|费用).{0,8}按人', text):
            raise ValueError('费用分析读取业务台账的部门数据，请指定部门，或改为汇总本人待办。')
        inbox = re.search(r'整理|汇总|统计|列出|查看|检查|提醒我|通知我|摘要|清单', text)
        if board and re.search(r'上周|本周|上季度|本季度|年度|上年|去年|按项目|按个人|按人员', text):
            raise ValueError('费用分析支持按月查询，请明确月份和部门。')
        if not board and not inbox:
            raise ValueError('请明确要定时汇总本人的待办事项，还是生成费用分析报告。')
        if not board and re.search(r'团队|全员|项目|部门|按.{0,6}(?:人员|地区|类别)|上周|上月|上季度|已完成|已报销|已审批|已归档', text):
            raise ValueError('个人待办摘要汇总当前未办结事项，请明确查询范围。')
        mode = 'board' if board else 'inbox'
        day = '、'.join('一二三四五六日'[n] for n in timing['weekdays'])
        trigger = f"星期{day} {timing['hour']:02}:{timing['minute']:02}（上海时间）"
        if board:
            action = '生成费用分析报告'
        else:
            action = '汇总我的' + ('待报销事项' if '报销' in text else '待审批事项' if re.search(r'审批|待审', text) else '工作事项')
    else:
        possibilities = [('returned', '退回|补件'), ('approval', '待审|审批'), ('trip-end', '行程结束|出差结束|出差回来'),
                         ('hik-policy', '制度|差标|私聊')]
        events = [key for key, pattern in possibilities if re.search(pattern, text)]
        if 'returned' in events and 'approval' in events and re.search(r'审批.{0,3}退回', text):
            events.remove('approval')
        if re.search(r'生成.{0,8}报告|汇总|统计|分析报告', text):
            raise ValueError('费用分析或待办汇总可按日、按周执行，请指定执行日和时刻。')
        if len(events) != 1:
            raise ValueError('请指定一个业务变化，例如「我的报销退回时提醒我」。')
        event = events[0]
        if event in ('returned', 'trip-end') and re.search(r'只(?:需|要)?(?:提醒|通知)|仅(?:提醒|通知)|(?:不要|不必|无需|不需要).{0,9}(?:补件|补充材料|草稿|制单)', text):
            raise ValueError('这类事件会准备待核对的草稿，目前无法仅发送提醒。请确认需要的办理方式。')
        if re.search(r'(?:不要|无需|不需要|停止)(?:再|自动)?(?:提醒|通知|汇总)', text):
            raise ValueError('如需停止现有提醒，请暂停对应规则。新规则需明确执行的动作。')
        if event == 'hik-policy' and re.search(r'(?:回复|发给|私聊)(?:老板|经理|某人|同事)|发起私聊', text):
            raise ValueError('私聊规则可答复获授权会话中的制度咨询，请说明是否先由本人核对。')
        if event != 'hik-policy' and re.search(r'回复|回传|发消息|短信|私聊|HIKLINK', text, re.I):
            raise ValueError('业务事件可在「你的小智」提醒本人，请明确本人要办理的动作。')
        if re.search(r'审批.{0,3}(?:结束|完成|办结|失败|通过)|已报销|已审批', text):
            raise ValueError('请说明是审批流转到本人，还是本人报销被退回。')
        scoped = re.search(r'部门|事业部|销售部|研发部|财务部|人事部|项目|客户|团队|事业群|区域|类别', text)
        if scoped or (re.search(r'仅在|前提是|除非|或者|仅限|只要是', text) and not MONEY_HINT.search(text)):
            raise ValueError('目前可按已支持的业务事件及金额筛选，请说明可执行的条件。')
        condition, threshold = amount_condition(text, event)
        mode, trigger = 'event', EVENTS[event] + threshold
        action = ('先拟回复，请我核对' if re.search(r'确认|核对|先给我|先拟|草拟|不要自动回|禁止自动回|不自动回', text) else ACTIONS[event]) if event == 'hik-policy' else ACTIONS[event]
    return {'kind': 'personal', 'text': text, 'eventType': event, 'trigger': trigger, 'action': action,
            'scope': '本人授权私聊' if event == 'hik-policy' else '本人业务权限范围',
            'destination': '你的小智' if action != ACTIONS['hik-policy'] else 'HIKLINK 原私聊',
            'mode': mode, 'schedule': timing, 'condition': condition}


def matching(rules, event, amount=None):
    selected = []
    for rule in rules:
        if rule.get('eventType') != event or rule.get('status') != 'enabled':
            continue
        bound = rule.get('condition')
        if bound:
            if amount is None:
                continue
            value = bound['amountCents']
            if amount == value and not bound['inclusive']:
                continue
            outside_range = amount > value if bound.get('limit') == 'upper' else amount < value
            if outside_range:
                continue
        selected.append(rule)
    return selected


def due_slot(rule, now):
    timing = rule.get('schedule')
    if not timing or now.weekday() not in timing['weekdays']:
        return None
    slot = now.replace(hour=timing['hour'], minute=timing['minute'], second=0, microsecond=0)
    # 启用后才生效；在同一天恢复服务时可补一次当日执行。
    since = rule.get('enabledAt') or rule.get('updatedAt')
    if since and datetime.fromisoformat(since).astimezone(ZONE) > slot:
        return None
    return slot.isoformat() if now >= slot else None
