"""Serviço antifraude do EasyBank: recebe uma transferência e devolve um score de risco (0 a 100)."""

from datetime import datetime
from typing import Annotated

from fastapi import Depends, FastAPI
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from .config import settings
from .repository import HistoryRepository, PostgresHistoryRepository
from .scoring import calculate_risk

app = FastAPI(title="EasyBank Antifraude", version="0.1.0")


class CamelModel(BaseModel):
    # A API Node manda os campos em camelCase (fromAccountId, amountCents...)
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class ScoreRequest(CamelModel):
    transaction_id: str | None = None
    from_account_id: str = Field(min_length=1)
    to_account_id: str = Field(min_length=1)
    amount_cents: int = Field(gt=0)
    created_at: AwareDatetime  # exige fuso horário (ex.: ...Z), para a regra de horário ser confiável


class ScoreResponse(BaseModel):
    score: int = Field(ge=0, le=100)
    reasons: list[str]


_repository = PostgresHistoryRepository(settings.database_url)


def get_repository() -> HistoryRepository:
    """Dependência injetável: os testes trocam por um repositório falso."""
    return _repository


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/score", response_model=ScoreResponse)
def score(
    request: ScoreRequest,
    repository: Annotated[HistoryRepository, Depends(get_repository)],
) -> ScoreResponse:
    created_at: datetime = request.created_at
    history = repository.get_history(request.from_account_id, request.to_account_id, created_at)
    result = calculate_risk(request.amount_cents, created_at, history, settings.timezone)
    return ScoreResponse(score=result.score, reasons=result.reasons)
