// Gastos — vistas.js: páginas: cabeçalho do mês, início (categorias, previstos, últimos), VISTAS internas (movimentos, categorias, regras, Gmail, não reconhecidos), menu de baixo.
// Scripts clássicos (sem módulos nem build), partilham o âmbito global; a ordem de carregamento está no index.html.
const root=document.getElementById('root');
const emInicio=()=>!U.vista;
const ICON={
  inicio:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 20V11M10 20V5M15 20v-6M20 20V9"/></svg>',
  lista:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  mais:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  cats:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h7V3H3zM14 21h7v-7h-7zM14 3h7v7h-7zM3 21h7v-5H3z"/></svg>',
  conta:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>'
};
function vNav(){
  const b=(act,ic,txt,cur,cls)=>'<button type="button" data-act="'+act+'"'+(cls?' class="'+cls+'"':'')+' aria-label="'+txt+'"'+(cur?' aria-current="true"':'')+'>'+ICON[ic]+(cls?'':'<span>'+txt+'</span>')+'</button>';
  return '<nav class="nav" aria-label="Menu">'+b('inicio','inicio','Início',emInicio())+b('ir-movimentos','lista','Movimentos',U.vista==='movimentos')+b('novo','mais','Novo movimento',false,'add')+b('ir-categorias','cats','Categorias',U.vista==='categorias')+b('ir-conta','conta','Conta',U.vista==='conta')+'</nav>';
}
const cabV=(t,extra)=>'<div class="cabv"><div class="wrap"><button data-act="voltar" aria-label="Voltar">‹</button><h2>'+esc(t)+'</h2>'+(extra||'')+'</div></div>';

// Avisos que precisam de atenção: Gmail parado, emails não percebidos.
function avisos(){
  let h='';
  if(U.ocupado)h+='<div class="aviso" role="status">'+esc(U.ocupado)+'</div>';
  if(U.aviso)h+='<div class="aviso" role="status">'+esc(U.aviso)+' <button class="ghost" data-act="okaviso" style="min-height:32px;padding:2px 10px">OK</button></div>';
  if(CLOUD){
    const s=S.sinc,h36=s&&Date.now()-Date.parse(s.em)>36*3600e3;
    if(!s)h+='<div class="aviso mau">O Gmail ainda não está ligado. <button class="ghost" data-act="ir-gmail" style="min-height:32px;padding:2px 10px">Ligar o Gmail</button></div>';
    else if(h36)h+='<div class="aviso mau">O Gmail não sincroniza desde '+esc(dataPT(s.em))+'. Vê o Apps Script (Execuções). <button class="ghost" data-act="ir-gmail" style="min-height:32px;padding:2px 10px">Ver</button></div>';
  }
  for(const x of S.extratos.filter(x=>!x.verificado))h+='<div class="aviso mau">O extrato '+esc(x.nome||'')+(x.ate?' (até '+esc(dataPT(x.ate))+')':'')+' não bate certo e não foi usado: '+esc((x.erros||[])[0]||'formato desconhecido')+'</div>';
  if(S.emails.length)h+='<div class="aviso">'+S.emails.length+' email(s) do banco que a app não percebeu (pode ser o formato novo dos alertas de cartão). <button class="ghost" data-act="ir-desconhecidos" style="min-height:32px;padding:2px 10px">Ver</button></div>';
  return h;
}

