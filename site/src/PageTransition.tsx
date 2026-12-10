import gsap from 'gsap';
import { useEffect, useRef, useState, type MouseEvent } from 'react';

/**
 * Transição para o app: um círculo com o mesmo degradê da tela de login nasce no ponto do clique
 * e cobre a página. Quando a tela de login/cadastro abre, ela já está "da mesma cor", parecendo uma
 * página só.
 */
export function usePageTransition() {
  const overlay = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState('');

  useEffect(() => {
    const el = overlay.current;
    // Ao voltar com o botão "Voltar" do navegador, a página pode vir do cache com a cortina fechada
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) gsap.set(el, { autoAlpha: 0, clipPath: 'circle(0% at 50% 50%)' });
    };
    window.addEventListener('pageshow', reset);

    // Chegando do app pelo "Voltar ao site": a cortina começa fechada e se abre para o centro
    const url = new URL(window.location.href);
    if (url.searchParams.get('de') === 'app') {
      url.searchParams.delete('de');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.fromTo(
          el,
          { autoAlpha: 1, clipPath: 'circle(150% at 50% 50%)' },
          { clipPath: 'circle(0% at 50% 50%)', duration: 0.9, ease: 'power3.inOut', delay: 0.1,
            onComplete: () => gsap.set(el, { autoAlpha: 0 }) },
        );
      }
    }
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  function go(event: MouseEvent<HTMLAnchorElement>, text: string) {
    // Ctrl/Cmd/Shift+clique e botão do meio continuam abrindo em nova aba normalmente
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = event.currentTarget.href;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    event.preventDefault();
    setLabel(text);
    const at = `${event.clientX}px ${event.clientY}px`;

    gsap
      .timeline({ onComplete: () => window.location.assign(href) })
      .set(overlay.current, { autoAlpha: 1, clipPath: `circle(0% at ${at})` })
      .to(overlay.current, { clipPath: `circle(150% at ${at})`, duration: 0.8, ease: 'power3.inOut' })
      .fromTo('.transition-label', { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: 0.35 }, '-=0.35')
      .to({}, { duration: 0.15 });
  }

  const element = (
    <div className="page-transition" ref={overlay} aria-hidden="true">
      <p className="transition-label">{label}</p>
    </div>
  );

  return { go, element };
}
