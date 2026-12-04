"""数字员工的本机工作台与只读归档接口。"""
import asyncio
from datetime import date, datetime
from typing import Literal

from fastapi import Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from employee_service import EmployeeError

BASE = '/api/local/employee'


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Retry(Input):
    requestId: str = Field(min_length=1, max_length=400)


class Message(Input):
    requestId: str = Field(min_length=1, max_length=160)
    text: str = Field(min_length=1, max_length=8000)


class ItemAction(Input):
    requestId: str = Field(min_length=1, max_length=160)
    action: str = Field(min_length=1, max_length=150)
    text: str = Field(default='', max_length=8000)
    version: int | None = Field(default=None, ge=1)


class RulePreview(Input):
    text: str = Field(min_length=1, max_length=4000)
    ruleId: str | None = Field(default=None, min_length=1, max_length=160)
    version: int | None = Field(default=None, ge=1)


class RuleAction(Input):
    action: Literal['enable', 'pause']
    version: int | None = Field(default=None, ge=1)


class ContactSetting(Input):
    enabled: StrictBool


def register_employee_routes(app, service):
    @app.exception_handler(EmployeeError)
    async def employee_error(request, error):
        return JSONResponse({'message': str(error)}, status_code=error.status)

    @app.get(BASE + '/state')
    async def state():
        return service.state()

    @app.get(BASE + '/events')
    async def events(after: int = Query(default=0, ge=0), wait: int = Query(default=0, ge=0, le=20)):
        result = service.events(after)
        if wait and not result['events']:
            loop = asyncio.get_running_loop()
            deadline = loop.time() + wait
            while not result['events'] and loop.time() < deadline:
                await asyncio.sleep(min(0.4, max(0, deadline - loop.time())))
                result = service.events(after)
        return result

    @app.post(BASE + '/messages')
    async def message(input: Message):
        return service.enqueue('message', input.requestId, {'text': input.text})

    @app.post(BASE + '/jobs/retry')
    async def retry(input: Retry):
        return service.retry(input.requestId)

    @app.get(BASE + '/items/{item_id}')
    async def detail(item_id: str):
        return {'item': service.item(item_id)}

    @app.post(BASE + '/items/{item_id}/action')
    async def action(item_id: str, input: ItemAction):
        payload = {'id': item_id, **input.model_dump(exclude={'requestId'}, exclude_none=True)}
        return service.enqueue('action', input.requestId, payload)

    @app.get(BASE + '/archive')
    async def archive(q: str = Query(default='', max_length=500),
                      source: Literal['', 'hiklink', 'application', 'custom'] = '',
                      start: date | datetime | None = Query(default=None, alias='from'),
                      end: date | datetime | None = Query(default=None, alias='to'), brief: bool = False,
                      limit: int | None = Query(default=None, ge=1, le=100), offset: int = Query(default=0, ge=0)):
        return service.archive_page(q, source, start.isoformat() if start else None, end.isoformat() if end else None,
                                    brief=brief, limit=limit, offset=offset)

    @app.post(BASE + '/rules/preview')
    async def preview(input: RulePreview):
        return {'rule': await service.preview(input.text, input.ruleId, input.version)}

    @app.post(BASE + '/rules/{rule_id}/action')
    async def rule_action(rule_id: str, input: RuleAction):
        return {'rule': service.change_rule(rule_id, input.action, input.version)}

    @app.post(BASE + '/contacts/{contact_id}')
    async def contact(contact_id: str, input: ContactSetting):
        return {'contact': service.contact(contact_id, input.enabled)}