// Um mês está "fechado" quando há um Extrato Combinado verificado que o cobre (o extrato começa no 1.º dia útil).
function extratoDoMes(mes){
  const n=new Date(+mes.slice(0,4),+mes.slice(5,7),0).getDate(),dia=d=>mes+'-'+String(d).padStart(2,'0');
  return S.extratos.find(x=>x.verificado&&x.de&&x.ate&&x.de<=dia(4)&&x.ate>=dia(n-2))||null;
}
function fonteMes(mes){
  if(!CLOUD)return '';
  const x=extratoDoMes(mes);
  return x?'<p class="fonte ok">Fechado com o Extrato Combinado</p>':'<p class="fonte">Provisório: só alertas. As compras com cartão entram com o extrato do mês.</p>';
}
function vTop(r){
  return '<div class="band"><div class="wrap"><div class="linha1"><h1>Gastos</h1><span class="save">'+esc(saveMsg)+'</span></div>'+
    '<div class="mes"><button data-act="mesant" aria-label="Mês anterior">‹</button><b>'+esc(nomeMes(U.mes))+'</b><button data-act="messeg" aria-label="Mês seguinte"'+(U.mes>=mesDe(hoje())?' disabled':'')+'>›</button></div>'+fonteMes(U.mes)+
    '<div class="nums"><button class="num" data-act="lista-desp"><b>'+eur0(r.desp)+'</b><span>despesas</span></button><button class="num pos" data-act="lista-cred"><b>'+eur0(r.cred)+'</b><span>créditos</span></button><div class="num"><b>'+(r.saldo<0?'−':'')+eur0(Math.abs(r.saldo))+'</b><span>saldo do mês</span></div></div>'+
    '</div></div>';
}
function barras(r,sinal){
  const l=r.linhas.filter(x=>sinal<0?x.total<0:x.total>0);if(!l.length)return '<p class="note">Nada este mês.</p>';
  const max=Math.max(...l.map(x=>Math.abs(x.total)));
  return '<div class="cats">'+l.map(x=>{const v=Math.abs(x.total),md=Math.abs(x.media),dif=md?((v/md-1)*100):null;
    return '<button class="cat" data-cat="'+esc(x.k)+'"><span><i class="dot" style="background:'+esc(corCat(x.k))+'"></i>'+esc(nomeCat(x.k))+'</span><span class="v">'+eur(v)+'</span><span class="barra"><i style="width:'+(v/max*100).toFixed(1)+'%;background:'+esc(corCat(x.k))+'"></i></span>'+
      '<small>'+x.n+' movimento'+(x.n>1?'s':'')+(dif!=null&&Math.abs(dif)>=10?' · '+(dif>0?'▲ ':'▼ ')+Math.abs(dif).toFixed(0)+'% face à média dos 3 meses anteriores':'')+'</small></button>'}).join('')+'</div>';
}
function vInicio(){
  const r=resumo(U.mes),fut=S.movs.filter(m=>previstoFuturo(m)).sort((a,b)=>a.data.localeCompare(b.data));
  const ult=S.movs.filter(m=>mesDe(m.data)===U.mes&&m.estado!=='duplicado').slice(0,8);
  return vTop(r)+'<div class="wrap">'+avisos()+
    (fut.length?'<h2>Previstos</h2><p class="note">Avisos de débito direto ainda por cobrar: '+eur(-fut.reduce((s,m)=>s+m.montante,0))+'.</p>'+lista(fut,false):'')+
    '<h2>Despesas por categoria</h2>'+barras(r,-1)+
    '<h2>Créditos</h2>'+barras(r,1)+
    '<h2>Últimos movimentos</h2>'+(ult.length?lista(ult,false)+'<div class="acts"><button class="ghost" data-act="ir-movimentos">Ver todos os movimentos</button></div>':'<p class="vazio">Sem movimentos em '+esc(nomeMes(U.mes))+'.</p>')+
    '</div>';
}
function linha(m){
  const c=catDe(m),fora=!conta(m)&&!previstoFuturo(m);
  const pill=m.estado==='previsto'?(m.data>hoje()?'<span class="pill prev">previsto</span>':'<span class="pill">cobrança presumida</span>'):m.estado!=='efetivo'?'<span class="pill">'+esc(ESTADOS[m.estado])+'</span>':'';
  return '<li><button class="mov'+(fora?' fora':'')+'" data-open="'+esc(m.id)+'"><span class="t">'+esc(m.contra||m.desc||TIPOS_MOV[m.tipo]||'Movimento')+pill+'</span><span class="v'+(m.montante>0?' pos':'')+'">'+(m.montante>0?'+':'−')+eur(Math.abs(m.montante))+'</span>'+
    '<span class="s">'+(c?'<i class="dot" style="background:'+esc(c.cor)+'"></i>'+esc(c.nome):'Sem categoria')+(m.contra&&m.desc?' · '+esc(m.desc):'')+'</span><span class="s" style="text-align:right">'+esc(diaPT(m.data))+'</span></button></li>';
}
const lista=(l,porDia)=>{if(!porDia)return '<ul class="lista">'+l.map(linha).join('')+'</ul>';
  let h='',d='';for(const m of l){if(m.data!==d){if(d)h+='</ul>';d=m.data;h+='<div class="dia">'+esc(diaPT(d))+'</div><ul class="lista">'}h+=linha(m)}return h+(d?'</ul>':'')};

