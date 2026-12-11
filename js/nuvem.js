// Gastos — nuvem.js: Supabase: sessão, linhas ↔ objetos, carregar e gravar, Edge Function, login. Modo de demonstração sem config.
// Scripts clássicos (sem módulos nem build), partilham o âmbito global; a ordem de carregamento está no index.html.
const CFG=window.GASTOS_CONFIG||{};
const CLOUD=!!(CFG.url&&CFG.anonKey&&window.supabase&&window.supabase.createClient);
let sb=null,sess=null,pronto=false,authMsg='',authModo='entrar',authEmail='',saveMsg='';
const limparURL=()=>{try{history.replaceState(null,'',location.pathname)}catch(e){}};
(function(){const h=new URLSearchParams(location.hash.slice(1)),q=new URLSearchParams(location.search);
  const e=h.get('error_description')||q.get('error_description')||h.get('error')||q.get('error');
  if(e){authMsg=/expired|invalid|not found/i.test(e)?'O link do email expirou ou já foi usado. Entra com a palavra-passe ou pede outro em "Esqueci-me".':'Erro no link de acesso: '+e.replace(/\+/g,' ');limparURL()}})();
if(CLOUD)sb=window.supabase.createClient(CFG.url,CFG.anonKey);

const nul=v=>v===''||v==null?null:v;
const toRow=m=>({id:m.id,origem:m.origem,tipo:m.tipo,data:m.data,montante:+m.montante,estado:m.estado,descritivo:m.desc,contraparte:m.contra,iban:m.iban,ref:m.ref,categoria_id:nul(m.cat),categoria_manual:!!m.catMan,nota:m.nota||''});
const fromRow=r=>M({id:r.id,gmail:r.gmail_id||'',origem:r.origem,tipo:r.tipo,data:r.data,montante:+r.montante,estado:r.estado,desc:r.descritivo||'',contra:r.contraparte||'',iban:r.iban||'',ref:r.ref||'',cat:r.categoria_id||'',catMan:!!r.categoria_manual,nota:r.nota||''});
const catFromRow=r=>({id:r.id,nome:r.nome,grupo:r.grupo,cor:r.cor,ordem:r.ordem});
const regraFromRow=r=>({id:r.id,campo:r.campo,operador:r.operador,padrao:r.padrao,sinal:r.sinal,min:r.min==null?null:+r.min,max:r.max==null?null:+r.max,prioridade:r.prioridade,cat:r.categoria_id});

const ok=async p=>{const {data,error}=await p;if(error)throw error;return data};
// A API devolve no máximo 1000 linhas: pedir por páginas.
async function tudo(fazer){const out=[];for(let de=0;;de+=1000){const d=await ok(fazer().range(de,de+999));out.push(...d);if(d.length<1000)return out}}
async function carregar(){
  try{
    const [movs,cats,regras,emails,sinc,extratos]=await Promise.all([
      tudo(()=>sb.from('movimentos').select('*').order('data',{ascending:false}).order('created_at',{ascending:false})),
      ok(sb.from('categorias').select('*').order('ordem')),
      ok(sb.from('regras').select('*').order('prioridade')),
      // Dos emails só interessa o que a app não percebeu (para mostrar e corrigir o parser).
      ok(sb.from('emails').select('gmail_id,remetente,assunto,recebido_em,corpo,tipo,motivo').eq('tipo','desconhecido').order('recebido_em',{ascending:false}).limit(50)),
      ok(sb.from('sincronizacoes').select('em,recebidos,novos,origem').order('em',{ascending:false}).limit(1)),
      ok(sb.from('extratos').select('gmail_id,nome,de,ate,verificado,erros,n,recebido_em').order('ate',{ascending:false}).limit(36))]);
    S.movs=movs.map(fromRow);S.cats=cats.map(catFromRow);S.regras=regras.map(regraFromRow);S.emails=emails;S.sinc=sinc[0]||null;S.extratos=extratos;saveMsg='';
  }catch(e){saveMsg='Erro ao carregar: '+(e.message||e)}
  pronto=true;render();
}
async function nuvem(fn,msg){if(!CLOUD)return;saveMsg='A guardar…';render();try{await fn();saveMsg=msg||'Guardado'}catch(e){saveMsg='Erro: '+(e.message||e)}render()}
async function chamar(body){
  const {data,error}=await sb.functions.invoke('gastos',{body});
  if(error){let m=error.message;try{const j=await error.context.json();if(j&&j.erro)m=j.erro}catch(e){}throw new Error(m)}
  if(data&&data.erro)throw new Error(data.erro);
  return data;
}
// Volta a ler todos os emails guardados com as regras atuais (depois de mudar regras).
async function reprocessar(){U.ocupado='A aplicar as regras a todos os movimentos…';render();
  try{const r=await chamar({acao:'reprocessar'});U.aviso=r.movimentos+' movimentos recategorizados.';await carregar()}catch(e){U.aviso='Não consegui reprocessar: '+e.message}
  U.ocupado='';render()}

