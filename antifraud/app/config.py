from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql://easybank:easybank@localhost:5433/easybank"
    timezone: str = "America/Sao_Paulo"


settings = Settings()
