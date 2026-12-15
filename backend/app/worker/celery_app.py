from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "boilerwatch",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
    include=["app.worker.tasks"],
)

celery_app.conf.update(
    timezone="UTC",
    enable_utc=True,
    beat_schedule={
        "process-due-escalations": {
            "task": "app.worker.tasks.run_due_escalations",
            "schedule": 10.0,
        },
        "check-stale-boilers": {
            "task": "app.worker.tasks.check_stale_boilers",
            "schedule": 30.0,
        },
        "check-schedule-deviations": {
            "task": "app.worker.tasks.check_schedule_deviations",
            "schedule": 60.0,
        },
        "check-utility-alerts": {
            "task": "app.worker.tasks.run_utility_alerts",
            "schedule": 60.0,
        },
    },
)
