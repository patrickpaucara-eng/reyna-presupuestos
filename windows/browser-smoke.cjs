'use strict';
const {spawn,spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');

async function poll(probe, description, timeout = 20000) {
  const until = Date.now() + timeout;
  let failure;
  while (Date.now() < until) {
    try {
      const result = await probe();
      if (result) return result;
    } catch (err) { failure = err; }
    await delay(150);
  }
  throw new Error(description + ' timed out' + (failure ? ': ' + failure.message : ''));
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.next = 0;
    this.pending = new Map();
    this.errors = [];
    this.network = [];
    this.ws.addEventListener('message', ({data}) => {
      const {id, method, params, error, result} = JSON.parse(data);
      if (method === 'Runtime.exceptionThrown') this.errors.push(params.exceptionDetails.text);
      if (method === 'Network.requestWillBeSent' && /^https?:/i.test(params.request.url))
        this.network.push(params.request.url);
      const reply = this.pending.get(id);
      if (!reply) return;
      this.pending.delete(id);
      clearTimeout(reply.timer);
      if (error) reply.reject(new Error(error.message)); else reply.resolve(result);
    });
  }
  async ready() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, {once: true});
      this.ws.addEventListener('error', () => reject(new Error('DevTools WebSocket failed')), {once: true});
    });
  }
  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('DevTools command timed out: ' + method));
      }, 4000);
      this.pending.set(id, {resolve, reject, timer});
      this.ws.send(JSON.stringify({id, method, params}));
    });
  }
  async evaluate(expression) {
    const reply = await this.call('Runtime.evaluate', {expression, returnByValue: true});
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.text);
    return reply.result.value;
  }
  close() { this.ws.close(); }
}

