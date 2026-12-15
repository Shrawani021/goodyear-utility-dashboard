from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ENV: str = "development"
    LOG_LEVEL: str = "INFO"

    DATABASE_URL: str = (
        "postgresql+asyncpg://boilerwatch:boilerwatch_dev_password@db:5432/boilerwatch"
    )
    SYNC_DATABASE_URL: str = (
        "postgresql+psycopg://boilerwatch:boilerwatch_dev_password@db:5432/boilerwatch"
    )
    REDIS_URL: str = "redis://redis:6379/0"
    CELERY_BROKER_URL: str = "redis://redis:6379/1"
    CELERY_RESULT_BACKEND: str = "redis://redis:6379/2"

    MQTT_BROKER_HOST: str = "mqtt"
    MQTT_BROKER_PORT: int = 1883
    MQTT_TOPIC_PREFIX: str = "goodyear/ap/boilers"

    JWT_SECRET_KEY: str = "change-me-in-production-use-64-char-random-hex"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    INGEST_API_KEY: str = "dev-ingest-key-change-me"
    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:3000"

    NOTIFICATION_PROVIDER: str = "mock"
    STALE_AFTER_SECONDS: int = 60

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


settings = Settings()
