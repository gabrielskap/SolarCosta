// Propostas comerciais.
//
// Substitui ProposalCalculatorView + StorageService.saveProposta.
// Os valores calculados (potência, geração, economia, payback) são PERSISTIDOS:
// a proposta impressa não pode mudar porque alguém alterou um parâmetro global
// depois. O motor compartilhado calcula a prévia e a API recalcula o snapshot.

import { entradaSolarSchema, resultadosProposta } from '../schemas/propostaSolar.js';
import { quantidadeInstaladaDaProposta, type CalculoSolar, type EntradaSolar } from '../domain/propostaSolar.js';
import { calcularFinanciamento, temPrecisao } from '../domain/financiamento.js';
import { Router } from 'express';
import { z } from 'zod';
import { levantamentoTelhadoSchema } from '../schemas/levantamentoTelhado.js';
import { consultar, consultarUm, emTransacao, type Cliente } from '../db.js';
import { asyncHandler, naoEncontrado, AppError } from '../errors.js';
import { ator, exigirLogin, exigirPermissao, type RequestAutenticado } from '../auth/middleware.js';

export const propostasRouter = Router();
propostasRouter.use(exigirLogin);

// Produto que compõe um kit dentro da proposta. Não tem valor_unit: o preço
// do kit é fechado e mora na linha-pai (ver V018).
const componenteSchema = z.object({
  produto_id: z.string().uuid(),
  descricao: z.string().min(1, 'Descreva o item.').max(300),
  qtd: z.coerce.number().positive('Quantidade deve ser maior que zero.'),
});

const itemSchema = z.object({
  produto_id: z.string().uuid().nullish(),
  kit_id: z.string().uuid().nullish(),
  descricao: z.string().min(1, 'Descreva o item.').max(300),
  qtd: z.coerce.number().positive('Quantidade deve ser maior que zero.'),
  valor_unit: z.coerce.number().min(0),
  // Aninhado, e não uma lista plana com índice do pai: assim a hierarquia
  // chega íntegra sem o payload depender da ordem do array.
  componentes: z.array(componenteSchema).default([]),
});

const valorAjuste = z.number().finite().min(0).max(999999999999.99)
  .refine(v => temPrecisao(v, 2), 'O valor ajustado aceita até duas casas decimais.');
