// Gastos — ficha.js: ficha de um movimento (categoria, estado, nota, aplicar a parecidos), movimento à mão, ficha de categoria, código do Apps Script, exportar.
// Scripts clássicos (sem módulos nem build), partilham o âmbito global; a ordem de carregamento está no index.html.
function abrirMov(id){const m=S.movs.find(x=>x.id===id);if(!m)return;U.draft=Object.assign({},m,{valor:String(Math.abs(m.montante)).replace('.',','),sinal:m.montante>0?'credito':'debito'});U.parecidos=false;U.erro='';U.del=false;render()}
function novoMov(){U.draft=Object.assign(M({}),{valor:'',sinal:'debito'});U.parecidos=false;U.erro='';U.del=false;render()}
const optCats=(sel,sinal)=>'<option value="">Sem categoria</option>'+['despesa','credito','fora'].map(g=>'<optgroup label="'+GRUPOS[g]+'">'+S.cats.filter(c=>c.grupo===g).map(c=>'<option value="'+esc(c.id)+'"'+(c.id===sel?' selected':'')+'>'+esc(c.nome)+'</option>').join('')+'</optgroup>').join('');

function vSheet(){
  if(U.catDraft)return vSheetCat();
  const d=U.draft;if(!d)return '';
  const manual=d.origem==='manual',novo=!S.movs.some(m=>m.id===d.id),r=regraDe(d);
  let h='<div class="sheet" data-act="fechar"><div class="pn" role="dialog" aria-modal="true" aria-label="Movimento">';
  if(manual){
    h+='<h2>'+(novo?'Novo movimento':'Movimento posto à mão')+'</h2>'+
      '<div class="chips"><button class="chip" data-sinal="debito" aria-pressed="'+(d.sinal==='debito')+'">Despesa</button><button class="chip" data-sinal="credito" aria-pressed="'+(d.sinal==='credito')+'">Crédito</button></div>'+
      '<label>Valor (€)<input inputmode="decimal" data-d="valor" value="'+esc(d.valor)+'" placeholder="0,00" id="f-valor"></label>'+
      '<label>Data<input type="date" data-d="data" value="'+esc(d.data)+'"></label>'+
      '<label>Entidade / comerciante<input data-d="contra" value="'+esc(d.contra)+'" placeholder="Ex.: Pingo Doce"></label>'+
      '<label>Descrição<input data-d="desc" value="'+esc(d.desc)+'" placeholder="Ex.: compras da semana"></label>';
  }else{
    h+='<p class="note">'+esc(TIPOS_MOV[d.tipo]||d.tipo)+' · '+esc(dataPT(d.data))+(d.estado==='previsto'?' (data de cobrança)':'')+'</p>'+
      '<div class="big" style="color:'+(d.montante>0?'var(--pos)':'inherit')+'">'+(d.montante>0?'+':'−')+eur(Math.abs(d.montante))+'</div>'+
      '<dl>'+(d.contra?'<dt>Entidade</dt><dd>'+esc(d.contra)+'</dd>':'')+(d.desc?'<dt>Descritivo</dt><dd>'+esc(d.desc)+'</dd>':'')+(d.iban?'<dt>IBAN</dt><dd>'+esc(d.iban)+'</dd>':'')+(d.ref?'<dt>Referência</dt><dd>'+esc(d.ref)+'</dd>':'')+'<dt>Origem</dt><dd>'+(d.origem==='mbway'?'Comprovativo MB WAY':'Alerta Millennium')+'</dd></dl>';
    if(d.estado==='previsto'||d.estado==='cancelado')h+='<label class="chk"><input type="checkbox" data-act="naocobrado"'+(d.estado==='cancelado'?' checked':'')+'> Não foi cobrado (o banco não concretizou o débito)</label>';
    h+='<label class="chk"><input type="checkbox" data-act="duplicado"'+(d.estado==='duplicado'?' checked':'')+'> Duplicado (o mesmo movimento já aparece noutro alerta)</label>';
  }
  h+='<label>Categoria<select data-d="cat">'+optCats(d.cat)+'</select></label>';
  if(r)h+='<label class="chk"><input type="checkbox" data-act="parecidos"'+(U.parecidos?' checked':'')+'> Aplicar a movimentos parecidos ('+esc(descRegra(r))+'), agora e no futuro</label>';
  else if(!manual)h+='<p class="note">Este alerta não traz entidade nem IBAN: não dá para criar uma regra. Para separar salário de outros créditos, cria uma regra por valor em Categorias → Regras.</p>';
  h+='<label>Nota<input data-d="nota" value="'+esc(d.nota)+'" placeholder="Opcional"></label>'+(d.catMan&&!manual?'<p class="note">Categoria posta à mão: as regras não a mudam.</p>':'')+
    (U.erro?'<p class="note" role="alert" style="color:var(--warn)">'+esc(U.erro)+'</p>':'')+
    '<div class="acts"><button data-act="guardar">Guardar</button><button class="ghost" data-act="fechar">Cancelar</button>'+(manual&&!novo?(U.del?'<button class="ghost" data-act="apagar" style="color:var(--warn)">Confirmar: apagar</button>':'<button class="ghost" data-act="pedirapagar">Apagar</button>'):'')+'</div></div></div>';
  return h;
}

