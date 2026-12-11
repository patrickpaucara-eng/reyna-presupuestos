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
  await poll(()=>client.evaluate("Boolean(document.querySelector('#prof')&&document.readyState==='complete')"),'App boot');
  const profiles=[];
  for(const key of ['ENVAPACK','ANDINA','SERVITEC']){
   await client.evaluate("document.querySelector('button[data-id="+key+"]').click();true");
   const calc=JSON.parse(await client.evaluate('JSON.stringify([current.budget.months.length,current.budget.months.every(m=>m.gap===0),current.budget.annual.cash,current.budget.annual.profit,current.budget.annual.inventory])'));
   profiles.push([key,...calc]);
  }
  assert.deepEqual(profiles,[['ENVAPACK',12,true,9899879,9653191,280417],['ANDINA',12,true,10038000,9677714,555714],['SERVITEC',12,true,7170900,6744000,0]]);
  await client.evaluate("document.querySelector('button[data-ledger=COM-DEMO]').click();true");
  assert.equal(await client.evaluate('ledgerResult.statements.balance.assetsMinusClaims'),0);
  assert.equal(await client.evaluate('ledgerResult.statements.cash.closing'),360000);
  await client.evaluate("document.querySelector('#d-demo').click();true");
  assert.equal(await client.evaluate('comp.result.recommended'),'aplazar');
  await client.evaluate("document.querySelector('#p-test').click();true");
  await poll(()=>client.evaluate("document.querySelector('#p-status').textContent.includes('Coinciden los siete saldos')"),'U05 seven matches');
  const report={profiles,ledgerCash:360000,recommendation:'aplazar',pilot:'7/7 matches',networkRequests:client.network.length};
  assert.equal(client.errors.length,0);assert.equal(client.network.length,0);
  report.commit=process.env.GITHUB_SHA;report.browser='Microsoft Edge headless Windows';
  await fs.writeFile('OBSERVADO.json',JSON.stringify(report,null,2));console.log(report);
 }finally{client?.close();browser.kill();await delay(300);await fs.rm(profile,{recursive:true,force:true,maxRetries:5}).catch(()=>{});}
}
main().catch(e=>{console.error(e);process.exitCode=1});
