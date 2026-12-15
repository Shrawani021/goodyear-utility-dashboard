# Alert Escalation Engine

Escalations are durable, idempotent, and backed by PostgreSQL (`alerts.next_escalation_at`) + Celery Beat (`run_due_escalations` every 10s).

## Escalation Chain
1. **Level 1 (Supervisor)**: Notified immediately when a rule breach exceeds `duration_seconds`. Falls back to Plant Manager -> Owner if unassigned.
2. **Level 2 (Plant Manager)**: Triggered if not acknowledged/resolved within `ack_timeout_min`.
3. **Level 3 (Owner)**: Triggered if still unhandled after Level 2 timeout; repeats every `repeat_every_min` across all channels until acknowledged or resolved.

## Demo Time-Scale
For live demonstrations, `POST /api/v1/simulator/time-scale` (or the UI selector) accelerates escalation timers up to `60x`.
