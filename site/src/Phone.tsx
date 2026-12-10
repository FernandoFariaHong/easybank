/** Celular desenhado em HTML/CSS com as três telas que a rolagem alterna. Puramente ilustrativo. */
export function Phone() {
  return (
    <div className="phone" role="img" aria-label="Celular mostrando o app do EasyBank: Pix enviado, análise antifraude e caixinha rendendo">
      <div className="phone-notch" />

      <div className="screen screen-pix">
        <p className="screen-label">Pix</p>
        <div className="pix-to">
          <span className="avatar">BL</span>
          <div>
            <strong>Bruno Lima</strong>
            <span>bruno@easybank.dev</span>
          </div>
        </div>
        <p className="big-amount">R$ 150,00</p>
        <div className="pix-done">
          <span className="pix-check" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="pix-status">Enviado em 2 segundos</span>
        </div>
      </div>

      <div className="screen screen-risk">
        <p className="screen-label">Análise de segurança</p>
        <div className="gauge">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="45" className="gauge-track" />
            <circle cx="50" cy="50" r="45" className="gauge-value" />
          </svg>
          <div className="gauge-text">
            <strong>12</strong>
            <span>de 100</span>
          </div>
        </div>
        <p className="risk-verdict">Risco baixo, liberado</p>
        <ul className="risk-list">
          <li className="risk-check">Valor dentro do seu padrão</li>
          <li className="risk-check">Destinatário conhecido</li>
          <li className="risk-check">Horário habitual</li>
        </ul>
      </div>

      <div className="screen screen-box">
        <p className="screen-label">Caixinha</p>
        <strong className="box-name">Viagem para Salvador</strong>
        <p className="big-amount">
          R$ <span className="box-amount">6.200</span>,00
        </p>
        <div className="box-bar">
          <div className="box-fill" />
        </div>
        <p className="box-goal">62% da meta de R$ 10.000</p>
        <p className="box-yield">+ R$ 68,40 este mês, rendendo 100% do CDI</p>
      </div>
    </div>
  );
}