/* ---------- Login ---------- */
const caixa=h=>'<div class="wrap"><div class="authbox">'+h+(authMsg?'<p class="note" role="status">'+esc(authMsg)+'</p>':'')+'</div></div>';
const campo=(id,l,t,ac,extra)=>'<label>'+l+'<input type="'+t+'" id="'+id+'" required autocomplete="'+ac+'"'+(extra||'')+'></label>';
function vLogin(){
  if(authModo==='recuperar')return caixa('<h2>Definir palavra-passe</h2><p class="note">Envio-te um link por email para definires uma palavra-passe nova.</p><form id="recuperar">'+campo('email','Email','email','email',' value="'+esc(authEmail)+'"')+'<div class="acts"><button type="submit">Enviar link</button><button type="button" class="ghost" data-act="modoentrar">Voltar</button></div></form>');
  return caixa('<h2>Entrar</h2><form id="login">'+campo('email','Email','email','username',' value="'+esc(authEmail)+'"')+campo('pw','Palavra-passe','password','current-password')+'<div class="acts"><button type="submit">Entrar</button><button type="button" class="ghost" data-act="modorecuperar">Esqueci-me</button></div></form>');
}
function vNovaPw(){
  return caixa('<h2>Nova palavra-passe</h2><form id="novapw">'+campo('pw1','Nova palavra-passe (mínimo 8 caracteres)','password','new-password',' minlength="8"')+campo('pw2','Repetir','password','new-password',' minlength="8"')+'<div class="acts"><button type="submit">Guardar</button><button type="button" class="ghost" data-act="cancpw">Cancelar</button></div></form>');
}
const ERRS={'Invalid login credentials':'Email ou palavra-passe errados.','Email not confirmed':'Email ainda não confirmado.','New password should be different from the old password.':'A nova palavra-passe tem de ser diferente da antiga.','email rate limit exceeded':'Limite de emails da Supabase atingido. Tenta daqui a uma hora.'};
const errPT=m=>ERRS[m]||m;

/* ---------- Modo de demonstração (sem config.js): dados inventados, só neste browser ---------- */
function demo(){
  const c=(nome,grupo,cor,ordem)=>({id:uid(),nome,grupo,cor,ordem});
  S.cats=[c('Casa e energia','despesa','#c2410c',10),c('Supermercado','despesa','#15803d',20),c('Telecomunicações','despesa','#7c3aed',50),c('Saúde e ginásio','despesa','#0f766e',60),c('Outras despesas','despesa','#78716c',99),c('Salário','credito','#047857',10),c('Outros créditos','credito','#65a30d',99),c('Transferência interna','fora','#a8a29e',10)];
  const id=n=>S.cats.find(x=>x.nome===n).id,m=hoje().slice(0,8);
  S.movs=[M({data:m+'01',montante:2100,desc:'Transferência recebida',origem:'millennium',tipo:'credito_transf',cat:id('Salário')}),
    M({data:m+'03',montante:-26.98,desc:'Débito direto Solinca Classic, S.A',contra:'Solinca Classic, S.A',origem:'millennium',tipo:'debito_direto',estado:'previsto',cat:id('Saúde e ginásio')}),
    M({data:m+'05',montante:-35,desc:'Transferência semanal agendada',iban:'PT50003300000000000006305',origem:'millennium',tipo:'transf_agendada',cat:id('Transferência interna')}),
    M({data:m+'06',montante:-42.3,desc:'MB WAY · Compra',contra:'CONTINENTE',origem:'mbway',tipo:'mbway',cat:id('Supermercado')}),
    M({data:m+'08',montante:-19.99,desc:'Débito direto DIGI',contra:'DIGI',origem:'millennium',tipo:'debito_direto',estado:'previsto',cat:id('Telecomunicações')}),
    M({data:m+'09',montante:-1,desc:'MB WAY · Transferência realizada · Teste',contra:'MARIA EXEMPLO',origem:'mbway',tipo:'mbway',cat:id('Outras despesas')})];
  S.sinc={em:new Date().toISOString(),recebidos:6,novos:0};pronto=true;saveMsg='Demonstração: dados inventados, nada é guardado';
}
