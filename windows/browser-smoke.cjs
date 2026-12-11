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
  call(method, params = {}, timeout = 4000) {
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('DevTools command timed out: ' + method));
      }, timeout);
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

async function main(htmlArg, workbookArg, pdfArg) {
  if (!htmlArg || !workbookArg || !process.env.REYNA_BROWSER)
    throw new Error('Usage: REYNA_BROWSER=<Edge path> node windows/browser-smoke.cjs <packaged html> <xlsx> [pdf]');
  const html = path.resolve(htmlArg), workbook = path.resolve(workbookArg);
  const hash = createHash('sha256').update(await fs.readFile(html)).digest('hex');
  const fixtureHash = createHash('sha256').update(await fs.readFile(workbook)).digest('hex');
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
    if (pdfArg) {
      // The only publishable PDF is the exact public P06 HTML + synthetic fixture.
      assert.equal(hash, 'c76585ef1c501b72872a2ee580d5a6a313cc0f2b07ea097f72ebaf515aa158c5', 'Not the public P06 HTML; refusing QA PDF');
      assert.equal(fixtureHash, '7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a', 'Not the approved synthetic 05_Carga.xlsx; refusing QA PDF');
      const pdfPath = path.resolve(pdfArg);
      assert.equal(path.basename(pdfPath), 'Presupuesto_ENVAPACK_P06.pdf');
      assert.equal(await client.evaluate(`!document.querySelector('#screen2').hidden &&
        document.querySelector('#screen1').hidden && document.querySelector('#screen3').hidden`), true);
      const printed = await client.call('Page.printToPDF', {
        landscape: true, displayHeaderFooter: false, printBackground: true,
        paperWidth: 8.27, paperHeight: 11.69,
        marginTop: 0.35, marginBottom: 0.35, marginLeft: 0.35, marginRight: 0.35,
        preferCSSPageSize: false
      }, 12000);
      const pdf = Buffer.from(printed.data, 'base64');
      assert.ok(pdf.length > 1024, 'Browser PDF is unexpectedly small');
      assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-', 'Invalid PDF signature');
      assert.match(pdf.subarray(-2048).toString('latin1'), /%%EOF\s*$/, 'Incomplete PDF');
      await fs.writeFile(pdfPath, pdf);
      console.log('PASS: Edge CDP rendered budget screen 2 to landscape PDF without browser headers/footers: ' + path.basename(pdfPath));
      console.log('pdf.bytes=' + pdf.length);
      console.log('pdf.sha256=' + createHash('sha256').update(pdf).digest('hex'));
    }

    // Use the page controls, not direct calls to the budget function or the event handlers.
    const scenario = await client.evaluate(`(() => {
      const q = selector => document.querySelector(selector);
      const base = q('#monthly').textContent;
      q('#simGo').click();
      const visible = !q('#screen3').hidden;
      q('#material').value = '10';
      q('#price').value = '-5';
      q('#scenario button[type="submit"]').click();
      const row = [...q('#comparison tbody').rows].find(r => r.cells[0].textContent === 'Utilidad neta');
      const profit = row ? [...row.cells].slice(1, 3).map(c => c.textContent) : [];
      const notice = q('#notice').textContent;
      q('#go2').click();
      return {visible, budgetVisible: !q('#screen2').hidden, unchanged: base === q('#monthly').textContent, profit, notice};
    })()`);
    assert.equal(scenario.visible, true);
    assert.match(scenario.notice, /Escenario recalculado/);
    assert.equal(scenario.profit.length, 2);
    assert.ok(value(scenario.profit[1]) < value(scenario.profit[0]), 'Custom scenario net profit should fall');
    assert.equal(scenario.budgetVisible, true);
    assert.equal(scenario.unchanged, true);
    console.log('PASS: live browser scenario controls +10% material and -5% price lower net profit; returning to budget preserves base rows.');

    assert.deepEqual(client.errors, [], 'Uncaught page exceptions');
    assert.deepEqual(client.network, [], 'Packaged app attempted an HTTP(S) request');
    console.log('PASS: live browser loaded packaged file:// HTML and native XLSX input; 12 rows, all display S/0 imbalance; Jan profit S/3398.18, cash S/4193.64.');
    console.log('PASS: page HTTP(S) requests blocked and none attempted.');
    console.log('browser=' + meta.Browser);
    console.log('html.sha256=' + hash);
    console.log('fixture.sha256=' + fixtureHash);
    console.log('source.commit=' + (process.env.GITHUB_SHA || 'local'));
    console.log('Scope: live browser import and scenario; optional PDF via browser printing API, not a manual print/save dialog, visual QA, Windows file association, EXE desktop launch, XLSX export or JSON save/reopen.');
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

main(process.argv[2], process.argv[3], process.argv[4]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
