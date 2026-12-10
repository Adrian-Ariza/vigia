"""Telegram adapter for the report flow.

Usage: vigia-bot   (needs TELEGRAM_BOT_TOKEN in the environment or in .env)

Settings:
- TELEGRAM_BOT_TOKEN: token given by @BotFather (required, never commit it).
- VIGIA_API_URL: where the API runs (default http://127.0.0.1:8000).
- VIGIA_REPORTS_TOKEN: shared secret, the same value the API uses (optional).
"""

import logging
import os

from dotenv import load_dotenv
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

from vigia.bot.flow import NO_PHOTO, SERVICE_DOWN, WELCOME, HttpReportsApi, ReportFlow
from vigia.config import PROJECT_ROOT

log = logging.getLogger("vigia.bot")

BARRIO_PREFIX = "barrio:"
LOGO_PATH = PROJECT_ROOT / "data" / "brand" / "geoalertabot-640.jpg"
MAX_DOWNLOAD_BYTES = 8 * 1024 * 1024


def barrio_keyboard(barrios: list[tuple[str, str]]) -> InlineKeyboardMarkup:
    buttons = [
        InlineKeyboardButton(name, callback_data=f"{BARRIO_PREFIX}{bid}") for bid, name in barrios
    ]
    return InlineKeyboardMarkup([buttons[i : i + 2] for i in range(0, len(buttons), 2)])


def build_application(token: str, flow: ReportFlow) -> Application:  # type: ignore[type-arg]
    barrios_cache: list[tuple[str, str]] = []

    async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        message = update.effective_message
        if message is None:
            return
        if LOGO_PATH.exists():
            with LOGO_PATH.open("rb") as logo:
                await message.reply_photo(photo=logo, caption=WELCOME)
        else:
            await message.reply_text(WELCOME)

    async def photo(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        message = update.effective_message
        chat = update.effective_chat
        if message is None or chat is None:
            return
        if message.photo:
            file = await message.photo[-1].get_file()
        elif message.document and (message.document.mime_type or "").startswith("image/"):
            file = await message.document.get_file()
        else:
            return
        if file.file_size and file.file_size > MAX_DOWNLOAD_BYTES:
            await message.reply_text("La foto supera 8 MB. Envía una más liviana.")
            return
        data = bytes(await file.download_as_bytearray())
        if not barrios_cache:
            try:
                barrios_cache.extend(await flow.api.barrios())
            except Exception:
                log.exception("Could not load barrios")
                await message.reply_text(SERVICE_DOWN)
                return
        await message.reply_text(
            flow.on_photo(chat.id, data), reply_markup=barrio_keyboard(barrios_cache)
        )

    async def barrio_chosen(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        query = update.callback_query
        chat = update.effective_chat
        if query is None or chat is None or not query.data:
            return
        await query.answer()
        barrio_id = query.data.removeprefix(BARRIO_PREFIX)
        await query.edit_message_text("Analizando la foto...")
        await query.edit_message_text(await flow.on_barrio(chat.id, barrio_id))

    async def location(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        message = update.effective_message
        chat = update.effective_chat
        if message is None or chat is None or message.location is None:
            return
        reply = await flow.on_location(
            chat.id, message.location.latitude, message.location.longitude
        )
        await message.reply_text(reply)

    async def other(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        if update.effective_message:
            await update.effective_message.reply_text(NO_PHOTO)

    application = Application.builder().token(token).build()
    application.add_handler(CommandHandler(["start", "ayuda"], start))
    application.add_handler(MessageHandler(filters.PHOTO | filters.Document.IMAGE, photo))
    application.add_handler(CallbackQueryHandler(barrio_chosen, pattern=f"^{BARRIO_PREFIX}"))
    application.add_handler(MessageHandler(filters.LOCATION, location))
    application.add_handler(MessageHandler(filters.ALL, other))
    return application


def main() -> None:
    load_dotenv(PROJECT_ROOT / ".env")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # its logs would print the token URL
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    if not token:
        raise SystemExit("Falta TELEGRAM_BOT_TOKEN (créalo con @BotFather y ponlo en .env)")
    api = HttpReportsApi(
        os.environ.get("VIGIA_API_URL", "http://127.0.0.1:8000"),
        os.environ.get("VIGIA_REPORTS_TOKEN") or None,
    )
    build_application(token, ReportFlow(api)).run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
