/**
 * Pix copia e cola (BR Code, padrão EMV do Banco Central): gera o texto para receber
 * e lê o texto colado para pagar. Aqui só a parte estática (chave + valor opcional).
 */

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), exigido no fim do BR Code. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Tira acentos e limita o tamanho, como o padrão pede para nome e cidade. */
const plain = (text: string, max: number) =>
  text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, '').toUpperCase().slice(0, max);

export function buildPixCode(input: { key: string; name: string; city?: string; amountCents?: number }): string {
  const account = field('00', 'br.gov.bcb.pix') + field('01', input.key);
  const payload =
    field('00', '01') +
    field('26', account) +
    field('52', '0000') +
    field('53', '986') +
    (input.amountCents ? field('54', (input.amountCents / 100).toFixed(2)) : '') +
    field('58', 'BR') +
    field('59', plain(input.name, 25)) +
    field('60', plain(input.city ?? 'Sao Paulo', 15)) +
    field('62', field('05', '***')) +
    '6304';
  return payload + crc16(payload);
}

function readFields(text: string): Map<string, string> | null {
  const map = new Map<string, string>();
  let i = 0;
  while (i < text.length) {
    const id = text.slice(i, i + 2);
    const len = Number(text.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(id) || Number.isNaN(len) || i + 4 + len > text.length) return null;
    map.set(id, text.slice(i + 4, i + 4 + len));
    i += 4 + len;
  }
  return map;
}

/** Lê um Pix copia e cola. Devolve null se o texto não for um BR Code válido. */
export function parsePixCode(text: string): { key: string; amountCents: number | null; name: string } | null {
  const code = text.trim();
  if (code.length < 30 || crc16(code.slice(0, -4)) !== code.slice(-4).toUpperCase()) return null;
  const fields = readFields(code);
  const account = fields?.get('26') && readFields(fields.get('26')!);
  const key = account && account.get('01');
  if (!fields || !key) return null;
  const amount = fields.get('54');
  return { key, amountCents: amount ? Math.round(Number(amount) * 100) : null, name: fields.get('59') ?? '' };
}
