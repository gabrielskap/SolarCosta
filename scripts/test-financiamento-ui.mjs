// Requer npm run build. Exercita componentes reais com dados fictícios, sem acessar serviços externos.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
const requireServer = createRequire(resolve('server/package.json'));
const puppeteer = requireServer('puppeteer-core');
const destino = resolve('build/financiamento-qa');
await mkdir(destino, { recursive: true });
const cssNomes = (await readdir('dist/assets')).filter(n => n.endsWith('.css'));
assert(cssNomes.length, 'Execute npm run build antes do teste visual.');
const css = (await Promise.all(cssNomes.map(nome => readFile(join('dist/assets', nome), 'utf8')))).join('\n');
const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {ProposalCalculatorView} from './src/components/ProposalCalculatorView';
    import {PDFModal} from './src/components/PDFModal';
    import {Api} from './src/services/api';
    import {http} from './src/services/http';
    import {calcularProposta,entradaSolarZerada} from './server/src/domain/propostaSolar';
    Api.getUsuarios=async()=>[];
    const simulacaoOffGrid={id:'f6276779-fa61-4631-8677-4e69c6fb51fe',titulo:'Backup da oficina',leadId:null,atualizadoEm:'2026-12-03'};
    http.get=async url=>{
      if(url==='/api/aparelhos') return {aparelhos:[{id:'luz-qa',ambiente:'Garagem',nome:'Iluminação de emergência',potenciaW:100}]};
      if(url==='/api/off-grid') return {simulacoes:[simulacaoOffGrid]};
      if(url==='/api/off-grid/'+simulacaoOffGrid.id) return {simulacao:{...simulacaoOffGrid,dados:{
        equipamentos:[{id:'roteador-qa',nome:'Roteador da oficina',potenciaW:20,quantidade:1,horasDia:10}],
        config:{eficienciaInversor:96,profundidadeDescarga:80,eficienciaCarga:95,tensaoBateria:48,
          capacidadeBateriaAh:100,irradiacaoSolar:4.2,potenciaModuloWp:610,perdasSistema:20,fatorDias:1},
      }}};
      return {placas:[]};
    };
    http.post=async (url,dados)=>{
      if(url!=='/api/off-grid') throw new Error('Rota de teste inesperada: '+url);
      window.cadastroOffGrid=dados;
      return {simulacao:{...simulacaoOffGrid,titulo:dados.titulo,dados}};
    };
    const e={...entradaSolarZerada(),anoInicial:2026,ucs:[{nome:'UC 1',meses:Array(12).fill(1000),adicionalKwh:0,disponibilidadeKwh:0}],
      hspMensal:Array(12).fill(5.2),moduloWp:710,perdasPct:24,larguraM:2,alturaM:1.1,inversorKw:14,oversizingPct:30,
      tarifa:1.19,taxaSem:33.73,disponibilidadeReais:99,taxaCom:33,investimento:15990,parcela:647.66,parcelas:36};
    const c=calcularProposta(e);
    const p={id:'e944d60d-8951-4c2a-b03f-48ef29b936b5',numero:'PROP-QA',clienteNome:'Cliente de teste',cidade:'Belo Horizonte / MG',
      dataCriacao:'03/11/2026',status:'rascunho',formaPagamento:'financiamento',valorTotal:15990,valorTotalAjustado:15990,
      entradaFinanciamentoPct:0,entradaFinanciamentoValor:0,jurosFinanciamentoMesPct:2.2,parcelasFinanciamento:36,
      consumoKwh:1000,tarifaKwh:1.19,hsp:5.2,perdasPct:24,moduloWp:710,potenciaKwp:c.potenciaKwp,modulosQtd:c.modulosQtd,
      geracaoMediaKwh:c.geracaoMediaKwh,areaEstimadaM2:c.areaEstimadaM2,economiaMensal:c.economiaMensal,economiaAnual:c.economiaAnual,
      economia25Anos:c.economia25Anos,paybackAnos:c.paybackAnos,coberturaPct:c.coberturaPct,calculoSolar:c,
      custoDisponibilidade:99,iluminacaoPublicaComSfcr:33,iluminacaoPublicaSemSfcr:33.73,
      kitItens:[{id:'item-1',descricao:'Kit de teste',qtd:1,valorUnit:15990,total:15990}]};
    const root=createRoot(document.getElementById('root'));let chave=0;
    window.renderMode=(modo,extra={})=>{window.salva=null;window.abriuPDF=false;window.toast=null;
      const proposta={...p,...extra};
      root.render(modo==='formulario'||modo==='nova'?<ProposalCalculatorView key={++chave} propostaExistente={modo==='nova'?undefined:proposta}
        propostas={[]} produtos={[{id:'modulo-catalogo',nome:'Painel de catálogo',tipo:'modulo'}]}
        kits={[]} leads={[]} config={{google_maps_ativo:false,parametros:[],concessionarias:[],telhados:[]}}
        currentUser={{id:'qa',nome:'Teste',cargo:'Administrador'}}
        onSaveProposal={async p=>{window.salva=p;return p;}} onOpenPDF={()=>{window.abriuPDF=true;}}
        showToast={(...args)=>{window.toast=args;}} />:
        <PDFModal key={++chave} type="proposta" data={proposta} variante={modo==='publico'?'pagina':'modal'} onClose={()=>{}}
          onSalvarGarantias={async g=>{if(window.falharGarantias)return false;window.garantiasSalvas=g;return true;}}/>);
    };
    window.renderFioB=(modo='formulario')=>{
      const entradas={...e,modo:'excel',ucs:[{nome:'UC 1',meses:Array(12).fill(500),adicionalKwh:0,disponibilidadeKwh:0}],
        geracaoAnualExcel:6000,tarifa:1.17,taxaSem:37,disponibilidadeReais:67,taxaCom:37,
        parcela:0,parcelas:0,fioB:{componenteTarifaPct:30,cobrancaPct:60,consumoSimultaneoPct:40}};
      const calculo=calcularProposta(entradas);
      window.renderMode(modo,{formaPagamento:'avista',consumoKwh:500,tarifaKwh:1.17,descontoAvistaPct:0,
        custoDisponibilidade:67,iluminacaoPublicaComSfcr:37,iluminacaoPublicaSemSfcr:37,calculoSolar:calculo,
        economiaMensal:calculo.economiaMensal,economiaAnual:calculo.economiaAnual,
        economia25Anos:calculo.economia25Anos,paybackAnos:calculo.paybackAnos});
    };
    window.renderMode('formulario');
  ` },
  bundle: true, write: false, format: 'iife', platform: 'browser',
  define: { 'import.meta.env': '{"DEV":false}', 'process.env.NODE_ENV': '"production"' },
  // O CSS compilado é servido por /qa.css para exercitar os estilos do build real.
  loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.css': 'empty' },
});
const js = bundle.outputFiles[0].contents;
const servidor = createServer((req, res) => {
  res.setHeader('Content-Type',req.url==='/qa.js'?'text/javascript':req.url==='/qa.css'?'text/css':'text/html; charset=utf-8');
  res.end(req.url==='/qa.js'?js:req.url==='/qa.css'?css:'<!doctype html><html lang="pt-BR"><meta charset="utf-8"><link rel="stylesheet" href="/qa.css"><div id="root"></div><script src="/qa.js"></script></html>');
});
await new Promise(r => servidor.listen(0,'127.0.0.1',r));
let browser;
try {
  browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--no-sandbox']});
  const page=await browser.newPage();
  await page.setViewport({width:1440,height:1080,deviceScaleFactor:1});
  await page.setRequestInterception(true);
  page.on('request',r=>r.url().startsWith('http://127.0.0.1:')||r.url().startsWith('data:')?r.continue():r.abort());
  const erros=[];page.on('pageerror',e=>{erros.push(e.message);console.error('Erro no navegador:',e.message);});
  await page.goto(`http://127.0.0.1:${servidor.address().port}`,{waitUntil:'networkidle0'});
  await page.waitForFunction(()=>document.body.innerText.length>0);
  const texto=()=>page.evaluate(()=>document.body.innerText.replace(/\s+/g,' '));
  const render=async(modo,extra={})=>{await page.evaluate((m,e)=>window.renderMode(m,e),modo,extra);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));};
  const preencher=async(label,valor)=>{await page.$eval(`[aria-label="${label}"]`,(el,v)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);
    el.dispatchEvent(new Event('input',{bubbles:true}));},String(valor));};
  const clicar=async(t)=>{await page.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.innerText.includes(t)).click(),t);};
  const abrirEtapa=async(numero)=>{
    await page.$eval(`[aria-controls~="proposta-etapa-${numero}"]`,botao=>botao.click());
    await page.waitForSelector(`#proposta-etapa-${numero}`,{visible:true});
  };
  const campo=label=>page.$eval(`[aria-label="${label}"]`,el=>Number(el.value));
  assert.equal(await campo('Valor da parcela'),647.66);assert.equal(await campo('Total com entrada'),23315.76);assert.equal(await campo('Juros totais'),7325.76);
  await preencher('Prazo do financiamento (meses)',13);
  await preencher('Juros mensais (%)',0);
  await page.waitForFunction(()=>document.querySelector('[aria-label="Valor da parcela"]').value==='1230');
  await clicar('Salvar alterações');await page.waitForFunction(()=>window.salva);
  assert.equal(await page.evaluate(()=>window.salva.jurosFinanciamentoMesPct),0);
  assert.equal(await page.evaluate(()=>window.salva.calculoSolar.entradas.parcela),1230);
  await preencher('Juros mensais (%)','');
  await page.waitForFunction(()=>document.body.innerText.includes('Aguardando simulação'));
  await clicar('Salvar alterações');await page.waitForFunction(()=>window.salva.jurosFinanciamentoMesPct===undefined);
  await clicar('Gerar PDF');
  assert.equal(await page.evaluate(()=>window.abriuPDF),false);
  assert.equal(await page.evaluate(()=>window.toast[0]),'Financiamento incompleto');
  await render('formulario',{parcelasFinanciamento:null,jurosFinanciamentoMesPct:null});
  await page.waitForFunction(()=>document.querySelector('[aria-label="Juros mensais (%)"]').value==='');
  assert.equal(await page.$eval('[aria-label="Prazo do financiamento (meses)"]',e=>e.value),'');
  await preencher('Prazo do financiamento (meses)',36);await preencher('Juros mensais (%)',2.2);
  await preencher('Entrada (%)',20);await page.waitForFunction(()=>document.querySelector('[aria-label="Valor da parcela"]').value==='518.13');
  const ajustes={entradaValor:1000,valorFinanciado:14000,parcela:600,totalPrestacoes:21000,jurosTotais:6500,totalPago:23000};
  for (const [label,valor] of [['Valor da entrada',1000],['Valor financiado',14000],['Valor da parcela',600],['Total das prestações',21000],['Juros totais',6500],['Total com entrada',23000]])
    await preencher(label,valor);
  await preencher('Juros mensais (%)',3);
  assert.equal(await campo('Valor da parcela'),600);assert.equal(await campo('Total com entrada'),23000);
  await clicar('Salvar alterações');await page.waitForFunction(()=>window.salva?.financiamentoAjustes?.totalPago===23000);
  assert.deepEqual(await page.evaluate(()=>window.salva.financiamentoAjustes),ajustes);
  assert.equal(await page.evaluate(()=>window.salva.calculoSolar.entradas.parcela),600);
  await abrirEtapa(4);
  await page.$eval('[aria-label="Entrada (%)"]',e=>{e.parentElement.parentElement.parentElement.parentElement.dataset.qa='pagamento';});
  await (await page.$('[data-qa="pagamento"]')).screenshot({path:join(destino,'formulario-desktop.png')});
  await page.setViewport({width:390,height:844,deviceScaleFactor:1});
  await clicar('Pagamento');
  await page.waitForFunction(()=>document.querySelector('[aria-label="Entrada (%)"]').getClientRects().length>0);
  await (await page.$('[data-qa="pagamento"]')).screenshot({path:join(destino,'formulario-mobile.png')});
  assert.equal(await page.$eval('[data-qa="pagamento"]',e=>e.scrollWidth<=e.clientWidth),true,'pagamento cabe no celular');
  await page.$eval('[aria-label="Restaurar valor da parcela"]',e=>e.click());
  assert.equal(await campo('Total com entrada'),23000,'restaurar parcela mantém os outros ajustes');
  await clicar('Restaurar todos os valores calculados');
  await preencher('Juros mensais (%)',2.2);
  await page.waitForFunction(()=>document.querySelector('[aria-label="Valor da parcela"]').value==='518.13');
  // A página inteira deve continuar utilizável quando o espaço do formulário diminui.
  await render('formulario');
  await page.$eval('#root', e => { e.style.maxWidth='1100px'; e.style.margin='0 auto'; });
  for (const largura of [1280,1024,768,390,320]) {
    await page.setViewport({width:largura,height:900,deviceScaleFactor:1});
    for (const etapa of [1,2,3,4,5]) {
      await abrirEtapa(etapa);
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,`página cabe em ${largura}px, etapa ${etapa}`);
      const semNome=await page.$$eval('input,select,textarea',els=>els.filter(e=>e.getClientRects().length&&!e.labels?.length&&!e.getAttribute('aria-label')).map(e=>e.outerHTML));
      assert.deepEqual(semNome,[],`campos identificados em ${largura}px, etapa ${etapa}`);
      if(etapa===2) {
        const abas = await page.$$('[aria-label="Premissas do dimensionamento"] button');
        for(const indice of [1,2,3]) {
          const aba = abas[indice];
          await aba.focus();
          await page.keyboard.press('Enter');
          assert.equal(await aba.evaluate(el=>el.getAttribute('aria-current')),'true','premissas acessíveis pelo teclado');
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,`premissas cabem em ${largura}px`);
        }
      }
      if(largura===390) await (await page.$(`#proposta-etapa-${etapa}`)).screenshot({path:join(destino,`etapa-${etapa}-mobile.png`)});
      if(largura===1280) await (await page.$(`#proposta-etapa-${etapa}`)).screenshot({path:join(destino,`etapa-${etapa}-desktop.png`)});
    }
    await abrirEtapa(4);
    for(const [indice,modo] of ['avista','cartao','financiamento'].entries()) {
      await page.$$eval('[aria-label="Modalidade de pagamento"] button',(bs,i)=>bs[i].click(),indice);
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
      if(modo==='avista') {
        await page.$eval('#proposta-etapa-4 fieldset button',e=>e.click());
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,`pagamento ${modo} cabe em ${largura}px`);
      assert.equal(await page.$$eval('[aria-label="Modalidade de pagamento"] button',(bs,i)=>bs[i].getAttribute('aria-pressed'),indice),'true');
      if(largura===390) await (await page.$('#proposta-etapa-4')).screenshot({path:join(destino,`pagamento-${modo}-mobile.png`)});
    }
  }
  await page.$eval('#root', e => { e.style.maxWidth=''; e.style.margin=''; });
  await page.setViewport({width:1440,height:1080,deviceScaleFactor:1});
  const preencherRotulo=async(rotulo,valor)=>{
    await page.$$eval('label',(labels,{rotulo,valor})=>{
      const label=labels.find(l=>l.textContent.trim()===rotulo);
      const el=label.control;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(valor));
      el.dispatchEvent(new Event('input',{bubbles:true}));
    },{rotulo,valor});
  };
  // Sistema: perdas recalculam a geração dos módulos escolhidos no orçamento.
  const itensDimensionamento = [
    {id:'kit-qa',kitId:'kit-teste',descricao:'Kit solar',qtd:2,valorUnit:6000,total:12000,componentes:[
      {id:'modulos-kit',produtoId:'painel-qa',tipoProduto:'modulo',descricao:'Painéis do kit',qtd:10,qtdUnitaria:5,valorUnit:0,total:0},
    ]},
    {id:'avulso-qa',produtoId:'painel-qa',tipoProduto:'modulo',descricao:'Painéis avulsos',qtd:2,valorUnit:500,total:1000},
  ];
  await render('formulario',{kitItens:itensDimensionamento,perdasPct:23,formaPagamento:'avista',valorTotalAjustado:null});
  await abrirEtapa(2);
  const resumoSistema=()=>page.$$eval('#proposta-etapa-2 dl dd',valores=>valores.slice(0,6).map(el=>el.textContent.trim()));
  for (const [perdas,geracao,recomendados] of [[23,'1.038',12],[30,'943',13],[40,'809',15]]) {
    await preencherRotulo('Perdas (%)',perdas);
    const [potencia,modulos,recomendacao,,geracaoMedia]=await resumoSistema();
    assert.equal(potencia,'8,52 kWp');
    assert.equal(modulos,'12 un');
    assert.equal(geracaoMedia,`${geracao} kWh`);
    assert.equal(recomendacao,`${recomendados} un`);
    assert.equal(await campo('Quantidade de Painéis avulsos'),2);
  }
  await abrirEtapa(3);
  assert.match(await texto(),/Painéis: 12\/15 recomendados\./);
  await clicar('Salvar alterações');
  await page.waitForFunction(()=>window.salva?.modulosQtd===12);
  const dimensionamentoSalvo=await page.evaluate(()=>window.salva);
  assert.equal(dimensionamentoSalvo.valorTotal,13000);
  assert.equal(dimensionamentoSalvo.kitItens[0].componentes[0].qtd,10);
  await render('publico',dimensionamentoSalvo);
  await page.waitForSelector('.folha-pdf');
  assert.match(await texto(),/809 kWh\/mês/);
  assert.match(await texto(),/Módulos 12 un/i);
  await render('formulario',dimensionamentoSalvo);
  await abrirEtapa(3);
  await preencher('Quantidade de Kit solar',1);
  assert.equal((await resumoSistema())[1],'7 un');
  await page.$eval('[aria-label="Remover Kit solar"]',el=>el.click());
  assert.equal((await resumoSistema())[1],'2 un');
  await page.$eval('[aria-label="Remover Painéis avulsos"]',el=>el.click());
  assert.match((await resumoSistema())[1],/Estimativa pela demanda/);
  await abrirEtapa(2);
  await preencherRotulo('Módulos previstos',12);
  assert.equal((await resumoSistema())[1],'12 un');
  assert.equal((await resumoSistema())[4],'809 kWh');
  await preencherRotulo('Perdas (%)',30);
  assert.equal((await resumoSistema())[1],'12 un');
  assert.equal((await resumoSistema())[4],'943 kWh');
  await preencherRotulo('Perdas (%)',40);
  await clicar('Salvar alterações');
  await page.waitForFunction(()=>window.salva?.calculoSolar?.entradas.quantidadePrevista===12);
  const previsaoSalva=await page.evaluate(()=>window.salva);
  await render('formulario',previsaoSalva);
  await abrirEtapa(2);
  assert.equal((await resumoSistema())[1],'12 un');
  assert.equal((await resumoSistema())[2],'15 un');
  await abrirEtapa(3);
  await clicar('Adicionar item');
  await page.select('select[id$="-campo-26"]','modulo-catalogo');
  assert.equal(await page.$eval('input[id$="-campo-27"]',el=>el.value),'12');
  await clicar('Adicionar Produto');
  await page.waitForFunction(()=>document.body.innerText.includes('Painéis: 12/15 recomendados.'));
  await abrirEtapa(2);
  assert.equal((await resumoSistema())[1],'12 un');
  assert.equal((await resumoSistema())[4],'809 kWh');

  // Off-grid: preencher, conferir o gráfico, aplicar às premissas e reabrir.
  await render('formulario',previsaoSalva);
  await abrirEtapa(2);
  const abasSistema = '[aria-label="Premissas do dimensionamento"] button';
  assert.deepEqual(await page.$eval(abasSistema,el=>[el.textContent,el.getAttribute('aria-current')]),['Off-grid','true']);
  assert.doesNotMatch(await texto(),/Cargas Críticas|Parâmetros Técnicos/);
  await clicar('Cadastrar novo');
  assert.equal(await page.$$eval('[aria-label="Grade de equipamentos"] input',els=>els.length),0);
  await clicar('Adicionar equipamento');
  await page.waitForSelector('dialog[open]');
  await clicar('Adicionar manualmente');
  assert.match(await texto(),/Informe o nome do equipamento 1/);
  await page.$eval('[aria-label="Remover equipamento 1"]',el=>el.click());
  await clicar('Adicionar equipamento');
  await page.waitForSelector('dialog[open] [role="option"]');
  await preencher('Buscar aparelho no catálogo','iluminacao');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForSelector('dialog[open]',{hidden:true});
  assert.equal(await page.$eval('[aria-label="Equipamento 1"]',el=>el.value),'Iluminação de emergência');
  assert.equal(await campo('Potência (W) do equipamento 1'),100);
  assert.equal(await campo('Tensão (V) do equipamento 1'),220);
  assert.match(await texto(),/preencha Potência \(W\), Quantidade e Horas de uso por dia/);
  await page.setViewport({width:390,height:844,deviceScaleFactor:1});
  assert.equal(await page.$eval('[aria-label="Horas de uso por dia do equipamento 1"]',el=>{
    const campo=el.getBoundingClientRect();
    const grade=el.closest('[aria-label="Grade de equipamentos"]').getBoundingClientRect();
    return campo.width>0 && campo.left>=grade.left && campo.right<=grade.right;
  }),true);
  await page.setViewport({width:1440,height:1080,deviceScaleFactor:1});
  await preencher('Quantidade do equipamento 1',2);
  await preencher('Horas de uso por dia do equipamento 1',5);
  await page.waitForSelector('.proposta-resumo .recharts-pie-sector');
  assert.match(await texto(),/Total: 1\.000 Wh\/dia/);
  assert.equal(await page.$eval('input[id$="-campo-9"]',el=>Number(el.value)),1000);
  await clicar('Aplicar às premissas da proposta');
  assert.equal(await page.$eval('input[id$="-campo-9"]',el=>Number(el.value)),30);
  assert.equal(await page.$eval('input[id$="-campo-11"]',el=>Number(el.value)),5.2);
  assert.equal(await page.$eval('input[id$="-campo-12"]',el=>Number(el.value)),40);
  assert.equal(await page.$eval('input[id$="-campo-13"]',el=>Number(el.value)),710);
  await preencherRotulo('HSP média (h/dia)',0.5);
  assert.match(await texto(),/Módulos Solares 5 placas/i);
  await preencherRotulo('HSP média (h/dia)',5.2);
  assert.equal((await resumoSistema())[1],'12 un');
  await page.evaluate(() => {
    const resumo=[...document.querySelectorAll('summary')].find(e=>e.textContent.includes('Cadastrar no catálogo off-grid'));
    resumo.click();
  });
  await preencherRotulo('Título do dimensionamento','Novo backup');
  await clicar('Salvar no catálogo');
  await page.waitForFunction(()=>window.cadastroOffGrid?.titulo==='Novo backup' && document.body.innerText.includes('Novo backup'));
  assert.equal(await page.evaluate(()=>window.cadastroOffGrid.config.potenciaModuloWp),710);
  const rolagemAntesDeSalvar = await page.evaluate(()=>{
    window.scrollTo({top:250,behavior:'instant'});
    return window.scrollY;
  });
  await clicar('Salvar alterações');
  await page.waitForFunction(()=>window.salva?.calculoSolar.entradas.offGrid?.equipamentos.length===1);
  assert.equal(await page.evaluate(()=>window.scrollY),rolagemAntesDeSalvar);
  assert.equal(await page.$eval('[aria-current="step"]',el=>el.textContent.trim()),'Sistema');
  assert.equal(await page.$eval(abasSistema+'[aria-current="true"]',el=>el.textContent.trim()),'Off-grid');
  const propostaOffGrid = await page.evaluate(()=>window.salva);
  assert.deepEqual(propostaOffGrid.calculoSolar.entradas.ucs[0].meses,Array(12).fill(30));
  assert.equal(propostaOffGrid.calculoSolar.entradas.offGrid.config.potenciaModuloWp,undefined);
  await render('formulario',propostaOffGrid);
  await abrirEtapa(2);
  assert.equal(await page.$eval('[aria-label="Equipamento 1"]',el=>el.value),'Iluminação de emergência');
  await clicar('Consumo mensal');
  await clicar('Off-grid');
  await page.$eval('[aria-label="Remover equipamento 1"]',el=>el.click());
  assert.match(await texto(),/Nenhum equipamento adicionado/);
  assert.equal(await page.$('.proposta-resumo .recharts-pie-sector'),null);
  await clicar('Trocar dimensionamento');
  await clicar('Selecionar cadastrado');
  await page.waitForSelector('[aria-label="Dimensionamento off-grid cadastrado"]');
  await page.select('[aria-label="Dimensionamento off-grid cadastrado"]','f6276779-fa61-4631-8677-4e69c6fb51fe');
  await clicar('Usar dimensionamento');
  await page.waitForSelector('[aria-label="Equipamento 1"]');
  assert.equal(await page.$eval('[aria-label="Equipamento 1"]',el=>el.value),'Roteador da oficina');
  assert.equal(await campo('Tensão (V) do equipamento 1'),220);
  assert.equal(await page.$eval('input[id$="-campo-11"]',el=>Number(el.value)),4.2);
  assert.equal(await page.$eval('input[id$="-campo-12"]',el=>Number(el.value)),20);
  assert.equal(await page.$eval('input[id$="-campo-13"]',el=>Number(el.value)),610);
  assert.equal(await page.$eval('input[id$="-campo-9"]',el=>Number(el.value)),30);
  await clicar('Aplicar às premissas da proposta');
  assert.equal(await page.$eval('input[id$="-campo-9"]',el=>Number(el.value)),6);
  await preencher('Equipamento 1','');
  await abrirEtapa(4);
  await clicar('Salvar alterações');
  assert.match(await page.evaluate(()=>window.toast[2]),/Informe o nome do equipamento 1/);
  assert.equal(await page.$eval('[aria-current="step"]',el=>el.textContent.trim()),'Pagamento');

  // Formatar a exibição sem reduzir a precisão dos dados enviados ao cálculo.
  await render('formulario',{hsp:5.200000000000001,consumoKwh:1000.12345,tarifaKwh:1.234567,perdasPct:23.45678});
  await abrirEtapa(2);
  const hspMedio = 'input[id$="-campo-11"]';
  assert.equal(await page.$eval(hspMedio,el=>el.value),'5.2');
  assert.equal(await page.$eval('input[id$="-campo-9"]',el=>el.value),'1000.12');
  assert.equal(await page.$eval('input[id$="-campo-10"]',el=>el.value),'1.2346');
  assert.equal(await page.$eval('input[id$="-campo-12"]',el=>el.value),'23.46');
  await page.focus(hspMedio);
  await preencherRotulo('HSP média (h/dia)',5.20667);
  assert.equal(await page.$eval(hspMedio,el=>el.value),'5.20667');
  await page.keyboard.press('Tab');
  assert.equal(await page.$eval(hspMedio,el=>el.value),'5.21');
  await clicar('Salvar alterações');
  await page.waitForFunction(()=>window.salva?.calculoSolar?.entradas.hspMensal[0]===5.20667);
  assert.equal(await page.evaluate(()=>window.salva.calculoSolar.entradas.perdasPct),23.45678);

  // Modo de cálculo no cabeçalho, opção inicial e alternância por teclado.
  await render('nova');
  await abrirEtapa(2);
  const modoCalculo = '#proposta-etapa-2 > header [role="switch"]';
  assert.match(await texto(),/Calculado por: Equipamentos instalados Demanda de consumo/);
  assert.equal(await page.$eval(modoCalculo,el=>{
    const header=el.closest('header');
    const titulo=header.querySelector('h2').getBoundingClientRect();
    const controle=el.getBoundingClientRect();
    return Math.abs(controle.right-header.getBoundingClientRect().right)<2 &&
      Math.abs(controle.top+controle.height/2-titulo.top-titulo.height/2)<2;
  }),true,'modo alinhado à direita no cabeçalho');
  assert.equal(await page.$eval(modoCalculo,el=>el.getAttribute('aria-checked')),'true');
  await page.focus(modoCalculo);
  await page.keyboard.press('Space');
  await page.waitForFunction(sel=>document.querySelector(sel).getAttribute('aria-checked')==='false',{},modoCalculo);
  assert.equal(await page.$('input[id$="-modulos-previstos"]'),null);
  await page.click(modoCalculo);
  await page.waitForSelector('input[id$="-modulos-previstos"]',{visible:true});
  assert.equal(await page.$eval(modoCalculo,el=>el.getAttribute('aria-checked')),'true');

  // Fio B: entrada manual, recálculo imediato, persistência e memória da conta no PDF.
  await clicar('Conta e Fio B');
  assert.equal(await page.$$eval('label',ls=>ls.some(l=>l.textContent.trim()==='Cobrança do Fio B (%)')),true,'nova proposta já oferece os campos do Fio B');
  await page.evaluate(()=>window.renderFioB());
  await abrirEtapa(2);
  assert.equal(await page.$eval(modoCalculo,el=>el.getAttribute('aria-checked')),'false','modo gravado é restaurado');
  await clicar('Conta e Fio B');
  await page.waitForFunction(()=>document.body.innerText.replace(/\s+/g,' ').includes('R$ 63,18'));
  await preencherRotulo('Cobrança do Fio B (%)',100);
  await page.waitForFunction(()=>document.body.innerText.replace(/\s+/g,' ').includes('R$ 105,30'));
  await preencherRotulo('Consumo simultâneo (%)',100);
  await page.waitForFunction(()=>document.body.innerText.includes('Consumo simultâneo: 500 kWh/mês'));
  await preencherRotulo('Consumo simultâneo (%)',40);
  await preencherRotulo('Cobrança do Fio B (%)',60);
  await clicar('Salvar alterações');await page.waitForFunction(()=>window.salva?.calculoSolar?.cobrancaFioB);
  const salvaFio=await page.evaluate(()=>window.salva.calculoSolar);
  assert.deepEqual(salvaFio.entradas.fioB,{componenteTarifaPct:30,cobrancaPct:60,consumoSimultaneoPct:40});
  assert(Math.abs(salvaFio.contaComSolar-167.18)<1e-8);
  for(const largura of [1280,390,320]) {
    await page.setViewport({width:largura,height:900,deviceScaleFactor:1});
    await abrirEtapa(2);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,`Fio B cabe em ${largura}px`);
    if(largura===390) await (await page.$('#proposta-etapa-2')).screenshot({path:join(destino,'fio-b-formulario-mobile.png')});
  }
  await page.setViewport({width:1440,height:1080,deviceScaleFactor:1});
  for(const modo of ['pdf','publico']) {
    await page.evaluate(m=>window.renderFioB(m),modo);
    await page.waitForFunction(()=>document.body.innerText.includes('Fio B sobre energia compensada'));
    assert.match(await texto(),/0,2106/);
    assert.match(await texto(),/63,18/);
    assert.match(await texto(),/167,18/);
    const folhas=await page.$$('.folha-pdf');
    for(const folha of folhas) if(await folha.evaluate(e=>e.textContent.includes('Fio B sobre energia compensada'))) {
      assert.equal(await folha.evaluate(e=>e.scrollHeight<=e.clientHeight+2),true,'memória de cálculo cabe na folha');
      await folha.screenshot({path:join(destino,`${modo}-fio-b.png`)});
    }
    const pdf=await page.pdf({format:'A4',printBackground:true});
    assert.equal((Buffer.from(pdf).toString('latin1').match(/\/Type \/Page\b/g)||[]).length,folhas.length,'Fio B mantém a paginação impressa');
  }
  for(const modo of ['pdf','publico']) {
    await render(modo);await page.waitForSelector('.folha-pdf');
    assert.match(await texto(),/647,66/);assert.match(await texto(),/23\.315,76/);assert.match(await texto(),/7\.325,76/);
    const folha=await page.$('.folha-pdf');await folha.screenshot({path:join(destino,`${modo}-primeira-folha.png`)});
    if(modo==='publico') {
      const pdf=await page.pdf({path:join(destino,'proposta-financiamento.pdf'),format:'A4',printBackground:true});
      const folhas=await page.$$eval('.folha-pdf',els=>els.length);
      assert.equal((Buffer.from(pdf).toString('latin1').match(/\/Type \/Page\b/g)||[]).length,folhas,'cada folha ocupa uma página sem transbordamento');
    }
  }
  await render('publico',{formaPagamento:'avista',jurosFinanciamentoMesPct:null,parcelasFinanciamento:null});
  await page.waitForFunction(()=>document.body.innerText.includes('Financiamento não simulado'));
  assert.doesNotMatch(await texto(),/Plano em 60 meses|1[.,]45%/);
  await render('publico',{calculoSolar:null,jurosFinanciamentoMesPct:null});
  await page.waitForSelector('[role="alert"]');
  assert.match(await texto(),/Financiamento não simulado/);
  await render('publico',{financiamentoAjustes:ajustes});
  assert.match(await texto(),/600,00/);assert.match(await texto(),/23\.000,00/);assert.match(await texto(),/6\.500,00/);
  assert.match(await texto(),/Valores ajustados manualmente/);
  await (await page.$('.folha-pdf')).screenshot({path:join(destino,'pdf-ajustes-manuais.png')});
  // Garantias: editar no formulário, salvar, reabrir no PDF e compartilhar os mesmos prazos.
  await render('formulario');
  const garantias={modulosProduto:'15 anos',modulosPerformance:'30 anos',inversores:'10 anos'};
  for (const [label,valor] of [['Módulos — garantia do produto','15 anos'],['Módulos — garantia de performance','30 anos'],['Inversor — garantia do produto','10 anos']])
    await preencher(label,valor);
  await clicar('Salvar alterações');await page.waitForFunction(()=>window.salva?.garantiasEquipamentos?.inversores==='10 anos');
  assert.deepEqual(await page.evaluate(()=>window.salva.garantiasEquipamentos),garantias);
  await render('pdf',{garantiasEquipamentos:garantias});
  await clicar('Customizar Layout PDF');
  await page.waitForSelector('[aria-label="Módulos — garantia do produto"]');
  await preencher('Inversor — garantia do produto','8 anos');
  await clicar('Garantias Oficiais');
  assert.match(await texto(),/15 anos de garantia do produto dos módulos, 30 anos de garantia de eficiência dos módulos, 8 anos para inversores/);
  await preencher('Inversor — garantia do produto','7 anos');
  assert.doesNotMatch(await texto(),/8 anos para inversores/,'a cláusula rápida acompanha a edição dos prazos');
  await page.evaluate(()=>{window.falharGarantias=true;});
  await clicar('Aplicar & Fechar Painel');
  await page.waitForFunction(()=>document.body.innerText.includes('Não foi possível salvar as garantias'));
  assert(await page.$('[aria-label="Módulos — garantia do produto"]'),'mantém o painel aberto após falha');
  await page.evaluate(()=>{window.falharGarantias=false;});
  await clicar('Aplicar & Fechar Painel');
  await page.waitForFunction(()=>window.garantiasSalvas?.inversores==='7 anos');
  const salvas=await page.evaluate(()=>window.garantiasSalvas);
  for (const modo of ['pdf','publico']) {
    await render(modo,{garantiasEquipamentos:salvas});
    const folha=await page.$('.folha-pdf:last-child');
    const conteudo=await folha.evaluate(e=>e.innerText.replace(/\s+/g,' '));
    assert.match(conteudo,/15 anos/i);assert.match(conteudo,/30 anos/i);assert.match(conteudo,/7 anos/i);
    assert.doesNotMatch(conteudo,/12 anos/i);
    await folha.screenshot({path:join(destino,`${modo}-garantias.png`)});
    if(modo==='publico') {
      assert.equal(await page.$('[aria-label="Módulos — garantia do produto"]'),null);
      const pdf=await page.pdf({format:'A4',printBackground:true});
      const folhas=await page.$$eval('.folha-pdf',els=>els.length);
      assert.equal((Buffer.from(pdf).toString('latin1').match(/\/Type \/Page\b/g)||[]).length,folhas,'garantias cabem na folha impressa');
    }
  }
  await render('pdf',{status:'aceita',garantiasEquipamentos:salvas});await clicar('Customizar Layout PDF');
  assert.equal(await page.$eval('[aria-label="Módulos — garantia do produto"]',el=>el.matches(':disabled')),true);
  assert.deepEqual(erros,[]);
  console.log(`Proposta UI: layout (320–1280 px), Fio B, teclado, edição, salvamento e PDFs interno/público passaram. Evidências em ${destino}`);
} finally {await browser?.close();await new Promise(r=>servidor.close(r));}