const propostaSchema = z.object({
  data_proposta: z.string().date('Data da proposta inválida.').optional(),
  exclusoes_escopo: z.string().max(10000).optional(),
  exibir_desconto_proposta: z.boolean().optional(),
  pagamento_avista_etapas: z.boolean().optional(),
  entrada_avista_pct: z.number().finite().min(0).max(100)
    .refine(v => temPrecisao(v, 2), 'O percentual de entrada aceita até duas casas decimais.').optional(),
  calculo_solar: z.object({entradas:entradaSolarSchema}).nullish(),
  levantamento_telhado: levantamentoTelhadoSchema.nullish(),
  lead_id: z.string().uuid().nullish(),
  cliente_nome: z.string().min(1, 'Informe o cliente.').max(200),
  cpf_cnpj: z.string().max(20).nullish(),
  telefone: z.string().max(30).nullish(),
  email: z.string().email('E-mail inválido.').nullish().or(z.literal('')),
  endereco: z.string().max(300).nullish(),
  cidade: z.string().max(120).nullish(),
  cep: z.string().max(12).nullish(),
  // Número do imóvel, não o da proposta (`numero`, gerado pelo trigger).
  // Guardado porque é ele que faz o geocoding cair em ROOFTOP: sem ele,
  // reabrir a proposta recomeçaria pela localização aproximada.
  numero_endereco: z.string().max(20).nullish(),
  concessionaria_id: z.coerce.number().int().nullish(),
  concessionaria: z.string().nullish(),
  tipo_telhado_id: z.coerce.number().int().nullish(),
  telhado: z.string().nullish(),

  // Entradas do dimensionamento
  consumo_kwh: z.coerce.number().min(0),
  tarifa_kwh: z.coerce.number().min(0),
  hsp: z.coerce.number().min(0),
  perdas_pct: z.coerce.number().min(0).max(99.9),
  modulo_wp: z.coerce.number().int().min(0),

  // Despesas fixas da conta (V014), em R$/mês — as parcelas que a geração NÃO
  // compensa e que a folha de despesas mensais imprime. Opcionais porque
  // proposta anterior à V014 não as tinha; chegam como 0 e a folha sai zerada.
  iluminacao_publica_sem_sfcr: z.coerce.number().min(0).nullish(),
  custo_disponibilidade: z.coerce.number().min(0).nullish(),
  iluminacao_publica_com_sfcr: z.coerce.number().min(0).nullish(),

  // Resultados do cálculo
  potencia_kwp: z.coerce.number().min(0),
  modulos_qtd: z.coerce.number().int().min(0),
  area_estimada_m2: z.coerce.number().min(0).nullish(),
  geracao_media_kwh: z.coerce.number().min(0).nullish(),
  cobertura_pct: z.coerce.number().min(0).nullish(),
  economia_mensal: z.coerce.number().finite().nullish(),
  economia_anual: z.coerce.number().finite().nullish(),
  economia_25_anos: z.coerce.number().finite().nullish(),
  payback_anos: z.coerce.number().min(0).nullish(),

  // Condições comerciais
  forma_pagamento: z.enum(['avista', 'cartao', 'financiamento']),
  desconto_avista_pct: z.coerce.number().min(0).max(100).nullish(),
  parcelas_cartao: z.coerce.number().int().min(0).nullish(),
  taxa_cartao_pct: z.coerce.number().min(0).nullish(),
  entrada_financiamento_valor: z.coerce.number().finite().min(0)
    .refine(v => temPrecisao(v, 2), 'A entrada em reais aceita até duas casas decimais.').nullish(),
  entrada_financiamento_pct: z.coerce.number().finite().min(0).max(100)
    .refine(v => temPrecisao(v, 2), 'A entrada aceita até duas casas decimais.').nullish(),
  parcelas_financiamento: z.preprocess(v => v === '' ? undefined : v, z.coerce.number().int().min(0).max(1200).nullish()),
  juros_financiamento_mes_pct: z.preprocess(v => v === '' ? undefined : v, z.coerce.number().finite().min(0).max(999.999)
    .refine(v => temPrecisao(v, 3), 'Os juros mensais aceitam até três casas decimais.').nullish()),
  financiamento_ajustes: z.object({
    entradaValor: valorAjuste, valorFinanciado: valorAjuste.refine(v => v > 0),
    parcela: valorAjuste.refine(v => v > 0), totalPrestacoes: valorAjuste,
    jurosTotais: valorAjuste, totalPago: valorAjuste,
  }).partial().strict().nullish(),
  banco_financiamento_id: z.coerce.number().int().nullish(),

  observacoes: z.string().nullish(),
  logo_customizada_url: z.string().nullish(),
  garantias_equipamentos: z.object({
    modulosProduto: z.string().trim().max(120),
    modulosPerformance: z.string().trim().max(120),
    inversores: z.string().trim().max(120),
  }).strict().nullish(),
  validade_dias: z.coerce.number().int().positive().default(10),

  // Responsável técnico da folha de equipamentos (V017), escolhido na
  // calculadora. Nulo/vazio é dado útil, não omissão: significa "use o
  // cadastro da empresa", que é como toda proposta anterior à V017 imprime.
  responsavel_tecnico_id: z.string().uuid().nullish(),
  conselho_profissional: z.enum(['CREA', 'CRT']).nullish(),
  responsavel_tecnico: z.string().max(200).nullish(),
  crea: z.string().max(60).nullish(),

  // Localização e layout do telhado (V005). Opcionais: proposta sem busca por
  // satélite continua válida, só não imprime a página do telhado.
  latitude: z.coerce.number().min(-90).max(90).nullish(),
  longitude: z.coerce.number().min(-180).max(180).nullish(),
  place_id: z.string().max(300).nullish(),
  endereco_formatado: z.string().max(300).nullish(),
  edificacao_id: z.string().max(200).nullish(),
  mapa_zoom: z.coerce.number().int().min(1).max(22).nullish(),
  telhado_imagem_data: z.string().date('Data da imagem inválida.').nullish(),
  telhado_area_m2: z.coerce.number().min(0).nullish(),
  // O layout é gerado pelo front (src/utils/layoutModulos.ts) e guardado como
  // veio. Validamos a forma, não o conteúdo: o desenho é fruto do cálculo dele.
  layout_modulos: z
    .array(
      z.object({
        cantos: z
          .array(z.object({ latitude: z.number(), longitude: z.number() }))
          .length(4, 'Cada módulo precisa de exatamente 4 cantos.'),
        centro: z.object({ latitude: z.number(), longitude: z.number() }),
        segmento: z.number().int().min(0),
        azimuteGraus: z.number(),
      }),
    )
    .nullish(),
  layout_segmentos: z
    .array(
      z.object({
        indice: z.number().int().min(0),
        azimuteGraus: z.number(),
        inclinacaoGraus: z.number(),
        areaM2: z.number(),
      }),
    )
    .nullish(),
  // Layout ajustado à mão no editor de telhado (V007), em vez de gerado pelo
  // empacotamento automático. Muda como o front trata um recálculo por
  // mudança de kit: preserva as posições em vez de refazê-las.
  layout_ajuste_manual: z.coerce.boolean().nullish(),
  // Medida da placa usada no layout, quando difere dos parâmetros do sistema.
  // Limites frouxos de propósito: o que é um módulo "razoável" muda a cada
  // geração de painel, e barrar aqui só criaria um teto para envelhecer mal.
  layout_modulo: z
    .object({
      larguraM: z.number().positive().max(10),
      alturaM: z.number().positive().max(10),
      espacamentoM: z.number().min(0).max(5),
    })
    .nullish(),

  itens: z.array(itemSchema),

  // Valor negociado. NULL = usa a soma dos itens. `valor_total` continua fora
  // do schema de propósito: quem o escreve é o trigger, a partir deste campo.
  valor_total_ajustado: z.coerce.number().min(0).nullish(),
});

type DadosProposta = z.infer<typeof propostaSchema>;
function financiamento(d: DadosProposta) {
  return calcularFinanciamento({
    investimento: d.valor_total_ajustado ?? d.itens.reduce((s,i)=>s+i.qtd*i.valor_unit,0),
    entradaPct: d.entrada_financiamento_pct, entradaValor: d.entrada_financiamento_valor,
    parcelas: d.parcelas_financiamento, jurosMesPct: d.juros_financiamento_mes_pct,
    ajustes: d.financiamento_ajustes,
  });
}
function exigirFinanciamentoCompleto(f: ReturnType<typeof calcularFinanciamento>) {
  if (!f.completo) throw new AppError(422, Object.values(f.erros).join(' '), 'financiamento_incompleto');
}
async function contarModulosEquipamentos(cliente: Cliente, itens: DadosProposta['itens']): Promise<number> {
  const equipamentos = itens.flatMap<Pick<DadosProposta['itens'][number], 'produto_id' | 'qtd'>>(
    item => item.componentes.length ? item.componentes : [item],
  );
  const produtosIds = equipamentos.flatMap(item => item.produto_id ? [item.produto_id] : []);
  if (produtosIds.length === 0) return 0;
  const { rows } = await cliente.query<{ id: string }>(
    `SELECT id FROM "SolarCosta_Produtos" WHERE id = ANY($1::uuid[]) AND tipo_codigo = 'modulo'`,
    [produtosIds],
  );
  const modulosIds = new Set(rows.map(row => row.id));
  return equipamentos.reduce((total, item) => total + (
    item.produto_id && modulosIds.has(item.produto_id.toLowerCase()) ? item.qtd : 0
  ), 0);
}

