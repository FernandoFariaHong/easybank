import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ErrorMessage } from '../components/ErrorMessage';
import { Icon } from '../components/Icon';
import { ListSkeleton, PageSkeleton } from '../components/Skeleton';
import { api, type CardSummary, type InstallmentOption, type Invoice, type Purchase, type VirtualCard } from '../lib/api';
import { formatDay, invoiceStatusLabel } from '../lib/labels';
import { formatCents, parseToCents } from '../lib/money';
import { PinCanceled, usePin } from '../lib/pin';
import { Money, usePreferences } from '../lib/preferences';
import { useCountUp } from '../lib/useCountUp';

const purchaseDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

/** Fatura que interessa primeiro: a que falta pagar (vencida ou fechada), senão a aberta. */
function defaultInvoice(card: CardSummary): string {
  const due = card.invoices.find((i) => (i.status === 'overdue' || i.status === 'closed') && i.remainingCents > 0);
  return (due ?? card.invoices.find((i) => i.month === card.openMonth) ?? card.invoices[0]).month;
}

type Panel = null | 'pay' | 'installments' | 'limit';

export function CardPage() {
  const { withPin } = usePin();
  const { hideValues } = usePreferences();
  const [card, setCard] = useState<CardSummary | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [detail, setDetail] = useState<(Invoice & { purchases: Purchase[] }) | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [options, setOptions] = useState<InstallmentOption[] | null>(null);
  const [virtual, setVirtual] = useState<VirtualCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const available = useCountUp(card?.availableCents ?? 0);

  const loadCard = useCallback(async () => {
    const c = await api.card();
    setCard(c);
    setMonth((m) => m ?? defaultInvoice(c));
    return c;
  }, []);

  useEffect(() => {
    loadCard().catch(setError);
  }, [loadCard]);

  useEffect(() => {
    if (!month) return;
    setDetail(null);
    api.invoice(month).then(setDetail).catch(setError);
  }, [month]);

  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      if (!(err instanceof PinCanceled)) setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function refresh(m = month) {
    await loadCard();
    if (m) setDetail(await api.invoice(m));
  }

  function handlePay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const amountCents = parseToCents(String(new FormData(event.currentTarget).get('amount')));
    if (!amountCents) {
      setError(new Error('Informe um valor válido, por exemplo 150,00.'));
      return;
    }
    void run(async () => {
      await withPin(`Confirme o pagamento de ${formatCents(amountCents)}`, (pin) => api.payInvoice(detail.month, amountCents, pin));
      setNotice(`Pagamento de ${formatCents(amountCents)} feito com o saldo da conta.`);
      setPanel(null);
      await refresh(detail.month);
    });
  }

  function openInstallments() {
    if (!detail) return;
    setPanel('installments');
    setOptions(null);
    api.installmentOptions(detail.month).then(setOptions).catch(setError);
  }

  function chooseInstallments(option: InstallmentOption) {
    if (!detail) return;
    void run(async () => {
      await withPin(`Parcelar em ${option.count}x de ${formatCents(option.installmentCents)}`, (pin) =>
        api.payInInstallments(detail.month, option.count, pin),
      );
      setNotice(`Fatura parcelada em ${option.count}x de ${formatCents(option.installmentCents)}. As parcelas entram nas próximas faturas.`);
      setPanel(null);
      await refresh(detail.month);
    });
  }

  function toggleBlock() {
    if (!card) return;
    void run(async () => {
      setCard(await api.updateCard({ blocked: !card.blocked }));
      setNotice(card.blocked ? 'Cartão desbloqueado.' : 'Cartão bloqueado. Nenhuma compra nova será aprovada.');
    });
  }

  function handleLimit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const limitCents = parseToCents(String(new FormData(event.currentTarget).get('limit')));
    if (!limitCents) {
      setError(new Error('Informe um valor válido, por exemplo 3.000,00.'));
      return;
    }
    void run(async () => {
      setCard(await api.updateCard({ limitCents }));
      setNotice(`Limite ajustado para ${formatCents(limitCents)}.`);
      setPanel(null);
    });
  }

  function createVirtual() {
    void run(async () => {
      setVirtual(await withPin('Confirme para gerar o cartão virtual', (pin) => api.createVirtualCard(pin)));
      await loadCard();
    });
  }

  if (!card) return error ? <ErrorMessage error={error} /> : <PageSkeleton cards={2} />;

  const used = card.limitCents - card.availableCents;
  const canInstall = detail && (detail.status === 'closed' || detail.status === 'overdue') && detail.remainingCents > 0;

  return (
    <>
      <header className="page-head">
        <h1>Cartão de crédito</h1>
        <span className="muted">
          Fecha dia {card.closingDay}, vence dia {card.dueDay}
        </span>
      </header>

      <div className="card-grid">
        <div className={`plastic ${card.blocked ? 'is-blocked' : ''}`} aria-label={`Cartão final ${card.last4}${card.blocked ? ', bloqueado' : ''}`}>
          <span className="plastic-brand">EasyBank</span>
          <span className="plastic-chip" aria-hidden="true" />
          <span className="plastic-number">•••• •••• •••• {card.last4}</span>
          <span className="plastic-kind">{card.blocked ? 'bloqueado' : 'crédito'}</span>
        </div>

        <section className="card" aria-label="Limite">
          <span className="muted">Limite disponível</span>
          <strong className="big-number" data-testid="card-available">{hideValues ? 'R$ ••••' : formatCents(available)}</strong>
          <div className="progress" role="progressbar" aria-label="Limite usado" aria-valuenow={Math.round((used / card.limitCents) * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${(used / card.limitCents) * 100}%` }} />
          </div>
          <span className="muted small">
            Usado <Money cents={used} /> de <Money cents={card.limitCents} />
          </span>
          <div className="actions">
            <button type="button" className="secondary" onClick={toggleBlock} disabled={busy} aria-pressed={card.blocked}>
              <Icon name="lock" size={18} /> {card.blocked ? 'Desbloquear cartão' : 'Bloquear cartão'}
            </button>
            <button type="button" className="secondary" onClick={() => setPanel(panel === 'limit' ? null : 'limit')}>
              Ajustar limite
            </button>
          </div>
          {panel === 'limit' && (
            <form className="inline-form" onSubmit={handleLimit} aria-label="Ajustar limite">
              <label>
                Novo limite (R$)
                <input name="limit" inputMode="decimal" defaultValue={(card.limitCents / 100).toFixed(2).replace('.', ',')} autoFocus />
              </label>
              <span className="muted small">
                Entre {formatCents(Math.max(10_000, card.usedCents))} (já usado) e {formatCents(card.maxLimitCents)} (aprovado para você).
              </span>
              <div className="actions">
                <button type="submit" disabled={busy}>Salvar limite</button>
                <button type="button" className="secondary" onClick={() => setPanel(null)}>Cancelar</button>
              </div>
            </form>
          )}
        </section>
      </div>

      <section className="card virtual-card" aria-label="Cartão virtual">
        <div className="section-head">
          <h2>Cartão virtual</h2>
          <button type="button" className="secondary" onClick={createVirtual} disabled={busy || card.blocked}>
            {card.virtual ? 'Gerar um novo' : 'Gerar cartão virtual'}
          </button>
        </div>
        <p className="muted small">Use em compras pela internet. Se vazar, gere outro: o anterior deixa de valer.</p>
        {virtual ? (
          <div className="virtual-reveal" role="status">
            <code data-testid="virtual-number">{virtual.number.match(/.{4}/g)!.join(' ')}</code>
            <span>Validade {virtual.expiry} · Código {virtual.cvv}</span>
            <p className="alert alert-warning">Anote agora: por segurança, o número completo só aparece uma vez.</p>
          </div>
        ) : card.virtual ? (
          <p>
            Final <b>{card.virtual.last4}</b> · validade {card.virtual.expiry}
          </p>
        ) : null}
      </section>

      <section className="card">
        <div
          className="invoice-tabs"
          role="tablist"
          aria-label="Faturas"
          // Com muitas faturas, mantém a selecionada visível
          ref={(el) => el?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' })}
        >
          {card.invoices.map((inv) => (
            <button
              key={inv.month}
              role="tab"
              aria-selected={inv.month === month}
              className={`invoice-tab status-${inv.status}`}
              onClick={() => {
                setMonth(inv.month);
                setPanel(null);
                setNotice(null);
                setError(null);
              }}
            >
              {inv.status === 'paid' && (
                <span className="paid-seal" aria-hidden="true">
                  ✓
                </span>
              )}
              <span>{inv.label}</span>
              <small>{invoiceStatusLabel(inv, card.invoices)}</small>
            </button>
          ))}
        </div>

        {notice && <p className="alert alert-success" role="status">{notice}</p>}
        <ErrorMessage error={error} />

        {!detail ? (
          <ListSkeleton rows={4} />
        ) : (
          <>
            <div className="invoice-head">
              <div>
                <span className={`badge status-badge status-${detail.status}`}>Fatura {invoiceStatusLabel(detail, card.invoices).toLowerCase()}</span>
                <strong className="big-number" data-testid="invoice-total">{hideValues ? 'R$ ••••' : formatCents(detail.totalCents)}</strong>
                <span className="muted small">
                  Fecha em {formatDay(detail.closingDate)} · vence em {formatDay(detail.dueDate)}
                  {detail.paidCents > 0 && ` · pago ${formatCents(detail.paidCents)}`}
                </span>
              </div>
              {detail.remainingCents > 0 && panel !== 'pay' && (
                <div className="actions">
                  <button onClick={() => setPanel('pay')}>Pagar fatura</button>
                  {canInstall && (
                    <button className="secondary" onClick={openInstallments}>
                      Parcelar fatura
                    </button>
                  )}
                </div>
              )}
            </div>

            {panel === 'pay' && (
              <form className="inline-form" onSubmit={handlePay} noValidate aria-label="Pagar fatura">
                <label>
                  Valor do pagamento (R$)
                  <input
                    name="amount"
                    inputMode="decimal"
                    autoFocus
                    defaultValue={(detail.remainingCents / 100).toFixed(2).replace('.', ',')}
                  />
                </label>
                <span className="muted small">Falta pagar {formatCents(detail.remainingCents)}. O valor sai do saldo da conta.</span>
                <div className="actions">
                  <button type="submit" disabled={busy}>{busy ? 'Pagando...' : 'Confirmar pagamento'}</button>
                  <button type="button" className="secondary" onClick={() => setPanel(null)}>Cancelar</button>
                </div>
              </form>
            )}

            {panel === 'installments' && (
              <div className="inline-form" aria-label="Opções de parcelamento">
                <b>Parcelar {formatCents(detail.remainingCents)}</b>
                <span className="muted small">Juros de 2,99% ao mês. As parcelas entram nas próximas faturas e não saem do saldo da conta.</span>
                {!options ? (
                  <ListSkeleton rows={3} />
                ) : (
                  <ul className="installment-options">
                    {options.map((o) => (
                      <li key={o.count}>
                        <button type="button" className="secondary" disabled={busy} onClick={() => chooseInstallments(o)}>
                          <b>
                            {o.count}x de {formatCents(o.installmentCents)}
                          </b>
                          <span className="muted small">total {formatCents(o.totalCents)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button type="button" className="link-button" onClick={() => setPanel(null)}>
                  Cancelar
                </button>
              </div>
            )}

            {detail.purchases.length === 0 ? (
              <p className="muted">Nenhuma compra nesta fatura.</p>
            ) : (
              <ul className="statement" aria-label="Compras da fatura">
                {detail.purchases.map((p) => (
                  <li key={p.id}>
                    <span className="tx-icon tx-out" aria-hidden="true">{p.category.slice(0, 1)}</span>
                    <div>
                      <strong>
                        {p.merchant}
                        {p.installment && <span className="badge installment-badge">{p.installment.number}/{p.installment.total}</span>}
                      </strong>
                      <span className="muted">
                        {purchaseDate.format(new Date(p.purchasedAt))} · {p.category}
                      </span>
                    </div>
                    <div className="statement-right">
                      <span className="amount-out">
                        <Money cents={p.amountCents} />
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </>
  );
}
