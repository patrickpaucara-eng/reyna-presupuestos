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
  if (!htmlArg || !workbookArg || !process.env.REYNA_BROWSER)
    throw new Error('Usage: REYNA_BROWSER=<Edge path> node windows/browser-smoke.cjs <packaged html> <xlsx>');
  const html = path.resolve(htmlArg), workbook = path.resolve(workbookArg);
  const hash = createHash('sha256').update(await fs.readFile(html)).digest('hex');
  const fixtureHash = createHash('sha256').update(await fs.readFile(workbook)).digest('hex');
  // The runner invocation is unchanged. These paths are resolved relative to the
  // checked-in script, not the current directory.
  const actualDirectory = path.join(__dirname, '..', 'test', 'fixtures', 'actual_close');
  const actual = path.join(actualDirectory, 'Cierre_Real_ENVAPACK.xlsx');
  const missingMonth = path.join(actualDirectory, 'rechazos', 'mayo_no_disponible.xlsx');
  const actualHash = createHash('sha256').update(await fs.readFile(actual)).digest('hex');
  const missingHash = createHash('sha256').update(await fs.readFile(missingMonth)).digest('hex');
  assert.equal(hash, 'b63994452285eb200510c1691f42c8431e89524c54d6b66e09e058e7ce37bf75', 'Not the exact R04 candidate');
  assert.equal(fixtureHash, '7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a', 'Unexpected budget workbook');
  assert.equal(actualHash, '1825c79241e22bfc74c055f5a33732fa286a595e29a40a9f5df7a11f1bea4745', 'Unexpected close workbook');
  assert.equal(missingHash, 'dc75490a57976c7f7c9d8b1225ccb4e5f056b7cfb1ebe2886109e262a4cf50ef', 'Unexpected negative close workbook');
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

    const snapshot = `(() => {
      const q = css => document.querySelector(css);
      return {
        quarter: q('#quarter-no').value, sales: q('#actual-sales').valueAsNumber,
        cost: q('#actual-cogs').valueAsNumber, detail: q('#actual-xlsx-detail').textContent,
        detailVisible: !q('#actual-xlsx-detail').hidden, notice: q('#notice').textContent,
        error: q('#notice').dataset.error === 'true', base: q('#monthly').textContent,
        history: q('#revision-history').textContent,
        rows: [...q('#revision-history').querySelectorAll('tbody tr')]
          .map(row => [...row.cells].map(cell => cell.textContent))
      };
    })()`;
    const untouched = await client.evaluate(snapshot);
    assert.equal(untouched.rows.length, 0);
    assert.match(untouched.history, /No hay revisiones guardadas/);
    assert.equal(await client.evaluate(`(() => {
      document.querySelector('#simGo').click();
      document.querySelector('#quarter-panel > summary').click();
      return !document.querySelector('#screen3').hidden && document.querySelector('#quarter-panel').open;
    })()`), true, 'Quarter controls are not visible');

    async function selectQuarter(q) {
      const selected = await client.evaluate(`(() => {
        const quarter = document.querySelector('#quarter-no');
        quarter.value = ${JSON.stringify(String(q))};
        quarter.dispatchEvent(new Event('change', {bubbles: true}));
        return quarter.value;
      })()`);
      assert.equal(selected, String(q));
    }

    async function nativeCloseFile(filename) {
      const {root} = await client.call('DOM.getDocument');
      const {nodeId} = await client.call('DOM.querySelector', {nodeId: root.nodeId, selector:'#actual-xlsx'});
      assert.ok(nodeId, 'R04 native file input is missing');
      await client.call('DOM.setFileInputFiles', {nodeId, files:[filename]});
      return await poll(async () => {
        const view = await client.evaluate(snapshot);
        return view.error || (view.detailVisible && /^Acumulados reales rellenados/.test(view.notice)) ? view : null;
      }, 'Native close workbook import');
    }

    async function verifyPrefill(q, sales, cost, through, count) {
      await selectQuarter(q);
      const close = await nativeCloseFile(actual);
      assert.equal(close.error, false, close.notice);
      assert.equal(close.sales, sales);
      assert.equal(close.cost, cost);
      assert.equal(close.detailVisible, true);
      assert.ok(close.detail.includes(count + ' de 6 filas acumuladas'));
      assert.ok(close.detail.endsWith(through + '.') || close.detail.includes(through + '. '), close.detail);
      assert.equal(close.history, untouched.history, 'Import alone changed saved history');
      assert.equal(close.rows.length, 0);
      assert.equal(close.base, untouched.base, 'Import modified budget base');
      console.log('PASS: Edge R04 T' + q + ' native XLSX prefill ' + sales + '/' + cost + ', through ' + through + '; base and empty history unchanged.');
    }

    await verifyPrefill(1, 42000, 30000, '2027-03', 3);
    await verifyPrefill(2, 96000, 60200, '2027-06', 6);
    await client.evaluate(`(() => {
      document.querySelector('#revision-name').value = 'QA R04: T2 verificado';
      document.querySelector('#revision-save').click();
      return true;
    })()`);
    const saved = await client.evaluate(snapshot);
    assert.equal(saved.error, false, saved.notice);
    assert.match(saved.notice, /guardada en el historial/);
    assert.equal(saved.rows.length, 1);
    assert.match(saved.rows[0][0], /QA R04: T2 verificado/);
    assert.equal(saved.rows[0][1], 'T2');
    assert.equal(value(saved.rows[0][2]), 96000);
    assert.equal(value(saved.rows[0][3]), 60200);
    assert.equal(saved.base, untouched.base, 'Explicit save modified budget base');

    const rejected = await nativeCloseFile(missingMonth);
    assert.equal(rejected.error, true, rejected.notice);
    assert.match(rejected.notice, /No se pudo cargar el cierre real.*2027-05/);
    assert.equal(rejected.sales, 96000);
    assert.equal(rejected.cost, 60200);
    assert.equal(rejected.base, saved.base);
    assert.deepEqual(rejected.rows, saved.rows);
    console.log('PASS: Edge R04 adds one history row only after explicit save; missing May rejected, prior draft, saved case and base preserved.');
    assert.deepEqual(client.errors, [], 'Uncaught page exceptions');
    assert.deepEqual(client.network, [], 'Packaged app attempted an HTTP(S) request');
    console.log('PASS: live browser loaded packaged file:// HTML and native XLSX input; 12 rows, all display S/0 imbalance; Jan profit S/3398.18, cash S/4193.64.');
    console.log('PASS: page HTTP(S) requests blocked and none attempted.');
    console.log('browser=' + meta.Browser);
    console.log('html.sha256=' + hash);
    console.log('fixture.sha256=' + fixtureHash);
    console.log('actual.fixture.sha256=' + actualHash);
    console.log('negative.fixture.sha256=' + missingHash);
    console.log('source.commit=' + (process.env.GITHUB_SHA || 'local'));
    console.log('Scope: live browser budget and actual XLSX imports, quarterly prefill, explicit history save and rejection; not Windows file association, EXE desktop launch, JSON save/reopen, export, or visual QA.');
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