function filtrados(){
  const q=U.q.trim().toLowerCase();
  return S.movs.filter(m=>(U.verDup||m.estado!=='duplicado')&&(!U.mes||U.mesTodos||mesDe(m.data)===U.mes)&&(!U.cat||(U.cat==='_d'?!m.cat&&m.montante<0:U.cat==='_c'?!m.cat&&m.montante>0:U.cat==='+'?m.montante>0:U.cat==='-'?m.montante<0:m.cat===U.cat))&&
    (!q||[m.desc,m.contra,m.iban,m.nota,(catDe(m)||{}).nome,String(Math.abs(m.montante)).replace('.',',')].join(' ').toLowerCase().includes(q)));
}
const VISTAS={
  movimentos(){
    const l=filtrados(),tot=l.filter(conta).reduce((s,m)=>s+m.montante,0);
    const nDup=S.movs.filter(m=>m.estado==='duplicado'&&(U.mesTodos||mesDe(m.data)===U.mes)).length;
    const chips=[['','Todas'],['-','Despesas'],['+','Créditos']].concat(S.cats.map(c=>[c.id,c.nome]));
    return cabV('Movimentos')+'<div class="wrap"><div class="ferr"><input type="search" id="q" placeholder="Procurar entidade, descritivo, valor…" value="'+esc(U.q)+'" aria-label="Procurar"></div>'+
      '<div class="chips"><button class="chip" data-act="mestodos" aria-pressed="'+!!U.mesTodos+'">Todos os meses</button>'+(U.mesTodos?'':'<button class="chip" aria-pressed="true" data-act="mesant">‹</button><button class="chip" aria-pressed="true" disabled>'+esc(nomeMes(U.mes))+'</button><button class="chip" aria-pressed="true" data-act="messeg"'+(U.mes>=mesDe(hoje())?' disabled':'')+'>›</button>')+(nDup||U.verDup?'<button class="chip" data-act="verdup" aria-pressed="'+!!U.verDup+'">Duplicados ('+nDup+')</button>':'')+'</div>'+
      '<div class="chips">'+chips.map(([k,n])=>'<button class="chip" data-fcat="'+esc(k)+'" aria-pressed="'+(U.cat===k)+'">'+esc(n)+'</button>').join('')+'</div>'+
      '<p class="note">'+l.length+' movimento'+(l.length===1?'':'s')+' · total que conta: '+(tot<0?'−':'+')+eur(Math.abs(tot))+'</p>'+(l.length?lista(l,true):'<p class="vazio">Nada encontrado.</p>')+'</div>';
  },
  categorias(){
    const cont={};for(const m of S.movs)if(m.cat)cont[m.cat]=(cont[m.cat]||0)+1;
    const bloco=g=>'<h2>'+GRUPOS[g]+'</h2>'+S.cats.filter(c=>c.grupo===g).map(c=>'<div class="regra"><i class="dot" style="background:'+esc(c.cor)+'"></i><div><b>'+esc(c.nome)+'</b><br><span class="note">'+(cont[c.id]||0)+' movimentos · '+S.regras.filter(r=>r.cat===c.id).length+' regras</span></div><button class="ghost" data-editcat="'+esc(c.id)+'">Editar</button></div>').join('');
    return cabV('Categorias')+'<div class="wrap">'+avisos()+bloco('despesa')+bloco('credito')+bloco('fora')+
      '<p class="note">"Fora dos totais" serve para movimentos entre contas tuas: aparecem na lista mas não contam como despesa nem crédito.</p>'+
      '<div class="acts"><button data-act="novacat">Nova categoria</button><button class="ghost" data-act="ir-regras">Regras automáticas ('+S.regras.length+')</button></div></div>';
  },
  regras(){
    return cabV('Regras automáticas')+'<div class="wrap">'+avisos()+'<p class="note">Cada movimento novo recebe a categoria da primeira regra que bate (por prioridade, do número mais baixo para o mais alto). A categoria que puseres à mão ganha sempre. Cria regras na ficha de um movimento com "Aplicar a movimentos parecidos".</p>'+
      (S.regras.length?S.regras.map(r=>'<div class="regra"><i class="dot" style="background:'+esc(corCat(r.cat))+'"></i><div>'+esc(descRegra(r))+'<br><span class="note">→ '+esc(nomeCat(r.cat))+' · prioridade '+r.prioridade+'</span></div><button class="ghost" data-delregra="'+esc(r.id)+'" aria-label="Apagar regra">Apagar</button></div>').join(''):'<p class="vazio">Sem regras.</p>')+
      '<div class="acts"><button data-act="reprocessar"'+(U.ocupado?' disabled':'')+'>Aplicar as regras a tudo outra vez</button></div></div>';
  },
  gmail(){
    const s=S.sinc;
    return cabV('Ligar o Gmail')+'<div class="wrap">'+avisos()+
      '<p>Um pequeno script na tua conta Google lê os alertas do Millennium e os comprovativos MB WAY e envia-os para a app de hora a hora. Só tem acesso ao teu Gmail dentro da tua conta Google; a app não guarda nenhuma credencial do Gmail.</p>'+
      '<p class="note">Última sincronização: '+(s?esc(new Date(s.em).toLocaleString('pt-PT'))+' ('+s.recebidos+' emails, '+s.novos+' novos)':'nunca')+'</p>'+
      '<h2>Passos (uma vez)</h2><ol><li>Abre <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">script.google.com</a> com a conta Gmail que recebe os alertas e dá ao projeto o nome "Gastos".</li><li>Apaga o que estiver em Código.gs e cola o código abaixo (botão Copiar).</li><li>Guarda, escolhe a função <b>instalar</b> na barra de cima e carrega em Executar.</li><li>Autoriza: "A Google não validou esta app" → Avançadas → Aceder a Gastos (não seguro) → Permitir. É o teu próprio script.</li><li>Opcional: escolhe <b>importarDezembro</b> e Executa uma vez para trazer tudo desde 1 de dezembro de 2026 (ou <b>importarHistorico</b> para todos os alertas antigos).</li></ol>'+
      (U.script?'<pre class="code" id="script">'+esc(U.script)+'</pre><div class="acts"><button data-act="copiarscript">Copiar o código</button><span class="note" id="cpmsg"></span></div><p class="note">O código leva um segredo que só serve para enviar emails para esta app. Não o partilhes.</p>':'<div class="acts"><button data-act="gerarscript">Mostrar o código</button></div>')+'</div>';
  },
  desconhecidos(){
    return cabV('Emails não percebidos')+'<div class="wrap"><p class="note">Emails do banco ou do MB WAY que não correspondem a nenhum formato conhecido. Se for um alerta de compra com cartão, é o formato novo: copia o texto e pede para o acrescentar ao leitor. Depois, "Aplicar as regras a tudo outra vez" volta a lê-los.</p>'+
      S.emails.map(e=>'<details class="regra" style="display:block"><summary><b>'+esc(e.assunto)+'</b> · <span class="note">'+esc(dataPT(e.recebido_em))+'</span></summary><pre class="code">'+esc(String(e.corpo||'').slice(0,1500))+'</pre></details>').join('')+'</div>';
  },
  conta(){
    return cabV('Conta')+'<div class="wrap">'+avisos()+(sess?'<p class="note">'+esc(sess.user.email)+'</p>':'')+
      '<div class="cats"><button class="cat" data-act="ir-gmail"><span>Ligar o Gmail</span><span class="note">'+(S.sinc?'ligado':'por fazer')+'</span></button><button class="cat" data-act="ir-regras"><span>Regras automáticas</span><span class="note">'+S.regras.length+'</span></button><button class="cat" data-act="ir-desconhecidos"><span>Emails não percebidos</span><span class="note">'+S.emails.length+'</span></button><button class="cat" data-act="exportar"><span>Exportar movimentos (CSV)</span><span class="note" id="cpmsg"></span></button><button class="cat" data-act="tema"><span>Tema</span><span class="note">'+esc(TEMAS[temaAtual()])+'</span></button>'+
      (CLOUD?'<button class="cat" data-act="mudarpw"><span>Mudar palavra-passe</span></button><button class="cat" data-act="sair"><span>Sair</span></button>':'')+'</div></div>';
  }
};
/* ---------- Tema: automático (segue o telemóvel), claro ou escuro ---------- */
const TEMAS={auto:'Automático',light:'Claro',dark:'Escuro'};
const temaAtual=()=>{try{return localStorage.getItem('gastos-tema')||'auto'}catch(e){return 'auto'}};
function mudarTema(){
  const seg={auto:'light',light:'dark',dark:'auto'}[temaAtual()]||'auto';
  try{if(seg==='auto')localStorage.removeItem('gastos-tema');else localStorage.setItem('gastos-tema',seg)}catch(e){}
  if(seg==='auto')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=seg;
  render();
}
