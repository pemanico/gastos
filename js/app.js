// Gastos — app.js: arranque: render, navegação com "voltar" a sério, eventos delegados e sessão. Carrega por último.
// Scripts clássicos (sem módulos nem build), partilham o âmbito global; a ordem de carregamento está no index.html.
function render(){
  const fid=document.activeElement&&document.activeElement.id;
  let h;
  if(CLOUD&&!sess)h='<div class="band"><div class="wrap"><h1>Gastos</h1></div></div>'+vLogin();
  else if(U.pw)h='<div class="band"><div class="wrap"><h1>Gastos</h1></div></div>'+vNovaPw();
  else if(!pronto)h='<div class="band"><div class="wrap"><h1>Gastos</h1></div></div><div class="wrap"><p class="vazio">A carregar…</p></div>';
  else h=(emInicio()?vInicio():(VISTAS[U.vista]||VISTAS.movimentos)())+vSheet()+vNav();
  root.innerHTML=h;
  if((!CLOUD||sess)&&pronto&&!U.pw)syncHist();
  document.body.classList.toggle('comnav',(!CLOUD||!!sess)&&pronto&&!U.pw);
  if(fid){const el=document.getElementById(fid);if(el){el.focus();if(fid==='q')el.setSelectionRange(el.value.length,el.value.length)}}
}
/* ---------- Histórico: cada página interna e a ficha aberta têm uma entrada, para o "voltar" do telemóvel funcionar ---------- */
let VOLTANDO=false;
const chavePag=()=>emInicio()?null:U.vista;
const fichaAberta=()=>!!(U.draft||U.catDraft);
function syncHist(){
  if(VOLTANDO)return;
  const st=history.state||{},v=chavePag();
  const recuar=f=>{VOLTANDO=true;setTimeout(()=>{VOLTANDO=false},800);f()};
  if(!fichaAberta()&&st.sheet){recuar(()=>history.back());return}
  if(!st.sheet&&(st.v||null)!==v){
    if(v)history.pushState({v,d:(st.d||0)+1},'','#'+v);
    else if(st.d>0){recuar(()=>history.go(-st.d));return}
    else history.replaceState({v:null,d:0},'',location.pathname);
  }
  const s2=history.state||{};
  if(fichaAberta()&&!s2.sheet)history.pushState({v,d:(s2.d||0)+1,sheet:true},'',location.hash||location.pathname);
}
addEventListener('popstate',e=>{
  VOLTANDO=false;const st=e.state||{v:null,d:0};
  if(!st.sheet&&fichaAberta()){U.draft=null;U.catDraft=null}
  if(!st.sheet&&chavePag()!==(st.v||null))U.vista=st.v||null;
  render();if(!st.sheet)scrollTo({top:0});
});
function voltar(){const st=history.state||{};if(st.d>0)history.back();else irInicio()}
function irInicio(){U.vista=null;U.cat='';U.q='';render();scrollTo({top:0})}
function irVista(v){U.vista=v;render();scrollTo({top:0})}
history.replaceState({v:null,d:0},'',location.pathname);

