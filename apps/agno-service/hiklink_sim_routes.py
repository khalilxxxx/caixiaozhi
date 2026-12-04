from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from hiklink_sim import HikError

BASE = '/api/local/hiklink-sim'


class Send(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    actor: str
    content: str = Field(min_length=1, max_length=8000)
    requestId: str = Field(min_length=1, max_length=160)


class Forward(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    actor: str
    messageId: str = Field(min_length=1, max_length=160)
    requestId: str = Field(min_length=1, max_length=160)


def register_hiklink_sim_routes(app, source):
    @app.exception_handler(HikError)
    async def error(_request, exc):
        return JSONResponse({'message': str(exc)}, status_code=exc.status)

    @app.get(BASE + '/state')
    def state(actor: str = 'wuxia'):
        return source.state(actor)

    @app.get(BASE + '/threads/{thread_id}/messages')
    def messages(thread_id: str, actor: str = 'wuxia'):
        return {'messages': source.messages(actor, thread_id)}

    @app.post(BASE + '/threads/{thread_id}/messages')
    def send(thread_id: str, body: Send):
        return source.send(body.actor, thread_id, body.content, body.requestId)

    @app.post(BASE + '/threads/{thread_id}/forward')
    def forward(thread_id: str, body: Forward):
        return source.forward(body.actor, thread_id, body.messageId, body.requestId)
