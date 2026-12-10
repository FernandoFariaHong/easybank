import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useRef, type MouseEvent } from 'react';
import { usePageTransition } from './PageTransition';
import { Phone } from './Phone';

gsap.registerPlugin(useGSAP, ScrollTrigger);

// Endereço do app do cliente: 5173 no modo desenvolvimento, 8080 no Docker Compose
const APP_URL =
  import.meta.env.VITE_APP_URL ?? (import.meta.env.DEV ? 'http://localhost:5173' : 'http://localhost:8080');
const REPO_URL = 'https://github.com/FernandoFariaHong/easybank';

const STORY = [
  {
    title: 'Mandou, chegou.',
    text: 'Pix pela chave de e-mail ou pelo número da conta, a qualquer hora. O dinheiro sai de um saldo e entra no outro na mesma operação.',
  },
  {
    title: 'Cada transferência passa por uma análise.',
    text: 'O antifraude olha valor, horário e frequência. Se algo foge do seu padrão, um gerente confere antes de liberar. O resto passa direto.',
  },
  {
    title: 'Dinheiro parado rende.',
    text: 'Crie caixinhas com meta. Elas rendem 100% do CDI, pela taxa oficial do Banco Central, e você resgata quando quiser.',
  },
];

const INSIDE = [
  {
    title: 'Saldo nunca fica negativo',
    text: 'Transferências rodam dentro de uma transação do PostgreSQL, com as contas travadas. Testado com 10 envios simultâneos.',
  },
  {
    title: 'Antifraude explicável',
    text: 'Serviço em Python com FastAPI. Cada regra soma pontos de 0 a 100 e diz o motivo, para o gerente decidir com contexto.',
  },
  {
    title: 'Rendimento de verdade',
    text: 'O CDI vem da API pública do Banco Central. Juros compostos por dia útil, arredondados para baixo, como num banco.',
  },
  {
    title: 'Mais de 70 testes automáticos',
    text: 'Vitest, pytest e Playwright rodam no GitHub Actions a cada envio, junto com o build das imagens Docker.',
  },
];

