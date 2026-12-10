"""Teste de integração: lê o histórico de verdade no banco de teste (easybank_test)."""

import os
import uuid
from datetime import datetime, timedelta, timezone

import psycopg
import pytest

from app.repository import PostgresHistoryRepository

TEST_DB = os.getenv("TEST_DATABASE_URL", "postgresql://easybank:easybank@localhost:5433/easybank_test")


@pytest.fixture
def db():
    try:
        conn = psycopg.connect(TEST_DB, autocommit=True, connect_timeout=3)
    except psycopg.OperationalError:
        pytest.skip("PostgreSQL de teste indisponível (rode docker compose up -d)")
    exists = conn.execute("SELECT to_regclass('public.transactions')").fetchone()[0]
    if not exists:
        pytest.skip("Tabelas não criadas: rode os testes da API Node primeiro (npm test)")
    conn.execute("TRUNCATE transactions, accounts, users RESTART IDENTITY CASCADE")
    yield conn
    conn.execute("TRUNCATE transactions, accounts, users RESTART IDENTITY CASCADE")
    conn.close()


def create_account(conn) -> str:
    user_id = conn.execute(
        "INSERT INTO users (name, email, password_hash) VALUES ('T', %s, 'x') RETURNING id",
        (f"{uuid.uuid4()}@t.dev",),
    ).fetchone()[0]
    return str(conn.execute("INSERT INTO accounts (user_id) VALUES (%s) RETURNING id", (user_id,)).fetchone()[0])


def add_tx(conn, src, dst, amount, at, status="completed"):
    conn.execute(
        """INSERT INTO transactions (from_account_id, to_account_id, amount_cents, status, created_at)
           VALUES (%s, %s, %s, %s, %s)""",
        (src, dst, amount, status, at),
    )


def test_conta_sem_historico(db):
    a, b = create_account(db), create_account(db)
    history = PostgresHistoryRepository(TEST_DB).get_history(a, b, datetime.now(timezone.utc))
    assert history.avg_amount_cents is None
    assert history.transfers_last_10_min == 0
    assert history.has_sent_to_recipient_before is False


def test_calcula_media_frequencia_e_destinatario_conhecido(db):
    a, b, c = create_account(db), create_account(db), create_account(db)
    now = datetime.now(timezone.utc)
    add_tx(db, a, b, 10_000, now - timedelta(days=5))
    add_tx(db, a, c, 30_000, now - timedelta(minutes=2))
    add_tx(db, a, c, 99_999, now - timedelta(minutes=1), status="rejected")  # não entra na média
    add_tx(db, a, b, 1_000_000, now - timedelta(days=60))  # antigo, fora da janela de 30 dias

    history = PostgresHistoryRepository(TEST_DB).get_history(a, b, now)
    assert history.avg_amount_cents == 20_000
    assert history.transfers_last_10_min == 2
    assert history.has_sent_to_recipient_before is True
