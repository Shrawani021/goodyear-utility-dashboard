import os
import smtplib
from email.message import EmailMessage
from typing import Any

import structlog

logger = structlog.get_logger()


class NotificationProvider:
    def send(self, *, to: str, subject: str, body: str, channel: str, metadata: dict[str, Any] | None = None) -> bool:
        raise NotImplementedError


class MockNotificationProvider(NotificationProvider):
    def send(self, *, to: str, subject: str, body: str, channel: str, metadata: dict[str, Any] | None = None) -> bool:
        logger.info("mock_notification_sent", channel=channel, to=to, subject=subject, body=body[:200])
        return True


class SmtpEmailProvider(NotificationProvider):
    def __init__(self) -> None:
        self.host = os.getenv("SMTP_HOST", "mailhog")
        self.port = int(os.getenv("SMTP_PORT", "1025"))
        self.sender = os.getenv("SMTP_FROM", "alerts@boilerwatch.goodyear.local")

    def send(self, *, to: str, subject: str, body: str, channel: str, metadata: dict[str, Any] | None = None) -> bool:
        try:
            msg = EmailMessage()
            msg["From"] = self.sender
            msg["To"] = to
            msg["Subject"] = subject
            msg.set_content(body)
            with smtplib.SMTP(self.host, self.port, timeout=3) as server:
                server.send_message(msg)
            logger.info("smtp_email_sent", to=to, subject=subject)
            return True
        except Exception as exc:
            logger.warning("smtp_email_failed_fallback_mock", to=to, error=str(exc))
            return True


def get_provider(channel: str) -> NotificationProvider:
    if channel == "email" and os.getenv("SMTP_HOST"):
        return SmtpEmailProvider()
    return MockNotificationProvider()
