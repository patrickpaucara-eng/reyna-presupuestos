const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{mkdtempSync,readFileSync}=require('node:fs'),{tmpdir}=require('node:os'),{join,resolve}=require('node:path'),{pathToFileURL}=require('node:url'),{createHash}=require('node:crypto');
const head=process.argv[2], html=resolve(process.argv[3]||''), expected='25fadc8278f8bd4a4c62bc4258e1dbd996986b6cf722b51d82ba148e9ea36b46';
assert.equal(createHash('sha256').update(readFileSync(html)).digest('hex'),expected);
const profile=mkdtempSync(join(tmpdir(),'reyna-corte10-edge-'));
const child=spawn(head,['--headless=new','--remote-debugging-port=0','--no-first-run','--disable-background-networking','--disable-extensions','--no-sandbox','--window-size=1380,870','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(f,d=16000){const end=Date.now()+d;while(Date.now()<end){try{const x=await f();if(x)return x}catch{} await sleep(100);}throw Error('Timeout de prueba');}
(async()=>{
 try{
  const port=await waitFor(()=>readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0].trim());
  const target=await waitFor(async()=> (await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page'));
  const ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let seq=0;const wait=new Map(),requests=[],errors=[];
  ws.onmessage=({data})=>{const x=JSON.parse(data);
   if(x.id&&wait.has(x.id)){const [ok,bad]=wait.get(x.id);wait.delete(x.id);x.error?bad(Error(x.error.message)):ok(x.result);}
   if(x.method==='Network.requestWillBeSent'&&/^https?:/.test(x.params.request.url)) requests.push(x.params.request.url);
   if(x.method==='Runtime.exceptionThrown')errors.push(x.params.exceptionDetails.text);
  };
  const call=(method,params={})=>new Promise((ok,bad)=>{const id=++seq;wait.set(id,[ok,bad]);ws.send(JSON.stringify({id,method,params}));});
  const eval_=async expression=>{const a=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(a.exceptionDetails)throw Error(a.exceptionDetails.exception?.description??a.exceptionDetails.text);return a.result.value;};
  await call('Runtime.enable');await call('Page.enable');await call('Network.enable');
  await call('Network.setBlockedURLs',{urls:['http://*','https://*']});
  await call('Emulation.setDeviceMetricsOverride',{width:1024,height:600,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:pathToFileURL(html).href+'?legado=1'});
  await waitFor(()=>eval_("!document.getElementById('t8').hidden"));
  const click=label=>eval_(`(() => { const b=[...document.querySelectorAll('#t8 button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b||b.disabled)return false;b.click();return true; })()`);
  const fit=()=>eval_("document.documentElement.scrollHeight<=innerHeight+1&&document.documentElement.scrollWidth<=innerWidth+1&&window.scrollY===0");
  assert.equal(await fit(),true);
  assert.equal(await eval_("!document.getElementById('t8-legacy')&&!document.getElementById('t8-open')"),true);
  assert.equal(await eval_("Array.from(document.querySelectorAll('body > main,body > header,body > footer,body > nav')).every(x=>x.hidden&&x.inert)"),true);

  assert.equal(await click('Usar ejemplo ENVAPACK'),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').textContent.includes('51,459.73')"));

  assert.equal(await click('Consultar informes'),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').innerText.includes('Costo de ventas')&&document.getElementById('t8-body').innerText.includes('15,000.00')"));
  assert.equal(await eval_("!document.getElementById('t8-Hoja del informe')&&!document.getElementById('t8-Campo del informe')"),true);
  assert.equal(await click('Volver al maestro'),true);
  assert.equal(await click('¿De dónde sale esta cifra?'),true);
  await waitFor(()=>eval_("Boolean(document.getElementById('t8-Cifra'))"));
  assert.equal(await fit(),true);
  assert.equal(await click('Volver al maestro'),true);
  assert.equal(await eval_(`(() => {const s=document.getElementById('t8-Detalle');s.value='cost-bridge';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`),true);
  assert.equal(await click('Consultar el ejemplo de Costos'),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').innerText.includes('4,854.55')"));
  assert.equal(await fit(),true);
  assert.equal(await click('3 · Revisar cierres'),true);
  assert.equal(await click('Calcular los cuatro cierres'),true);
  await waitFor(()=>eval_("document.querySelector('#mn02-estado').textContent.includes('Ejercicio conciliado')"));
  assert.equal(await eval_(`(() => {const s=document.getElementById('t8-Corte');if(!s)return false;s.value='3';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`),true);
  try{await waitFor(()=>eval_("document.getElementById('t8-body').textContent.includes('46,954.76')"),5000);}catch(e){throw Error(await eval_("document.querySelector('#mn02-estado').textContent+' | '+document.getElementById('t8-body').innerText"));}
  assert.equal(await fit(),true);

  assert.equal(await eval_(`(() => {const s=document.getElementById('t8-Consultar');s.value='liquidity';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').innerText.includes('Sin extracto de Tesorería')&&document.getElementById('t8-body').innerText.includes('Línea no dispuesta')"));
  assert.equal(await fit(),true);
  assert.equal(await eval_(`(() => {const s=document.getElementById('t8-Consultar');s.value='events';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').innerText.includes('4 sucesos')&&document.getElementById('t8-body').innerText.includes('350.00')"));
  assert.equal(await fit(),true);
  assert.equal(await click('Ver sucesos y origen'),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').innerText.includes('Se conoció')"));
  assert.equal(await fit(),true);
  assert.equal(await click('5 · Exportar'),true);
  assert.equal(await click('Registrar decisión gerencial'),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').innerText.includes('Registro, no aprobación')"));
  assert.equal(await fit(),true);
  assert.equal(await click('1 · Cargar'),true);
  assert.equal(await click('Usar ejemplo de dos productos'),true);
  await waitFor(()=>eval_("o02?.models?.[0]?.annual?.cash===9899879"));
  assert.equal(await click('4 · Simular y decidir'),true);
  assert.equal(await click('Comparar decisiones con incertidumbre'),true);
  await waitFor(()=>eval_("o04?.r?.recommended==='cobros'&&o04.r.choices[0].slips===136&&o04.r.choices.at(-1).slips===11"));
  assert.equal(await click('5 · Exportar'),true);
  await waitFor(()=>eval_("Boolean(document.querySelector('#c10-decision'))"));
  assert.equal(await fit(),true);
  const check=await eval_(`(async()=>{
   const i=await r13SHA(new TextEncoder().encode(r13JSON(o04.book.basis)));
   const id={empresa:o04.book.basis.empresa,moneda:o04.book.basis.moneda,periodo:String(o04.book.basis.year),version:o04.book.ids[o04.index],fuenteSha256:i,motorSha256:'e7f4b7c39b5a32f6e7a4ebf35d7b40f94d84c038af677e421ef85882084544df'};
   const d=await ReynaDisposicion.guardar(id,o04.r,{accion:'elevar_a_revision',alternativa:'cobros',motivo:'Prueba integrada'});const e=await ReynaDisposicion.reabrir(d,id,o04.r);
   return e.contenido.estado;
  })()`);
  assert.equal(check,'REGISTRADA_NO_PUBLICADA');
  assert.equal(await click('1 · Cargar'),true);
  assert.equal(await click('Usar ejemplo Andina'),true);
  await waitFor(()=>eval_("document.getElementById('t8-title').textContent.includes('presupuesto maestro')"));
  assert.equal(await fit(),true);
  assert.equal(await click('3 · Revisar cierres'),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').textContent.includes('20,565.00')"));
  assert.equal(await eval_(`(() => {const d=document.getElementById('t8-Mes de control');if(!d)return false;d.value='1';d.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').textContent.includes('19,205.08')"));
  assert.equal(await fit(),true);
  assert.equal(await click('4 · Simular y decidir'),true);
  await waitFor(()=>eval_("document.getElementById('t8-body').textContent.includes('23,205.08')"));
  assert.equal(await fit(),true);
  const scenario=await eval_(`(() => {
    const f=structuredClone(ReynaAndina.demo), a=ReynaAndina.analyze(f);
    f.months.push({period:'2027-09',closingRate:'4.11',events:[]});
    const b=ReynaAndina.analyze(f);
    return [a.cases.base.months[1].cash,a.cases.stress.months[1].gap,a.cases.action.months[1].profit,b.cases.action.months[2].cash,b.decision.futureBreach];
  })()`);
  assert.deepEqual(scenario,[20175,294.92,-866.8,19205.08,true]);
  assert.equal(await click('5 · Exportar'),true);
  assert.equal(await fit(),true);
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  console.log('PASS HTML',expected,'vista única 1024x600 sin scroll; enlace antiguo no abre segunda vista, consultas semánticas, origen de cifra, Costos recibido y composición 4854.55, Tesorería N/D, hechos de origen y tiempo conocido, constancia ENV no publica; ENVAPACK cuatro cierres, O02 2 SKU riesgo 136/180 a 11/180, constancia reabierta sin publicar, Andina 3 sedes y 2 SKU, caja stress 19205.08, brecha 294.92, diferimiento se revierte en septiembre, HTTP=0 JS=0');ws.close();
 }finally{child.kill();}
})().catch(x=>{console.error(x);process.exitCode=1;});
