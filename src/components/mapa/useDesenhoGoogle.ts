import { useEffect, useRef } from 'react';
import type { LevantamentoTelhado, PontoLocal } from '../../utils/levantamentoTelhado';
import { dentro } from '../../utils/levantamentoTelhado';
import { criarGeorreferencia } from '../../utils/georreferenciaTelhado';
import { projetarClique3d } from '../../utils/projecaoCamera3d';
import { incidenciaDireta, posicaoSolar } from '../../utils/posicaoSolar';

export interface EdicaoGoogle {
  dados: LevantamentoTelhado; rascunho: PontoLocal[]; ferramenta: string;
  onPonto: (p: PontoLocal) => void; onRemover: (id: string) => void; onFechar: () => void;
  onCamera: (vista: NonNullable<LevantamentoTelhado['vistaGoogle']>) => void;
  onAviso: (mensagem: string) => void;
  aguaSelecionada?: string; onSelecionarAgua?: (id:string)=>void;
  placasSelecionadas?: string[];
  onArrastarPlaca?: (id:string,delta:PontoLocal)=>void;
  onSelecionarPlaca?: (id:string)=>void;
  pontosEditaveis?: PontoLocal[];
  vertice?: number | null;
  onVertice?: (indice:number)=>void;
  onMoverVertice?: (indice:number,p:PontoLocal)=>void;
}

export function lerCameraGoogle(modo: 'satelite' | '3d', mapa: any): NonNullable<LevantamentoTelhado['vistaGoogle']> | null {
  if (modo === 'satelite') {
    const centro = mapa.getCenter();
    return centro ? { modo, latitude: centro.lat(), longitude: centro.lng(), zoom: mapa.getZoom() } : null;
  }
  const c = mapa.center;
  return c ? { modo, latitude: c.lat, longitude: c.lng, altitude: c.altitude, distanciaM: mapa.range, inclinacao: mapa.tilt, azimute: ((mapa.heading ?? 0) % 360 + 360) % 360 } : null;
}

/** Quatro divisórias em cada eixo, em uma única linha ligada pelas bordas. */
function gradeDaPlaca(pontos:PontoLocal[]):PontoLocal[] {
  const [a,b,,c]=pontos;
  const resultado:PontoLocal[]=[];
  const ponto=(u:number,v:number)=>resultado.push({x:a.x+u*(b.x-a.x)+v*(c.x-a.x),y:a.y+u*(b.y-a.y)+v*(c.y-a.y)});
  for(let i=1;i<5;i++){ponto(i/5,(i+1)%2);ponto(i/5,i%2);}
  ponto(1,0);
  for(let i=1;i<5;i++){ponto(i%2,i/5);ponto((i+1)%2,i/5);}
  return resultado;
}