/* ---------- Categoria ---------- */
function vSheetCat(){
  const c=U.catDraft,nova=!S.cats.some(x=>x.id===c.id),n=S.movs.filter(m=>m.cat===c.id).length;
  return '<div class="sheet" data-act="fechar"><div class="pn" role="dialog" aria-modal="true" aria-label="Categoria"><h2>'+(nova?'Nova categoria':'Categoria')+'</h2>'+
    '<label>Nome<input data-c="nome" value="'+esc(c.nome)+'" id="f-nome"></label>'+
    '<label>Tipo<select data-c="grupo">'+Object.entries(GRUPOS).map(([k,v])=>'<option value="'+k+'"'+(c.grupo===k?' selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
    '<label>Cor<input type="color" data-c="cor" value="'+esc(c.cor)+'" style="padding:4px;height:44px"></label>'+
    (U.erro?'<p class="note" role="alert" style="color:var(--warn)">'+esc(U.erro)+'</p>':'')+
    '<div class="acts"><button data-act="guardarcat">Guardar</button><button class="ghost" data-act="fechar">Cancelar</button>'+(nova?'':U.del?'<button class="ghost" data-act="apagarcat" style="color:var(--warn)">Confirmar: apagar ('+n+' movimentos ficam sem categoria)</button>':'<button class="ghost" data-act="pedirapagar">Apagar</button>')+'</div></div></div>';
}
function guardarCat(){
  const c=U.catDraft;c.nome=String(c.nome||'').trim();
  if(!c.nome){U.erro='Dá um nome à categoria.';return render()}
  if(S.cats.some(x=>x.id!==c.id&&x.nome.toLowerCase()===c.nome.toLowerCase())){U.erro='Já existe uma categoria com esse nome.';return render()}
  const i=S.cats.findIndex(x=>x.id===c.id);if(i<0)S.cats.push(c);else S.cats[i]=c;
  U.catDraft=null;render();
  nuvem(()=>ok(sb.from('categorias').upsert({id:c.id,nome:c.nome,grupo:c.grupo,cor:c.cor,ordem:c.ordem??100})));
}
function apagarCat(){
  const id=U.catDraft.id;S.cats=S.cats.filter(c=>c.id!==id);S.regras=S.regras.filter(r=>r.cat!==id);S.movs.forEach(m=>{if(m.cat===id){m.cat='';m.catMan=false}});
  U.catDraft=null;U.del=false;render();
  nuvem(()=>ok(sb.from('categorias').delete().eq('id',id)));
}

/* ---------- Código do Apps Script, já preenchido ---------- */
async function gerarScript(){
  U.ocupado='A preparar o código…';render();
  try{
    const [txt,cod]=await Promise.all([fetch('apps-script/Codigo.gs',{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('código não encontrado');return r.text()}),CLOUD?ok(sb.rpc('ingest_token')):'DEMO']);
    if(!cod)throw new Error('só o dono da app pode ver o código');
    U.script=txt.replace('__URL__',CFG.url+'/functions/v1/gastos').replace('__ANON__',CFG.anonKey||'').replace('__CODIGO__',cod);
  }catch(e){U.aviso='Não consegui preparar o código: '+e.message}
  U.ocupado='';render();
}
function exportarCSV(){
  const q=x=>'"'+String(x??'').replace(/"/g,'""')+'"';
  const cols=['data','montante','estado','categoria','grupo','entidade','descritivo','iban','origem','nota'];
  const txt=[cols.join(';')].concat(S.movs.map(m=>{const c=catDe(m)||{};return [m.data,String(m.montante).replace('.',','),ESTADOS[m.estado],c.nome||'',GRUPOS[c.grupo]||'',m.contra,m.desc,m.iban,m.origem,m.nota].map(q).join(';')})).join('\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['﻿'+txt],{type:'text/csv;charset=utf-8'}));a.download='gastos-'+hoje()+'.csv';a.click();
}
