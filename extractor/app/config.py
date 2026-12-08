import os
from functools import lru_cache
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="PILLPAL_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    openai_api_key: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    @model_validator(mode="after")
    def _fallback_standard_env_keys(self) -> "Settings":
        if not self.openai_api_key:
            self.openai_api_key = os.getenv("OPENAI_API_KEY", "").strip()
        if not self.gemini_api_key:
            self.gemini_api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
        env_model = os.getenv("GEMINI_MODEL", "").strip()
        if env_model and self.gemini_model == "gemini-2.5-flash":
            self.gemini_model = env_model
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
