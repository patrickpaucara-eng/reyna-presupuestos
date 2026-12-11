'use strict';
const {spawn} = require('node:child_process');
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
  if (!htmlArg || !workbookArg || !process.env.REYNA_BROWSER || !process.env.REYNA_R05_PROOF)
    throw new Error('Usage: REYNA_BROWSER=<Edge path> node windows/browser-smoke.cjs <packaged html> <xlsx>');
  const html = path.resolve(htmlArg), workbook = path.resolve(workbookArg);
  const hash = createHash('sha256').update(await fs.readFile(html)).digest('hex');
  const fixtureHash = createHash('sha256').update(await fs.readFile(workbook)).digest('hex');
  const variants = path.join(__dirname, '..', 'test', 'fixtures', 'r05');
  const proof = path.resolve(process.env.REYNA_R05_PROOF);
  assert.equal(hash, '1c767a45f5784e99d419dfb2227d47e9b3ee8939a2163f16e6d26fe211ce31a0', 'Not the exact R05 candidate');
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

    const ids = name => "document.getElementById(" + JSON.stringify(name) + ")";
    const click = async selector => client.evaluate("document.querySelector("+JSON.stringify(selector)+").click(); true");
    const set = (name,data) => client.evaluate(ids(name)+".value="+JSON.stringify(data));
    const notice = () => client.evaluate("document.querySelector('#notice').textContent");
    const enter = async () => {
      await click('#simGo');
      if (!(await client.evaluate("document.querySelector('#profiles-panel').open"))) await click('#profiles-panel > summary');
    };
    const transfer = async (selector,filename,match) => {
      const {root}=await client.call('DOM.getDocument');
      const {nodeId}=await client.call('DOM.querySelector',{nodeId:root.nodeId,selector});
      assert.ok(nodeId,'Missing file input '+selector);
      await client.call('DOM.setFileInputFiles',{nodeId,files:[filename]});
      await poll(async ()=>{
        const status=await notice();
        assert.ok(!/No se pudo/.test(status),status);
        return match.test(status);
      },'Import '+path.basename(filename));
    };
    const save = async (name,id)=>{
      await set('profile-name',name); await click('#profile-save');
      assert.match(await notice(),new RegExp(id+' guardada'));
    };
    const variantRows = () => client.evaluate(`[...document.querySelectorAll('#profile-comparison tbody tr')].map(x=>Array.from(x.cells,c=>c.textContent))`);
    const compare = async (a,b)=>{
      await set('profile-a',a); await set('profile-b',b); await click('#profile-compare');
      assert.match(await notice(),/comparadas sin cambiar/);
      return variantRows();
    };
    const assertCmp = (rows,a,b,d)=>{
      assert.equal(rows.length,5);
      assert.deepEqual(rows.slice(0,3).map(r=>r.slice(1).map(value)),a.map((x,i)=>[x,b[i],d[i]]));
      assert.ok(rows.slice(3).every(r=>r.slice(1).every(x=>value(x)===0)));
    };
    const ref=[220970,51459.73,52021.10], adjustment=[209921.50,38500.01,39570.88], commercial=[232018.50,61806.57,61962.58];
    const nativeBase=await client.evaluate("document.querySelector('#monthly').textContent");
    await enter(); await save('Base de referencia','V001');
    await click('#go1');
    await transfer('#xlsx',path.join(variants,'Ajuste_Carton.xlsx'),/cargado correctamente/i);
    await enter(); await save('Ajuste cartón','V002');
    await click('#go1');
    await transfer('#xlsx',path.join(variants,'Mejora_Comercial.xlsx'),/cargado correctamente/i);
    await enter(); await save('Mejora comercial','V003');
    assertCmp(await compare('V001','V002'),ref,adjustment,[-11048.50,-12959.72,-12450.23]);
    assertCmp(await compare('V002','V003'),adjustment,commercial,[22097,23306.55,22391.70]);
    await click('#profiles-list button[aria-label^="Abrir copia de trabajo de V001"]');
    assert.equal(await client.evaluate("document.querySelector('#monthly').textContent"),nativeBase,'Saved base has changed');
    await enter();
    await set('material',20); await click('#scenario button[type=submit]');
    assert.match(await notice(),/base no se modificó/);
    assert.equal(await client.evaluate("document.querySelector('#monthly').textContent"),nativeBase);
    await set('profile-name','Base de referencia'); await click('#profile-save');
    assert.match(await notice(),/Ya existe ese nombre/);
    assert.equal(await client.evaluate("document.querySelectorAll('#profiles-list tbody tr').length"),3);
    console.log('PASS: native Excel import of Base, Ajuste and Mejora; all 36 monthly balances, two exact comparisons and immutable base.');
    // Use a normal browser download, not injected storage, to exercise persistence.
    await client.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:proof});
    await click('#save');
    const jsonPath=path.join(proof,'REYNA-portafolio.json');
    const body=await poll(async()=>{const raw=await fs.readFile(jsonPath);JSON.parse(raw);return raw;},'Browser download saved on disk');
    const json=JSON.parse(body);
    assert.equal(json.version,3);
    assert.deepEqual(json.savedProfiles.map(p=>[p.id,p.name,p.payload.tables.Plan.length-1]),[['V001','Base de referencia',12],['V002','Ajuste cartón',12],['V003','Mejora comercial',12]]);
    assert.equal(json.profileOrigin,'V001');
    assert.equal(json.working.adjustment.material,20);
    assert.equal(json.savedProfiles[0].payload.adjustment.material,0);
    const clean = async ()=>{
      await client.call('Page.reload',{ignoreCache:true});
      await poll(()=>client.evaluate("document.readyState==='complete' && !document.querySelector('#screen1').hidden && document.querySelector('#go2').disabled"),'Fresh page without previous JS state');
    };
    await clean();
    await transfer('#reopen',jsonPath,/correctamente/);
    assert.equal(await client.evaluate("document.querySelector('#monthly').textContent"),nativeBase);
    await enter();
    assert.match(await client.evaluate("document.querySelector('#profile-origin').textContent"),/V001/);
    assert.equal(await client.evaluate("document.querySelector('#material').valueAsNumber"),20);
    assertCmp(await compare('V002','V003'),adjustment,commercial,[22097,23306.55,22391.70]);
    await click('#profiles-list button[aria-label^="Abrir copia de trabajo de V001"]'); await enter();
    assert.equal(await client.evaluate("document.querySelector('#material').valueAsNumber"),0);
    console.log('PASS: clicked download, saved real browser JSON, reloaded to clean state and re-opened all 3 named full budgets.');
    const legacy=path.join(__dirname,'..','test','fixtures');
    for(const [filename,rows,sales,cost] of [['RESPALDO_REV2_Q1_ORIGINAL.json',0,42000,30000],['R04_RESPALDO_T1_T2.json',2,96000,60200]]){
      await clean(); await transfer('#reopen',path.join(legacy,filename),/correctamente/); await enter();
      assert.equal(await client.evaluate("document.querySelectorAll('#profiles-list tbody tr').length"),0);
      assert.equal(await client.evaluate("document.querySelectorAll('#revision-history tbody tr').length"),rows);
      assert.equal(await client.evaluate("document.querySelector('#actual-sales').valueAsNumber"),sales);
      assert.equal(await client.evaluate("document.querySelector('#actual-cogs').valueAsNumber"),cost);
      console.log('PASS: authentic earlier version opened as working copy with '+rows+' saved quarterly revision(s) plus draft/active value: '+filename);
    }
    assert.deepEqual(client.errors, [], 'Uncaught page exceptions');
    assert.deepEqual(client.network, [], 'Packaged app attempted an HTTP(S) request');
    console.log('PASS: file:// browser; zero HTTP(S) requests.');
    console.log('browser=' + meta.Browser);
    console.log('html.sha256=' + hash);
    console.log('fixture.sha256=' + fixtureHash);
    console.log('portfolio.sha256=' + createHash('sha256').update(body).digest('hex'));
    console.log('source.commit=' + (process.env.GITHUB_SHA || 'local'));
    console.log('Scope: exact packaged offline browser workflow; not physical double click, PDF or publication.');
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
