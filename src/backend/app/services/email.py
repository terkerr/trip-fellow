"""Email delivery service with optional SMTP and deterministic dev/test mode."""

from __future__ import annotations

import logging
import smtplib
from dataclasses import dataclass
from email.message import EmailMessage

from app.core.config import settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class EmailDeliveryResult:
    """Outcome of an OTP or transactional email delivery attempt."""

    delivered: bool
    mode: str
    recipient: str
    subject: str
    dev_otp: str | None = None


_DEV_OUTBOX: list[dict[str, str]] = []


def get_dev_outbox() -> list[dict[str, str]]:
    """Return in-memory delivered dev emails (used in local dev and tests)."""
    return list(_DEV_OUTBOX)


def clear_dev_outbox() -> None:
    """Clear the in-memory dev outbox."""
    _DEV_OUTBOX.clear()


def _build_otp_message(recipient: str, code: str, purpose: str) -> tuple[str, str]:
    if purpose == "reset_password":
        subject = "Trip Fellow — Password Recovery Verification Code"
        body = (
            f"Your Trip Fellow password recovery code is: {code}\n\n"
            f"This code expires in {settings.OTP_EXPIRE_MINUTES} minutes. "
            "If you did not request a password reset, you can safely ignore this email."
        )
    else:
        subject = "Trip Fellow — Verify Your Email Address"
        body = (
            f"Welcome to Trip Fellow! Your 6-digit email verification code is: {code}\n\n"
            f"This code expires in {settings.OTP_EXPIRE_MINUTES} minutes."
        )
    return subject, body


def send_otp_email(recipient: str, code: str, purpose: str) -> EmailDeliveryResult:
    """Send a 6-digit OTP via SMTP when configured, or deterministic dev delivery otherwise."""
    subject, body = _build_otp_message(recipient, code, purpose)

    if settings.smtp_enabled and settings.SMTP_HOST:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_FROM
        msg["To"] = recipient
        msg.set_content(body)

        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as smtp:
            if settings.SMTP_USE_TLS:
                smtp.starttls()
            if settings.SMTP_USER and settings.SMTP_PASSWORD:
                smtp.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            smtp.send_message(msg)

        logger.info("Sent %s OTP email to %s via SMTP", purpose, recipient)
        return EmailDeliveryResult(
            delivered=True,
            mode="smtp",
            recipient=recipient,
            subject=subject,
            dev_otp=None,
        )

    _DEV_OUTBOX.append(
        {
            "recipient": recipient,
            "purpose": purpose,
            "subject": subject,
            "code": code,
            "body": body,
        }
    )
    if len(_DEV_OUTBOX) > 100:
        del _DEV_OUTBOX[:-100]

    logger.info(
        "[DEV OTP DELIVERY] purpose=%s recipient=%s code=%s",
        purpose,
        recipient,
        code,
    )
    return EmailDeliveryResult(
        delivered=True,
        mode="dev_console",
        recipient=recipient,
        subject=subject,
        dev_otp=code if settings.expose_dev_otp else None,
    )
