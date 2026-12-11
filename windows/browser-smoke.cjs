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
  if (!htmlArg || !workbookArg || !process.env.REYNA_BROWSER || !process.env.REYNA_R08_PROOF)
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

  const proof = path.resolve(process.env.REYNA_R08_PROOF);
  assert.equal(hash, '5386fe8d582e9b14f71253380169a2920b88bfb5b36ba050b412c3a2bbc4b869', 'Not the exact R08 candidate');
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
    const q = selector => client.evaluate("document.querySelector("+JSON.stringify(selector)+").textContent");
    const rows = selector => client.evaluate("[...document.querySelectorAll("+JSON.stringify(selector)+")].map(x=>Array.from(x.cells,c=>c.textContent))");
    await click('#simGo'); await click('#r08-panel > summary');
    assert.equal(await client.evaluate("document.querySelector('#r08-panel').open"),true);
    assert.equal(await client.evaluate("document.querySelector('#r08-export').disabled"),true);
    await click('#r08-form button[type=submit]');
    assert.match(await q('#notice'),/Informe de decisión calculado/);
    assert.equal(await q('#monthly'),nativeBase);
    const tables='#r08-report section.detailbox';
    const annual=await rows(tables+':nth-of-type(1) tbody tr'), dupont=await rows(tables+':nth-of-type(3) tbody tr');
    assert.deepEqual(annual.map(r=>[r[0],value(r[6]),value(r[7])]),[['Pesimista',18.34,39570.88],['Base',23.29,52021.10],['Optimista',26.64,61962.58]]);
    assert.deepEqual(dupont.map(r=>[r[0],value(r[6]),value(r[7]),value(r[8])]),[['Pesimista',129.85,129.85,0],['Base',142.43,142.43,0],['Optimista',149.64,149.64,0]]);
    const decisions=await rows(tables+':nth-of-type(2) tbody tr');
    assert.ok(decisions.every(r=>r[1]==='No elevar' && ['2027-10','2027-11','2027-12'].every(m=>r[2].includes(m))));
    assert.match(await q('#r08-report'),/No elevar ningún escenario tal como está/);
    const monthTables = [];
    for(let i=5;i<=7;i++){
      const m=await rows(tables+':nth-of-type('+i+') tbody tr');
      assert.equal(m.length,12);
      assert.deepEqual(m.filter(r=>/CIF superior/.test(r[6])).map(r=>r[0]),['2027-10','2027-11','2027-12']);
      monthTables.push(m);
    }
    assert.ok(monthTables[0].every(r=>/Margen inferior/.test(r[6])));
    assert.ok(monthTables.slice(1).every(m=>m.every(r=>!/Margen inferior/.test(r[6]))));
    console.log('PASS: annual margin, cash and ROE match all three cases; pessimistic margin below threshold in 12/12 months, all cases CIF exceeded October-December, no case eligible.');
    await client.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:proof});
    await click('#r08-export');
    const xls=path.join(proof,'R08_Informe_Decision_2027.xlsx');
    const xlsBody=await poll(async()=>{const b=await fs.readFile(xls);return b.length>1000&&b[0]===80&&b[1]===75?b:null;},'Native browser R08 XLSX download');
    const excelHash=createHash('sha256').update(xlsBody).digest('hex');
    assert.equal(excelHash,'74d39f5c5a0f8d9b52e11d17817667f0c0831f8e1c65e29bbdc8fc09b4726691','Browser decision workbook differs from exact expected bytes');
    const verify=spawnSync('python',[path.join(rootDir,'test','verify-r08-export.py'),xls],{encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}});
    assert.equal(verify.status,0,verify.stdout+verify.stderr);
    console.log(verify.stdout.trim());
    // Verify the print button calls the real API under the scoped flag, then render
    // CDP with that same transient flag. The headless dialog itself is not exercised.
    const printState=await client.evaluate("(() => { const old=window.print; let observed=null; window.print=()=>{observed=document.body.dataset.printR08;}; try {document.querySelector('#r08-print').click(); return {observed,cleared:!document.body.dataset.printR08}; }finally {window.print=old;} })()");
    assert.deepEqual(printState,{observed:'1',cleared:true});
    await client.evaluate("document.body.dataset.printR08='1'; true");
    await client.call('Emulation.setEmulatedMedia',{media:'print'});
    const printCss=await client.evaluate("(() => { const show=(s)=>getComputedStyle(document.querySelector(s)).display!=='none'; return [show('#r08-report'),show('#comparison'),show('#r08-form'),show('#quarter-panel')]; })()");
    assert.deepEqual(printCss,[true,false,false,false]);
    const print=await client.call('Page.printToPDF',{landscape:true,paperWidth:8.27,paperHeight:11.69,printBackground:true,marginTop:.35,marginBottom:.35,marginLeft:.35,marginRight:.35});
    const pdf=Buffer.from(print.data,'base64');
    assert.equal(pdf.subarray(0,5).toString('ascii'),'%PDF-');
    assert.ok(pdf.length>=10000);
    await fs.writeFile(path.join(proof,'R08_Informe_Decision_2027_Edge.pdf'),pdf);
    await client.evaluate("delete document.body.dataset.printR08; true");
    await client.call('Emulation.setEmulatedMedia',{media:''});
    console.log('PASS: print button requested native print with R08-only flag; Edge produced an A4 landscape PDF of scoped report through automated CDP.');
    assert.deepEqual(client.errors, [], 'Uncaught page exceptions');
    assert.deepEqual(client.network, [], 'Packaged app attempted an HTTP(S) request');
    console.log('PASS: file:// browser; zero HTTP(S) requests.');
    console.log('browser=' + meta.Browser);
    console.log('html.sha256=' + hash);
    console.log('fixture.sha256=' + fixtureHash);
    console.log('export.xlsx.sha256=' + excelHash);
    console.log('export.pdf.sha256=' + createHash('sha256').update(pdf).digest('hex'));
    console.log('source.commit=' + (process.env.GITHUB_SHA || 'local'));
    console.log('Scope: native Edge XLSX download and automated report-only PDF, not physical double click, system print dialog or production acceptance.');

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
