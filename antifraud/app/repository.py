"""Leitura do histórico da conta no PostgreSQL (somente consultas, nunca escreve)."""

from datetime import datetime, timedelta
from typing import Protocol

import psycopg

from .scoring import AccountHistory


class HistoryRepository(Protocol):
    def get_history(self, from_account_id: str, to_account_id: str, at: datetime) -> AccountHistory: ...


class PostgresHistoryRepository:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    def get_history(self, from_account_id: str, to_account_id: str, at: datetime) -> AccountHistory:
        with psycopg.connect(self._database_url, autocommit=True) as conn:
            row = conn.execute(
                """
                SELECT
                  AVG(amount_cents) FILTER (WHERE status = 'completed' AND created_at >= %(month_ago)s),
                  COUNT(*) FILTER (WHERE created_at >= %(ten_min_ago)s),
                  BOOL_OR(to_account_id = %(to)s AND status = 'completed')
                FROM transactions
                WHERE from_account_id = %(from)s AND created_at <= %(at)s
                """,
                {
                    "from": from_account_id,
                    "to": to_account_id,
                    "at": at,
                    "month_ago": at - timedelta(days=30),
                    "ten_min_ago": at - timedelta(minutes=10),
                },
            ).fetchone()

        avg, recent_count, sent_before = row if row else (None, 0, None)
        return AccountHistory(
            avg_amount_cents=float(avg) if avg is not None else None,
            transfers_last_10_min=int(recent_count or 0),
            has_sent_to_recipient_before=bool(sent_before),
        )