async function main(htmlArg, workbookArg) {
  if (!htmlArg || !workbookArg || !process.env.REYNA_BROWSER || !process.env.REYNA_R07_PROOF)
    throw new Error('Usage: REYNA_BROWSER=<Edge path> node windows/browser-smoke.cjs <packaged html> <xlsx>');
  const html = path.resolve(htmlArg), workbook = path.resolve(workbookArg);
  const hash = createHash('sha256').update(await fs.readFile(html)).digest('hex');
  const fixtureHash = createHash('sha256').update(await fs.readFile(workbook)).digest('hex');
  const rootDir = path.join(__dirname, '..');
  const full = path.join(rootDir,'CIERRE_T1_R06.xlsx');
  const partial = path.join(rootDir,'test','fixtures','actual_close','Cierre_Real_ENVAPACK.xlsx');
  const fullHash = createHash('sha256').update(await fs.readFile(full)).digest('hex');
  const partialHash = createHash('sha256').update(await fs.readFile(partial)).digest('hex');
  assert.equal(fullHash, 'bea8190e4fd190a93d8327ad4d2645e3b93a86bb74ece1c96f67735d3eb2730f');
  assert.equal(partialHash, '1825c79241e22bfc74c055f5a33732fa286a595e29a40a9f5df7a11f1bea4745');

  const proof = path.resolve(process.env.REYNA_R07_PROOF);
  assert.equal(hash, '42c82a7aa85bf3a29c14eff72a8cac734e41f1d07893530e2e4a1195dd7bf132', 'Not the exact R07 candidate');
  assert.equal(fixtureHash, '7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a', 'Unexpected budget workbook');
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'reyna-browser-'));
  const child = spawn(process.env.REYNA_BROWSER, [
    '--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', 'about:blank'
  ], {stdio: 'ignore', windowsHide: true});
  let client, browserError;
  child.on('error', error => { browserError = error; });
  try {
    const port = await poll(async () => {
      if (browserError) throw browserError;
      if (child.exitCode !== null) throw new Error('Browser exited before creating DevToolsActivePort: ' + child.exitCode);
      const first = (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0];
      return /^\d{1,5}$/.test(first) && Number(first) > 0 && Number(first) < 65536 ? first : null;
    }, 'Edge DevTools startup');
    const meta = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json();
    const target = await poll(async () => {
      const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      return tabs.find(tab => tab.type === 'page' && tab.url === 'about:blank');
    }, 'Headless initial tab');
    client = new Cdp(target.webSocketDebuggerUrl);
    await client.ready();
    await client.call('Runtime.enable');
    await client.call('Network.enable');
    await client.call('Network.setBlockedURLs', {urls:['http://*', 'https://*']});
    const url = pathToFileURL(html).href;
    const nav = await client.call('Page.navigate', {url});
    assert.equal(nav.errorText, undefined);
    const initial = await poll(() => client.evaluate(`document.readyState === 'complete' &&
      location.href === ${JSON.stringify(url)} && document.querySelector('#schema')?.children.length &&
      ({title:document.title, firstVisible:!document.querySelector('#screen1').hidden,
        type:document.querySelector('#xlsx').type})`), 'Packaged app boot');
    assert.match(initial.title, /REYNA/);
    assert.equal(initial.firstVisible, true);
    assert.equal(initial.type, 'file');

    // Browser-native file picker backend attaches the exact on-disk fixture, not a fake DOM event.
    await client.call('DOM.enable');
    const {root} = await client.call('DOM.getDocument');
    const {nodeId} = await client.call('DOM.querySelector', {nodeId: root.nodeId, selector:'#xlsx'});
    assert.ok(nodeId, 'Browser file chooser missing');
    await client.call('DOM.setFileInputFiles', {nodeId, files:[workbook]});

    const shown = await poll(() => client.evaluate(`(() => {
      const notice=document.querySelector('#notice');
      if(notice?.dataset.error === 'true') return {error:notice.textContent};
      if(document.querySelector('#screen2').hidden) return null;
      const rows=[...document.querySelectorAll('#monthly tbody tr')].map(r=>[...r.children].map(c=>c.textContent));
      return {company:document.querySelector('#company').textContent,
        source:document.querySelector('#source').textContent, rows};
    })()`), 'XLSX imported in the browser');
    assert.equal(shown.error, undefined);
    assert.match(shown.company, /ENVAPACK DEMO/);
    assert.match(shown.source, /Excel importado/);
    assert.equal(shown.rows.length, 12);
    const value = text => Number(text.replace(/[^\d.-]/g, ''));
    assert.equal(shown.rows[0][0], '2027-01');
    assert.equal(value(shown.rows[0][1]), 1050);
    assert.equal(value(shown.rows[0][4]), 3398.18);
    assert.equal(value(shown.rows[0][5]), 4193.64);
    assert.ok(shown.rows.every(row => value(row[6]) === 0));

    const click = selector => client.evaluate("document.querySelector("+JSON.stringify(selector)+").click(); true");
    const transfer = async (selector,filename) => {
      const {root}=await client.call('DOM.getDocument');
      const {nodeId}=await client.call('DOM.querySelector',{nodeId:root.nodeId,selector});
      assert.ok(nodeId,'Missing file input '+selector);
      await client.call('DOM.setFileInputFiles',{nodeId,files:[filename]});
    };
    const message = () => client.evaluate("document.querySelector('#r06-message').textContent");
    const nativeBase = await client.evaluate("document.querySelector('#monthly').textContent");
    const q = async selector => client.evaluate("document.querySelector("+JSON.stringify(selector)+").textContent");
    const set = (id,value) => client.evaluate("document.getElementById("+JSON.stringify(id)+").value="+JSON.stringify(value));
    const notice = () => q('#notice');
    const rows = async selector => client.evaluate("[...document.querySelectorAll("+JSON.stringify(selector)+")].map(x=>Array.from(x.cells,c=>c.textContent))");
    const trace = () => rows('#r07-output .detailbox:first-of-type tbody tr');
    assert.equal(await client.evaluate("document.querySelector('#period').value"),'2027-01');
    await click('#abc-panel > summary');
    assert.equal(await client.evaluate("document.querySelector('#abc-panel').open"),true);
    const submit = () => click('#abc button[type=submit]');
    await click('#abc-demo'); await submit();
    assert.match(await notice(),/Costos reconciliados/);
    const t=await trace(), l=await q('#abc-output');
    assert.equal(t.length,6);
    assert.match(t[0][0],/CIF-COR.*Plan.cif_corte_s/);
    assert.match(t[3][0],/G-ADM.*Plan.gasto_admin_s/);
    assert.deepEqual(t.map(r=>value(r[3])),[1000,1000,200,700,300,100]);
    assert.deepEqual(t.slice(0,2).map(r=>r.slice(7).map(value)),[[600,400],[350,650]]);
    assert.deepEqual(t[3].slice(7).map(value),[490,210]);
    assert.ok(l.includes('9,550.00'));
    await set('abc-cut-a',80); await submit();
    assert.deepEqual((await trace())[0].slice(7).map(value),[500,500]);
    assert.ok((await q('#abc-output')).includes('9,550.00'));
    await click('#abc-demo'); await submit();
    assert.deepEqual(await trace(),t);
    await set('r07-admin-a',0); await set('r07-admin-b',0); await submit();
    assert.equal(await client.evaluate("document.querySelector('#notice').dataset.error"),'true');
    assert.match(await notice(),/no hay consumo.*último reparto válido/);
    assert.deepEqual(await trace(),t);
    assert.equal(await q('#abc-output'),l);
    assert.equal(await q('#monthly'),nativeBase);
    assert.equal(await client.evaluate("document.querySelector('#r07-export').disabled"),false);
    console.log('PASS: January six traced pools, cut 600/400 to 500/500 after editing driver, production S/ 9550; invalid zero-total administrative driver rejected without changing plan or last valid trace.');
    await client.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:proof});
    await click('#r07-export');
    const xls=path.join(proof,'R07_Costeo_Actividades_2027-01.xlsx');
    const xlsBody=await poll(async()=>{const b=await fs.readFile(xls);return b.length>1000&&b[0]===80&&b[1]===75?b:null;},'Native browser R07 XLSX download');
    const excelHash=createHash('sha256').update(xlsBody).digest('hex');
    assert.equal(excelHash,'612ae9c7f5d4d020a1a83c85adf13e1c47216335d17c39b435e80f3f6a200d7c','Browser trace workbook differs from exact expected bytes');
    const verify=spawnSync('python',[path.join(rootDir,'test','verify-r07-export.py'),xls],{encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}});
    assert.equal(verify.status,0,verify.stdout+verify.stderr);
    console.log(verify.stdout.trim());
    console.log('PASS: browser downloaded exact four-sheet ABC XLSX after rejected control.');
    await click('#simGo'); await click('#r06-panel > summary');
    await transfer('#r06-close',full);
    await poll(async()=>/^Cierre 2027-03 conciliado/.test(await message()),'Prior R06 full T1 close remains compatible');
    const revised=await rows('#r06-output .detailbox:nth-of-type(2) tbody tr');
    assert.equal(revised.length,12);
    assert.equal(value(revised[3][5]),11020.30);
    assert.equal(value(revised[11][5]),48123.68);
    assert.ok(revised.every(r=>value(r[7])===0));
    assert.deepEqual(await trace(),t);
    assert.equal(await q('#monthly'),nativeBase);
    console.log('PASS: R06 regression in exact R07 HTML: full T1 closure, 12 balances, April cash 11020.30 and December cash 48123.68; ABC trace retained.');
    assert.deepEqual(client.errors, [], 'Uncaught page exceptions');
    assert.deepEqual(client.network, [], 'Packaged app attempted an HTTP(S) request');
    console.log('PASS: file:// browser; zero HTTP(S) requests.');
    console.log('browser=' + meta.Browser);
    console.log('html.sha256=' + hash);
    console.log('fixture.sha256=' + fixtureHash);
    console.log('full.close.sha256=' + fullHash);
    console.log('export.xlsx.sha256=' + excelHash);
    console.log('source.commit=' + (process.env.GITHUB_SHA || 'local'));
    console.log('Scope: exact Windows Edge, native XLSX download with Decimal verification, rejected input and R06 regression. Not physical double click, print or production acceptance.');

  } finally {
    if (client) {
      try { await client.call('Browser.close'); } catch {}
      client.close();
    }
    if (child.exitCode === null) child.kill();
    // The Windows browser subprocesses can briefly hold locks while shutting down.
    try { await fs.rm(profile, {recursive:true, force:true, maxRetries:20, retryDelay:75}); }
    catch { console.warn('Temporary browser profile cleanup deferred to the disposable runner.'); }
  }
}

main(process.argv[2], process.argv[3]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