root.addEventListener('input',e=>{const t=e.target;
  if(t.id==='q'){U.q=t.value;render();return}
  if(t.dataset.d!==undefined&&U.draft)U.draft[t.dataset.d]=t.value;
  if(t.dataset.c!==undefined&&U.catDraft)U.catDraft[t.dataset.c]=t.value;
});
root.addEventListener('change',e=>{const t=e.target;
  if(t.dataset.d!==undefined&&U.draft)U.draft[t.dataset.d]=t.value;
  if(t.dataset.c!==undefined&&U.catDraft)U.catDraft[t.dataset.c]=t.value;
  if(t.dataset.act==='parecidos'){U.parecidos=t.checked}
  if(t.dataset.act==='naocobrado'&&U.draft){U.draft.estado=t.checked?'cancelado':'previsto';render()}
  if(t.dataset.act==='duplicado'&&U.draft){U.draft.estado=t.checked?'duplicado':(U.draft.tipo==='debito_direto'?'previsto':'efetivo');render()}
});
root.addEventListener('click',async e=>{
  const t=e.target.closest('button,[data-act]');if(!t)return;const d=t.dataset;
  if(d.act==='fechar'&&t.classList.contains('sheet')&&e.target!==t)return;
  if(t.type==='checkbox')return;
  if(d.open)return abrirMov(d.open);
  if(d.cat!==undefined){U.cat=d.cat;U.mesTodos=false;return irVista('movimentos')}
  if(d.fcat!==undefined){U.cat=d.fcat;return render()}
  if(d.sinal){U.draft.sinal=d.sinal;return render()}
  if(d.editcat){const c=S.cats.find(x=>x.id===d.editcat);U.catDraft=Object.assign({},c);U.erro='';U.del=false;return render()}
  if(d.delregra){const id=d.delregra;S.regras=S.regras.filter(r=>r.id!==id);render();nuvem(()=>ok(sb.from('regras').delete().eq('id',id)),'Regra apagada. "Aplicar as regras a tudo outra vez" para recategorizar.');return}
  const a=d.act;
  if(a==='voltar')return voltar();
  if(a==='inicio')return irInicio();
  if(a&&a.startsWith('ir-')){if(a==='ir-movimentos'){U.cat='';U.q=''}return irVista(a.slice(3))}
  if(a==='lista-desp'||a==='lista-cred'){U.cat=a==='lista-desp'?'-':'+';U.mesTodos=false;return irVista('movimentos')}
  if(a==='mesant'){U.mes=somaMes(U.mes,-1);return render()}
  if(a==='messeg'){if(U.mes<mesDe(hoje()))U.mes=somaMes(U.mes,1);return render()}
  if(a==='mestodos'){U.mesTodos=!U.mesTodos;return render()}
  if(a==='verdup'){U.verDup=!U.verDup;return render()}
  if(a==='okaviso'){U.aviso='';return render()}
  if(a==='novo')return novoMov();
  if(a==='fechar'){U.draft=null;U.catDraft=null;U.del=false;return render()}
  if(a==='guardar'){const err=guardarMov(U.draft);if(err){U.erro=err;return render()}U.draft=null;return render()}
  if(a==='pedirapagar'){U.del=true;return render()}
  if(a==='apagar'){const id=U.draft.id;S.movs=S.movs.filter(m=>m.id!==id);U.draft=null;U.del=false;render();nuvem(()=>ok(sb.from('movimentos').delete().eq('id',id)),'Apagado');return}
  if(a==='novacat'){U.catDraft={id:uid(),nome:'',grupo:'despesa',cor:'#475569',ordem:100};U.erro='';U.del=false;return render()}
  if(a==='guardarcat')return guardarCat();
  if(a==='apagarcat')return apagarCat();
  if(a==='reprocessar'){if(CLOUD)reprocessar();return}
  if(a==='gerarscript')return gerarScript();
  if(a==='copiarscript'){const m=document.getElementById('cpmsg');try{await navigator.clipboard.writeText(U.script);m.textContent='Copiado.'}catch(err){m.textContent='O browser recusou copiar: seleciona o texto à mão.'}return}
  if(a==='exportar')return exportarCSV();
  if(a==='tema')return mudarTema();
  if(a==='mudarpw'){U.pw=true;authMsg='';return render()}
  if(a==='cancpw'){U.pw=false;authMsg='';return render()}
  if(a==='sair'){sb.auth.signOut();return}
  if(a==='modorecuperar'||a==='modoentrar'){const el=document.getElementById('email');if(el)authEmail=el.value.trim();authModo=a==='modorecuperar'?'recuperar':'entrar';authMsg='';return render()}
});
addEventListener('keydown',e=>{if(e.key==='Escape'&&fichaAberta()){U.draft=null;U.catDraft=null;render()}});
root.addEventListener('submit',async e=>{const id=e.target.id;if(!['login','recuperar','novapw'].includes(id))return;e.preventDefault();const val=k=>(document.getElementById(k)||{}).value||'';
  if(id==='login'){authEmail=val('email').trim();const pw=val('pw');authMsg='A entrar…';render();const {error}=await sb.auth.signInWithPassword({email:authEmail,password:pw});authMsg=error?errPT(error.message):'';render();return}
  if(id==='recuperar'){authEmail=val('email').trim();authMsg='A enviar…';render();const {error}=await sb.auth.resetPasswordForEmail(authEmail,{redirectTo:location.origin+location.pathname});authMsg=error?'Erro: '+errPT(error.message):'Se '+authEmail+' tiver conta, recebes um link. Abre-o neste dispositivo.';render();return}
  if(id==='novapw'){const p1=val('pw1'),p2=val('pw2');if(p1.length<8){authMsg='Mínimo 8 caracteres.';return render()}if(p1!==p2){authMsg='As duas palavras-passe não coincidem.';return render()}authMsg='A guardar…';render();const {error}=await sb.auth.updateUser({password:p1});if(error)authMsg='Erro: '+errPT(error.message);else{authMsg='';U.pw=false;saveMsg='Palavra-passe guardada'}render()}
});
if(CLOUD){sb.auth.onAuthStateChange((ev,s)=>{
  if(ev==='PASSWORD_RECOVERY'){U.pw=true;authMsg=''}
  if(s&&/access_token|refresh_token|type=|error/.test(location.hash+location.search))setTimeout(limparURL,0);
  const antes=sess&&sess.user.id;sess=s;
  if(!s){pronto=false;S.movs=[];S.cats=[];S.regras=[];S.emails=[];S.sinc=null;render();return}
  if(antes!==s.user.id){pronto=false;render();setTimeout(carregar,0)}else render();
})}else demo();
render();
