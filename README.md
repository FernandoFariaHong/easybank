# EasyBank

Banco digital fictício, feito como projeto de portfólio, para mostrar uma aplicação completa com várias tecnologias, cada uma com um papel real.

> Projeto educacional. Nenhum dado é real e nenhum dinheiro real é movimentado.

## Arquitetura

```mermaid
flowchart LR
  C[App do cliente<br/>React] -->|JWT| API[API principal<br/>Node.js + Express]
  G[Painel do gerente<br/>Angular] -->|JWT| API
  API -->|score de risco| AF[Antifraude<br/>Python FastAPI]
  API --> DB[(PostgreSQL)]
```

| Parte | Tecnologia | Status |
|---|---|---|
| API principal | Node.js, Express, TypeScript | ✅ Etapa 1 |
| Banco de dados | PostgreSQL (Docker) | ✅ Etapa 1 |
| Antifraude | Python, FastAPI | ⏳ Etapa 2 |
| App do cliente | React + Playwright | ⏳ Etapa 3 |
| Painel do gerente | Angular + Playwright | ⏳ Etapa 4 |
| Infra e CI | Docker Compose, GitHub Actions | ⏳ Etapa 5 |

**Fluxo principal:** o cliente transfere → a API consulta o antifraude → se o score for alto, a transferência fica **em análise** (o valor sai da origem, mas não chega ao destino) → o gerente **aprova** (o valor é creditado) ou **rejeita** (o valor volta para a origem).

## Como rodar

Pré-requisitos: Node.js 20+ e Docker Desktop.

```bash
docker compose up -d          # sobe o PostgreSQL (porta 5433)
cd api
cp .env.example .env
npm install
npm run migrate               # cria as tabelas
npm run seed                  # usuários de demonstração (senha: Senha123)
npm run dev                   # API em http://localhost:3000
npm test                      # testes unitários e de integração
```

Usuários de demonstração: `ana@easybank.dev`, `bruno@easybank.dev` (clientes) e `gerente@easybank.dev` (gerente).

## API (etapa 1)

| Método | Rota | Quem | Descrição |
|---|---|---|---|
| POST | `/auth/register` | público | Cadastro (cria a conta com R$ 1.000 simulados) |
| POST | `/auth/login` | público | Login, devolve JWT |
| GET | `/accounts/me` | cliente | Número da conta e saldo |
| GET | `/accounts/me/statement?limit&offset` | cliente | Extrato paginado |
| POST | `/transfers` | cliente | Transferência por `toAccountNumber` ou Pix por `pixKey` (e-mail). Aceita o header `Idempotency-Key` |
| GET | `/manager/customers` | gerente | Clientes e contas |
| GET | `/manager/transactions?status=pending_review` | gerente | Transações (filtro por status) |
| POST | `/manager/transactions/:id/approve` | gerente | Aprova transação em análise |
| POST | `/manager/transactions/:id/reject` | gerente | Rejeita e devolve o valor |
| PATCH | `/manager/accounts/:id/status` | gerente | Bloqueia ou desbloqueia uma conta |

Valores sempre em **centavos inteiros** (`amountCents`), para evitar erros de arredondamento. Erros seguem um formato único:

```json
{ "error": { "code": "INSUFFICIENT_FUNDS", "message": "Saldo insuficiente" } }
```

## Decisões técnicas

- **Camadas separadas:** rotas (HTTP e validação com Zod) → serviço (regras) → repositório (SQL). As regras puras ficam em `transfers.rules.ts`, testadas sem banco.
- **Sem saldo negativo:** a transferência roda numa transação do PostgreSQL com `SELECT ... FOR UPDATE`, travando as contas sempre na mesma ordem para evitar deadlock. Uma `CHECK (balance_cents >= 0)` no banco é a última barreira.
- **Idempotência:** reenviar a mesma `Idempotency-Key` (duplo clique, retry de rede) devolve a transação original, sem debitar de novo.
- **Antifraude fora da transação:** a chamada HTTP ao serviço de risco acontece antes de abrir a transação, para não segurar locks. Se o antifraude cair, a transferência vai para análise manual (*fail-safe*), nunca é aprovada às cegas.
- **Segurança:** senhas com bcrypt, JWT com algoritmo fixo, mesma resposta para e-mail inexistente e senha errada, `helmet`, limite no corpo da requisição e erros internos sem vazar detalhes.

## Testes

33 testes com Vitest e Supertest, rodando contra um banco PostgreSQL de teste separado (`easybank_test`):

- **Unitários:** regras de transferência e cliente do antifraude (com `fetch` simulado).
- **Integração:** cadastro e login, transferência e Pix, saldo insuficiente, validação, **10 transferências simultâneas sem saldo negativo**, idempotência, fluxo de análise, aprovação, rejeição e bloqueio de conta pelo gerente.
