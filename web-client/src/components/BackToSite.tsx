import type { MouseEvent } from 'react';

// Site institucional: 5175 no modo desenvolvimento, 8082 no Docker Compose
const SITE_URL =
  import.meta.env.VITE_SITE_URL ?? (import.meta.env.DEV ? 'http://localhost:5175' : 'http://localhost:8082');

/** Link "Voltar ao site": o cartão encolhe e some, e o site abre com a animação ao contrário. */
export function BackToSite() {
  const href = `${SITE_URL}/?de=app`;

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    event.preventDefault();
    document.querySelector('.auth-page')?.classList.add('is-leaving');
    window.setTimeout(() => window.location.assign(href), 380);
  }

  return (
    <a className="back-to-site" href={href} onClick={handleClick}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Voltar ao site
    </a>
  );
}
