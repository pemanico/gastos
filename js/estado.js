// Gastos — estado.js: utilitários (uid, esc, eur, datas), modelo de movimento (M) e estado dos dados (S) e da interface (U).
// Scripts clássicos (sem módulos nem build), partilham o âmbito global; a ordem de carregamento está no index.html.
const uid=()=>(crypto.randomUUID?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g,()=>(Math.random()*16|0).toString(16)));
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eur=n=>Number(n||0).toLocaleString('pt-PT',{style:'currency',currency:'EUR'});
const eur0=n=>Number(n||0).toLocaleString('pt-PT',{style:'currency',currency:'EUR',maximumFractionDigits:0});
const hoje=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const mesDe=d=>String(d||'').slice(0,7);
const nomeMes=ym=>{const [a,m]=ym.split('-').map(Number),t=new Date(a,m-1,1).toLocaleDateString('pt-PT',{month:'long',year:'numeric'});return t.charAt(0).toUpperCase()+t.slice(1)};
const somaMes=(ym,k)=>{const [a,m]=ym.split('-').map(Number),d=new Date(a,m-1+k,1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')};
const diaPT=d=>new Date(d+'T12:00:00').toLocaleDateString('pt-PT',Object.assign({weekday:'short',day:'numeric',month:'short'},String(d).slice(0,4)!==hoje().slice(0,4)?{year:'numeric'}:{}));
const dataPT=d=>d?new Date(String(d).length===10?d+'T12:00:00':d).toLocaleDateString('pt-PT',{day:'numeric',month:'short',year:'numeric'}):'';
const numPT=s=>{const t=String(s??'').trim().replace(/\s|€/g,'');if(!t)return NaN;return parseFloat(t.includes(',')?t.replace(/\./g,'').replace(',','.'):t)};

// Movimento: montante com sinal (negativo = despesa). estado: efetivo | previsto | cancelado | duplicado.
const M=o=>Object.assign({id:uid(),gmail:'',origem:'manual',tipo:'manual',data:hoje(),montante:0,estado:'efetivo',desc:'',contra:'',iban:'',ref:'',cat:'',catMan:false,nota:''},o);
const GRUPOS={despesa:'Despesa',credito:'Crédito',fora:'Fora dos totais'};
const ESTADOS={efetivo:'Efetivo',previsto:'Previsto',cancelado:'Não foi cobrado',duplicado:'Duplicado'};
const TIPOS_MOV={credito_transf:'Transferência recebida',transf_enviada:'Transferência enviada',transf_agendada:'Transferência agendada',debito_direto:'Débito direto',mbway:'MB WAY',antigo:'Alerta antigo',manual:'Posto à mão',compra:'Compra com cartão',pagamento:'Pagamento',levantamento:'Levantamento',comissao:'Comissão ou imposto',transf_recebida:'Transferência recebida',credito:'Crédito',outro:'Outro'};

// S: dados (vêm da Supabase). U: estado da interface (nunca se guarda).
const ORIGENS_MOV={millennium:'Alerta Millennium',mbway:'Comprovativo MB WAY',extrato:'Extrato Combinado',manual:'Posto à mão',csv:'Extrato CSV'};
const S={movs:[],cats:[],regras:[],emails:[],sinc:null,extratos:[]};
const U={vista:null,mes:mesDe(hoje()),cat:'',q:'',draft:null,parecidos:false,menu:false,aviso:'',ocupado:''};