async function recalcular(d: DadosProposta, cliente: Cliente): Promise<CalculoSolar | undefined> {
  const f = financiamento(d);
  // A entrada em reais também é derivada para propostas legadas sem snapshot solar.
  d.entrada_financiamento_valor = f.entradaValor;
  if(!d.calculo_solar) return;
  const modulosLevantamento = d.levantamento_telhado?.placas.length;
  const modo = d.calculo_solar.entradas.modo;
  const modulosEquipamentos = modo === 'tecnico' && !modulosLevantamento
    ? await contarModulosEquipamentos(cliente, d.itens)
    : 0;
  const quantidadeInstalada = quantidadeInstaladaDaProposta(
    modo, modulosLevantamento, modulosEquipamentos, d.calculo_solar.entradas.quantidadePrevista,
  );
  if (quantidadeInstalada !== null && !Number.isInteger(quantidadeInstalada)) {
    throw new AppError(422, 'A quantidade de módulos deve ser um número inteiro.', 'quantidade_modulos_invalida');
  }
  const investimento = d.valor_total_ajustado ?? d.itens.reduce((s,i)=>s+i.qtd*i.valor_unit,0);
  const parcelas=d.forma_pagamento==='financiamento' && f.completo ? d.parcelas_financiamento! : 0;
  const e={...(d.calculo_solar.entradas as EntradaSolar),moduloWp:d.modulo_wp,perdasPct:d.perdas_pct,tarifa:d.tarifa_kwh,
    larguraM:d.levantamento_telhado?.modulo.larguraM ?? d.calculo_solar.entradas.larguraM,
    alturaM:d.levantamento_telhado?.modulo.alturaM ?? d.calculo_solar.entradas.alturaM,
    taxaSem:d.iluminacao_publica_sem_sfcr??0,disponibilidadeReais:d.custo_disponibilidade??0,taxaCom:d.iluminacao_publica_com_sfcr??0,
    investimento,parcelas,parcela:parcelas>0?f.parcela:0,
    considerarParcelasPayback:d.forma_pagamento==='financiamento' && d.calculo_solar.entradas.considerarParcelasPayback===true,
    entradaFinanciamento:f.entradaValor,
    quantidadeInstalada};
  const {calculo,campos}=resultadosProposta(e);
  if (d.forma_pagamento === 'financiamento' && !f.completo) {
    calculo.erros.push(...Object.values(f.erros));
    calculo.completo = false;
  }
  if(!Number.isFinite(calculo.economia25Anos)||!Number.isFinite(calculo.geracaoMediaKwh)) throw new AppError(422,'Os valores excedem os limites de cálculo.','calculo_invalido');
  Object.assign(d,campos);
  return calculo;
}
async function guardarCalculo(cliente:Cliente,id:string,calculo:CalculoSolar|undefined) {
  if(calculo) await cliente.query('UPDATE "SolarCosta_Propostas" SET calculo_solar=$2::jsonb WHERE id=$1',[id,JSON.stringify(calculo)]);
}

/** jsonb via node-postgres: sem stringify o driver manda array literal do PG. */
const paraJsonb = (v: unknown): string | null => (v == null ? null : JSON.stringify(v));

/**
 * Guarda no lead a coordenada que esta proposta acabou de resolver.
 *
 * As colunas de geolocalização de "SolarCosta_Leads" (V005) nasceram sem
 * ninguém para escrevê-las. Preencher aqui, dentro da transação da proposta,
 * evita um PATCH /api/leads disparado pelo front — que exige a permissão
 * `criar_editar_leads` e daria 403 no meio da proposta para um consultor que
 * só tem `emitir_propostas`.
 *
 * O `AND (latitude IS NULL ...)` é deliberado: vale a primeira busca que
 * acertou o telhado, e uma coordenada corrigida à mão no cadastro do lead não
 * é desfeita pela próxima proposta emitida para ele.
 */
async function propagarCoordenadaAoLead(
  cliente: import('../db.js').Cliente,
  leadId: string | null | undefined,
  d: { latitude?: number | null; longitude?: number | null; place_id?: string | null },
) {
  if (!leadId || d.latitude == null || d.longitude == null) return;
  await cliente.query(
    `UPDATE "SolarCosta_Leads"
        SET latitude = $2, longitude = $3, place_id = COALESCE($4, place_id)
      WHERE id = $1 AND excluido_em IS NULL
        AND (latitude IS NULL OR longitude IS NULL)`,
    [leadId, d.latitude, d.longitude, d.place_id ?? null],
  );
}

