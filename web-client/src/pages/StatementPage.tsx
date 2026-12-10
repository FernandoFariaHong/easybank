import { useEffect, useState } from 'react';
import { ErrorMessage } from '../components/ErrorMessage';
import { ListSkeleton } from '../components/Skeleton';
import { StatementList } from '../components/StatementList';
import { api, type StatementFilters, type StatementItem, type StatementType } from '../lib/api';
import { STATEMENT_TYPE_LABEL } from '../lib/labels';
import { Money } from '../lib/preferences';

const PAGE = 20;
const PERIODS = [
  { days: 7, label: '7 dias' },
  { days: 30, label: '30 dias' },
  { days: 90, label: '90 dias' },
  { days: 0, label: 'Tudo' },
];
const TYPES: StatementType[] = ['pix', 'transfer', 'boleto', 'recharge', 'card_invoice', 'savings'];

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString('sv-SE'); // AAAA-MM-DD no fuso do navegador
}

export function StatementPage() {
  const [period, setPeriod] = useState(30);
  const [direction, setDirection] = useState<'' | 'in' | 'out'>('');
  const [type, setType] = useState<StatementType | ''>('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<StatementItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Espera o cliente parar de digitar antes de buscar
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 350);
    return () => window.clearTimeout(t);
  }, [search]);

  const filters: StatementFilters = {
    limit: PAGE,
    from: period ? daysAgo(period) : undefined,
    direction: direction || undefined,
    type: type ? [type] : undefined,
    q: query || undefined,
  };
  const key = JSON.stringify(filters);

  useEffect(() => {
    let alive = true;
    setItems(null);
    setError(null);
    api
      .statement(JSON.parse(key))
      .then((r) => {
        if (!alive) return;
        setItems(r.items);
        setHasMore(r.items.length === PAGE);
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [key]);

  async function loadMore() {
    if (!items) return;
    setLoadingMore(true);
    try {
      const r = await api.statement({ ...filters, offset: items.length });
      setItems([...items, ...r.items]);
      setHasMore(r.items.length === PAGE);
    } catch (e) {
      setError(e);
    } finally {
      setLoadingMore(false);
    }
  }

  const totalIn = items?.filter((i) => i.direction === 'in').reduce((s, i) => s + i.amountCents, 0) ?? 0;
  const totalOut = items?.filter((i) => i.direction === 'out' && i.status !== 'rejected').reduce((s, i) => s + i.amountCents, 0) ?? 0;

  return (
    <>
      <header className="page-head">
        <h1>Extrato</h1>
        <span className="muted">Toque em um lançamento para ver o comprovante</span>
      </header>

      <section className="card filters" aria-label="Filtros do extrato">
        <div className="chips" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <button key={p.days} type="button" className="chip" aria-pressed={period === p.days} onClick={() => setPeriod(p.days)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="filter-row">
          <label className="search-field">
            <span className="sr-only">Buscar no extrato</span>
            <input type="search" placeholder="Buscar por nome ou descrição" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <label>
            <span className="sr-only">Tipo</span>
            <select value={type} onChange={(e) => setType(e.target.value as StatementType | '')} aria-label="Tipo de lançamento">
              <option value="">Todos os tipos</option>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {STATEMENT_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Entradas ou saídas</span>
            <select value={direction} onChange={(e) => setDirection(e.target.value as '' | 'in' | 'out')} aria-label="Entradas ou saídas">
              <option value="">Entradas e saídas</option>
              <option value="in">Só entradas</option>
              <option value="out">Só saídas</option>
            </select>
          </label>
        </div>
        {items && items.length > 0 && (
          <p className="muted small totals">
            Na lista: entrou <b className="amount-in"><Money cents={totalIn} /></b> · saiu <b><Money cents={totalOut} /></b>
          </p>
        )}
      </section>

      <section className="card">
        <ErrorMessage error={error} />
        {!items && !error && <ListSkeleton rows={6} />}
        {items && items.length === 0 && <p className="muted">Nenhum lançamento com esses filtros. Tente outro período ou tipo.</p>}
        {items && items.length > 0 && <StatementList items={items} />}
        {hasMore && (
          <button type="button" className="secondary" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Carregando...' : 'Carregar mais'}
          </button>
        )}
      </section>
    </>
  );
}
