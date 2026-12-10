"""Regras de risco. Funções puras: recebem o histórico pronto e não acessam banco nem rede."""

from dataclasses import dataclass, field
from datetime import datetime
from zoneinfo import ZoneInfo

# Limites em centavos
LARGE_AMOUNT_CENTS = 1_000_000  # R$ 10.000,00
FIRST_TRANSFER_HIGH_CENTS = 500_000  # R$ 5.000,00
NEW_RECIPIENT_MIN_CENTS = 100_000  # R$ 1.000,00
OUT_OF_PATTERN_FACTOR = 3  # valor > 3x a média recente
HIGH_FREQUENCY_COUNT = 5  # transferências nos últimos 10 minutos
NIGHT_START_HOUR, NIGHT_END_HOUR = 0, 6  # madrugada (00h às 05h59)

# Pontos de cada regra; o score final é limitado a 100
WEIGHTS = {
    "OUT_OF_PATTERN_AMOUNT": 40,
    "FIRST_TRANSFER_HIGH_AMOUNT": 30,
    "HIGH_FREQUENCY": 30,
    "LARGE_AMOUNT": 25,
    "UNUSUAL_HOUR": 20,
    "NEW_RECIPIENT": 10,
}


@dataclass(frozen=True)
class AccountHistory:
    """Resumo do comportamento recente da conta de origem."""

    avg_amount_cents: float | None  # média dos últimos 30 dias (None = sem histórico)
    transfers_last_10_min: int
    has_sent_to_recipient_before: bool


@dataclass(frozen=True)
class RiskResult:
    score: int
    reasons: list[str] = field(default_factory=list)


def calculate_risk(amount_cents: int, created_at: datetime, history: AccountHistory, tz: str) -> RiskResult:
    reasons: list[str] = []

    if history.avg_amount_cents is None:
        if amount_cents >= FIRST_TRANSFER_HIGH_CENTS:
            reasons.append("FIRST_TRANSFER_HIGH_AMOUNT")
    elif amount_cents > history.avg_amount_cents * OUT_OF_PATTERN_FACTOR:
        reasons.append("OUT_OF_PATTERN_AMOUNT")

    if amount_cents >= LARGE_AMOUNT_CENTS:
        reasons.append("LARGE_AMOUNT")

    local_hour = created_at.astimezone(ZoneInfo(tz)).hour
    if NIGHT_START_HOUR <= local_hour < NIGHT_END_HOUR:
        reasons.append("UNUSUAL_HOUR")

    if history.transfers_last_10_min >= HIGH_FREQUENCY_COUNT:
        reasons.append("HIGH_FREQUENCY")

    if not history.has_sent_to_recipient_before and amount_cents >= NEW_RECIPIENT_MIN_CENTS:
        reasons.append("NEW_RECIPIENT")

    score = min(100, sum(WEIGHTS[r] for r in reasons))
    return RiskResult(score=score, reasons=reasons)
