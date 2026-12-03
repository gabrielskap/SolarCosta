import { z } from 'zod';
import { MAX_CARGAS_OFF_GRID } from '../domain/offGrid.js';

const positivo = z.number().finite().positive();
const percentual = positivo.max(100);

export const cargasOffGridSchema = z.array(z.object({
  id: z.string().min(1).max(100),
  nome: z.string().trim().min(1).max(160),
  tensaoV: positivo.optional(),
  potenciaW: z.number().finite().nonnegative(),
  quantidade: z.number().int().nonnegative(),
  horasDia: z.number().finite().min(0).max(24),
})).max(MAX_CARGAS_OFF_GRID);

export const configOffGridSchema = z.object({
  eficienciaInversor: percentual,
  profundidadeDescarga: percentual,
  eficienciaCarga: percentual,
  tensaoBateria: positivo,
  capacidadeBateriaAh: positivo,
  irradiacaoSolar: positivo,
  potenciaModuloWp: positivo,
  perdasSistema: z.number().finite().min(0).lt(100),
  fatorDias: positivo,
});
