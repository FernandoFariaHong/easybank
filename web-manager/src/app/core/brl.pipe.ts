import { Pipe, PipeTransform } from '@angular/core';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Formata centavos inteiros como moeda brasileira: 150075 → "R$ 1.500,75". */
@Pipe({ name: 'brl' })
export class BrlPipe implements PipeTransform {
  transform(cents: number | string): string {
    // Somas grandes chegam do Postgres como texto (bigint)
    return brl.format(Number(cents) / 100);
  }
}