/**
 * Devolve ao lead o que a proposta dimensionou: valor, consumo e telhado.
 *
 * O cadastro do lead não pergunta mais consumo nem telhado, e não estima mais
 * valor nenhum — a proposta é a única fonte desses três números. Sem isto
 * `valor_estimado` ficaria zerado para sempre e levaria junto o funil do
 * dashboard e a "vw_DesempenhoVendedor", que somam essa coluna.
 *
 * Escreve dentro da transação da proposta pelo mesmo motivo de
 * `propagarCoordenadaAoLead`: um PATCH /api/leads disparado pelo front exigiria
 * `criar_editar_leads` e daria 403 no consultor que só tem `emitir_propostas`.
 *
 * Tem que ser chamada DEPOIS de `inserirItens`: quem escreve `valor_total` é o
 * trigger "SolarCosta_fn_recalcular_total_proposta" (V018), que dispara na
 * gravação dos itens e já resolve o COALESCE com o valor negociado. Ler a
 * coluna por subselect aqui pega o número pós-trigger.
 *
 * O COALESCE do telhado é deliberado: proposta sem telhado escolhido não apaga
 * o telhado de um lead antigo. Consumo e valor sobrescrevem — o schema da
 * proposta já exige `consumo_kwh` positivo.
 */
async function propagarDadosAoLead(
  cliente: import('../db.js').Cliente,
  leadId: string | null | undefined,
  propostaId: string,
) {
  if (!leadId) return;
  await cliente.query(
    `UPDATE "SolarCosta_Leads" l
        SET valor_estimado  = p.valor_total,
            consumo_kwh     = p.consumo_kwh,
            tipo_telhado_id = COALESCE(p.tipo_telhado_id, l.tipo_telhado_id)
       FROM "SolarCosta_Propostas" p
      WHERE p.id = $2 AND l.id = $1 AND l.excluido_em IS NULL`,
    [leadId, propostaId],
  );
}

async function carregarProposta(id: string) {
  const proposta = await consultarUm(
    `SELECT p.*, l.numero AS lead_numero, c.nome AS concessionaria, t.nome AS telhado,
            b.nome AS banco_financiamento, u.nome AS consultor
       FROM "SolarCosta_Propostas" p
       LEFT JOIN "SolarCosta_Leads"               l ON l.id = p.lead_id
       LEFT JOIN "SolarCosta_Concessionarias"     c ON c.id = p.concessionaria_id
       LEFT JOIN "SolarCosta_TiposTelhado"        t ON t.id = p.tipo_telhado_id
       LEFT JOIN "SolarCosta_BancosFinanciamento" b ON b.id = p.banco_financiamento_id
       LEFT JOIN "SolarCosta_Usuarios"            u ON u.id = p.consultor_id
      WHERE p.id = $1 AND p.excluido_em IS NULL`,
    [id],
  );
  if (!proposta) throw naoEncontrado('Proposta');

  // Volta plano e ordenado; quem remonta a hierarquia kit -> componentes é o
  // mapper do front, a partir de item_pai_id.
  const itens = await consultar(
    `SELECT i.id, i.produto_id, i.kit_id, i.item_pai_id, i.descricao, i.qtd, i.valor_unit, i.total, i.ordem,
            p.tipo_codigo AS tipo_produto
       FROM "SolarCosta_PropostaItens" i
       LEFT JOIN "SolarCosta_Produtos" p ON p.id = i.produto_id
      WHERE i.proposta_id = $1 ORDER BY i.ordem`,
    [id],
  );

  return { ...proposta, itens };
}

