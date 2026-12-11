// Mock do supabase-js para os testes de interface (substitui o CDN). Regista as chamadas em window.__calls.
(function(){
  const hoje=new Date(),m=hoje.toISOString().slice(0,8),ant=new Date(hoje.getFullYear(),hoje.getMonth()-1,15).toISOString().slice(0,10);
  const CATS=[{id:'c1',nome:'Saúde e ginásio',grupo:'despesa',cor:'#0f766e',ordem:60},{id:'c2',nome:'Outras despesas',grupo:'despesa',cor:'#78716c',ordem:99},{id:'c3',nome:'Salário',grupo:'credito',cor:'#047857',ordem:10},{id:'c4',nome:'Transferência interna',grupo:'fora',cor:'#a8a29e',ordem:10},{id:'c5',nome:'Outros créditos',grupo:'credito',cor:'#65a30d',ordem:99}];
  const MOVS=[
    {id:'m1',gmail_id:'g1',origem:'millennium',tipo:'credito_transf',data:m+'01',montante:2100,estado:'efetivo',descritivo:'Transferência recebida',contraparte:'',iban:'',ref:'',categoria_id:'c3',categoria_manual:false,nota:''},
    {id:'m2',gmail_id:'g2',origem:'millennium',tipo:'debito_direto',data:m+'02',montante:-26.98,estado:'previsto',descritivo:'Débito direto Solinca Classic, S.A',contraparte:'Solinca Classic, S.A',iban:'',ref:'1',categoria_id:'c1',categoria_manual:false,nota:''},
    {id:'m3',gmail_id:'g3',origem:'millennium',tipo:'transf_agendada',data:m+'01',montante:-35,estado:'efetivo',descritivo:'Transferência semanal agendada',contraparte:'',iban:'PT50003300000000000006305',ref:'',categoria_id:'c4',categoria_manual:false,nota:''},
    {id:'m4',gmail_id:'g4',origem:'mbway',tipo:'mbway',data:m+'01',montante:-1,estado:'efetivo',descritivo:'MB WAY · Transferência realizada · Teste',contraparte:'MARIA <b>EXEMPLO</b>',iban:'',ref:'x',categoria_id:'c2',categoria_manual:false,nota:''},
    {id:'m5',gmail_id:'g5',origem:'millennium',tipo:'debito_direto',data:'2099-01-05',montante:-19.99,estado:'previsto',descritivo:'Débito direto DIGI',contraparte:'DIGI',iban:'',ref:'2',categoria_id:'c2',categoria_manual:false,nota:''},
    {id:'m7',gmail_id:null,origem:'extrato',tipo:'compra',data:m+'03',montante:-12.5,estado:'efetivo',descritivo:'COMPRA 0521 LOJA EXTRATO',contraparte:'LOJA EXTRATO',iban:'',ref:'',categoria_id:'c2',categoria_manual:false,nota:''},
    {id:'m8',gmail_id:'g8',origem:'mbway',tipo:'mbway',data:m+'03',montante:-12.5,estado:'duplicado',descritivo:'MB WAY · Compra',contraparte:'ALERTA DUPLICADO',iban:'',ref:'',categoria_id:'c2',categoria_manual:false,nota:''},
    {id:'m6',gmail_id:'g6',origem:'millennium',tipo:'credito_transf',data:ant,montante:50,estado:'efetivo',descritivo:'Transferência recebida',contraparte:'',iban:'',ref:'',categoria_id:'c5',categoria_manual:false,nota:''}];
  const T={movimentos:MOVS,categorias:CATS,regras:[{id:'r1',campo:'iban',operador:'termina',padrao:'6305',sinal:null,min:null,max:null,prioridade:10,categoria_id:'c4'}],
    emails:[{gmail_id:'e1',remetente:'ALERTAS.CLIENTES@millenniumbcp.pt',assunto:'ALERTA MILLENNIUMBCP',recebido_em:new Date().toISOString(),corpo:'Informamos que foi efetuada uma compra com o cartão…',tipo:'desconhecido'}],
    extratos:window.__extrato?[{gmail_id:'x1',nome:'EXTRATO.pdf',de:m+'01',ate:new Date(hoje.getFullYear(),hoje.getMonth()+1,0,12).toISOString().slice(0,10),verificado:true,erros:[],n:1},{gmail_id:'x2',nome:'MAU.pdf',de:null,ate:null,verificado:false,erros:['Saldo não bate'],n:0}]:[],
    sincronizacoes:window.__semSinc?[]:[{em:new Date().toISOString(),recebidos:3,novos:1,origem:'apps-script'}]};
  window.__calls=[];
  const q=(t,data)=>{const p=()=>Promise.resolve({data,error:null});
    const o={select(){return o},order(){return o},eq(){return o},limit(){return o},range(){return o},single(){return o},
      upsert(r){__calls.push(['upsert',t,r]);return o},insert(r){__calls.push(['insert',t,r]);return o},delete(){__calls.push(['delete',t]);return o},
      then:(a,b)=>p().then(a,b)};return o};
  window.supabase={createClient(){return{
    auth:{onAuthStateChange(cb){if(!window.__semSessao)setTimeout(()=>cb('SIGNED_IN',{user:{id:'u',email:'eu@exemplo.pt'}}),0);return{data:{subscription:{unsubscribe(){}}}}},signOut(){__calls.push(['signOut'])},signInWithPassword:async(c)=>{__calls.push(['login',c]);return{}},resetPasswordForEmail:async()=>({}),updateUser:async()=>({})},
    from(t){return q(t,T[t]||[])},
    rpc(n){__calls.push(['rpc',n]);return q('rpc','a'.repeat(64))},
    functions:{invoke:async(n,{body})=>{__calls.push(['fn',body]);return{data:{movimentos:4,recebidos:4,tipos:{}}}}}
  }}};
})();
