/** Blocos cinza animados enquanto a tela carrega (no lugar de "Carregando..."). */
export function Skeleton({ height = 16, width = '100%', radius = 8 }: { height?: number; width?: number | string; radius?: number }) {
  return <span className="skeleton" style={{ height, width, borderRadius: radius }} aria-hidden="true" />;
}

export function PageSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div className="skeleton-page" role="status" aria-label="Carregando">
      <Skeleton height={36} width={220} />
      {Array.from({ length: cards }, (_, i) => (
        <div className="card" key={i}>
          <Skeleton height={20} width="40%" />
          <Skeleton height={34} width="60%" />
          <Skeleton height={14} />
          <Skeleton height={14} width="80%" />
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="stack" role="status" aria-label="Carregando">
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton-row" key={i}>
          <Skeleton height={38} width={38} radius={12} />
          <div className="stack" style={{ flex: 1, gap: 6 }}>
            <Skeleton height={14} width="55%" />
            <Skeleton height={12} width="30%" />
          </div>
          <Skeleton height={16} width={80} />
        </div>
      ))}
    </div>
  );
}
