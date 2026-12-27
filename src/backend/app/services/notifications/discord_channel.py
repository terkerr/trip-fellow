import logging
import re
from typing import Any

import httpx

from app.schemas.notification import validate_discord_webhook_url
from app.services.notifications.formatters import build_discord_payload
from app.services.notifications.types import NotificationEvent, NotificationEventType

logger = logging.getLogger(__name__)

_WEBHOOK_TOKEN_MASK_RE = re.compile(r"(/api/webhooks/\d+/)[A-Za-z0-9._-]+")
DISCORD_TIMEOUT_SECONDS = 5.0


def mask_webhook_url(url: str) -> str:
    """Mask the secret token segment of a Discord webhook URL before logging."""
    return _WEBHOOK_TOKEN_MASK_RE.sub(r"\1***", url)


async def send_discord_message(
    webhook_url: str,
    payload: dict[str, Any],
    *,
    timeout: float = DISCORD_TIMEOUT_SECONDS,
) -> tuple[bool, str | None]:
    """Send a JSON payload to a validated Discord Incoming Webhook URL.

    Returns `(True, None)` on any HTTP 2xx response (including Discord's `204 No Content`),
    otherwise logs safely with a masked URL and returns `(False, safe_error_message)`.
    """
    try:
        validated_url = validate_discord_webhook_url(webhook_url)
    except ValueError as exc:
        logger.warning("Rejected invalid Discord webhook URL: %s", exc)
        return False, str(exc)

    if not validated_url:
        return False, "Discord webhook URL is not configured."

    masked = mask_webhook_url(validated_url)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(validated_url, json=payload)
    except httpx.TimeoutException:
        logger.warning("Discord webhook timed out (%s).", masked)
        return False, "Discord webhook request timed out."
    except httpx.HTTPError as exc:
        logger.warning("Discord webhook transport error (%s): %s", masked, exc.__class__.__name__)
        return False, "Unable to reach Discord webhook endpoint."

    if response.is_success:
        return True, None

    logger.warning(
        "Discord webhook returned HTTP %s (%s).",
        response.status_code,
        masked,
    )
    return False, f"Discord returned HTTP {response.status_code}."


class DiscordChannel:
    """Sends rich color-coded Discord Embeds to a trip's optional incoming webhook."""

    name = "discord"

    async def send(
        self,
        event: NotificationEvent,
        *,
        webhook_url: str | None = None,
        category_enabled: bool = True,
        **_: Any,
    ) -> bool:
        """Deliver an event to Discord when configured and enabled for its category."""
        if not webhook_url:
            return False

        is_test = event.event_type_value == NotificationEventType.TEST_DISCORD.value
        if not is_test and not category_enabled:
            return False

        payload = build_discord_payload(event)
        ok, _ = await send_discord_message(webhook_url, payload)
        return ok
