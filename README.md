# EasyBank

[![CI](https://github.com/FernandoFariaHong/easybank/actions/workflows/ci.yml/badge.svg)](https://github.com/FernandoFariaHong/easybank/actions/workflows/ci.yml)

Banco digital fictício, feito como projeto de portfólio, para mostrar uma aplicação completa com várias tecnologias, cada uma com um papel real.

> Projeto educacional. Nenhum dado é real e nenhum dinheiro real é movimentado.

| App do cliente (React) | Painel do gerente (Angular) |
|---|---|
| ![Início do cliente](docs/screenshots/02-cliente-inicio.png) | ![Fila de análise do gerente](docs/screenshots/04-gerente-analise.png) |

**Destaques:** **livro-razão de partidas dobradas** garantido pelo próprio PostgreSQL, senha de transação, limites de Pix diurno e noturno, trilha de auditoria imutável, antifraude com regras explicáveis, aprovação manual pelo gerente, documentação OpenAPI, **111 testes automatizados** (unitários, integração e E2E) rodando no GitHub Actions a cada push, e tudo sobe com **um comando**.

## O que o cliente consegue fazer

| Área | Recursos |
|---|---|
| Conta | Saldo com opção de **esconder valores**, extrato com filtros (período, tipo, entrada/saída, busca) e **comprovante** de cada lançamento, com autenticação, PDF e compartilhar |
| Pix e transferências | Por chave ou número da conta, **contatos recentes e favoritos**, Pix copia e cola com QR Code, **agendamento** (inclusive mensal) |
| Pagamentos | Boleto pela linha digitável, recarga de celular |
| Cartão | Fatura por mês, pagamento total ou parcial, **parcelamento da fatura**, **bloqueio** temporário, ajuste de limite e **cartão virtual** |
| Investimentos | Caixinhas com meta rendendo 100% do CDI (taxa real do Banco Central) |
| Segurança | **Senha de transação** de 4 números em toda saída de dinheiro (bloqueia após 3 erros), limites de Pix por período, bloqueio de login após 5 erros, **recuperação de senha** com código, sessão que expira por inatividade |
| Experiência | **Tema escuro**, notificações, carregamento com *skeleton*, layout de celular com navegação inferior, **instalável como app (PWA)** e acessível por teclado |

## Arquitetura

```mermaid
flowchart LR
  S[Site institucional<br/>React + GSAP] -->|Entrar / Abrir conta| C
  C[App do cliente<br/>React] -->|JWT| API[API principal<br/>Node.js + Express]
  G[Painel do gerente<br/>Angular] -->|JWT| API
  API -->|score de risco| AF[Antifraude<br/>Python FastAPI]
  API --> DB[(PostgreSQL)]
```

| Parte | Tecnologia | Status |
|---|---|---|
| API principal | Node.js, Express, TypeScript | ✅ Etapa 1 |
| Banco de dados | PostgreSQL (Docker) | ✅ Etapa 1 |
| Antifraude | Python, FastAPI | ✅ Etapa 2 |
| App do cliente | React, Vite, TypeScript + Playwright | ✅ Etapa 3 |
| Caixinhas (100% do CDI) | API do Banco Central (SGS) | ✅ Extra |
| Site institucional | React, GSAP ScrollTrigger | ✅ Extra |
| Painel do gerente | Angular 21 + Playwright | ✅ Etapa 4 |
| Infra e CI | Docker Compose, Nginx, GitHub Actions | ✅ Etapa 5 |
| Nível banco | Livro-razão, auditoria, PIN, limites, OpenAPI, PWA | ✅ Etapa 6 |

**Fluxo principal:** o cliente transfere → a API consulta o antifraude → se o score for alto, a transferência fica **em análise** (o valor sai da origem, mas não chega ao destino) → o gerente **aprova** (o valor é creditado) ou **rejeita** (o valor volta para a origem).

## Rodar tudo com um comando

Pré-requisito: Docker Desktop.

```bash
docker compose up -d --build
```

| Serviço | Endereço |
|---|---|
| Site institucional | http://localhost:8082 |
| App do cliente | http://localhost:8080 |
| Painel do gerente | http://localhost:8081 |
| API (Swagger) | http://localhost:8080/api/docs |
| Antifraude (Swagger) | http://localhost:8000/docs |

Usuários de demonstração (senha `Senha123`, senha de transação `2580`): `ana@easybank.dev` e `bruno@easybank.dev` (clientes), `gerente@easybank.dev` (gerente). Os fronts são servidos pelo Nginx, que repassa `/api` para a API; a API aplica as migrations e o seed ao iniciar.

Para testar o antifraude: entre como Ana, faça 5 Pix pequenos para o Bruno e depois uma transferência alta. Ela vai para **Em análise** no painel do gerente.

## Rodar em modo de desenvolvimento

Pré-requisitos: Node.js 20+, Python 3.12+ e Docker Desktop.

```bash
docker compose up -d postgres # sobe só o PostgreSQL (porta 5433)
cd api
cp .env.example .env
npm install
npm run migrate               # cria as tabelas
npm run seed                  # usuários de demonstração (senha: Senha123)
npm run dev                   # API em http://localhost:3000
npm test                      # testes unitários e de integração
```

Serviço antifraude (Python 3.12+), em outro terminal:

```bash
cd antifraud
python -m venv .venv
.venv\Scripts\activate        # Linux/macOS: source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --port 8000   # documentação interativa em http://localhost:8000/docs
pytest                        # testes do antifraude
```

App do cliente (React), em outro terminal, com a API rodando:

```bash
cd web-client
npm install
npm run dev                   # http://localhost:5173
npx playwright install chromium   # só na primeira vez
npm run test:e2e              # sobe API e front de teste sozinho
```

Site institucional, em outro terminal:

```bash
cd site
npm install
npm run dev                   # http://localhost:5175
```

Painel do gerente (Angular), em outro terminal, com a API rodando:

```bash
cd web-manager
npm install
npm start                     # http://localhost:4200 (gerente@easybank.dev / Senha123)
npm run test:e2e              # sobe API e painel de teste sozinho
```

Com o antifraude rodando, a API usa `ANTIFRAUD_URL=http://localhost:8000` (já vem no `.env.example`).

Usuários de demonstração: `ana@easybank.dev`, `bruno@easybank.dev` (clientes) e `gerente@easybank.dev` (gerente).

## API

A documentação completa (mais de 40 rotas) fica no **Swagger**, em `/docs`, gerado a partir da especificação OpenAPI 3.1 em `/openapi.json`. As rotas principais:

| Método | Rota | Quem | Descrição |
|---|---|---|---|
| POST | `/auth/register` | público | Cadastro (cria a conta com R$ 1.000 simulados) |
| POST | `/auth/login` | público | Login, devolve JWT |
| GET | `/accounts/me` | cliente | Número da conta e saldo |
| GET | `/accounts/me/statement?limit&offset` | cliente | Extrato paginado |
| POST | `/transfers` | cliente | Transferência por `toAccountNumber` ou Pix por `pixKey`. Pede `X-Transaction-Pin` e aceita `Idempotency-Key` |
| GET | `/accounts/me/statement/:id` | cliente | Comprovante de um lançamento |
| POST | `/scheduled` | cliente | Agenda Pix, transferência ou boleto (único ou mensal) |
| POST | `/auth/forgot-password` | público | Envia um código de recuperação (caixa de e-mail simulada) |
| GET | `/manager/ledger/check` | gerente | Confere todos os saldos contra o livro-razão |
| GET | `/manager/audit` | gerente | Trilha de auditoria |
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
- **Segurança:** senhas com bcrypt, JWT com algoritmo fixo e versão (trocar a senha derruba as outras sessões), mesma resposta para e-mail inexistente e senha errada, `helmet`, limite no corpo da requisição, *rate limit* por IP e por cliente e erros internos sem vazar detalhes.
- **Livro-razão de partidas dobradas:** todo movimento de dinheiro vira um lançamento com linhas que somam zero (débito numa conta, crédito em outra ou num livro do banco, como `boleto`, `card` ou `pix_review`). Um *trigger* adiado do PostgreSQL recusa lançamentos desequilibrados, outro atualiza o saldo, e o saldo da conta **não pode ser alterado** por fora do razão. Lançamentos não podem ser editados nem apagados. O extrato é lido do razão, e o gerente confere tudo com um clique.
- **Auditoria:** login, falhas de senha, Pix, pagamentos, mudanças de limite e decisões do gerente ficam numa tabela só de inserção, com IP e o `X-Request-Id` da requisição, que também aparece nos logs em JSON.
- **Limites de Pix como no Banco Central:** diurno (6h às 20h) e noturno, conferidos dentro da mesma transação que trava a conta. Reduzir vale na hora; aumentar pede a senha de transação.
- **Agendamentos:** um processo na própria API roda os vencidos a cada minuto, com chave de idempotência por data, para nunca pagar duas vezes.

## Painel do gerente

Angular 21 com componentes standalone, **signals**, a nova sintaxe de controle de fluxo (`@if`, `@for`) e formulários reativos.

- **Em análise:** lista as transferências marcadas pelo antifraude, com remetente, destinatário, valor, score e os motivos traduzidos ("Valor fora do padrão", "Destinatário novo"...). O gerente **aprova** (valor creditado) ou **recusa** (valor devolvido).
- **Visão geral:** dinheiro dos clientes, fila de análise, movimento das últimas 24 horas, saldo devedor dos cartões, agendamentos e a **conferência do livro-razão**.
- **Clientes:** busca por nome, e-mail ou conta, e **bloqueio/desbloqueio** de contas.
- **Auditoria:** registros filtrados por área (acesso, Pix, boletos, cartão, agendamentos...).
- Interceptor HTTP que envia o JWT e volta para o login quando a sessão expira; rota protegida por *guard*; só usuários com papel de gerente entram.

## App do cliente

React + Vite + TypeScript, sem biblioteca de UI. Os recursos estão na tabela do começo deste README.

- A senha de transação é pedida por uma janela única (`usePin().withPin`) que qualquer tela usa antes de mover dinheiro; se o cliente ainda não tem senha, a mesma janela cria uma.
- Comprovante pronto para imprimir: "Baixar PDF" usa a impressão do navegador com um CSS só para o comprovante.
- PWA com *service worker* que guarda só a casca do app; dados da conta nunca vão para o cache.

- Valores digitados no formato brasileiro (`1.234,56`) e convertidos para centavos antes de ir para a API.
- Cada envio usa uma `Idempotency-Key`: duplo clique não gera transferência duplicada.
- Mensagens de erro amigáveis a partir dos códigos da API (`INSUFFICIENT_FUNDS` → "Saldo insuficiente...").
- Token JWT na `sessionStorage` (some ao fechar a aba) e acessibilidade com rótulos e `role` corretos, que também deixam os testes E2E mais robustos.

## Caixinhas que rendem 100% do CDI

Na aba **Investimentos** o cliente cria caixinhas com meta, guarda e resgata dinheiro da conta.

- A taxa vem da **API pública do Banco Central** (série SGS 4389, CDI anual), com cache de 6 horas e taxa de reserva se o BCB estiver fora do ar.
- O rendimento é composto por **dia útil** (base 252), calculado sob demanda e sempre arredondado para baixo, em centavos.
- Guardar e resgatar travam conta e caixinha na mesma ordem (`SELECT ... FOR UPDATE`), sem saldo negativo em requisições simultâneas.

## Site institucional

Página de apresentação em React + **GSAP ScrollTrigger**: ao rolar, a câmera entra no cofre do banco e um celular mostra o Pix, a análise antifraude e uma caixinha rendendo. Os botões **Entrar** e **Abrir conta** levam ao app do cliente com uma transição animada, e o app tem **Voltar ao site**. Respeita `prefers-reduced-motion`. Fotos do [Pexels](https://www.pexels.com) (licença livre).

## Antifraude (etapa 2)

`POST /score` recebe a transferência e devolve um score de 0 a 100 com os motivos. O serviço só **lê** o histórico da conta no PostgreSQL; quem decide e grava é a API Node.

| Regra | Pontos | Quando |
|---|---|---|
| `OUT_OF_PATTERN_AMOUNT` | 40 | Valor maior que 3x a média dos últimos 30 dias |
| `FIRST_TRANSFER_HIGH_AMOUNT` | 30 | Conta sem histórico enviando R$ 5.000 ou mais |
| `HIGH_FREQUENCY` | 30 | 5 ou mais transferências nos últimos 10 minutos |
| `LARGE_AMOUNT` | 25 | R$ 10.000 ou mais |
| `UNUSUAL_HOUR` | 20 | Entre 00h e 06h (horário de Brasília) |
| `NEW_RECIPIENT` | 10 | Primeira vez para esse destinatário, a partir de R$ 1.000 |

Score **≥ 70** → transferência fica **em análise** para o gerente. As regras são funções puras em `scoring.py`, separadas do acesso ao banco (`repository.py`), o que facilita testar e ajustar os pesos.

## Telas

| | |
|---|---|
| ![Login](docs/screenshots/01-login.png) | ![Senha de transação no Pix](docs/screenshots/03-cliente-pix.png) |
| ![Extrato com filtros](docs/screenshots/07-cliente-extrato.png) | ![Comprovante](docs/screenshots/08-cliente-comprovante.png) |
| ![Cartão no tema escuro](docs/screenshots/09-cliente-cartao-escuro.png) | ![Visão geral do gerente](docs/screenshots/11-gerente-visao-geral.png) |
| ![Auditoria](docs/screenshots/12-gerente-auditoria.png) | ![Clientes](docs/screenshots/05-gerente-clientes.png) |
| ![Swagger da API](docs/screenshots/13-api-docs.png) | ![Swagger do antifraude](docs/screenshots/06-antifraude-docs.png) |

<p align="center"><img src="docs/screenshots/10-cliente-celular.png" alt="App no celular" width="300" /></p>

Os prints são gerados automaticamente com o Playwright (`web-client/scripts/screenshots.mjs`) com o projeto rodando no Docker Compose.

## Testes

| Parte | Ferramenta | Testes |
|---|---|---|
| API Node | Vitest + Supertest | 73 |
| Antifraude | pytest | 16 |
| App do cliente | Playwright (E2E) | 17 |
| Painel do gerente | Playwright (E2E) | 5 |

O **GitHub Actions** (`.github/workflows/ci.yml`) roda tudo a cada push: typecheck, pytest, os testes da API com o antifraude real no ar, os dois conjuntos E2E em paralelo (cada um com seu PostgreSQL) e o build de todas as imagens Docker.

**API Node (Vitest + Supertest)**, contra um banco PostgreSQL de teste separado (`easybank_test`):

- **Unitários:** regras de transferência e cliente do antifraude (com `fetch` simulado).
- **Integração:** cadastro e login, transferência e Pix, saldo insuficiente, validação, **10 transferências simultâneas sem saldo negativo**, idempotência, fluxo de análise, aprovação, rejeição e bloqueio de conta pelo gerente, **razão sempre fechando em zero** e recusando alteração direta de saldo, comprovante, senha de transação (erro, bloqueio após 3 tentativas), limites diurno e noturno, bloqueio de login, recuperação de senha, *rate limit*, auditoria, agendamentos, parcelamento, cartão virtual e bloqueio do cartão.
- **Ponta a ponta com o antifraude real:** rode o antifraude apontando para o banco de teste e use `ANTIFRAUD_TEST_URL=http://localhost:8000 npm test`.

**App do cliente (Playwright, E2E):** o navegador usa o app de verdade, com a API real e o banco de teste: abertura de conta, login com senha errada, rotas protegidas e logout, Pix com conferência do saldo e do extrato dos dois lados, transferência por número da conta, saldo insuficiente, validação do formulário, boleto, recarga, Pix copia e cola, extrato e comprovante, esconder valores, senha de transação errada, bloqueio do cartão e agendamento.

**Painel do gerente (Playwright, E2E):** cliente comum barrado no painel, rota protegida, aprovação (confere o crédito no destino), recusa (confere a devolução na origem) e bloqueio de conta (confere que a conta bloqueada não transfere).

**Antifraude (pytest):** cada regra de risco e seus limites, a API FastAPI com repositório falso (injeção de dependência) e a consulta real de histórico no banco de teste.

## Publicar de graça

Tudo cabe em planos gratuitos, sem cartão de crédito:

1. **Banco:** crie um projeto no [Neon](https://neon.tech) (PostgreSQL) e copie a URL de conexão (com `?sslmode=require`).
2. **API e antifraude:** no [Render](https://render.com), use **New → Blueprint** apontando para este repositório. O `render.yaml` cria os dois serviços a partir dos Dockerfiles. Preencha `DATABASE_URL` nos dois, `ANTIFRAUD_URL` na API com o endereço do antifraude e `CORS_ORIGINS` com os endereços dos fronts. A API cria as tabelas e os usuários de demonstração ao iniciar.
3. **Fronts:** na [Vercel](https://vercel.com), importe o repositório três vezes, com *Root Directory* `web-client`, `web-manager` e `site`. Em `web-client/vercel.json` e `web-manager/vercel.json`, troque `easybank-api.onrender.com` pelo endereço da sua API: a Vercel repassa `/api` para ela.

No plano gratuito do Render o serviço dorme depois de 15 minutos parado, e o primeiro acesso leva cerca de um minuto para acordar.