// -------------------------------------------------------------- LISTAGEM ---
propostasRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const f = z
      .object({
        status: z.enum(['rascunho', 'enviada', 'aceita', 'recusada', 'expirada']).optional(),
        lead_id: z.string().uuid().optional(),
        pagina: z.coerce.number().int().min(1).default(1),
        tamanho: z.coerce.number().int().min(1).max(200).default(100),
      })
      .parse(req.query);

    const cond = ['p.excluido_em IS NULL'];
    const params: unknown[] = [];

    if (f.status) { params.push(f.status); cond.push(`p.status = $${params.length}`); }
    if (f.lead_id) { params.push(f.lead_id); cond.push(`p.lead_id = $${params.length}`); }

    params.push(f.tamanho, (f.pagina - 1) * f.tamanho);
    const propostas = await consultar(
      `SELECT p.id, p.numero, p.lead_id, p.cliente_nome, p.cpf_cnpj, p.cidade,
              p.potencia_kwp, p.modulos_qtd, p.valor_total, p.status::text AS status,
              p.forma_pagamento::text AS forma_pagamento, p.criado_em, p.enviada_em,
              u.nome AS consultor
         FROM "SolarCosta_Propostas" p
         LEFT JOIN "SolarCosta_Usuarios" u ON u.id = p.consultor_id
        WHERE ${cond.join(' AND ')}
        ORDER BY p.criado_em DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    res.json({ propostas });
  }),
);

propostasRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    res.json({ proposta: await carregarProposta(id) });
  }),
);

// ----------------------------------------------------------------- CRIAR ---
propostasRouter.post(
  '/',
  exigirPermissao('emitir_propostas'),
  asyncHandler(async (req: RequestAutenticado, res) => {
    const d = propostaSchema.parse(req.body);
    if(!d.calculo_solar) throw new AppError(422,'Informe as premissas do cálculo da nova proposta.','calculo_obrigatorio');
    if (d.responsavel_tecnico_id) {
      const usuario = await consultarUm<{ nome: string; tipo_profissional: string | null; crea: string | null; crt: string | null }>(
        `SELECT nome, tipo_profissional, crea, crt FROM "SolarCosta_Usuarios" WHERE id = $1 AND excluido_em IS NULL AND status = 'ativo'`, [d.responsavel_tecnico_id]);
      if (!usuario) throw new AppError(400, 'Selecione um usuário ativo como responsável técnico.', 'responsavel_invalido');
      const registro = usuario.tipo_profissional === 'tecnico' ? usuario.crt : usuario.crea;
      if (!usuario.tipo_profissional || !registro?.trim()) throw new AppError(400, 'Cadastre a formação e o CREA ou CRT do usuário selecionado.', 'registro_obrigatorio');
      d.responsavel_tecnico = usuario.nome;
      d.crea = registro;
      d.conselho_profissional = usuario.tipo_profissional === 'tecnico' ? 'CRT' : 'CREA';
    }
    const id = await emTransacao(async (cliente) => {
      const calculo = await recalcular(d, cliente);
      const { rows } = await cliente.query(
        `INSERT INTO "SolarCosta_Propostas" (
            lead_id, cliente_nome, cpf_cnpj, telefone, email, endereco, cidade,
            concessionaria_id, tipo_telhado_id,
            consumo_kwh, tarifa_kwh, hsp, perdas_pct, modulo_wp,
            potencia_kwp, modulos_qtd, area_estimada_m2, geracao_media_kwh, cobertura_pct,
            economia_mensal, economia_anual, economia_25_anos, payback_anos,
            forma_pagamento, desconto_avista_pct, parcelas_cartao, taxa_cartao_pct,
            entrada_financiamento_valor, entrada_financiamento_pct,
            parcelas_financiamento, juros_financiamento_mes_pct, banco_financiamento_id,
            observacoes, logo_customizada_url, validade_dias, consultor_id, status,
            latitude, longitude, place_id, endereco_formatado, edificacao_id,
            mapa_zoom, telhado_imagem_data, telhado_area_m2,
            layout_modulos, layout_segmentos,
            cep, numero_endereco,
            layout_ajuste_manual, layout_modulo,
            iluminacao_publica_sem_sfcr, custo_disponibilidade, iluminacao_publica_com_sfcr,
            responsavel_tecnico, crea, valor_total_ajustado
         ) VALUES (
            $1,$2,$3,$4,NULLIF($5,'')::citext,$6,$7,
            COALESCE($8::int, (SELECT id FROM "SolarCosta_Concessionarias" WHERE nome = $9)),
            COALESCE($10::int,(SELECT id FROM "SolarCosta_TiposTelhado"    WHERE nome = $11)),
            $12,$13,$14,$15,$16,
            $17,$18,$19,$20,$21,
            $22,$23,$24,$25,
            $26,$27,$28,$29,
            $30,$31,$32,$33,$34,
            $35,$36,$37,$38,'rascunho',
            $39,$40,$41,$42,$43,
            $44,$45::date,$46,
            $47::jsonb,$48::jsonb,
            $49,$50,
            COALESCE($51, false),$52::jsonb,
            COALESCE($53::numeric,0),COALESCE($54::numeric,0),COALESCE($55::numeric,0),
            -- NULLIF(btrim(...)) e não o valor cru: campo apagado na tela chega
            -- como '', e '' gravado seria um responsável técnico EM BRANCO na
            -- folha — enquanto NULL devolve a proposta ao cadastro da empresa.
            NULLIF(btrim($56),''),NULLIF(btrim($57),''),$58
         ) RETURNING id`,
        [
          d.lead_id ?? null, d.cliente_nome, d.cpf_cnpj ?? null, d.telefone ?? null,
          d.email ?? null, d.endereco ?? null, d.cidade ?? null,
          d.concessionaria_id ?? null, d.concessionaria ?? null,
          d.tipo_telhado_id ?? null, d.telhado ?? null,
          d.consumo_kwh, d.tarifa_kwh, d.hsp, d.perdas_pct, d.modulo_wp,
          d.potencia_kwp, d.modulos_qtd, d.area_estimada_m2 ?? null,
          d.geracao_media_kwh ?? null, d.cobertura_pct ?? null,
          d.economia_mensal ?? null, d.economia_anual ?? null,
          d.economia_25_anos ?? null, d.payback_anos ?? null,
          d.forma_pagamento, d.desconto_avista_pct ?? null,
          d.parcelas_cartao ?? null, d.taxa_cartao_pct ?? null,
          d.entrada_financiamento_valor ?? null, d.entrada_financiamento_pct ?? null,
          d.parcelas_financiamento ?? null, d.juros_financiamento_mes_pct ?? null,
          d.banco_financiamento_id ?? null,
          d.observacoes ?? null, d.logo_customizada_url ?? null, d.validade_dias,
          req.usuario.id,
          d.latitude ?? null, d.longitude ?? null, d.place_id ?? null,
          d.endereco_formatado ?? null, d.edificacao_id ?? null,
          d.mapa_zoom ?? null, d.telhado_imagem_data ?? null, d.telhado_area_m2 ?? null,
          paraJsonb(d.layout_modulos), paraJsonb(d.layout_segmentos),
          d.cep ?? null, d.numero_endereco ?? null,
          d.layout_ajuste_manual ?? false, paraJsonb(d.layout_modulo),
          d.iluminacao_publica_sem_sfcr ?? 0, d.custo_disponibilidade ?? 0,
          d.iluminacao_publica_com_sfcr ?? 0,
          d.responsavel_tecnico ?? null, d.crea ?? null,
          d.valor_total_ajustado ?? null,
        ],
      );
      const novoId = rows[0]!.id as string;
      await cliente.query(`UPDATE "SolarCosta_Propostas" SET levantamento_telhado = $2::jsonb, garantias_equipamentos = $3::jsonb, data_proposta = COALESCE($4::date, data_proposta), exclusoes_escopo = COALESCE($5::text, exclusoes_escopo) WHERE id = $1`, [novoId, paraJsonb(d.levantamento_telhado), paraJsonb(d.garantias_equipamentos), d.data_proposta ?? null, d.exclusoes_escopo ?? null]);

      await inserirItens(cliente, novoId, d.itens);
      await cliente.query(`UPDATE "SolarCosta_Propostas" SET pagamento_avista_etapas = COALESCE($2::boolean, pagamento_avista_etapas), entrada_avista_pct = COALESCE($3::numeric, entrada_avista_pct) WHERE id = $1`, [novoId, d.pagamento_avista_etapas ?? null, d.entrada_avista_pct ?? null]);
      await cliente.query(`UPDATE "SolarCosta_Propostas" SET exibir_desconto_proposta = COALESCE($2::boolean, exibir_desconto_proposta) WHERE id = $1`, [novoId, d.exibir_desconto_proposta ?? null]);
      await cliente.query(`UPDATE "SolarCosta_Propostas" SET responsavel_tecnico_id = $2, conselho_profissional = $3, financiamento_ajustes = $4::jsonb WHERE id = $1`, [novoId, d.responsavel_tecnico_id ?? null, d.conselho_profissional ?? null, paraJsonb(d.financiamento_ajustes)]);
      await guardarCalculo(cliente, novoId, calculo);
      await propagarCoordenadaAoLead(cliente, d.lead_id, d);
      await propagarDadosAoLead(cliente, d.lead_id, novoId);

      const { rows: n } = await cliente.query(
        `SELECT numero FROM "SolarCosta_Propostas" WHERE id = $1`, [novoId]);
      await cliente.query(
        `SELECT "SolarCosta_fn_auditar"('criar','Proposta',$1,$2,NULL)`,
        [`Proposta ${n[0]!.numero} — ${d.cliente_nome}`, novoId],
      );

      return novoId;
    }, ator(req));

    res.status(201).json({ proposta: await carregarProposta(id) });
  }),
);

// ---------------------------------------------------------------- EDITAR ---
propostasRouter.put(
  '/:id',
  exigirPermissao('emitir_propostas'),
  asyncHandler(async (req: RequestAutenticado, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const d = propostaSchema.parse(req.body);
    if (d.responsavel_tecnico_id) {
      const usuario = await consultarUm<{ nome: string; tipo_profissional: string | null; crea: string | null; crt: string | null }>(
        `SELECT nome, tipo_profissional, crea, crt FROM "SolarCosta_Usuarios" WHERE id = $1 AND excluido_em IS NULL AND status = 'ativo'`, [d.responsavel_tecnico_id]);
      if (!usuario) throw new AppError(400, 'Selecione um usuário ativo como responsável técnico.', 'responsavel_invalido');
      const registro = usuario.tipo_profissional === 'tecnico' ? usuario.crt : usuario.crea;
      if (!usuario.tipo_profissional || !registro?.trim()) throw new AppError(400, 'Cadastre a formação e o CREA ou CRT do usuário selecionado.', 'registro_obrigatorio');
      d.responsavel_tecnico = usuario.nome;
      d.crea = registro;
      d.conselho_profissional = usuario.tipo_profissional === 'tecnico' ? 'CRT' : 'CREA';
    }
    await emTransacao(async (cliente) => {
      const { rows: atual } = await cliente.query(
        `SELECT numero, status::text AS status, calculo_solar, economia_anual FROM "SolarCosta_Propostas"
          WHERE id = $1 AND excluido_em IS NULL FOR UPDATE`, [id]);
      if (atual.length === 0) throw naoEncontrado('Proposta');
      // Proposta aceita virou base de contrato: não se reescreve.
      if (atual[0]!.status === 'aceita') {
        throw new AppError(409, 'Proposta já aceita não pode ser alterada.', 'proposta_fechada');
      }

      const calculo = await recalcular(d, cliente);
      if(atual[0]!.calculo_solar && !calculo) throw new AppError(422,'A proposta exige as premissas do cálculo salvo.','calculo_obrigatorio');
      if (atual[0]!.status !== 'rascunho' && d.forma_pagamento === 'financiamento') exigirFinanciamentoCompleto(financiamento(d));
      if(atual[0]!.status!=='rascunho' && calculo && !calculo.completo) throw new AppError(422,'Revise os dados antes de atualizar uma proposta emitida.','calculo_incompleto');
      // Sem snapshot técnico, preservar a economia operacional já salva e atualizar
      // apenas o efeito do financiamento, sem confiar na economia enviada pelo cliente.
      if (!calculo && d.forma_pagamento === 'financiamento') {
        d.economia_mensal = Number(atual[0]!.economia_anual ?? 0) / 12 - financiamento(d).parcela;
      }

      await cliente.query(
        `UPDATE "SolarCosta_Propostas" SET
            cliente_nome = $2, cpf_cnpj = $3, telefone = $4, email = NULLIF($5,'')::citext,
            endereco = $6, cidade = $7,
            concessionaria_id = COALESCE($8::int, (SELECT id FROM "SolarCosta_Concessionarias" WHERE nome = $9)),
            tipo_telhado_id   = COALESCE($10::int,(SELECT id FROM "SolarCosta_TiposTelhado"    WHERE nome = $11)),
            consumo_kwh = $12, tarifa_kwh = $13, hsp = $14, perdas_pct = $15, modulo_wp = $16,
            potencia_kwp = $17, modulos_qtd = $18, area_estimada_m2 = $19,
            geracao_media_kwh = $20, cobertura_pct = $21,
            economia_mensal = $22, economia_anual = $23, economia_25_anos = $24, payback_anos = $25,
            forma_pagamento = $26, desconto_avista_pct = $27, parcelas_cartao = $28, taxa_cartao_pct = $29,
            entrada_financiamento_valor = $30, entrada_financiamento_pct = $31,
            parcelas_financiamento = $32, juros_financiamento_mes_pct = $33, banco_financiamento_id = $34,
            observacoes = $35, logo_customizada_url = $36, validade_dias = $37,
            latitude = $38, longitude = $39, place_id = $40,
            endereco_formatado = $41, edificacao_id = $42, mapa_zoom = $43,
            telhado_imagem_data = $44::date, telhado_area_m2 = $45,
            layout_modulos = $46::jsonb, layout_segmentos = $47::jsonb,
            cep = $48, numero_endereco = $49,
            layout_ajuste_manual = COALESCE($50, false), layout_modulo = $51::jsonb,
            -- O vínculo com o lead também é editável: a tela de "continuar
            -- preenchendo" mostra o seletor de lead, e sem esta coluna trocá-lo
            -- lá não teria efeito nenhum — o pior tipo de falha, a silenciosa.
            lead_id = $52::uuid,
            iluminacao_publica_sem_sfcr = COALESCE($53::numeric,0),
            custo_disponibilidade       = COALESCE($54::numeric,0),
            iluminacao_publica_com_sfcr = COALESCE($55::numeric,0),
            -- Atribuição direta, sem COALESCE com a coluna atual: APAGAR o
            -- responsável técnico tem que funcionar, e é assim que a proposta
            -- volta a seguir o cadastro da empresa.
            responsavel_tecnico = NULLIF(btrim($56),''),
            crea                = NULLIF(btrim($57),''),
            -- Também atribuição direta: limpar o campo na tela tem que devolver
            -- o total à soma dos itens, e é o NULL que sinaliza isso ao trigger.
            valor_total_ajustado = $58
          WHERE id = $1`,
        [
          id, d.cliente_nome, d.cpf_cnpj ?? null, d.telefone ?? null, d.email ?? null,
          d.endereco ?? null, d.cidade ?? null,
          d.concessionaria_id ?? null, d.concessionaria ?? null,
          d.tipo_telhado_id ?? null, d.telhado ?? null,
          d.consumo_kwh, d.tarifa_kwh, d.hsp, d.perdas_pct, d.modulo_wp,
          d.potencia_kwp, d.modulos_qtd, d.area_estimada_m2 ?? null,
          d.geracao_media_kwh ?? null, d.cobertura_pct ?? null,
          d.economia_mensal ?? null, d.economia_anual ?? null,
          d.economia_25_anos ?? null, d.payback_anos ?? null,
          d.forma_pagamento, d.desconto_avista_pct ?? null,
          d.parcelas_cartao ?? null, d.taxa_cartao_pct ?? null,
          d.entrada_financiamento_valor ?? null, d.entrada_financiamento_pct ?? null,
          d.parcelas_financiamento ?? null, d.juros_financiamento_mes_pct ?? null,
          d.banco_financiamento_id ?? null,
          d.observacoes ?? null, d.logo_customizada_url ?? null, d.validade_dias,
          d.latitude ?? null, d.longitude ?? null, d.place_id ?? null,
          d.endereco_formatado ?? null, d.edificacao_id ?? null, d.mapa_zoom ?? null,
          d.telhado_imagem_data ?? null, d.telhado_area_m2 ?? null,
          paraJsonb(d.layout_modulos), paraJsonb(d.layout_segmentos),
          d.cep ?? null, d.numero_endereco ?? null,
          d.layout_ajuste_manual ?? false, paraJsonb(d.layout_modulo),
          d.lead_id ?? null,
          d.iluminacao_publica_sem_sfcr ?? 0, d.custo_disponibilidade ?? 0,
          d.iluminacao_publica_com_sfcr ?? 0,
          d.responsavel_tecnico ?? null, d.crea ?? null,
          d.valor_total_ajustado ?? null,
        ],
      );

      // Itens são substituídos por inteiro; o trigger recalcula valor_total.
      await cliente.query(`UPDATE "SolarCosta_Propostas" SET levantamento_telhado = $2::jsonb, garantias_equipamentos = $3::jsonb, data_proposta = COALESCE($4::date, data_proposta), exclusoes_escopo = COALESCE($5::text, exclusoes_escopo) WHERE id = $1`, [id, paraJsonb(d.levantamento_telhado), paraJsonb(d.garantias_equipamentos), d.data_proposta ?? null, d.exclusoes_escopo ?? null]);
      await cliente.query(`DELETE FROM "SolarCosta_PropostaItens" WHERE proposta_id = $1`, [id]);
      await inserirItens(cliente, id, d.itens);
      await cliente.query(`UPDATE "SolarCosta_Propostas" SET pagamento_avista_etapas = COALESCE($2::boolean, pagamento_avista_etapas), entrada_avista_pct = COALESCE($3::numeric, entrada_avista_pct) WHERE id = $1`, [id, d.pagamento_avista_etapas ?? null, d.entrada_avista_pct ?? null]);
      await cliente.query(`UPDATE "SolarCosta_Propostas" SET exibir_desconto_proposta = COALESCE($2::boolean, exibir_desconto_proposta) WHERE id = $1`, [id, d.exibir_desconto_proposta ?? null]);
      await cliente.query(`UPDATE "SolarCosta_Propostas" SET responsavel_tecnico_id = $2, conselho_profissional = $3, financiamento_ajustes = $4::jsonb WHERE id = $1`, [id, d.responsavel_tecnico_id ?? null, d.conselho_profissional ?? null, paraJsonb(d.financiamento_ajustes)]);
      await guardarCalculo(cliente, id, calculo);
      await propagarCoordenadaAoLead(cliente, d.lead_id, d);
      await propagarDadosAoLead(cliente, d.lead_id, id);

      await cliente.query(
        `SELECT "SolarCosta_fn_auditar"('editar','Proposta',$1,$2,NULL)`,
        [`Proposta ${atual[0]!.numero} — ${d.cliente_nome}`, id],
      );
    }, ator(req));

    res.json({ proposta: await carregarProposta(id) });
  }),
);

// ---------------------------------------------------------------- STATUS ---
propostasRouter.patch(
  '/:id/status',
  exigirPermissao('emitir_propostas'),
  asyncHandler(async (req: RequestAutenticado, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const { status } = z
      .object({ status: z.enum(['rascunho', 'enviada', 'aceita', 'recusada', 'expirada']) })
      .parse(req.body);

    await emTransacao(async (cliente) => {
      if(status==='enviada'||status==='aceita') {
        const {rows:validar}=await cliente.query('SELECT calculo_solar, consumo_kwh, tarifa_kwh, hsp, modulo_wp, forma_pagamento, parcelas_financiamento, parcelas_cartao, valor_total, entrada_financiamento_pct, entrada_financiamento_valor, juros_financiamento_mes_pct, financiamento_ajustes FROM "SolarCosta_Propostas" WHERE id=$1 AND excluido_em IS NULL FOR UPDATE',[id]);
        const p=validar[0];
        if(!p) throw naoEncontrado('Proposta');
        if (p.forma_pagamento === 'financiamento') exigirFinanciamentoCompleto(calcularFinanciamento({
          investimento: p.valor_total, entradaPct: p.entrada_financiamento_pct, entradaValor: p.entrada_financiamento_valor,
          parcelas: p.parcelas_financiamento, jurosMesPct: p.juros_financiamento_mes_pct,
          ajustes: p.financiamento_ajustes,
        }));
        if(p.calculo_solar && !p.calculo_solar.completo || !(Number(p.consumo_kwh)>0 && Number(p.tarifa_kwh)>0 && Number(p.hsp)>0 && Number(p.modulo_wp)>0) || p.forma_pagamento==='financiamento' && !(Number(p.parcelas_financiamento)>0) || p.forma_pagamento==='cartao' && !(Number(p.parcelas_cartao)>0)) throw new AppError(422,'Pendente de preenchimento: revise a proposta antes de emitir.','calculo_incompleto');
      }
      const { rows } = await cliente.query(
        `UPDATE "SolarCosta_Propostas" SET
            status     = $2::"SolarCosta_StatusProposta",
            enviada_em = CASE WHEN $2::"SolarCosta_StatusProposta" = 'enviada' THEN COALESCE(enviada_em, now()) ELSE enviada_em END,
            aceita_em  = CASE WHEN $2::"SolarCosta_StatusProposta" = 'aceita'  THEN COALESCE(aceita_em,  now()) ELSE aceita_em  END
          WHERE id = $1 AND excluido_em IS NULL
          RETURNING numero, cliente_nome`,
        [id, status],
      );
      if (rows.length === 0) throw naoEncontrado('Proposta');

      await cliente.query(
        `SELECT "SolarCosta_fn_auditar"('editar','Proposta',$1,$2,$3)`,
        [`Proposta ${rows[0]!.numero} — ${rows[0]!.cliente_nome}`, id, `Status: ${status}`],
      );
    }, ator(req));

    res.json({ proposta: await carregarProposta(id) });
  }),
);

propostasRouter.delete(
  '/:id',
  exigirPermissao('emitir_propostas'),
  asyncHandler(async (req: RequestAutenticado, res) => {
    const id = z.string().uuid().parse(req.params.id);

    await emTransacao(async (cliente) => {
      const { rows } = await cliente.query(
        `UPDATE "SolarCosta_Propostas" SET excluido_em = now()
          WHERE id = $1 AND excluido_em IS NULL
          RETURNING numero, cliente_nome`, [id]);
      if (rows.length === 0) throw naoEncontrado('Proposta');

      await cliente.query(
        `SELECT "SolarCosta_fn_auditar"('excluir','Proposta',$1,$2,NULL)`,
        [`Proposta ${rows[0]!.numero} — ${rows[0]!.cliente_nome}`, id],
      );
    }, ator(req));

    res.status(204).end();
  }),
);

// -------------------------------------------------------------- INTERNOS ---
type ItemProposta = z.infer<typeof itemSchema>;

/**
 * Grava os itens da proposta preservando a hierarquia kit -> componentes.
 *
 * Dois passos porque o filho precisa do id do pai: insere a linha de topo com
 * RETURNING id e só então os componentes, apontando item_pai_id para ela.
 * Componente vai com valor_unit = 0 — o preço do kit é fechado e está na
 * linha-pai, então SUM(total) continua sendo o total da proposta.
 *
 * `ordem` é um contador contínuo (pai, seus filhos, próximo pai), porque é por
 * ele que o PDF imprime a lista de equipamentos na sequência certa.
 */
async function inserirItens(
  cliente: import('../db.js').Cliente,
  propostaId: string,
  itens: ItemProposta[],
): Promise<void> {
  let ordem = 0;

  for (const item of itens) {
    ordem += 1;
    const { rows } = await cliente.query(
      `INSERT INTO "SolarCosta_PropostaItens"
          (proposta_id, produto_id, kit_id, descricao, qtd, valor_unit, ordem)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id`,
      [propostaId, item.produto_id ?? null, item.kit_id ?? null,
       item.descricao, item.qtd, item.valor_unit, ordem],
    );
    const paiId = rows[0]!.id as string;

    for (const componente of item.componentes ?? []) {
      ordem += 1;
      await cliente.query(
        `INSERT INTO "SolarCosta_PropostaItens"
            (proposta_id, produto_id, kit_id, item_pai_id, descricao, qtd, valor_unit, ordem)
         VALUES ($1,$2,$3,$4,$5,$6,0,$7)`,
        [propostaId, componente.produto_id, item.kit_id ?? null, paiId,
         componente.descricao, componente.qtd, ordem],
      );
    }
  }
}