export function App() {
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLElement>(null);
  const intro = useRef<HTMLElement>(null);
  const transition = usePageTransition();
  const toLogin = (e: MouseEvent<HTMLAnchorElement>) => transition.go(e, 'Entrando na sua conta');
  const toSignup = (e: MouseEvent<HTMLAnchorElement>) => transition.go(e, 'Vamos abrir sua conta');

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        // Entrada da página: o único movimento que acontece sem o visitante fazer nada
        gsap
          .timeline({ defaults: { ease: 'power3.out' } })
          .from('.hero-line', { yPercent: 110, duration: 0.9, stagger: 0.12 })
          .from('.hero-sub, .hero-actions', { autoAlpha: 0, y: 16, duration: 0.6, stagger: 0.1 }, '-=0.4')
          .from('.photo-hall', { scale: 1.12, duration: 1.8, ease: 'power2.out' }, 0);

        // Abertura com fotos: a rolagem leva a "câmera" até a porta do cofre e entra nas gavetas.
        // Com scrub, rolar para cima faz o caminho de volta.
        gsap
          .timeline({
            defaults: { ease: 'none' },
            scrollTrigger: { trigger: intro.current, start: 'top top', end: '+=220%', scrub: 0.8, pin: true },
          })
          .to('.hero-copy', { autoAlpha: 0, y: -50, duration: 0.6 })
          .to('.photo-hall', { scale: 5.5, duration: 2, ease: 'power2.in' }, 0)
          .to('.intro-shade', { opacity: 0.15, duration: 1 }, 0)
          .fromTo('.photo-boxes', { autoAlpha: 0, scale: 1.35 }, { autoAlpha: 1, scale: 1, duration: 1.2, ease: 'power2.out' }, 1.6)
          .to('.intro-shade', { opacity: 0.7, duration: 0.8 }, 2.2)
          .fromTo('.intro-caption', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: 0.6 }, 2.4)
          .to({}, { duration: 0.5 });

        const counter = { value: 0 };

        // A cena: o palco fica preso enquanto a rolagem conta a história no celular
        const tl = gsap.timeline({
          defaults: { ease: 'none' },
          scrollTrigger: { trigger: stage.current, start: 'top top', end: '+=360%', scrub: 0.8, pin: true },
        });

        tl.fromTo('.phone', { rotate: -6, y: 60 }, { rotate: 0, y: 0, scale: 1.04, duration: 1 }, 0)
          .fromTo('.story-0', { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 1 }, 0.2)
          .from('.pix-check', { scale: 0, autoAlpha: 0, duration: 0.6, ease: 'back.out(3)' }, 0.9)
          .from('.pix-status', { autoAlpha: 0, y: 10, duration: 0.5 }, 1.1)
          .to({}, { duration: 0.8 })

          .to('.story-0', { autoAlpha: 0, y: -40, duration: 0.8 })
          .fromTo('.story-1', { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 0.8 }, '<0.3')
          .to('.screen-pix', { autoAlpha: 0, xPercent: -12, duration: 0.6 }, '<')
          .fromTo('.screen-risk', { autoAlpha: 0, xPercent: 12 }, { autoAlpha: 1, xPercent: 0, duration: 0.6 }, '<0.2')
          .fromTo('.gauge-value', { strokeDashoffset: 283 }, { strokeDashoffset: 283 * 0.88, duration: 0.8 })
          .from('.risk-check', { autoAlpha: 0, x: -12, stagger: 0.25, duration: 0.4 }, '<')
          .to({}, { duration: 0.8 })

          .to('.story-1', { autoAlpha: 0, y: -40, duration: 0.8 })
          .fromTo('.story-2', { autoAlpha: 0, y: 40 }, { autoAlpha: 1, y: 0, duration: 0.8 }, '<0.3')
          .to('.screen-risk', { autoAlpha: 0, xPercent: -12, duration: 0.6 }, '<')
          .fromTo('.screen-box', { autoAlpha: 0, xPercent: 12 }, { autoAlpha: 1, xPercent: 0, duration: 0.6 }, '<0.2')
          .fromTo('.box-fill', { scaleX: 0 }, { scaleX: 0.62, duration: 1.2 })
          .to(
            counter,
            {
              value: 6200,
              duration: 1.2,
              onUpdate: () => {
                const el = stage.current?.querySelector('.box-amount');
                if (el) el.textContent = Math.round(counter.value).toLocaleString('pt-BR');
              },
            },
            '<',
          )
          .from('.box-yield', { autoAlpha: 0, y: 10, duration: 0.5 })
          .to({}, { duration: 0.6 });
      });
    },
    { scope: root },
  );

  return (
    <>
      <header className="site-header">
        <a className="logo" href="#top" aria-label="EasyBank, início">
          EasyBank
        </a>
        <nav aria-label="Conta">
          <a href={`${APP_URL}/login`} onClick={toLogin}>Entrar</a>
          <a className="btn btn-small" href={`${APP_URL}/cadastro`} onClick={toSignup}>
            Abrir conta
          </a>
        </nav>
      </header>

      <main id="top" ref={root}>
        <section className="intro" ref={intro} aria-label="Abertura">
          <div className="intro-photo photo-hall" role="img" aria-label="Salão de banco com a porta redonda do cofre aberta" />
          <div className="intro-photo photo-boxes" role="img" aria-label="Gavetas de cofre com chaves, iluminadas" />
          <div className="intro-shade" />
          <div className="intro-copy">
            <div className="hero-copy">
                <h1>
                  <span className="mask"><span className="hero-line">Seu dinheiro,</span></span>
                  <span className="mask"><span className="hero-line">sem letra miúda.</span></span>
                </h1>
                <p className="hero-sub">
                  Conta digital com Pix, caixinhas que rendem 100% do CDI e análise antifraude em cada transferência.
                </p>
                <div className="hero-actions">
                  <a className="btn" href={`${APP_URL}/cadastro`} onClick={toSignup}>
                    Abrir minha conta
                  </a>
                  <span className="hero-note">Grátis, com R$ 1.000 de boas-vindas para testar.</span>
                </div>
              </div>

            <div className="intro-caption">
              <h2>Seu dinheiro guardado e rendendo.</h2>
              <p>Continue rolando para ver como funciona.</p>
            </div>
          </div>
        </section>

        <section className="stage" ref={stage} aria-label="Conheça o EasyBank">
          <div className="stage-copy">
            {STORY.map((s, i) => (
              <article key={s.title} className={`story story-${i}`}>
                <h2>{s.title}</h2>
                <p>{s.text}</p>
              </article>
            ))}
          </div>

          <div className="stage-phone">
            <Phone />
          </div>
        </section>

        <section className="inside" aria-labelledby="inside-title">
          <div className="inside-head">
            <h2 id="inside-title">Feito como um banco de verdade.</h2>
            <p>
              O EasyBank é um projeto de portfólio, mas foi construído com os cuidados de um sistema financeiro. O
              código está aberto para quem quiser conferir.
            </p>
            <a className="text-link" href={REPO_URL} target="_blank" rel="noreferrer">
              Ver o código no GitHub
            </a>
          </div>
          <dl className="inside-list">
            {INSIDE.map((item) => (
              <div key={item.title}>
                <dt>{item.title}</dt>
                <dd>{item.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="closing">
          <h2>Leva um minuto para abrir a conta.</h2>
          <a className="btn btn-light" href={`${APP_URL}/cadastro`} onClick={toSignup}>
            Abrir minha conta
          </a>
        </section>
      </main>

      <footer className="site-footer">
        <p>
          EasyBank é um banco fictício, criado como projeto de portfólio. Nenhum dinheiro real é movimentado.
        </p>
        <p>
          Fotos: <a href="https://www.pexels.com" target="_blank" rel="noreferrer">Pexels</a>. Código no{' '}
          <a href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
        </p>
      </footer>
      {transition.element}
    </>
  );
}
