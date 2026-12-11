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

async function main(){
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'reyna-copia-'));
 const edge=process.env.REYNA_BROWSER;
 const browser=spawn(edge,['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'--disable-background-networking','--no-first-run','about:blank'],{windowsHide:true,stdio:'ignore'});
 let client;
 try{
  const port=await poll(async()=>Number((await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]),'DevTools startup');
  const ws=await poll(async()=>(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page').webSocketDebuggerUrl,'Edge tab');
  client=new Cdp(ws);await client.ready();await client.call('Runtime.enable');await client.call('Network.enable');await client.call('Network.setBlockedURLs',{urls:['http://*','https://*']});
  await client.call('Page.navigate',{url:pathToFileURL(path.resolve('Presupuestos.html')).href});
  await poll(()=>client.evaluate("Boolean(document.querySelector('#demo')&&document.readyState==='complete')"),'App boot');
  await client.evaluate("document.querySelector('#demo').click();true");
  await poll(()=>client.evaluate('Boolean(r13Plan&&state.r06BaseFileSha)'), 'Exact embedded demo XLSX');
  await client.evaluate("document.querySelector('#go3').click();document.querySelector('#mn02-probar').click();true");
  await poll(()=>client.evaluate("Boolean(mn02Run&&mn02Run.cuts.length===4)"),'Four reconciled closes');
  const report=await client.evaluate("JSON.parse(JSON.stringify({cuts:mn02Run.cuts.map(x=>[x.cutoff,x.cut,x.december.cash]),results:mn02Run.annual.map(x=>[x.year,x.cash]),recortes:mn02Run.op.lines.map(x=>x.cut),prove:mn02Run.op.after.cash-mn02Run.op.before.cash,valid:mn02Run.op.checks}))");
  assert.deepEqual(report.cuts.map(x=>[x[1],x[2].toFixed(2)]),[[3,'48123.68'],[6,'49856.86'],[9,'48350.13'],[12,'46954.76']]);
  assert.deepEqual(report.results.map(x=>x[1].toFixed(2)),['97415.66','147854.33','198293.01']);
  assert.deepEqual(report.recortes,[35,145,225]);assert.equal(report.prove.toFixed(2),'289.93');assert.equal(report.valid,true);
  await client.evaluate("document.querySelector('#o02-demo').click();true");
  await poll(()=>client.evaluate('Boolean(o02?.models?.length===2)'), 'Two O02 scenarios');
  const o02check=await client.evaluate('JSON.stringify(o02.models.map(v=>[v.months.length,v.annual.cash,v.months.every(m=>m.gap===0&&m.products.length===2)]))');
  const o02rows=JSON.parse(o02check);assert.deepEqual(o02rows[0],[12,9899879,true]);assert.equal(o02rows[1][0],12);assert.equal(o02rows[1][2],true);assert.notEqual(o02rows[0][1],o02rows[1][1]);
  report.o02=o02rows;
  await client.evaluate("document.querySelector('#oria-ejemplo').click();true");
  await poll(()=>client.evaluate('Boolean(oriaResult?.model)'), 'O01 decision screen');
  const o01=JSON.parse(await client.evaluate('JSON.stringify([oriaResult.model.n,oriaResult.model.annual.length,oriaResult.model.options.length])'));
  assert.deepEqual(o01,[9,3,4]);report.o01=o01;
  await poll(()=>client.evaluate('o03View?.result?.months?.length===12'), 'O03 twelve months');
  report.o03=await client.evaluate('o03View.result.months.length');
  await client.evaluate("document.querySelector('#o04-run').click();true");
  await poll(()=>client.evaluate('o04?.r?.choices?.length===4'), 'O04 decision options');
  const o04=JSON.parse(await client.evaluate('JSON.stringify({recommended:o04.r.recommended,slips:o04.r.choices.at(-1).slips,yearGaps:o04.r.annual.map(x=>x.gap)})'));
  assert.deepEqual(o04,{recommended:'cobros',slips:11,yearGaps:[0,0,0]});report.o04=o04;
  assert.equal(client.errors.length,0);assert.equal(client.network.length,0);
  report.commit=process.env.GITHUB_SHA;report.browser='Microsoft Edge headless Windows';
  await fs.writeFile('OBSERVADO.json',JSON.stringify(report,null,2));console.log(report);
 }finally{client?.close();browser.kill();await delay(300);await fs.rm(profile,{recursive:true,force:true,maxRetries:5}).catch(()=>{});}
}
main().catch(e=>{console.error(e);process.exitCode=1});
