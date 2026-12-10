// Gastos — servicos.js: regras de negócio: o que conta nos totais, resumo do mês por categoria, regras a partir de um movimento, gravar.
// Scripts clássicos (sem módulos nem build), partilham o âmbito global; a ordem de carregamento está no index.html.
const catDe=m=>S.cats.find(c=>c.id===m.cat)||null;
const grupoDe=m=>{const c=catDe(m);return c?c.grupo:(m.montante<0?'despesa':'credito')};
// Previsto com data já passada: presume-se cobrado (o banco não manda alerta da cobrança), a não ser que se marque "não foi cobrado".
const cobrado=m=>m.estado==='efetivo'||(m.estado==='previsto'&&m.data<=hoje());
const conta=m=>cobrado(m)&&grupoDe(m)!=='fora';
const previstoFuturo=m=>m.estado==='previsto'&&m.data>hoje()&&grupoDe(m)!=='fora';

function resumo(ym){
  const l=S.movs.filter(m=>mesDe(m.data)===ym);
  let desp=0,cred=0,prev=0;const por={};
  for(const m of l){
    if(previstoFuturo(m)){prev+=m.montante;continue}
    if(!conta(m))continue;
    if(m.montante<0)desp-=m.montante;else cred+=m.montante;
    const k=m.cat||(m.montante<0?'_d':'_c');(por[k]=por[k]||{k,total:0,n:0}).total+=m.montante;por[k].n++;
  }
  // Média dos 3 meses anteriores por categoria (para comparar).
  const ant=[1,2,3].map(i=>somaMes(ym,-i)),med={};
  for(const m of S.movs)if(ant.includes(mesDe(m.data))&&conta(m)){const k=m.cat||(m.montante<0?'_d':'_c');med[k]=(med[k]||0)+m.montante/3}
  const linhas=Object.values(por).map(x=>Object.assign(x,{media:med[x.k]||0})).sort((a,b)=>a.total-b.total);
  return{desp,cred,saldo:cred-desp,prev,linhas,n:l.length};
}
const nomeCat=k=>k==='_d'?'Sem categoria (despesa)':k==='_c'?'Sem categoria (crédito)':((S.cats.find(c=>c.id===k)||{}).nome||'Categoria apagada');
const corCat=k=>(S.cats.find(c=>c.id===k)||{}).cor||'#a8a29e';
const mesesComDados=()=>[...new Set(S.movs.map(m=>mesDe(m.data)))].sort();

// Regra "aplicar a parecidos": pela contraparte; sem ela, pelo fim do IBAN.
function regraDe(m){
  const c=String(m.contra||'').trim();
  if(c&&!/^\+?\d[\d ]+$/.test(c))return{campo:'contraparte',operador:'contem',padrao:c.toLowerCase().replace(/,?\s*s\.?\s*a\.?$/,'').trim()};
  const ib=String(m.iban||'').replace(/\s/g,'');
  if(ib.length>=7)return{campo:'iban',operador:'termina',padrao:ib.slice(-7)};
  return null;
}
const descRegra=r=>({contraparte:'Contraparte',descritivo:'Descritivo',iban:'IBAN',qualquer:'Qualquer campo'}[r.campo]+' '+({contem:'contém',termina:'termina em',igual:'igual a'}[r.operador])+(r.padrao?' "'+r.padrao+'"':' (qualquer)')+(r.sinal?' · só '+(r.sinal==='debito'?'débitos':'créditos'):'')+(r.min!=null?' · ≥ '+eur(r.min):'')+(r.max!=null?' · ≤ '+eur(r.max):''));

function guardarMov(d){
  const v=numPT(d.valor);
  if(!(v>0))return 'Indica um valor maior que zero.';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d.data))return 'Data inválida.';
  d.montante=(d.sinal==='credito'?1:-1)*Math.round(v*100)/100;
  const i=S.movs.findIndex(m=>m.id===d.id),ant=i<0?null:S.movs[i];
  if(ant&&ant.cat!==d.cat)d.catMan=true;
  const m=M(Object.assign({},d));delete m.valor;delete m.sinal;
  if(i<0)S.movs.unshift(m);else S.movs[i]=m;
  S.movs.sort((a,b)=>b.data.localeCompare(a.data));
  const regra=U.parecidos&&d.cat?regraDe(m):null;
  nuvem(async()=>{
    await ok(sb.from('movimentos').upsert(toRow(m)));
    if(regra){await ok(sb.from('regras').insert(Object.assign({prioridade:40,categoria_id:d.cat},regra)));await reprocessar()}
  },regra?'Guardado e regra criada':'Guardado');
  return '';
}
