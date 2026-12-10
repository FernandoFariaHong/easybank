from datetime import datetime, timezone

import pytest

from app.scoring import AccountHistory, calculate_risk

TZ = "America/Sao_Paulo"
# 15h em São Paulo (18h UTC): horário comercial
AFTERNOON = datetime(2026, 12, 10, 18, 0, tzinfo=timezone.utc)
# 03h em São Paulo (06h UTC): madrugada
NIGHT = datetime(2026, 12, 10, 6, 0, tzinfo=timezone.utc)

NORMAL = AccountHistory(avg_amount_cents=10_000, transfers_last_10_min=0, has_sent_to_recipient_before=True)


def test_transferencia_comum_tem_score_zero():
    result = calculate_risk(15_000, AFTERNOON, NORMAL, TZ)
    assert result.score == 0
    assert result.reasons == []


def test_valor_fora_do_padrao_da_conta():
    result = calculate_risk(30_001, AFTERNOON, NORMAL, TZ)  # > 3x a média de R$ 100
    assert result.reasons == ["OUT_OF_PATTERN_AMOUNT"]
    assert result.score == 40


def test_exatamente_tres_vezes_a_media_nao_e_fora_do_padrao():
    assert calculate_risk(30_000, AFTERNOON, NORMAL, TZ).score == 0


def test_primeira_transferencia_de_valor_alto():
    history = AccountHistory(avg_amount_cents=None, transfers_last_10_min=0, has_sent_to_recipient_before=False)
    result = calculate_risk(500_000, AFTERNOON, history, TZ)
    assert "FIRST_TRANSFER_HIGH_AMOUNT" in result.reasons
    assert "NEW_RECIPIENT" in result.reasons


def test_primeira_transferencia_de_valor_baixo_nao_pontua():
    history = AccountHistory(avg_amount_cents=None, transfers_last_10_min=0, has_sent_to_recipient_before=False)
    assert calculate_risk(5_000, AFTERNOON, history, TZ).score == 0


def test_madrugada_no_fuso_de_sao_paulo():
    assert calculate_risk(15_000, NIGHT, NORMAL, TZ).reasons == ["UNUSUAL_HOUR"]


@pytest.mark.parametrize(("count", "expected"), [(4, False), (5, True)])
def test_muitas_transferencias_em_pouco_tempo(count, expected):
    history = AccountHistory(avg_amount_cents=10_000, transfers_last_10_min=count, has_sent_to_recipient_before=True)
    assert ("HIGH_FREQUENCY" in calculate_risk(10_000, AFTERNOON, history, TZ).reasons) is expected


def test_valor_muito_alto_independente_do_historico():
    rich = AccountHistory(avg_amount_cents=2_000_000, transfers_last_10_min=0, has_sent_to_recipient_before=True)
    assert calculate_risk(1_000_000, AFTERNOON, rich, TZ).reasons == ["LARGE_AMOUNT"]


def test_score_e_limitado_a_100():
    worst = AccountHistory(avg_amount_cents=100, transfers_last_10_min=10, has_sent_to_recipient_before=False)
    result = calculate_risk(5_000_000, NIGHT, worst, TZ)
    assert result.score == 100
    assert set(result.reasons) == {"OUT_OF_PATTERN_AMOUNT", "LARGE_AMOUNT", "UNUSUAL_HOUR", "HIGH_FREQUENCY", "NEW_RECIPIENT"}