export function useDesenhoGoogle(instancia: { mapa: any; biblioteca?: any } | null, modo: 'satelite' | '3d', edicao: EdicaoGoogle, somenteLeitura=false) {
  const grades=useRef(new Map<string,any>());
  const sobrePlaca=useRef<string|null>(null);
  const formasPlaca=useRef(new Map<string,any>());
  const atual = useRef(edicao); atual.current = edicao;
  useEffect(() => {
    if (!instancia || somenteLeitura) return;
    const { mapa } = instancia;
    let ponteiro: { x:number;y:number;tratado:boolean;id:number;movido:boolean } | null = null;
    let liberado: typeof ponteiro;
    let expirar: ReturnType<typeof setTimeout>;
    const clique = (e: any) => {
      if((mapa.getDiv?.()??mapa).dataset?.capturando==='true')return;
      // isSteady indica carregamento/renderização da cena, não movimento da
      // câmera. O Google pode entregar gmp-click sem expor os PointerEvents
      // internos do mapa; esse clique com posição nativa também é válido.
      const gesto = ponteiro ?? liberado;
      if(modo==='3d'&&(gesto?.tratado||gesto?.movido))return;
      const { dados, ferramenta, rascunho, onPonto, onRemover, onFechar } = atual.current;
      const geo = criarGeorreferencia(dados), pos = e.latLng ?? e.position ?? e.detail?.position;
      if (!geo) { atual.current.onAviso('Use Definir imóvel para fixar a área antes de desenhar.'); return; }
      if (!pos) { atual.current.onAviso('Clique sobre o imóvel, evitando o horizonte e os controles do mapa.'); return; }
      const lat = typeof pos.lat === 'function' ? pos.lat() : pos.lat ?? pos.latitude;
      const lng = typeof pos.lng === 'function' ? pos.lng() : pos.lng ?? pos.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      if(gesto)gesto.tratado=true;
      const p = geo.paraLocal(lat, lng);
      if (p.x < 0 || p.y < 0 || p.x > dados.larguraM || p.y > dados.alturaM) { atual.current.onAviso('Ponto fora da moldura do projeto. Use Definir imóvel para substituir a localização anterior.'); return; }
      if(ferramenta==='navegar'){
        const placa=dados.placas?.find(pl=>dentro(p,pl.pontos));
        if(placa&&atual.current.onSelecionarPlaca){atual.current.onSelecionarPlaca(placa.id);return;}
        const agua=[...dados.aguas].reverse().find(a=>dentro(p,a.pontos));
        if(agua)atual.current.onSelecionarAgua?.(agua.id);
        return;
      }
      e.preventDefault?.();
      if (ferramenta === 'remover') {
        const placa = [...dados.placas].reverse().find(a => dentro(p, a.pontos));
        if (placa) onRemover(placa.id);
      } else if ((ferramenta === 'agua' || ferramenta === 'obstaculo') && rascunho.length >= 3 && Math.hypot(p.x - rascunho[0].x, p.y - rascunho[0].y) < dados.larguraM / 100) onFechar();
      else onPonto(p);
    };
    let timer: ReturnType<typeof setTimeout>;
    const camera = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const vista = lerCameraGoogle(modo, mapa);
        if (vista&&(mapa.getDiv?.()??mapa).dataset?.capturando!=='true') atual.current.onCamera(vista);
      }, 200);
    };
    if (modo === 'satelite') {
      const a = mapa.addListener('click', clique), b = mapa.addListener('idle', camera);
      return () => { a.remove(); b.remove(); clearTimeout(timer); };
    }
    mapa.addEventListener('gmp-click', clique);
    let arrasto: {id:string;inicio:PontoLocal;delta:PontoLocal;desenhos:{obj:any;pontos:PontoLocal[]}[];geo:NonNullable<ReturnType<typeof criarGeorreferencia>>} | null=null;
    const posicaoNaTela=(x:number,y:number)=>{
      const r=mapa.getBoundingClientRect();
      return projetarClique3d({latitude:mapa.center.lat,longitude:mapa.center.lng,distanciaM:mapa.range,inclinacao:mapa.tilt,azimute:mapa.heading,fov:mapa.fov??35},
        {largura:r.width,altura:r.height,x:x-r.left,y:y-r.top});
    };
    const mostrarDelta=(delta:PontoLocal)=>{
      if(!arrasto)return;
      const {geo,desenhos}=arrasto;
      for(const {obj,pontos} of desenhos){
        const deslocados=pontos.map(p=>({x:p.x+delta.x,y:p.y+delta.y}));
        obj.path=deslocados.map(p=>({...geo.paraGeo(p),altitude:0.08}));
        const grade=grades.current.get(obj);
        if(grade)grade.path=gradeDaPlaca(deslocados).map(p=>({...geo.paraGeo(p),altitude:0.085}));
      }
    };
    const cancelar=()=>{if(arrasto){mostrarDelta({x:0,y:0});arrasto=null;}ponteiro=null;liberado=null;clearTimeout(expirar);};
    let ultimoToque: {x:number; y:number; hora:number; ferramenta:string} | null = null;
    const descer=(e:PointerEvent)=>{
      if(e.isPrimary===false && (arrasto||['placa','mover','remover'].includes(atual.current.ferramenta))){
        e.preventDefault();e.stopPropagation();return;
      }
      cancelar();
      if(e.button!==0||e.isPrimary===false||e.composedPath().some(el=>el!==mapa&&el instanceof Element&&el.matches('button,a,input,select,[role="button"]')))return;
      const ferramenta=atual.current.ferramenta;
      const id=sobrePlaca.current;
      if(id && atual.current.onArrastarPlaca && ['mover','navegar','placa'].includes(ferramenta)){
        const geo=criarGeorreferencia(atual.current.dados);
        const pos=posicaoNaTela(e.clientX,e.clientY);
        if(geo && pos){
          const ids=new Set(atual.current.placasSelecionadas?.includes(id)?atual.current.placasSelecionadas:[id]);
          const desenhos=atual.current.dados.placas.filter(p=>ids.has(p.id)&&formasPlaca.current.has(p.id)).map(p=>({obj:formasPlaca.current.get(p.id),pontos:p.pontos}));
          arrasto={id,inicio:geo.paraLocal(pos.lat,pos.lng),delta:{x:0,y:0},geo,desenhos};
          ponteiro={x:e.clientX,y:e.clientY,id:e.pointerId,tratado:true,movido:false};
          mapa.setPointerCapture(e.pointerId);
          e.preventDefault();e.stopPropagation();return;
        }
      }
      const duplo=ferramenta!=='navegar' && ultimoToque?.ferramenta===ferramenta
        && Date.now()-ultimoToque.hora<350 && Math.hypot(e.clientX-ultimoToque.x,e.clientY-ultimoToque.y)<=4;
      if(duplo){
        e.preventDefault();
        e.stopPropagation();
      }
      ponteiro={x:e.clientX,y:e.clientY,tratado:duplo,id:e.pointerId,movido:false};
    };
    const mover=(e:PointerEvent)=>{
      if(ponteiro?.id!==e.pointerId)return;
      if(Math.hypot(e.clientX-ponteiro.x,e.clientY-ponteiro.y)>4)ponteiro.movido=true;
      if(arrasto){
        e.stopPropagation();
        if(ponteiro.movido){
          const pos=posicaoNaTela(e.clientX,e.clientY);
          if(pos){
            const p=arrasto.geo.paraLocal(pos.lat,pos.lng);
            arrasto.delta={x:p.x-arrasto.inicio.x,y:p.y-arrasto.inicio.y};
            mostrarDelta(arrasto.delta);
          }
        }
        return;
      }
      // O SDK precisa receber down/up para produzir gmp-click com a posição
      // real da malha. Só o movimento é interceptado em edição: assim um
      // pequeno deslocamento do mouse não arrasta o telhado sob o cursor.
      if(atual.current.ferramenta!=='navegar')e.stopPropagation();
    };
    const subir=(e:PointerEvent)=>{
      const inicio=ponteiro;
      if(!inicio||inicio.id!==e.pointerId)return;
      if(Math.hypot(e.clientX-inicio.x,e.clientY-inicio.y)>4)inicio.movido=true;
      if(arrasto){
        mover(e);
        const {id,delta}=arrasto;
        mostrarDelta({x:0,y:0});arrasto=null;sobrePlaca.current=null;
        if(inicio.movido)atual.current.onArrastarPlaca?.(id,delta);
        else atual.current.onSelecionarPlaca?.(id);
      }
      ultimoToque=inicio.movido ? null : {x:e.clientX,y:e.clientY,hora:Date.now(),ferramenta:atual.current.ferramenta};
      ponteiro=null;
      liberado=inicio;
      // O clique geográfico pode chegar depois do pointerup.
      expirar=setTimeout(()=>{liberado=null;},0);
    };
    mapa.addEventListener('pointerdown',descer,true);
    mapa.addEventListener('pointerup',subir,true);
    mapa.addEventListener('pointermove',mover,true);
    mapa.addEventListener('pointercancel',cancelar,true);
    const duploClique=(e:MouseEvent)=>{
      if(atual.current.ferramenta==='navegar')return;
      // O duplo clique não pode reenquadrar/aproximar o telhado durante edição.
      e.preventDefault();e.stopPropagation();
    };
    const bloquearCamera=(e:Event)=>{
      if(!arrasto&&!['placa','mover','remover'].includes(atual.current.ferramenta))return;
      if(e.type==='keydown'&&!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-','=','PageUp','PageDown'].includes((e as KeyboardEvent).key))return;
      e.preventDefault();e.stopPropagation();
    };
    mapa.addEventListener('wheel',bloquearCamera,{capture:true,passive:false});
    mapa.addEventListener('keydown',bloquearCamera,true);
    mapa.addEventListener('dblclick',duploClique,true);
    const estabilidade = (e: Event & {isSteady?:boolean}) => { if(e.isSteady)camera(); };
    mapa.addEventListener('gmp-steadychange', estabilidade);
    return () => { mapa.removeEventListener('wheel',bloquearCamera,true);mapa.removeEventListener('keydown',bloquearCamera,true);mapa.removeEventListener('gmp-click', clique); mapa.removeEventListener('pointerdown',descer,true);mapa.removeEventListener('pointerup',subir,true);mapa.removeEventListener('pointermove',mover,true);mapa.removeEventListener('pointercancel',cancelar,true);mapa.removeEventListener('dblclick',duploClique,true);mapa.removeEventListener('gmp-steadychange', estabilidade);cancelar(); clearTimeout(timer); };
  }, [instancia, modo, somenteLeitura]);

  useEffect(() => {
    if (!instancia || somenteLeitura) return;
    const placas=['placa','mover','remover'].includes(edicao.ferramenta);
    if(modo==='3d'){if(placas)instancia.mapa.stopCameraAnimation?.();return;}
    // Mesma regra do 3D: só Mover mapa arrasta ou aproxima por duplo clique.
    const navegar = edicao.ferramenta === 'navegar';
    instancia.mapa.setOptions?.({ draggable: navegar, disableDoubleClickZoom: !navegar, gestureHandling:placas?'none':'cooperative', keyboardShortcuts:!placas });
  }, [instancia, modo, somenteLeitura, edicao.ferramenta]);

  const d = edicao.dados;
  const sincronizar = useRef<(()=>void) | null>(null);
  useEffect(() => {
    const geo = criarGeorreferencia(d);
    if (!instancia || !geo) return;
    const { mapa, biblioteca } = instancia;
    const objetos=new Map<string,{remover:()=>void}>();
    const limpar=()=>{objetos.forEach(obj=>obj.remover());objetos.clear();};
    let fase='editor';
    const renderizar=()=>{
    if(fase==='fundo'){limpar();return;}
    const edicao=atual.current,d=edicao.dados;
    const usados=new Set<string>();
    const exportando=fase==='contornos';
    const s = d.simulacao, loc = d.localizacao ?? d.satelite;
    const sol = s && loc ? posicaoSolar(s.data, s.hora, loc.latitude, loc.longitude, s.fuso) : null;
    const desenhar = (pontos: PontoLocal[], cor: string, linha = false, aguaId?:string, camada=10, contorno?:string, placaId?:string) => {
      if (pontos.length < (linha ? 2 : 3)) return;
      // Separação visual sobre a malha: placas acima das águas, evitando
      // superfícies coplanares que piscam ou se encobrem ao girar a câmera.
      const editar = !exportando && !somenteLeitura && !linha;
      const selecionarPlaca = editar && !!placaId && !!atual.current.onSelecionarPlaca
        && ['navegar','placa','mover'].includes(edicao.ferramenta);
      const selecionarAgua = editar && !!aguaId && !!atual.current.onSelecionarAgua && edicao.ferramenta==='navegar';
      const selecionavel = selecionarPlaca || selecionarAgua;
      const selecionar = () => {
        if(selecionarPlaca)atual.current.onSelecionarPlaca?.(placaId!);
        else if(selecionarAgua)atual.current.onSelecionarAgua?.(aguaId!);
      };
      const espessura=aguaId===edicao.aguaSelecionada?4:2;
      const chave=JSON.stringify([camada,aguaId,placaId,linha,pontos,cor,contorno,espessura,selecionavel,exportando]);
      usados.add(chave);
      if(objetos.has(chave))return;
      const path=pontos.map(p=>({...geo.paraGeo(p),...(modo==='3d'?{altitude:camada===30?0.08:0}:{})}));
      if (modo === 'satelite') {
        const maps = (window as any).google.maps;
        const objeto = linha ? new maps.Polyline({ path, zIndex: camada, strokeColor: cor, strokeWeight: 3, clickable: false, map: mapa })
          : new maps.Polygon({ paths: path, zIndex: camada, fillColor: cor, fillOpacity: exportando||camada===30?1:0.5, strokeColor: contorno??(camada===30?'#93c5fd':cor), strokeWeight: contorno?4:espessura, clickable: selecionavel, draggable:selecionarPlaca, map: mapa });
        const grade=placaId ? new maps.Polyline({map:mapa,path:gradeDaPlaca(pontos).map(geo.paraGeo),strokeColor:'#afc6e1',strokeOpacity:.75,strokeWeight:.7,zIndex:camada+1,clickable:false}) : null;
        const listener=selecionavel?objeto.addListener('click',selecionar):undefined;
        let inicio:PontoLocal|null=null;
        const inicioDrag=selecionarPlaca?objeto.addListener('dragstart',(e:any)=>{grade?.setVisible(false);if(e.latLng)inicio=geo.paraLocal(e.latLng.lat(),e.latLng.lng());}):null;
        const fimDrag=selecionarPlaca?objeto.addListener('dragend',(e:any)=>{
          grade?.setVisible(true);objeto.setPaths(path);
          if(inicio && e.latLng){
            const fim=geo.paraLocal(e.latLng.lat(),e.latLng.lng());
            atual.current.onArrastarPlaca?.(placaId!,{x:fim.x-inicio.x,y:fim.y-inicio.y});
          }
          inicio=null;
        }):null;
        objetos.set(chave,{remover:()=>{listener?.remove();inicioDrag?.remove();fimDrag?.remove();grade?.setMap(null);objeto.setMap(null);}});
      } else {
        const Polygon=selecionavel?biblioteca.Polygon3DInteractiveElement:biblioteca.Polygon3DElement;
        const objeto = linha ? new biblioteca.Polyline3DElement({ path, zIndex: camada, strokeColor: cor, strokeWidth: 3, altitudeMode: 'RELATIVE_TO_MESH', drawsOccludedSegments: true })
          : new Polygon({ path, zIndex: camada, fillColor: cor + (exportando||camada===30?'ff':'80'), strokeColor: contorno??(camada===30?'#93c5fd':cor), strokeWidth: contorno?4:espessura, altitudeMode: 'RELATIVE_TO_MESH', drawsOccludedSegments: true });
        const clicar=(e:Event)=>{e.stopPropagation();selecionar();};
        if(selecionavel)objeto.addEventListener('gmp-click',clicar);
        const entrar=()=>{sobrePlaca.current=placaId!;};
        const sair=()=>{if(sobrePlaca.current===placaId)sobrePlaca.current=null;};
        if(selecionarPlaca){
          formasPlaca.current.set(placaId!,objeto);
          objeto.addEventListener('gmp-pointerover',entrar);
          objeto.addEventListener('gmp-pointermove',entrar);
          objeto.addEventListener('gmp-pointerout',sair);
        }
        mapa.append(objeto);
        const grade=placaId ? new biblioteca.Polyline3DElement({path:gradeDaPlaca(pontos).map(p=>({...geo.paraGeo(p),altitude:0.085})),strokeColor:'#adc6e0bb',strokeWidth:0.75,zIndex:camada+1,altitudeMode:'RELATIVE_TO_MESH'}) : null;
        if(grade){mapa.append(grade);grades.current.set(objeto,grade);}
        objetos.set(chave,{remover:()=>{
          if(grade){grade.remove();grades.current.delete(objeto);}
          if(placaId && formasPlaca.current.get(placaId)===objeto){formasPlaca.current.delete(placaId);sair();}
          objeto.removeEventListener('gmp-pointerover',entrar);objeto.removeEventListener('gmp-pointermove',entrar);objeto.removeEventListener('gmp-pointerout',sair);
          objeto.removeEventListener('gmp-click',clicar);objeto.remove();
        }});
      }
    };
    const aguasComPlacas=new Set(d.placas.map(p=>p.aguaId));
    for (const a of d.aguas) {
      let cor = '#0284c7';
      if (s?.mostrarIncidencia && sol) {
        const intensidade = incidenciaDireta(sol.elevacao, sol.azimute, a.inclinacao, a.azimute);
        cor = '#' + [Math.round(255 * intensidade), 100, Math.round(255 * (1 - intensidade))].map(v => v.toString(16).padStart(2, '0')).join('');
      }
      if(exportando || (modo==='3d' && aguasComPlacas.has(a.id)))desenhar([...a.pontos,a.pontos[0]],cor,true,a.id);else desenhar(a.pontos, cor, false, a.id);
    }
    d.obstaculos.forEach(a => desenhar(exportando?[...a.pontos,a.pontos[0]]:a.pontos, '#dc2626',exportando,undefined,20));
    d.placas.forEach(a => desenhar(a.pontos, '#1e3a8a',false,undefined,30,!exportando&&edicao.placasSelecionadas?.includes(a.id)?'#f59e0b':undefined,a.id));
    if (!exportando && s?.mostrarSombras && sol && sol.elevacao > 0) for (const o of d.obstaculos) {
      const comprimento = o.alturaM / Math.tan(sol.elevacao * Math.PI / 180), ang = (sol.azimute - d.norte) * Math.PI / 180;
      const topo = o.pontos.map(p => ({ x: p.x - comprimento * Math.sin(ang), y: p.y + comprimento * Math.cos(ang) }));
      desenhar(topo, '#334155',false,undefined,40);
      o.pontos.forEach((p, i) => { const j = (i + 1) % o.pontos.length; desenhar([p, o.pontos[j], topo[j], topo[i]], '#334155',false,undefined,40); });
    }
    for(const [chave,objeto] of objetos){
      if(!usados.has(chave)){objeto.remover();objetos.delete(chave);}
    }
    };
    sincronizar.current=renderizar;
    renderizar();
    const alvo=mapa.getDiv?.()??mapa;
    const mudar=(e:Event)=>{fase=(e as CustomEvent).detail;renderizar();};
    alvo.addEventListener('solarcosta-captura-fase',mudar);
    return () => {sincronizar.current=null;alvo.removeEventListener('solarcosta-captura-fase',mudar);limpar();};
  }, [instancia, modo, d.satelite, d.larguraM, d.alturaM, somenteLeitura]);

  useEffect(() => {
    const geo = criarGeorreferencia(d);
    const vertices = edicao.pontosEditaveis ?? edicao.rascunho;
    if (!instancia || !geo || !vertices.length || somenteLeitura) return;
    const { mapa, biblioteca } = instancia;
    const remover: Array<() => void> = [];
    const alvo = mapa.getDiv?.() ?? mapa;
    const limpar = () => remover.splice(0).forEach(fn => fn());
    const renderizar = (fase: string) => {
      limpar();
      if (fase !== 'editor') return;
      const path = edicao.rascunho.map(p => geo.paraGeo(p));
      if (path.length >= 2) {
        if (modo === '3d') {
          const linha = new biblioteca.Polyline3DElement({path, strokeColor:'#d97706', strokeWidth:3, zIndex:50, altitudeMode:'RELATIVE_TO_MESH', drawsOccludedSegments:true});
          mapa.append(linha);
          remover.push(() => linha.remove());
        } else {
          const linha = new (window as any).google.maps.Polyline({map:mapa, path, strokeColor:'#d97706', strokeWeight:3, zIndex:50, clickable:false});
          remover.push(() => linha.setMap(null));
        }
      }
      vertices.forEach((p,i)=>{
        const fechar = i===0 && edicao.rascunho.length>=3 && ['agua','obstaculo'].includes(edicao.ferramenta);
        const cor = i===edicao.vertice ? '#7c3aed' : fechar ? '#16a34a' : '#d97706';
        const tocar = () => atual.current.onVertice ? atual.current.onVertice(i) : fechar && atual.current.onFechar();
        const position = geo.paraGeo(p);
        if(modo==='satelite') {
          const maps=(window as any).google.maps;
          const marker=new maps.Marker({map:mapa,position,draggable:!!edicao.onMoverVertice,zIndex:60,
            icon:{path:maps.SymbolPath.CIRCLE,scale:7,fillColor:cor,fillOpacity:1,strokeWeight:1}});
          const click=marker.addListener('click',tocar);
          const drag=marker.addListener('dragend',(e:any)=>{
            marker.setPosition(position);
            if(e.latLng)atual.current.onMoverVertice?.(i,geo.paraLocal(e.latLng.lat(),e.latLng.lng()));
          });
          remover.push(()=>{click.remove();drag.remove();marker.setMap(null);});
          return;
        }
        const marker=new biblioteca.MarkerInteractiveElement({position,altitudeMode:'RELATIVE_TO_MESH',anchorLeft:'-50%',anchorTop:'-50%'});
        const alvoPonto=document.createElement('button');
        alvoPonto.type='button';
        alvoPonto.setAttribute('aria-label', 'Vértice '+(i+1));
        alvoPonto.className='block h-5 w-5 rounded-full border-2 border-white cursor-grab touch-none';
        alvoPonto.style.backgroundColor=cor;
        marker.append(alvoPonto);
        let gesto: {id:number;x:number;y:number;movido:boolean} | null=null;
        let destino:PontoLocal|null=null;
        const projetar=(x:number,y:number)=>{
          const r=mapa.getBoundingClientRect();
          const camera={latitude:mapa.center.lat,longitude:mapa.center.lng,distanciaM:mapa.range,inclinacao:mapa.tilt,azimute:mapa.heading,fov:mapa.fov??35};
          const pos=projetarClique3d(camera,{largura:r.width,altura:r.height,x:x-r.left,y:y-r.top});
          return pos && geo.paraLocal(pos.lat,pos.lng);
        };
        alvoPonto.onpointerdown=e=>{
          if(e.button!==0 || !e.isPrimary)return;
          e.stopPropagation();e.preventDefault();
          alvoPonto.setPointerCapture(e.pointerId);
          gesto={id:e.pointerId,x:e.clientX,y:e.clientY,movido:false};
          destino=null;
        };
        const mover=(e:PointerEvent)=>{
          if(!gesto || e.pointerId!==gesto.id)return;
          e.stopPropagation();
          if(!gesto.movido && Math.hypot(e.clientX-gesto.x,e.clientY-gesto.y)<4)return;
          gesto.movido=true;
          const inicio=projetar(gesto.x,gesto.y), fim=projetar(e.clientX,e.clientY);
          destino=inicio && fim && {x:p.x+fim.x-inicio.x,y:p.y+fim.y-inicio.y};
          if(destino)marker.position=geo.paraGeo(destino);
        };
        alvoPonto.onpointermove=mover;
        alvoPonto.onpointerup=e=>{
          if(!gesto || e.pointerId!==gesto.id)return;
          mover(e);
          const movido=gesto.movido;
          gesto=null;
          marker.position=position;
          if(movido){if(destino)atual.current.onMoverVertice?.(i,destino);}
          else tocar();
        };
        alvoPonto.onlostpointercapture=alvoPonto.onpointercancel=()=>{gesto=null;marker.position=position;};
        alvoPonto.onclick=e=>{e.stopPropagation();if(e.detail===0)tocar();};
        marker.addEventListener('gmp-click',(e:Event)=>e.stopPropagation());
        mapa.append(marker);
        remover.push(()=>marker.remove());
      });
    };
    renderizar('editor');
    const mudar = (e:Event) => renderizar((e as CustomEvent).detail);
    alvo.addEventListener('solarcosta-captura-fase',mudar);
    return () => { alvo.removeEventListener('solarcosta-captura-fase',mudar); limpar(); };
  }, [instancia, modo, d.satelite, d.larguraM, d.alturaM, edicao.rascunho, edicao.pontosEditaveis, edicao.vertice, edicao.ferramenta, somenteLeitura]);
  useEffect(()=>{sincronizar.current?.();}, [d.aguas, d.obstaculos, d.placas, d.simulacao, d.localizacao, d.norte, edicao.ferramenta, edicao.aguaSelecionada, edicao.placasSelecionadas]);
}
