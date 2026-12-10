from fastapi.testclient import TestClient

from app.main import app, get_repository
from app.scoring import AccountHistory


class FakeRepository:
    def __init__(self, history: AccountHistory) -> None:
        self.history = history
        self.calls: list[tuple] = []

    def get_history(self, from_account_id, to_account_id, at):
        self.calls.append((from_account_id, to_account_id, at))
        return self.history


def client_with(history: AccountHistory) -> tuple[TestClient, FakeRepository]:
    repo = FakeRepository(history)
    app.dependency_overrides[get_repository] = lambda: repo
    return TestClient(app), repo


def teardown_function():
    app.dependency_overrides.clear()


PAYLOAD = {
    "fromAccountId": "conta-a",
    "toAccountId": "conta-b",
    "amountCents": 50_000,
    "createdAt": "2026-12-10T18:00:00Z",
}


def test_health():
    client, _ = client_with(AccountHistory(None, 0, False))
    assert client.get("/health").json() == {"status": "ok"}


def test_score_aceita_o_formato_camel_case_da_api_node():
    client, repo = client_with(AccountHistory(10_000, 0, True))
    response = client.post("/score", json=PAYLOAD)
    assert response.status_code == 200
    assert response.json() == {"score": 40, "reasons": ["OUT_OF_PATTERN_AMOUNT"]}
    assert repo.calls[0][:2] == ("conta-a", "conta-b")


def test_score_valida_o_valor():
    client, _ = client_with(AccountHistory(None, 0, False))
    response = client.post("/score", json={**PAYLOAD, "amountCents": 0})
    assert response.status_code == 422


def test_score_exige_data_com_fuso_horario():
    client, _ = client_with(AccountHistory(None, 0, False))
    response = client.post("/score", json={**PAYLOAD, "createdAt": "2026-12-10T18:00:00"})
    assert response.status_code == 422
