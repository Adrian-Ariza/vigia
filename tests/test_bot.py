import asyncio
from typing import Any

import httpx

from vigia.bot.flow import (
    ASK_LOCATION,
    NO_PHOTO,
    PENDING_PHOTO_TTL_S,
    SERVICE_DOWN,
    TOO_MANY,
    WELCOME,
    ApiError,
    ChatRateLimiter,
    HttpReportsApi,
    ReportFlow,
)
from vigia.bot.telegram_bot import LOGO_PATH, barrio_keyboard, build_application


class FakeApi:
    def __init__(self, error: Exception | None = None) -> None:
        self.calls: list[dict[str, Any]] = []
        self.error = error

    async def barrios(self) -> list[tuple[str, str]]:
        return [("santa-marta", "Santa Marta"), ("el-progreso", "El Progreso")]

    async def submit(self, photo: bytes, **where: Any) -> dict[str, Any]:
        if self.error:
            raise self.error
        self.calls.append({"photo": photo, **where})
        return {"message": "Derrumbe detectado en Santa Marta."}


def test_photo_then_barrio_submits_report() -> None:
    api = FakeApi()
    flow = ReportFlow(api)
    assert flow.on_photo(1, b"jpeg", now=0) == ASK_LOCATION
    reply = asyncio.run(flow.on_barrio(1, "santa-marta", now=10))
    assert reply == "Derrumbe detectado en Santa Marta."
    assert api.calls == [{"photo": b"jpeg", "barrio_id": "santa-marta"}]


def test_location_is_sent_as_coordinates() -> None:
    api = FakeApi()
    flow = ReportFlow(api)
    flow.on_photo(1, b"jpeg", now=0)
    asyncio.run(flow.on_location(1, 7.38, -72.65, now=5))
    assert api.calls[0]["lat"] == 7.38 and api.calls[0]["lon"] == -72.65


def test_barrio_without_photo_asks_for_photo() -> None:
    assert asyncio.run(ReportFlow(FakeApi()).on_barrio(1, "santa-marta")) == NO_PHOTO


def test_old_pending_photo_expires() -> None:
    flow = ReportFlow(FakeApi())
    flow.on_photo(1, b"jpeg", now=0)
    assert asyncio.run(flow.on_barrio(1, "santa-marta", now=PENDING_PHOTO_TTL_S + 1)) == NO_PHOTO


def test_photo_is_used_only_once() -> None:
    api = FakeApi()
    flow = ReportFlow(api)
    flow.on_photo(1, b"jpeg", now=0)
    asyncio.run(flow.on_barrio(1, "santa-marta", now=1))
    assert asyncio.run(flow.on_barrio(1, "santa-marta", now=2)) == NO_PHOTO
    assert len(api.calls) == 1


def test_chat_rate_limit() -> None:
    limiter = ChatRateLimiter(limit=2, window_s=60)
    assert [limiter.allow(1, now=t) for t in (0, 1, 2)] == [True, True, False]
    assert limiter.allow(2, now=2) is True
    assert limiter.allow(1, now=61.5) is True


def test_flow_reports_rate_limit_and_api_errors() -> None:
    flow = ReportFlow(FakeApi(), limiter=ChatRateLimiter(limit=1, window_s=60))
    flow.on_photo(1, b"a", now=0)
    asyncio.run(flow.on_barrio(1, "santa-marta", now=1))
    flow.on_photo(1, b"b", now=2)
    assert asyncio.run(flow.on_barrio(1, "santa-marta", now=3)) == TOO_MANY

    down = ReportFlow(FakeApi(error=httpx.ConnectError("down")))
    down.on_photo(1, b"a", now=0)
    assert asyncio.run(down.on_barrio(1, "santa-marta", now=1)) == SERVICE_DOWN

    rejected = ReportFlow(FakeApi(error=ApiError("Barrio desconocido")))
    rejected.on_photo(1, b"a", now=0)
    assert asyncio.run(rejected.on_barrio(1, "x", now=1)) == "Barrio desconocido"


def test_http_api_sends_token_and_form() -> None:
    seen: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["token"] = request.headers.get("X-Reports-Token")
        seen["body"] = request.content
        return httpx.Response(201, json={"message": "ok"})

    api = HttpReportsApi("http://api", "secreto", transport=httpx.MockTransport(handler))
    result = asyncio.run(api.submit(b"jpeg", barrio_id="santa-marta"))
    assert result == {"message": "ok"}
    assert seen["token"] == "secreto"
    assert b'name="barrio_id"' in seen["body"]


def test_http_api_turns_validation_errors_into_user_messages() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(422, json={"detail": "La ubicación está fuera de los barrios"})

    api = HttpReportsApi("http://api", None, transport=httpx.MockTransport(handler))
    try:
        asyncio.run(api.submit(b"jpeg", lat=4.6, lon=-74.0))
    except ApiError as error:
        assert "fuera de los barrios" in str(error)
    else:
        raise AssertionError("expected ApiError")


def test_keyboard_has_two_barrios_per_row() -> None:
    barrios = [("a", "A"), ("b", "B"), ("c", "C")]
    rows = barrio_keyboard(barrios).inline_keyboard
    assert [len(r) for r in rows] == [2, 1]
    assert rows[0][0].callback_data == "barrio:a"


def test_application_builds_without_network() -> None:
    app = build_application("123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi", ReportFlow(FakeApi()))
    assert sum(len(handlers) for handlers in app.handlers.values()) == 5


def test_welcome_fits_a_photo_caption_and_logo_is_present() -> None:
    assert len(WELCOME) <= 1024  # Telegram's caption limit
    assert LOGO_PATH.exists()
