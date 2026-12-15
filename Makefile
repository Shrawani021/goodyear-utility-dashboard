.PHONY: up down logs migrate seed test lint

up:
	docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f api

migrate:
	docker compose exec api alembic upgrade head

seed:
	docker compose exec api python -m app.db.seed

test:
	docker compose exec api pytest -v

lint:
	docker compose exec api ruff check app tests
