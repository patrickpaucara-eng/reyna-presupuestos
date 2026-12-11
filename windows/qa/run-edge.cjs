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

async function main(htmlArg, freezeArg) {
  const html = path.resolve(htmlArg), freeze = JSON.parse(await fs.readFile(freezeArg,'utf8'));
  const workbook=path.resolve('excel/05_Carga.xlsx'), proof=path.resolve(process.env.REYNA_QA_PROOF||'pilot-qa-output');
  const rootDir=path.resolve(__dirname,'../..');
  const sha = async file => createHash('sha256').update(await fs.readFile(file)).digest('hex');
  assert.match(freeze.stage,/^r1[0123569]$/);
  if(process.env.GITHUB_REF_NAME) assert.equal(process.env.GITHUB_REF_NAME,"qa/"+freeze.stage+"-windows-only");
  const hash=await sha(html), fixtureHash=await sha(workbook);
  assert.equal(hash,freeze.entry.sha256);
  assert.equal(fixtureHash,'7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a');
  assert.equal(freeze.suite,"windows/qa/"+freeze.stage+".cjs");
  assert.ok(freeze.inputs.some(x=>x.path===freeze.suite),'Suite not frozen');
  for(const x of freeze.inputs) {
    assert.match(x.path,/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:xlsx|json|py|cjs)$/);
    assert.equal(await sha(path.resolve(rootDir,x.path)),x.sha256,x.path);
  }
  if(!process.env.REYNA_BROWSER) throw new Error('Preinstalled browser not specified');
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

    // Exact first-use trajectory, no browser-native file selection before this callback.
    assert.equal(freeze.entry_mode,'example');
    await client.evaluate("(() => {window.__reynaExampleParses=0;const original=parseXlsx;parseXlsx=async (...a)=>{window.__reynaExampleParses++;return await original(...a);};return true;})()");
    await client.evaluate("document.querySelector('#demo').click(); true");
    await poll(()=>client.evaluate('Boolean(r13Plan)'), 'Embedded XLSX and original retained');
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
    assert.match(shown.source, /Ejemplo sintético integrado/);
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
    const css = s => "document.querySelector("+JSON.stringify(s)+")";
    const set = (s,v)=>client.evaluate(css(s)+".value="+JSON.stringify(v));
    const emit = (s,event)=>client.evaluate(css(s)+".dispatchEvent(new Event("+JSON.stringify(event)+",{bubbles:true})); true");
    const disabled = s=>client.evaluate(css(s)+".disabled");
    const rows = s=>client.evaluate("[...document.querySelectorAll("+JSON.stringify(s)+")].map(x=>Array.from(x.cells,c=>c.textContent))");
    const download = async (button, filename) => {
      assert.match(filename,/^[A-Za-z0-9_.-]+\.xlsx$/);
      await client.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:proof});
      await click(button);
      const file=path.join(proof,filename);
      const digest=await poll(async()=>{const b=await fs.readFile(file);return b.length>1000&&b[0]===80&&b[1]===75?await sha(file):null;},'Native XLSX download '+filename);
      return {file,digest};
    };
    const verify = (script,args)=>{
      const run=spawnSync('python',[path.resolve(rootDir,script),...args],{encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}});
      assert.equal(run.status,0,run.stdout+run.stderr);return run.stdout.trim();
    };
    const sameBase = async()=>assert.equal(await q('#monthly'),nativeBase);
    const suite=require(path.resolve(rootDir,freeze.suite));
    const observed=await suite({client,click,q,set,emit,disabled,rows,transfer,download,verify,sameBase,poll,rootDir,proof,value,nativeBase,fixture:workbook,assert});
    await sameBase();
    assert.deepEqual(client.errors, [], 'Uncaught page exceptions');
    assert.deepEqual(client.network, [], 'Packaged app attempted HTTP(S)');
    await fs.writeFile(path.join(proof,'OBSERVADO_'+freeze.stage+'.json'),JSON.stringify({stage:freeze.stage,commit:process.env.GITHUB_SHA||'local',html_sha256:hash,fixture_sha256:fixtureHash,browser:meta.Browser,http_requests:0,observed},null,2)+'\n');
    console.log('PASS: exact HTML, stable original base, headless browser file://, zero HTTP(S) requests');
    console.log('html.sha256=' + hash);
    console.log('source.commit=' + (process.env.GITHUB_SHA || 'local'));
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

main(process.argv[2],process.argv[3]).catch(e=>{console.error(e);process.exitCode=1;});
