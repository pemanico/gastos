// Teste de interface: serve os ficheiros do repo, troca o supabase-js por um mock e percorre a app em 400px e 1200px.
// Correr: NODE_PATH=$(npm root -g) node testes/ui.test.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire((process.env.NODE_PATH || process.cwd()) + '/')('playwright');
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.OUT || '/tmp/gastos-capturas'; fs.mkdirSync(OUT, { recursive: true });
const tipo = f => f.endsWith('.js') || f.endsWith('.gs') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'text/html';
const browser = await chromium.launch({ channel: 'chrome' });
let falhas = 0; const ok = (c, m) => { if (!c) { falhas++; console.log('FALHA: ' + m) } else console.log('ok: ' + m) };
async function abrir(w, opts = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 }, colorScheme: opts.escuro ? 'dark' : 'light' });
  const erros = []; page.on('pageerror', e => erros.push(String(e)));
  if (opts.semSinc) await page.addInitScript(() => { window.__semSinc = true });
  if (opts.extrato) await page.addInitScript(() => { window.__extrato = true });
  if (opts.semSessao) await page.addInitScript(() => { window.__semSessao = true });
  await page.route('**/*', async r => {
    const u = r.request().url();
    if (u.includes('supabase-js')) return r.fulfill({ path: path.join(REPO, 'testes/mock-supabase.js'), contentType: 'application/javascript' });
    if (u.startsWith('http://app/')) { const f = u.slice(11).split('?')[0].split('#')[0] || 'index.html'; const p = path.join(REPO, f);
      if (opts.demo && f === 'config.js') return r.fulfill({ body: 'window.GASTOS_CONFIG={}', contentType: 'application/javascript' });
      return fs.existsSync(p) ? r.fulfill({ path: p, contentType: tipo(f) }) : r.fulfill({ status: 404, body: '' }); }
    return r.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://app/index.html'); await page.waitForTimeout(300);
  return { page, erros };
}
// 1. Telemóvel, com "nuvem" simulada
{
  const { page, erros } = await abrir(400);
  const txt = await page.innerText('body');
  ok(/2100,00\s*€|2\s?100\s*€/.test(txt), 'créditos do mês mostram o salário');
  ok(/26,98/.test(txt) || /27\s*€/.test(txt), 'despesas incluem o débito direto já passado (cobrança presumida)');
  ok(!/35,00/.test(txt.split('Últimos movimentos')[0]), 'transferência interna não entra nas barras');
  ok(/Previstos/.test(txt) && /DIGI/.test(txt), 'débito direto futuro aparece em Previstos');
  ok(/não percebeu/.test(txt), 'aviso de email não percebido');
  ok(!(await page.$('b:text("EXEMPLO")')), 'texto externo escapado (sem <b> injetado)');
  await page.screenshot({ path: OUT + '/inicio-400.png', fullPage: true });
  // Ficha: mudar categoria com "aplicar a parecidos"
  await page.click('[data-open="m2"]'); await page.waitForTimeout(100);
  ok(/Solinca/.test(await page.innerText('.pn')), 'ficha abre com a entidade');
  await page.screenshot({ path: OUT + '/ficha-400.png' });
  await page.selectOption('select[data-d="cat"]', 'c2');
  await page.check('input[data-act="parecidos"]');
  await page.click('button[data-act="guardar"]'); await page.waitForTimeout(300);
  const ups = (await page.evaluate(() => __calls)).filter(c => c[0] === 'upsert' && c[1] === 'movimentos');
  ok(ups.length === 1 && ups[0][2].categoria_id === 'c2' && ups[0][2].categoria_manual === true, 'guardar grava categoria manual');
  const ins = (await page.evaluate(() => __calls)).find(c => c[0] === 'insert' && c[1] === 'regras');
  ok(ins && ins[2].padrao === 'solinca classic' && ins[2].campo === 'contraparte', 'cria regra pela contraparte (sem "S.A")');
  ok((await page.evaluate(() => __calls)).some(c => c[0] === 'fn' && c[1].acao === 'reprocessar'), 'reprocessa depois de criar a regra');
  ok(!(await page.$('.sheet')), 'ficha fecha');
  // Movimentos e voltar
  await page.click('.nav [data-act="ir-movimentos"]'); await page.waitForTimeout(100);
  ok(/Movimentos/.test(await page.innerText('.cabv')), 'vista movimentos');
  await page.fill('#q', 'digi'); await page.waitForTimeout(100);
  await page.click('[data-act="mestodos"]'); await page.waitForTimeout(100);
  ok(/DIGI/.test(await page.innerText('.lista')), 'pesquisa em todos os meses encontra DIGI');
  await page.screenshot({ path: OUT + '/movimentos-400.png', fullPage: true });
  await page.goBack(); await page.waitForTimeout(200);
  ok(!!(await page.$('.band')), 'voltar do telemóvel regressa ao início');
  // Novo movimento à mão
  await page.click('.nav [data-act="novo"]'); await page.waitForTimeout(100);
  await page.click('button[data-act="guardar"]'); await page.waitForTimeout(100);
  ok(/maior que zero/.test(await page.innerText('.pn')), 'valida valor');
  await page.fill('#f-valor', '12,40'); await page.fill('input[data-d="contra"]', 'Pingo Doce');
  await page.click('button[data-act="guardar"]'); await page.waitForTimeout(200);
  const nv = (await page.evaluate(() => __calls)).filter(c => c[0] === 'upsert' && c[1] === 'movimentos').pop();
  ok(nv && nv[2].montante === -12.4 && nv[2].origem === 'manual', 'movimento à mão gravado como despesa de 12,40');
  // Categorias, regras, Gmail
  await page.click('.nav [data-act="ir-categorias"]'); await page.waitForTimeout(100);
  ok(/Fora dos totais/.test(await page.innerText('body')), 'vista categorias');
  await page.screenshot({ path: OUT + '/categorias-400.png', fullPage: true });
  await page.click('.nav [data-act="ir-conta"]'); await page.click('[data-act="ir-gmail"]'); await page.waitForTimeout(100);
  await page.click('[data-act="gerarscript"]'); await page.waitForTimeout(300);
  const sc = await page.innerText('#script');
  ok(/functions\/v1\/gastos/.test(sc) && /a{64}/.test(sc) && !/__CODIGO__|__URL__|__ANON__/.test(sc), 'código do Apps Script preenchido');
  await page.screenshot({ path: OUT + '/gmail-400.png', fullPage: true });
  await page.goBack(); await page.waitForTimeout(150); await page.goBack(); await page.waitForTimeout(150);
  ok(erros.length === 0, 'sem erros de página: ' + erros.join(' | '));
}
// 2. Computador, tema escuro, sem sincronização
{
  const { page, erros } = await abrir(1200, { escuro: true, semSinc: true });
  ok(/Gmail ainda não está ligado/.test(await page.innerText('body')), 'aviso de Gmail por ligar');
  await page.screenshot({ path: OUT + '/inicio-1200-escuro.png', fullPage: true });
  ok(erros.length === 0, 'sem erros (1200, escuro): ' + erros.join(' | '));
}
// 3. Modo de demonstração (config vazio)
{
  const { page, erros } = await abrir(400, { demo: true });
  ok(/Demonstração/.test(await page.innerText('body')), 'modo de demonstração');
  ok(erros.length === 0, 'sem erros (demo): ' + erros.join(' | '));
}
// 3b. Login: a palavra-passe escrita tem de chegar à Supabase (bug: o render apagava o campo antes de o ler)
{
  const { page, erros } = await abrir(400, { semSessao: true });
  await page.fill('#email', 'eu@exemplo.pt'); await page.fill('#pw', 'Segredo-123');
  await page.click('#login button[type=submit]'); await page.waitForTimeout(200);
  const l = (await page.evaluate(() => __calls)).find(c => c[0] === 'login');
  ok(l && l[1].password === 'Segredo-123' && l[1].email === 'eu@exemplo.pt', 'login envia email e palavra-passe escritos');
  ok(erros.length === 0, 'sem erros (login): ' + erros.join(' | '));
}
// 3c. Extrato Combinado: mês provisório vs fechado, duplicados escondidos
{
  const { page, erros } = await abrir(400);
  let txt = await page.innerText('body');
  ok(/Provisório: só alertas/.test(txt), 'sem extrato o mês é provisório');
  ok(/LOJA EXTRATO/.test(txt) && !/ALERTA DUPLICADO/.test(txt), 'alerta duplicado não aparece nos últimos movimentos');
  await page.click('.nav [data-act="ir-movimentos"]'); await page.waitForTimeout(100);
  ok(!/ALERTA DUPLICADO/.test(await page.innerText('.wrap >> nth=1')), 'duplicado escondido em Movimentos');
  await page.click('[data-act="verdup"]'); await page.waitForTimeout(100);
  ok(/ALERTA DUPLICADO/.test(await page.innerText('body')), 'botão Duplicados mostra-os');
  await page.click('[data-open="m7"]'); await page.waitForTimeout(100);
  ok(/Extrato Combinado/.test(await page.innerText('.pn')), 'ficha mostra a origem extrato');
  ok(erros.length === 0, 'sem erros (extrato): ' + erros.join(' | '));
}
{
  const { page, erros } = await abrir(400, { extrato: true });
  const txt = await page.innerText('body');
  ok(/Fechado com o Extrato Combinado/.test(txt), 'com extrato verificado o mês está fechado');
  ok(/MAU\.pdf.*não bate certo/.test(txt), 'extrato que não bate dá aviso');
  await page.screenshot({ path: OUT + '/inicio-extrato-400.png', fullPage: true });
  ok(erros.length === 0, 'sem erros (extrato fechado): ' + erros.join(' | '));
}
// 4. Nomes globais que colidem com window
{
  const { page } = await abrir(400);
  const src = ['estado', 'nuvem', 'servicos', 'vistas', 'ficha', 'app'].map(f => fs.readFileSync(path.join(REPO, 'js', f + '.js'), 'utf8')).join('\n');
  const ids = [...src.matchAll(/^(?:const|let|function|async function)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
  const mau = await page.evaluate(ids => { const w = window.open ? Object.getOwnPropertyNames(window) : []; return ids.filter(n => ['top','name','status','open','close','print','history','location','length','origin','event','parent','self','frames','screen','find','stop','focus','blur','scroll','external','closed','opener'].includes(n)) }, ids);
  ok(mau.length === 0, 'nenhum global colide com window: ' + mau.join(','));
}
await browser.close();
console.log(falhas ? falhas + ' falha(s)' : 'Tudo OK'); process.exit(falhas ? 1 : 0);
