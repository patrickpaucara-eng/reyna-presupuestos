const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm'), assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {test}=require('node:test');
const here=path.join(__dirname,'..');
const fixture=process.env.REYNA_XLSX||path.join(here,'../excel/05_Carga.xlsx');
const html=fs.readFileSync(path.join(here,'dist/Presupuestos.html'),'utf8');
const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
class DOMParser{
 parseFromString(xml){
  const result=spawnSync('python',[path.join(__dirname,'xml_bridge.py')],{input:xml,encoding:'utf8',maxBuffer:10*1024*1024});
  if(result.status!==0)throw new Error(result.stderr);
  const root=JSON.parse(result.stdout);
  function decorate(el){
   el.getAttribute=k=>el.attributes.find(a=>!a[0]&&a[1]===k)?.[2]??null;
   el.getAttributeNS=(n,k)=>el.attributes.find(a=>a[0]===n&&a[1]===k)?.[2]??null;
   for(const child of el.children)decorate(child);
   return el;
  }
  return {documentElement:root&&decorate(root),getElementsByTagName:()=>root?[]:[{}]};
 }
}
class El{
 constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.hidden=false;this.dataset={};this.textContent='';this.value='';}
 append(...args){this.children.push(...args);}
 replaceChildren(...args){this.children=args;}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];}
 get lastElementChild(){return this.children.at(-1);}
 querySelector(tag){
  function visit(e){
   for(const child of e.children||[]){
    if(child?.tag===tag)return child;
    const nested=visit(child);if(nested)return nested;
   }
   return null;
  }
  return visit(this)||(tag==='h1'?new El('h1'):null);
 }
 focus(){}
 remove(){}
 click(){if(this.tag==='a')this.downloadAction(this);else return this.onclick?.();}
 get valueAsNumber(){return this.value===''?NaN:Number(this.value);}
}
function setup(){
 const ids=Object.fromEntries([...html.matchAll(/<([a-z0-9]+) [^>]*\bid="([^"]+)"[^>]*>/g)].map(([,tag,id])=>[id,new El(tag)]));
 const downloads=new Map(),output=new Map();let uuid=0;
 const document={getElementById:id=>ids[id],body:new El('body'),createTextNode:s=>s,createElement:tag=>{
  const el=new El(tag);el.downloadAction=a=>output.set(a.download,downloads.get(a.href));return el;}};
 document.createElementNS=(_ns,tag)=>new El(tag);
 const ctx=vm.createContext({document,DOMParser,Blob,crypto:require("node:crypto").webcrypto,TextDecoder,TextEncoder,DecompressionStream,URL:{createObjectURL:b=>{const id='blob:'+ ++uuid;downloads.set(id,b);return id;},revokeObjectURL:id=>downloads.delete(id)},setTimeout:fn=>fn(),window:{print(){}}});
 vm.runInContext(script,ctx);
 return {ids,output,evalJS:s=>vm.runInContext(s,ctx)};
}
function nearly(a,b){assert.ok(Math.abs(a-b)<1e-7,a+' !== '+b);}
const file=(content,name)=>Object.assign(new Blob([content]),{name});
test('exact offline build: real compressed XLSX, 12 monthly balances, scenario, CSV, save/reopen',async()=>{
 const x=setup(),{ids,output,evalJS}=x;
 const f=file(fs.readFileSync(fixture),'05_Carga.xlsx');
 await ids.xlsx.onchange({target:{files:[f]}});
 assert.match(ids.notice.textContent,/correctamente/);
 assert.equal(ids.screen2.hidden,false);assert.equal(ids.go2.attrs['aria-current'],'step');
 assert.match(ids.company.textContent,/ENVAPACK DEMO/);
 assert.equal(evalJS('state.base.length'),12);assert.equal(evalJS('state.data.history.length'),12);
 const jan=evalJS('state.base[0]');
 assert.equal(jan.made,1050);assert.equal(jan.sales,15000);
 nearly(jan.productionCost,9550);nearly(jan.cogs,9045.454545454545);nearly(jan.profit,3398.181818181818);nearly(jan.cash,4193.636363636363);
 nearly(jan.assets,18398.181818181818);
 assert.ok(evalJS('state.base.every(r=>Math.abs(r.diff)<1e-7)'));
 ids.period.selectedIndex=2;ids.period.onchange();ids.simGo.onclick();
 assert.equal(ids.screen3.hidden,false);
 const reference=evalJS('JSON.stringify(state.base)');
 ids.material.value='10';ids.price.value='-5';ids.scenario.onsubmit({preventDefault(){}});
 assert.equal(evalJS('JSON.stringify(state.base)'),reference);
 assert.ok(evalJS('state.scenario[0].profit<state.base[0].profit'));
 assert.ok(evalJS('state.scenario.every(r=>Math.abs(r.diff)<1e-7)'));
 ids.save.onclick();ids.csv.onclick();
 const saved=await output.get('REYNA-respaldo.json').text();
 const csv=await output.get('REYNA-resultados.csv').text();
 assert.ok(csv.includes('Base,2027-01,1050,15000.00,9045.45,3398.18,4193.64'));
 assert.equal(csv.split('\r\n').length,25);
 const copy=setup();
 await copy.ids.reopen.onchange({target:{files:[file(saved,'respaldo.json')]}});
 assert.equal(copy.ids.screen2.hidden,false);
 assert.equal(copy.evalJS('state.month'),2);
 assert.equal(copy.evalJS('state.adjustment.material'),10);
 assert.equal(copy.evalJS('state.adjustment.price'),-5);
 assert.equal(copy.evalJS('JSON.stringify(state.base)'),reference);
 assert.equal(copy.evalJS('JSON.stringify(state.scenario)'),evalJS('JSON.stringify(state.scenario)'));
});
test('wrong file / corrupt ZIP and different backup are rejected without overwriting working state',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 const before=evalJS('JSON.stringify(state.base)');
 for(const f of [file('not zip','a.xlsx'),file(fs.readFileSync(fixture).subarray(0,300),'a.xlsx'),file('x','bad.csv')]){
  await ids.xlsx.onchange({target:{files:[f]}});
  assert.match(ids.notice.textContent,/No se pudo cargar/);
  assert.equal(evalJS('JSON.stringify(state.base)'),before);
 }
 await ids.reopen.onchange({target:{files:[file('{"version": 2}','respaldo.json')]}});
 assert.match(ids.notice.textContent,/No se pudo reabrir/);
 assert.equal(evalJS('JSON.stringify(state.base)'),before);
});
test('input and scenario controls reject incoherent balances, duplicates, invalid percentages and negative production',()=>{
 const x=setup();
 for(const [snippet,pattern] of [
  ['d.Apertura[1][1]+=1',/activos no cuadran/],
  ['d.Plan[2][0]=d.Plan[1][0]',/periodos duplicados/],
  ['d.Plan[1][13]=30',/entre 0 % y 100 %/],
  ['d.Plan[1][1]=0;d.Plan[1][3]=0',/no cubren el inventario inicial/],
  ['d.Plan[1][12]=50000',/activo fijo neto en negativo/],
  ['d.Plan[1][1]=0;d.Plan[1][3]=50',/sin producción/],
  ['d.Empresa.push(["__proto__",1])',/clave desconocida/],
  ['d.Plan[2][0]="2027-xx"',/formato aaaa-mm/]
 ])assert.throws(()=>x.evalJS('(()=>{const d=JSON.parse(JSON.stringify(DEMO));'+snippet+';budget(validate(d))})()'),pattern);
 assert.throws(()=>x.evalJS('budget(validate(DEMO),{material:120,price:0})'),/−100 a \+100/);
});
test('embedded demo is the workbook; annual/quarter/DuPont/risk do not mutate the baseline',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.xlsx.onchange({target:{files:[file(fs.readFileSync(fixture),'05_Carga.xlsx')]}});
 const input=evalJS('JSON.stringify(state.data.tables)'), baseline=evalJS('JSON.stringify(state.base)');
 await ids.demo.onclick();
 assert.equal(evalJS('JSON.stringify(state.data.tables)'),input);
 assert.equal(evalJS('JSON.stringify(state.base)'),baseline);
 ids.year='';ids['year-units'].value='3';ids['year-price'].value='2';ids['year-mp'].value='5';
 ids.forecast.onsubmit({preventDefault(){}});
 assert.match(ids.notice.textContent,/calculada/);
 const years=JSON.parse(evalJS('JSON.stringify(state.annual.rows)'));
 assert.deepEqual(years.map(r=>r.year),[2028,2029,2030]);
 assert.ok(years.every(r=>Math.abs(r.diff)<1e-7&&r.sales>0));
 assert.ok(years[2].sales>years[0].sales);
 ids['quarter-no'].value='1';
 const partial=evalJS("state.base.slice(0,3).reduce((a,r)=>a+r.sales,0)");
 const full=evalJS("state.base.reduce((a,r)=>a+r.sales,0)");
 ids['actual-sales'].value=String(partial*.90);
 ids['actual-cogs'].value=String(evalJS("state.base.slice(0,3).reduce((a,r)=>a+r.cogs,0)")*1.10);
 ids.quarter.onsubmit({preventDefault(){}});
 assert.match(ids.notice.textContent,/revisado/);
 nearly(evalJS('state.revision.result.expectedSales'),full*.90);
 assert.ok(evalJS('state.revision.result.expectedGross<state.revision.result.fullGross'));
 const d=evalJS('dupont(state.base,state.data.opening)');
 nearly(d.margin*d.turnover*d.multiplier,d.roe);
 const risk="residualStress(state.base,state.data.plan,historyRegression(state.data.history),state.data.policy.margen_minimo)";
 const stats=evalJS(risk);assert.equal(stats.simulations,1000);
 assert.ok(stats.p10<=stats.p90&&stats.frequency>=0&&stats.frequency<=1);
 assert.equal(evalJS('JSON.stringify('+risk+')'),JSON.stringify(stats));
 assert.equal(evalJS('JSON.stringify(state.base)'),baseline);
 ids.save.onclick();
 const copy=setup(), saved=await x.output.get('REYNA-respaldo.json').text();
 await copy.ids.reopen.onchange({target:{files:[file(saved,'respaldo.json')]}});
 assert.equal(copy.evalJS('JSON.stringify(state.revision)'),evalJS('JSON.stringify(state.revision)'));
 assert.equal(copy.evalJS('JSON.stringify(state.annual)'),evalJS('JSON.stringify(state.annual)'));
});
test('native XLSX exports can be read with openpyxl and preserve numeric evidence',async()=>{
 const x=setup(),{ids,output}=x;
 await ids.demo.onclick();
 ids['export08'].onclick();assert.ok(output.has('08_Proyecciones_REYNA.xlsx'));
 ids['year-units'].value='3';ids['year-price'].value='2';ids['year-mp'].value='5';ids.forecast.onsubmit({preventDefault(){}});
 ids['abc-demo'].onclick();ids.abc.onsubmit({preventDefault(){}});
 ids.material.value='10';ids.price.value='-5';ids.scenario.onsubmit({preventDefault(){}});
 ids['quarter-no'].value='1';
 ids['actual-sales'].value=String(x.evalJS('state.base.slice(0,3).reduce((a,r)=>a+r.sales,0)')*.9);
 ids['actual-cogs'].value=String(x.evalJS('state.base.slice(0,3).reduce((a,r)=>a+r.cogs,0)')*1.1);
 ids.quarter.onsubmit({preventDefault(){}});
 for(const [id,filename,sheets,cell,value] of [
  ['export06','06_Resultados_REYNA.xlsx',['Ficha','Base','Escenario','CosteoLotes'],['CosteoLotes','B5'],9550],
  ['export07','07_Analitica_REYNA.xlsx',['Ficha','DuPont','Politicas','Historico','Riesgo','Energia'],['Riesgo','B10'],314159265],
  ['export08','08_Proyecciones_REYNA.xlsx',['Ficha','Alternativas','Proyeccion','Revision'],['Proyeccion','A2'],2028]
 ]){
  ids[id].onclick();
  const b=output.get(filename);assert.ok(b,filename);
  const py='import io,json,sys,openpyxl\nb=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read()),read_only=True,data_only=True)\nprint(json.dumps([b.sheetnames,b[sys.argv[1]][sys.argv[2]].value]))';
  const p=spawnSync('python',['-c',py,...cell],{input:Buffer.from(await b.arrayBuffer())});
  assert.equal(p.status,0,p.stderr.toString());
  assert.deepEqual(JSON.parse(p.stdout.toString()),[sheets,value]);
  if(process.env.REYNA_TEST_EXPORT_DIR){
   const name={'export06':'06_Resultados.xlsx','export07':'07_Analitica.xlsx','export08':'08_Proyecciones_Alternativas.xlsx'}[id];
   fs.writeFileSync(path.join(process.env.REYNA_TEST_EXPORT_DIR,name),Buffer.from(await b.arrayBuffer()));
  }
 }
});
test('energy OLS identifies known slope, rejects no x variation and predicts exact planned volumes',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 const r=evalJS('historyRegression(state.data.history)');
 const hist=JSON.parse(evalJS('JSON.stringify(state.data.history)'));
 const expected=spawnSync('python',['-c','import json, statistics, sys; h=json.load(sys.stdin); print(json.dumps(statistics.linear_regression([r["unidades_producidas"] for r in h],[r["energia_s"] for r in h])))'],{input:JSON.stringify(hist),encoding:'utf8'});
 assert.equal(expected.status,0);
 const [slope,intercept]=JSON.parse(expected.stdout);
 nearly(r.slope,slope);nearly(r.intercept,intercept);
 const f=evalJS('energyProjection(state.base,historyRegression(state.data.history))');
 assert.equal(f.length,12);nearly(f[0].energy,Math.max(0,intercept+1050*slope));
 assert.ok(f.every(m=>m.p10<=m.p90&&m.energy>=0));
 assert.equal(evalJS("historyRegression(Array.from({length:12},(_,i)=>({unidades_producidas:100,energia_s:i})))"),null);
 const synthetic=evalJS('historyRegression(Array.from({length:10},(_,i)=>({unidades_producidas:i,energia_s:5+3*i})))');
 nearly(synthetic.slope,3);nearly(synthetic.intercept,5);nearly(synthetic.rmse,0);nearly(synthetic.r2,1);
 const constant=evalJS('historyRegression(Array.from({length:10},(_,i)=>({unidades_producidas:i,energia_s:22})))');
 nearly(constant.slope,0);assert.equal(constant.r2,null);
});
test('two-lot driver costing reconciles every cost pool and persists without changing the plan',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 const baseline=evalJS('JSON.stringify(state.base)');
 ids['abc-demo'].onclick();ids.abc.onsubmit({preventDefault(){}});
 const r=evalJS('state.lotAllocation.result');
 assert.match(ids.notice.textContent,/reconciliados/);
 assert.equal(r.lots[0].units+r.lots[1].units,1050);
 nearly(r.lots[0].cut,600);nearly(r.lots[1].cut,400);
 nearly(r.lots[0].arm,350);nearly(r.lots[1].arm,650);
 nearly(r.lots[0].dep+r.lots[1].dep,200);nearly(r.sum,9550);nearly(r.diff,0);
 assert.equal(evalJS('JSON.stringify(state.base)'),baseline);
 assert.throws(()=>evalJS('twoLotAllocation(state.base[0],{unitsA:1050,cutA:120,cutB:80,armA:70,armB:130})'),/Cada lote/);
 assert.throws(()=>evalJS('twoLotAllocation(state.base[0],{unitsA:50,cutA:0,cutB:0,armA:70,armB:130})'),/minutos en cada actividad/);
 ids.save.onclick();
 const copy=setup(), saved=await x.output.get('REYNA-respaldo.json').text();
 await copy.ids.reopen.onchange({target:{files:[file(saved,'respaldo.json')]}});
 assert.equal(copy.evalJS('JSON.stringify(state.lotAllocation)'),evalJS('JSON.stringify(state.lotAllocation)'));
 assert.equal(copy.evalJS('JSON.stringify(state.base)'),baseline);
});
test('three fixed alternatives order financial results and all graphics reconcile without changing approved base',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 const original=evalJS('JSON.stringify(state.base)');
 const [down,base,up]=evalJS('presetComparison(state.data)');
 assert.deepEqual([down.name,base.name,up.name],['Pesimista','Base','Optimista']);
 assert.ok(down.profit<base.profit&&base.profit<up.profit);
 assert.ok(down.cash<base.cash&&base.cash<up.cash);
 nearly(base.profit,evalJS('aggregate(state.base).profit'));
 const d=evalJS('budgetGraphics(state.data,state.base)');
 assert.equal(d.cost.length,12);assert.equal(d.margin.length,12);assert.equal(d.variance.length,12);
 assert.equal(d.variance[0].prev,'2026-01');assert.equal(d.variance[0].period,'2027-01');
 nearly(d.variance[0].value,d.variance[0].plan-d.variance[0].historical);
 assert.equal(d.grouped.length,4);nearly(d.diff,0);
 assert.equal(ids.graphics.children.length,4);
 ids.material.value='20';ids.price.value='-10';ids.scenario.onsubmit({preventDefault(){}});
 assert.equal(evalJS('JSON.stringify(state.base)'),original);
 nearly(base.profit,evalJS('presetComparison(state.data)[1].profit'));
});

function saveRevision(x,name,q,sales,cogs){
 const {ids}=x;
 ids['revision-name'].value=name;ids['quarter-no'].value=String(q);
 ids['actual-sales'].value=String(sales);ids['actual-cogs'].value=String(cogs);
 ids['revision-save'].onclick();
}
test('quarterly history saves T1/T2, creates stable same-quarter revision, keeps base and exports history',async()=>{
 const x=setup(),{ids,evalJS,output}=x;
 await ids.demo.onclick();
 const base=evalJS('JSON.stringify(state.base)');
 evalJS('Date.now=()=>1730000000000');
 saveRevision(x,'T1 inicial',1,42000,30000);
 saveRevision(x,'T2 inicial',2,105000,73000);
 saveRevision(x,'T1 rectificado',1,42500,30300);
 const history=evalJS('JSON.stringify(state.revisions)');
 assert.deepEqual(JSON.parse(history).map(r=>[r.id,r.name,r.q,r.sales]),[
 ['R001','T1 inicial',1,42000],['R002','T2 inicial',2,105000],['R003','T1 rectificado',1,42500]
 ]);
 assert.ok(evalJS('state.revisions.every(r=>Object.isFrozen(r)&&Object.isFrozen(r.result))'));
 const t=ids['revision-history'].querySelector('tbody');
 t.children[2].lastElementChild.lastElementChild.onclick();
 assert.equal(evalJS('state.selectedRevision'),'R001');
 assert.equal(Number(ids['actual-sales'].value),42000);
 ids['actual-sales'].value='42020';ids.quarter.onsubmit({preventDefault(){}});
 assert.equal(evalJS('state.selectedRevision'),null);
 assert.equal(evalJS('JSON.stringify(state.revisions)'),history);
 assert.equal(evalJS('state.revision.sales'),42020);
 assert.equal(evalJS('JSON.stringify(state.base)'),base);

 ids.save.onclick();
 const copy=setup();
 const saved=await output.get('REYNA-respaldo.json').text();
 assert.equal(JSON.parse(saved).version,2);
 await copy.ids.reopen.onchange({target:{files:[file(saved,'copia.json')]}});
 assert.equal(copy.evalJS('JSON.stringify(state.revisions)'),history);
 assert.equal(copy.evalJS('JSON.stringify(state.base)'),base);
 assert.equal(copy.evalJS('state.revision.sales'),42020);
 saveRevision(copy,'T1 borrador convertido',1,42020,30000);
 assert.equal(copy.evalJS('state.selectedRevision'),'R004');
 copy.ids.save.onclick();
 const inner=setup();
 await inner.ids.reopen.onchange({target:{files:[file(await copy.output.get('REYNA-respaldo.json').text(),'copia-activa.json')]}});
 assert.equal(inner.evalJS('state.selectedRevision'),'R004');

 x.ids.export08.onclick();
 const buffer=Buffer.from(await output.get('08_Proyecciones_REYNA.xlsx').arrayBuffer());
 const p=spawnSync('python',['-c',"import io,json,sys,openpyxl\nb=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read()),read_only=True,data_only=True)\ns=b['Historial trimestral'];print(json.dumps([b.sheetnames,list(s.values),list(b['Ficha'].values)]))"],{input:buffer});
 assert.equal(p.status,0,p.stderr.toString());
 const [sheets,rows,meta]=JSON.parse(p.stdout.toString());
 assert.deepEqual(sheets,['Ficha','Alternativas','Revision','Historial trimestral']);
 assert.equal(rows.length,4);
 assert.deepEqual(rows.slice(1).map(r=>[r[0],r[1],r[2],r[4],r[6]]),[
 ['R001','T1 inicial',1,42000,30000],['R002','T2 inicial',2,105000,73000],['R003','T1 rectificado',1,42500,30300]
 ]);
 nearly(rows[2][17],rows[2][12]-rows[2][11]);
 assert.ok(meta.some(r=>String(r[1]).includes('No estima caja, balance ni utilidad neta')));
 assert.equal(rows[2][18]??null,null);
 assert.equal(rows[3][18],'R001');
 nearly(rows[3][19],rows[3][12]-rows[1][12]);
 if(process.env.REYNA_TEST_EXPORT_DIR)fs.writeFileSync(path.join(process.env.REYNA_TEST_EXPORT_DIR,'08_Historial_Trimestral_R03.xlsx'),buffer);
});
test('historical quarters reject negative, invalid, decreasing and tampered states without alteration',async()=>{
 const x=setup(),{ids,evalJS,output}=x;
 await ids.demo.onclick();
 saveRevision(x,'T1 válidos',1,42000,30000);
 saveRevision(x,'T2 válidos',2,105000,73000);
 const history=evalJS('JSON.stringify(state.revisions)');
 for(const [name,q,sales,cogs,pattern] of [
  ['T3 mal ventas',3,104999,80000,/acumulados no son compatibles/],
  ['T3 mal costo',3,120000,72999,/acumulados no son compatibles/],
  ['T1 imposible',1,105001,30000,/acumulados no son compatibles/],
  ['T3 negativo',3,-1,80000,/número no negativo/],
  ['T3 infinito',3,Infinity,80000,/número no negativo/],
  ['T5 inválido',5,150000,90000,/trimestre/],
  ['',3,120000,90000,/Nombre/]
 ]){
  saveRevision(x,name,q,sales,cogs);
  assert.match(ids.notice.textContent,pattern);
  assert.equal(evalJS('JSON.stringify(state.revisions)'),history);
 }
 ids.save.onclick();
 const saved=JSON.parse(await output.get('REYNA-respaldo.json').text());
 saved.revisions[1].id='R001';
 await ids.reopen.onchange({target:{files:[file(JSON.stringify(saved),'manipulado.json')]}});
 assert.match(ids.notice.textContent,/incorrectos o repetidos/);
 assert.equal(evalJS('JSON.stringify(state.revisions)'),history);
});
test('authentic unmodified REV2 file restores draft and exact baseline without inventing saved history',async()=>{
 const x=setup();
 const saved=fs.readFileSync(path.join(__dirname,'fixtures/RESPALDO_REV2_Q1_ORIGINAL.json'));
 const expected=fs.readFileSync(path.join(__dirname,'fixtures/BASE_REV2_ESPERADA.json'));
 assert.equal(require('node:crypto').createHash('sha256').update(saved).digest('hex'),'333ecec3c7b10ae2a98b879894e88262aa84df85b0b7971ad27a02328adde721');
 await x.ids.reopen.onchange({target:{files:[file(saved,'REV2-original.json')]}});
 assert.match(x.ids.notice.textContent,/correctamente/);
 assert.deepEqual(JSON.parse(x.evalJS('JSON.stringify(state.base)')),JSON.parse(expected));
 assert.equal(x.evalJS('state.revisions.length'),0);
 assert.equal(x.evalJS('state.selectedRevision'),null);
 assert.equal(x.evalJS('state.revision.q'),1);
 assert.equal(x.evalJS('state.revision.sales'),42000);
 assert.equal(x.evalJS('state.revision.cogs'),30000);
 saveRevision(x,'T1 importado REV2',1,42000,30000);
 assert.equal(x.evalJS('state.selectedRevision'),'R001');
});
test('independent Decimal oracle agrees and same-quarter comparison refuses a different quarter',async()=>{
 const x=setup(),{ids,evalJS}=x;await ids.demo.onclick();
 const oracle=require('./fixtures/oraculo_trimestral_2027.json'), expected=oracle.revisiones;
 for(const r of expected)saveRevision(x,r.id_fixture,r.trimestre,Number(r.acumulado_real_simulado.ventas_s),Number(r.acumulado_real_simulado.costo_ventas_s));
 assert.equal(evalJS('state.revisions.length'),3);
 evalJS('openSavedRevision("R002")');
 assert.ok(ids['quarter-output'].children.some(r=>r.querySelector('h2')?.textContent.includes('R002 frente a R001')));
 assert.equal(evalJS('previousSameQuarter(state.revisions,state.revisions[2])'),null);
 for(let n=0;n<expected.length;n++){
  const actual=evalJS('state.revisions['+n+'].result'),target=expected[n].proyeccion_anual;
  nearly(actual.expectedSales,Number(target.ventas_s));nearly(actual.expectedCogs,Number(target.costo_ventas_s));nearly(actual.expectedGross,Number(target.utilidad_bruta_s));
 }
});

function actualInput(x,baseFile,buffer){
 const f=file(buffer||fs.readFileSync(path.join(__dirname,'fixtures','actual_close',baseFile)),path.basename(baseFile));
 return x.ids['actual-xlsx'].onchange({target:{files:[f]}});
}
test('R04 real Excel prefills T1/T2 using cutoff and saves only on explicit user action',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 const base=evalJS('JSON.stringify(state.base)');
 const f='Cierre_Real_ENVAPACK.xlsx';
 ids['quarter-no'].value='1';
 await actualInput(x,f);
 assert.equal(ids['actual-sales'].value,42000);
 assert.equal(ids['actual-cogs'].value,30000);
 assert.match(ids['actual-xlsx-detail'].textContent,/T1 \(2027-01 a 2027-03\): 3 de 6 filas/);
 assert.match(ids['actual-xlsx-detail'].textContent,/No se usaron las filas posteriores/);
 assert.equal(evalJS('state.revision'),null);
 assert.equal(evalJS('state.revisions.length'),0);
 ids.quarter.onsubmit({preventDefault(){}});
 assert.equal(evalJS('state.revision.sales'),42000);
 assert.equal(evalJS('state.revisions.length'),0);

 ids['revision-name'].value='T1 desde Excel';ids['revision-save'].onclick();
 assert.equal(evalJS('state.selectedRevision'),'R001');
 ids['quarter-no'].value='2';ids['quarter-no'].onchange();
 await actualInput(x,f);
 assert.equal(ids['actual-sales'].value,96000);
 assert.equal(ids['actual-cogs'].value,60200);
 assert.match(ids['actual-xlsx-detail'].textContent,/T2 \(2027-04 a 2027-06\): 6 de 6 filas acumuladas/);
 assert.equal(evalJS('state.selectedRevision'),'R001');
 assert.equal(evalJS('state.revisions.length'),1);
 ids['revision-name'].value='T2 desde Excel';ids['revision-save'].onclick();
 assert.equal(evalJS('state.selectedRevision'),'R002');
 assert.equal(evalJS('state.revisions[1].cogs'),60200);
 assert.equal(evalJS('JSON.stringify(state.base)'),base);
});
test('R04 workbook rejects invalid files, incompatible dates and unavailable cutoff without touching draft/history',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 saveRevision(x,'T1 ya guardado',1,42000,30000);
 ids['quarter-no'].value='2';ids['actual-sales'].value='12345';ids['actual-cogs'].value='9876';
 const baseline=evalJS('JSON.stringify([state.base,state.revision,state.revisions])');
 for(const [name,pattern] of [
   ['corte_T2_incompleto.xlsx',/Faltan meses reales/],
   ['mayo_no_disponible.xlsx',/falta el mes 2027-05|se esperaba 2027-05|Faltan meses reales/],
   ['importe_con_formula.xlsx',/no se aceptan fórmulas/],
   ['periodo_duplicado.xlsx',/duplicado/],
   ['periodo_o_mes_invalido.xlsx',/formato aaaa-mm/],
   ['periodo_otro_anio.xlsx',/no pertenece al año base/],
   ['ventas_negativas.xlsx',/número no negativo/]
 ]){
  await actualInput(x,'rechazos/'+name);
  assert.match(ids.notice.textContent,pattern,name);
  assert.equal(ids['actual-sales'].value,'12345',name);
  assert.equal(ids['actual-cogs'].value,'9876',name);
  assert.equal(evalJS('JSON.stringify([state.base,state.revision,state.revisions])'),baseline,name);
 }
 await actualInput(x,'05_Carga.xlsx',fs.readFileSync(fixture));
 assert.match(ids.notice.textContent,/hoja llamada CierreReal/);
 await actualInput(x,'cierre.xlsx',Buffer.from('bad zip'));
 assert.match(ids.notice.textContent,/No se pudo cargar el cierre real/);
 const wrong=x.evalJS("excelBook([['CierreReal',[[' periodo','ventas_realizadas_s','costo_ventas_realizado_s'],['2027-01',5,2]]]])");
 await actualInput(x,'encabezado.xlsx',Buffer.from(await wrong.arrayBuffer()));
 assert.match(ids.notice.textContent,/encabezado debe ser/);
 ids['quarter-no'].value='3';ids['quarter-no'].onchange();
 await actualInput(x,'Cierre_Real_ENVAPACK.xlsx');
 assert.match(ids.notice.textContent,/Faltan meses reales hasta 2027-09/);
 assert.equal(evalJS('JSON.stringify([state.base,state.revision,state.revisions])'),baseline);
});
test('R04 cancellation guard and genuine R03 schema-2 compatibility preserve manual figures and history',async()=>{
 const x=setup(),{ids,evalJS}=x;
 const pathR03=path.join(__dirname,'fixtures','R03_RESPALDO_SINTETICO.json');
 const blob=fs.readFileSync(pathR03);
 const prior=JSON.parse(blob);assert.equal(prior.version,2);
 await ids.reopen.onchange({target:{files:[file(blob,'R03-original.json')]}});
 assert.match(ids.notice.textContent,/correctamente/);
 assert.deepEqual(JSON.parse(evalJS('JSON.stringify(state.revisions)')).map(r=>r.id),prior.revisions.map(r=>r.id));
 const old=evalJS('JSON.stringify([state.base,state.revision,state.revisions])');
 const reading=actualInput(x,'Cierre_Real_ENVAPACK.xlsx');
 ids['actual-sales'].value='123';ids['actual-sales'].oninput();
 await reading;
 assert.equal(ids['actual-sales'].value,'123');
 assert.equal(ids['actual-xlsx-detail'].hidden,true);
 assert.equal(evalJS('JSON.stringify([state.base,state.revision,state.revisions])'),old);
});

function snap(x,name){
 x.ids['profile-name'].value=name;x.ids['profile-save'].onclick();
}
function compareProfiles(x,a,b){
 x.ids['profile-a'].value=a;x.ids['profile-b'].value=b;x.ids['profile-compare'].onclick();
}
function reopenContent(x,body){
 return x.ids.reopen.onchange({target:{files:[file(body,'prueba.json')]}});
}
test('R05 complete versions freeze distinct 12-month plans, open copies and recover the portable portfolio',async()=>{
 const x=setup(),{ids,evalJS,output}=x;
 const prior=fs.readFileSync(path.join(__dirname,'fixtures','R04_RESPALDO_T1_T2.json'));
 assert.equal(require('node:crypto').createHash('sha256').update(prior).digest('hex'),'f9bdd5deaffd0d69796471ae73ebae08f528011e21f573e2defefa72643f8bab');
 await reopenContent(x,prior);
 assert.match(ids.notice.textContent,/correctamente/);assert.equal(evalJS('state.revisions.length'),2);
 assert.equal(evalJS('state.profiles.length'),0);
 ids.material.value='10';ids.price.value='-5';ids.scenario.onsubmit({preventDefault(){}});
 ids['year-units'].value='3';ids['year-price'].value='2';ids['year-mp'].value='5';ids.forecast.onsubmit({preventDefault(){}});
 ids['abc-demo'].onclick();ids.abc.onsubmit({preventDefault(){}});
 snap(x,'Enero a diciembre original');
 assert.equal(evalJS('state.profiles[0].id'),'V001');
 assert.equal(evalJS('state.profiles[0].payload.tables.Plan.length'),13);
 assert.ok(evalJS('Object.isFrozen(state.profiles[0].payload.tables.Plan[1])'));
 const first=evalJS('JSON.stringify(state.profiles[0])');
 const xlsx=evalJS(`(()=>{
  const tables=JSON.parse(JSON.stringify(state.data.tables));
  for(const r of tables.Plan.slice(1)){r[2]*=1.05;r[4]*=1.10;}
  return excelBook(Object.entries(tables));})()`);
 await ids.xlsx.onchange({target:{files:[file(Buffer.from(await xlsx.arrayBuffer()),'presupuesto-ajustado.xlsx')]}});
 assert.match(ids.notice.textContent,/correctamente/);
 assert.equal(evalJS('state.revisions.length'),0);
 assert.equal(evalJS('state.profiles.length'),1);
 saveRevision(x,'Cierre del plan ajustado',1,43000,31000);
 snap(x,'Precio 5 y materia prima 10');
 const b=evalJS('state.profiles[1].metrics');
 nearly(b.sales,220970*1.05);
 assert.ok(Math.abs(b.maxBalanceGap)<.005);
 assert.notEqual(b.profit,evalJS('state.profiles[0].metrics.profit'));
 assert.notEqual(b.cash,evalJS('state.profiles[0].metrics.cash'));
 compareProfiles(x,'V001','V002');
 assert.match(ids.notice.textContent,/comparadas/);
 assert.match(ids['profile-comparison'].querySelector('h2').textContent,/ENVAPACK DEMO 2027/);
 assert.equal(evalJS('state.profiles[1].payload.revisions.length'),1);
 assert.equal(evalJS('JSON.stringify(state.profiles[0])'),first);
 const list=ids['profiles-list'].querySelector('tbody');
 list.children[0].lastElementChild.lastElementChild.onclick();
 assert.equal(evalJS('state.profileOrigin'),'V001'); assert.equal(evalJS('state.revisions.length'),2);
 assert.equal(evalJS('state.annual.rates.material'),5);
 assert.equal(evalJS('state.lotAllocation.result.period'),'2027-01');
 assert.equal(evalJS('state.adjustment.price'),-5);
 ids.price.value='13';ids.scenario.onsubmit({preventDefault(){}});
 assert.equal(evalJS('state.adjustment.price'),13);assert.equal(evalJS('state.profiles[0].payload.adjustment.price'),-5);
 ids.save.onclick();
 const saved=await output.get('REYNA-portafolio.json').text();
 const raw=JSON.parse(saved);
 assert.equal(raw.version,3);assert.equal(raw.savedProfiles.length,2);
 const fresh=setup();await reopenContent(fresh,saved);
 assert.match(fresh.ids.notice.textContent,/correctamente/);
 assert.equal(fresh.evalJS('JSON.stringify(state.profiles)'),evalJS('JSON.stringify(state.profiles)'));
 assert.equal(fresh.evalJS('state.adjustment.price'),13);
 assert.equal(fresh.evalJS('state.profileOrigin'),'V001');
 assert.equal(fresh.evalJS('state.selectedRevision'),'R002');
 if(process.env.REYNA_PROFILE_EXPORT_DIR)fs.writeFileSync(path.join(process.env.REYNA_PROFILE_EXPORT_DIR,'R05_Portafolio_Ejemplo.json'),saved);
});
test('R05 rejects duplicates, dissimilar versions, tampered loads and replacement of active portfolios',async()=>{
 const x=setup(),{ids,evalJS,output}=x;
 await ids.demo.onclick();snap(x,'Presupuesto Válido');
 const first=evalJS('JSON.stringify(state.profiles)');
 snap(x,'  presupuesto válido  ');
 assert.match(ids.notice.textContent,/Ya existe/);
 assert.equal(evalJS('JSON.stringify(state.profiles)'),first);
 evalJS(`(()=>{
  const d=JSON.parse(JSON.stringify(DEMO));
  d.Plan.slice(1).forEach(r=>r[0]='2028'+r[0].slice(4));
  load(d,'Año distinto');
 })()`);
 snap(x,'Otro año');
 compareProfiles(x,'V001','V002');
 assert.match(ids.notice.textContent,/mismo caso, producto, moneda y año/);
 compareProfiles(x,'V001','V001');
 assert.match(ids.notice.textContent,/dos versiones completas distintas/);
 evalJS(`(()=>{
  const d=JSON.parse(JSON.stringify(DEMO));d.Empresa.find(r=>r[0]==='producto')[1]='Otra caja simulada';
  load(d,'Producto alterno');
 })()`);
 snap(x,'Otro producto');
 compareProfiles(x,'V001','V003');
 assert.match(ids.notice.textContent,/mismo caso, producto, moneda y año/);
 ids.save.onclick();
 const raw=JSON.parse(await output.get('REYNA-portafolio.json').text());
 const before=evalJS('JSON.stringify([state.data,state.profiles,state.profileOrigin])');
 for(const [edit,pattern] of [
  [r=>r.savedProfiles[1].id='V001',/identificadores incorrectos o duplicados/],
  [r=>r.savedProfiles[1].name=r.savedProfiles[0].name,/Ya existe ese nombre/],
  [r=>r.savedProfiles[1].payload.tables.Plan[1][3]=-1,/entero no negativo/],
  [r=>r.working.tables=null,/No se encontraron datos/],
  [r=>r.profileOrigin='V777',/origen.*no existe/],
  [r=>r.savedProfiles[1].name='Otro portafolio',/No se reemplazó/]
 ]){
  const edited=JSON.parse(JSON.stringify(raw));edit(edited);
  await reopenContent(x,JSON.stringify(edited));
  assert.match(ids.notice.textContent,pattern);
  assert.equal(evalJS('JSON.stringify([state.data,state.profiles,state.profileOrigin])'),before);
 }
 const genuine=fs.readFileSync(path.join(__dirname,'fixtures','RESPALDO_REV2_Q1_ORIGINAL.json'));
 await reopenContent(x,genuine);
 assert.match(ids.notice.textContent,/correctamente/);
 assert.equal(evalJS('state.profiles.length'),3);
 assert.equal(evalJS('state.profileOrigin'),null);
 assert.equal(evalJS('state.revision.sales'),42000);
});

const {webcrypto}=require('node:crypto');
const oracle=JSON.parse(fs.readFileSync(path.join(here,'ESPERADO_R06.json'),'utf8'));
const closed=JSON.parse(fs.readFileSync(path.join(here,'CIERRE_T1_R06.json'),'utf8'));
const exactCloseXlsx=path.join(here,'CIERRE_T1_R06.xlsx');
async function r06SampleXlsx(x,body){
 const workbook=x.evalJS(`(()=>{
 const raw=${JSON.stringify(body)}, meta=[['clave','valor'],...Object.entries(raw.identity),['corte',raw.cutoff],['base_sha256',raw.base_sha256],['source_close_sha256',raw.source_close_sha256]];
 const keys=['period',...R06_INPUT]; const rows=[keys,...raw.actuals.map(r=>keys.map(k=>k==='period'?r[k]:Number(r[k])))];
 return excelBook([['ControlR06',meta],['CierreCompleto',rows]]);
 })()`);
 return Buffer.from(await workbook.arrayBuffer());
}
async function r06Prepare(){
 const x=setup();const {ids}=x;
 await ids.xlsx.onchange({target:{files:[file(fs.readFileSync(fixture),'05_Carga.xlsx')]}});
 assert.equal(x.evalJS('state.r06BaseFileSha'),closed.base_sha256);
 ids['simGo'].onclick();
 return x;
}
test('R06 Excel closes T1; 648 cells match independent Decimal oracle, 12 balances and both exports',async()=>{
 const x=await r06Prepare(),{ids,evalJS,output}=x;
 const before=evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles])');
 const transferable=await r06SampleXlsx(x,closed);
 if(process.env.REYNA_STAGE_R06==='1')fs.writeFileSync(exactCloseXlsx,transferable);
 await ids['r06-close'].onchange({target:{files:[file(transferable,'CIERRE_T1_R06.xlsx')]}});
 assert.match(ids.notice.textContent,/Pronóstico integral calculado/);
 assert.equal(ids['r06-actions'].hidden,false);
 const work=evalJS('state.rolling');
 assert.ok(Object.isFrozen(work));assert.equal(work.revised[3].openingCash,7886);
 assert.equal(evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles])'),before);
 ids['r06-export-json'].onclick();
 const tape=await output.get('R06_Comparativo_Auditoria.json').text();
 const exported=JSON.parse(tape);
 let count=0;
 for(const section of ['base','revised']){
  assert.equal(exported[section].length,12);
  for(let i=0;i<12;i++)for(const [k,v] of Object.entries(oracle[section][i])){
   if(k==='period'||k==='origin')assert.equal(exported[section][i][k],v);
   else{assert.equal(exported[section][i][k],Number(v),[section,i+1,k].join('/'));count++;}
  }
 }
 assert.equal(count,648);
 const content=await (output.delete('R06_Base_vs_Revisado.xlsx'),ids['r06-export'].onclick(),output.get('R06_Base_vs_Revisado.xlsx')).arrayBuffer();
 const book=Buffer.from(content);
 if(process.env.REYNA_STAGE_R06==='1'){
  fs.writeFileSync(path.join(here,'R06_Base_vs_Revisado.xlsx'),book);
  fs.writeFileSync(path.join(here,'R06_Comparativo_Auditoria.json'),tape);
 }
 const check=spawnSync('python',['-c',`
import sys,io,json
from openpyxl import load_workbook
book=load_workbook(io.BytesIO(sys.stdin.buffer.read()),data_only=True)
assert book.sheetnames==['Ficha','Resultados','Caja','Balance']
b=json.load(open(sys.argv[1]))
for name,fields in [('Resultados', ['sales','cogs','gross','admin','selling','finance','pretax','tax','profit']),('Caja',['openingCash','collections','supplier','labor','cifCash','operations','capex','cash']),('Balance',['fixed','ar','ap','debt','equity','units','inventory','assets','liabEquity','gap'])]:
 rows=list(book[name].values)[1:]
 assert len(rows)==len(fields)*12
 for i in range(12):
  for j,key in enumerate(fields):
   r=rows[i*len(fields)+j]
   assert r[0]==b['base'][i]['period'] and r[1]==('Cierre sintético T1' if i<3 else 'Pronóstico desde cierre')
   assert float(r[4])==float(b['base'][i][key]) and float(r[5])==float(b['revised'][i][key])
   assert abs(r[6]-(r[5]-r[4]))<0.000001
print('324 filas XLSX verificadas')
 `,path.join(here,'ESPERADO_R06.json')],{input:book,encoding:'utf8'});
 assert.equal(check.status,0,check.stderr);
});
test('R06 JSON partial, tampered origins, incomplete and unbalanced periods are rejected atomically',async()=>{
 const x=await r06Prepare(),{ids,evalJS}=x;
 await ids['r06-close'].onchange({target:{files:[file(JSON.stringify(closed),'cierre.json')]}});
 assert.match(ids.notice.textContent,/calculado/);
 const get=()=>evalJS('JSON.stringify([state.data,state.base,state.scenario,state.rolling,state.revisions,state.profiles])');
 const before=get();
 const cases=[
   [c=>{c.identity.nombre='OTRA DEMO';},/distintos/],
   [c=>{c.base_sha256='0'.repeat(64);},/huella del Excel/],
   [c=>{c.source_close_sha256=';;';},/huella de origen/],
   [c=>{c.cutoff='2027-06';},/corte/],
   [c=>{c.actuals.pop();},/enero, febrero y marzo/],
   [c=>{c.actuals[1].period='2027-01';},/duplicados/],
   [c=>{delete c.actuals[0].cash;},/falta.*Caja final/],
   [c=>{c.actuals[1].equity='0';},/no concilia activo/],
   [c=>{c.actuals[1].collections='1';},/no concilia flujo/],
   [c=>{c.actuals[1].mp='1';},/no concilia cuentas por pagar/],
   [c=>{c.actuals[1].depreciation='1';},/no concilia activo fijo/],
   [c=>{c.actuals[1].units='111';},/no concilian las unidades/]
 ];
 for(const [change,error] of cases){
  const c=structuredClone(closed);change(c);
  await ids['r06-close'].onchange({target:{files:[file(JSON.stringify(c),'invalido.json')]}});
  assert.match(ids.notice.textContent,error);
  assert.equal(get(),before);
 }
 const prior=fs.readFileSync(path.join(__dirname,'fixtures','actual_close','Cierre_Real_ENVAPACK.xlsx'));
 await ids['r06-close'].onchange({target:{files:[file(prior,'Cierre_Real_ENVAPACK.xlsx')]}});
 assert.match(ids.notice.textContent,/no contiene cierre completo/i);assert.equal(get(),before);
 await ids['actual-xlsx'].onchange({target:{files:[file(prior,'Cierre_Real_ENVAPACK.xlsx')]}});
 assert.match(ids.notice.textContent,/Acumulados reales rellenados/);
 assert.equal(Number(ids['actual-sales'].value),42000);
 assert.equal(Number(ids['actual-cogs'].value),30000);
 assert.equal(get(),before);
 // The genuine embedded Excel clears stale views; a mismatched hash still fails.
 await ids.demo.onclick();
 assert.equal(evalJS('state.rolling'),null);
 const wrongBase={...closed,base_sha256:'0'.repeat(64)};
 await ids['r06-close'].onchange({target:{files:[file(JSON.stringify(wrongBase),'cierre.json')]}});
 assert.match(ids.notice.textContent,/huella del Excel/);
 assert.equal(evalJS('state.rolling'),null);
 await ids['r06-close'].onchange({target:{files:[file(JSON.stringify(closed),'cierre.json')]}});
 assert.match(ids.notice.textContent,/Pronóstico integral calculado/);
 assert.equal(evalJS('state.rolling.cutoff'),'2027-03');
});

test('R07 actual plan XLSX: six pools, independent figures, split changes only lot allocation, persisted across reopen',async()=>{
 const x=await r06Prepare(),{ids,evalJS,output}=x;
 await ids['r06-close'].onchange({target:{files:[file(fs.readFileSync(exactCloseXlsx),'CIERRE_T1_R06.xlsx')]}});
 const baseline=evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.rolling])');
 ids['abc-demo'].onclick();ids.abc.onsubmit({preventDefault(){}});
 assert.match(ids.notice.textContent,/gastos del período no entraron/);
 const result=evalJS('state.lotAllocation.trace');
 assert.equal(result.activities.length,6);
 nearly(result.production,9550);nearly(result.periodCost,1100);nearly(result.analytic,10650);
 nearly(result.budget.inventory,904.54545454545);nearly(result.budget.cogs,9045.45454545454);nearly(result.budget.profit,3398.181818181818);
 nearly(result.lots[0].production,5098.904761904762);nearly(result.lots[1].production,4451.095238095238);
 nearly(result.lots[0].admin,490);nearly(result.lots[0].selling,90);nearly(result.lots[0].finance,58.333333333333);nearly(result.lots[1].finance,41.666666666667);
 assert.equal(evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.rolling])'),baseline);
 ids['r07-export'].onclick();
 const filename='R07_Costeo_Actividades_2027-01.xlsx';
 const bytes=Buffer.from(await output.get(filename).arrayBuffer());
 const external=spawnSync('python',[path.join(__dirname,'verify-r07-export.py')],{input:bytes,encoding:'utf8'});
 assert.equal(external.status,0,external.stderr);
 if(process.env.REYNA_R07_EXPORT==='1')fs.writeFileSync(path.join(here,filename),bytes);
 ids['abc-cut-a'].value='80';ids.abc.onsubmit({preventDefault(){}});
 nearly(evalJS('state.lotAllocation.trace.lots[0].production'),4998.904761904762);
 nearly(evalJS('state.lotAllocation.trace.production'),9550);
 ids['r07-admin-a'].value='0';ids.abc.onsubmit({preventDefault(){}});
 nearly(evalJS('state.lotAllocation.trace.lots[0].admin'),0);
 nearly(evalJS('state.lotAllocation.trace.lots[1].admin'),700);
 const last=evalJS('JSON.stringify(state.lotAllocation)');
 for(const [id,value,pattern] of [
  ['r07-admin-b','0',/no hay consumo/],
  ['r07-admin-b','',/Documentos administrativos B/],
  ['r07-admin-b','-1',/Documentos administrativos B/],
  ['r07-sales-a','0.5',/entero/],
  ['r07-admin-b','10000000001',/Documentos administrativos B/],
  ['abc-units','1050',/Cada lote/],
 ]){
  const v=ids[id].value;ids[id].value=value;
  ids.abc.onsubmit({preventDefault(){}});
  assert.match(ids.notice.textContent,pattern);
  assert.equal(evalJS('JSON.stringify(state.lotAllocation)'),last);
  assert.equal(evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.rolling])'),baseline);
  ids[id].value=v;
 }
 ids.period.selectedIndex=1;ids.period.onchange();assert.equal(ids['r07-export'].disabled,true);
 ids.period.selectedIndex=0;ids.period.onchange();assert.equal(ids['r07-export'].disabled,false);
 assert.equal(ids['r07-admin-a'].value,0);
 ids.save.onclick();
 const copy=setup(), saved=await output.get('REYNA-respaldo.json').text();
 await copy.ids.reopen.onchange({target:{files:[file(saved,'respaldo.json')]}});
 assert.equal(copy.evalJS('JSON.stringify(state.lotAllocation)'),last);
 const broken=JSON.parse(saved);broken.lot.inputs.r07.adminB=0;
 const before=copy.evalJS('JSON.stringify([state.base,state.lotAllocation,state.profiles])');
 await copy.ids.reopen.onchange({target:{files:[file(JSON.stringify(broken),'respaldo-danado.json')]}});
 assert.match(copy.ids.notice.textContent,/no hay consumo/);
 assert.equal(copy.evalJS('JSON.stringify([state.base,state.lotAllocation,state.profiles])'),before);
});
test('R07 standalone backup cannot add duplicate cost; missing optional analytical drivers preserves legacy use and compatibility',async()=>{
 const x=setup(),{ids,evalJS,output}=x;
 await ids.demo.onclick();
 ids['abc-demo'].onclick();
 for(const id of ['r07-admin-a','r07-admin-b','r07-sales-a','r07-sales-b','r07-capital-a','r07-capital-b'])ids[id].value='';
 ids.abc.onsubmit({preventDefault(){}});
 assert.equal(evalJS('state.lotAllocation.trace'),null);
 assert.equal(ids['r07-export'].disabled,true);
 ids.save.onclick();
 const saved=JSON.parse(await output.get('REYNA-respaldo.json').text());
 assert.ok(!('r07'in saved.lot.inputs));
 assert.throws(()=>evalJS('prepareLotView(state.base[0],{...state.lotAllocation.inputs,r07:{...R07_DEMO,injected:99}})'),/seis inductores/);
});

const r08Oracle=JSON.parse(fs.readFileSync(path.join(here,'R08_ESPERADOS.json'),'utf8'));
test('R08 actual XLSX: 3 annual cases, 36 monthly policy rows, DuPont, bridge and printable Excel match independent Decimal oracle',async()=>{
 const x=await r06Prepare(),{ids,evalJS,output}=x;
 await ids['r06-close'].onchange({target:{files:[file(fs.readFileSync(exactCloseXlsx),'CIERRE_T1_R06.xlsx')]}});
 const before=evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.lotAllocation,state.rolling])');
 const frozenHash=require('node:crypto').createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');
 assert.equal(frozenHash,r08Oracle.sha.xlsx);
 assert.equal(ids['r08-export'].disabled,true);assert.equal(ids['r08-print'].disabled,true);
 ids['r08-volume'].value='0';ids['r08-form'].onsubmit({preventDefault(){}});
 const report=evalJS('r08Current');
 assert.equal(report.cases.length,3);
 assert.equal(report.volume,0);
 assert.match(report.recommendation,/No elevar ningún escenario.*Optimista/);
 assert.ok(report.cases.every(c=>!c.eligible&&c.monthly.length===12));
 const cols={sales:'totals.sales',profit:'totals.profit',cash:'totals.cash',margin:'totals.margin',avg_assets:'dup.avgAssets',avg_equity:'dup.avgEquity',turnover:'dup.turnover',multiplier:'dup.multiplier',roe:'dup.roe',check:'dup.gap'};
 for(const expected of r08Oracle.cases.filter(x=>x.scope==='Año')){
  const c=report.cases.find(x=>x.name===expected.case);
  for(const [key,fn] of Object.entries(cols))nearly(fn.split('.').reduce((o,k)=>o[k],c),Number(expected[key]));
  nearly(c.dup.product,c.dup.roe);
  assert.equal(c.monthly.filter(m=>m.margin!==null&&m.margin<m.minMargin).map(m=>m.period).join(','),expected.margin_months.join(','));
  assert.equal(c.monthly.filter(m=>m.issues.includes('CIF superior al tope')).map(m=>m.period).join(','),expected.cif_months.join(','));
  assert.equal(c.monthly.filter(m=>m.issues.includes('Caja final negativa')).map(m=>m.period).join(','),expected.cash_months.join(','));
  assert.equal(c.counts.material,0);nearly(c.minCash.cash,Number(expected.min_cash));assert.equal(c.minCash.period,expected.min_period);
  for(const k of ['sales','profit','cash'])nearly(c.bridge.reconciliation[k],0);
 }
 for(const r of r08Oracle.bridge.filter(x=>x.scope==='Año'&&x.case!=='Control volumen/precio')){
  const row=report.cases.find(c=>c.name===r.case).bridge.steps.find(x=>x.step===r.driver);
  for(const k of ['sales','profit','cash'])nearly(row.change[k],Number(r[k]));
 }
 const january=report.cases.map(c=>c.monthly[0]);
 for(const e of r08Oracle.cases.filter(x=>x.scope==='Enero')){
  const p=report.cases.findIndex(c=>c.name===e.case);for(const k of ['sales','profit','cash','margin'])nearly(january[p][k],Number(e[k]));
 }
 assert.equal(ids['r08-export'].disabled,false);assert.equal(ids['r08-print'].disabled,false);
 evalJS('window.print=()=>{document.body.dataset.printAssert=document.body.dataset.printR08}');
 ids['r08-print'].onclick();assert.equal(evalJS('document.body.dataset.printAssert'),'1');assert.equal(evalJS('document.body.dataset.printR08'),undefined);
 ids['r08-export'].onclick();const filename='R08_Informe_Decision_2027.xlsx';
 const bytes=Buffer.from(await output.get(filename).arrayBuffer());const side=spawnSync('python',[path.join(__dirname,'verify-r08-export.py')],{input:bytes,encoding:'utf8'});
 assert.equal(side.status,0,side.stderr);if(process.env.REYNA_R08_EXPORT==='1')fs.writeFileSync(path.join(here,filename),bytes);
 assert.equal(evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.lotAllocation,state.rolling])'),before);
});
test('R08 applies volume then price including interaction; rejects invalid controls and distinguishes no-sales metrics',async()=>{
 const x=await r06Prepare(),{ids,evalJS,output}=x;
 const before=evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.lotAllocation])');
 ids['r08-volume'].value='10';ids['r08-volume'].oninput();ids['r08-form'].onsubmit({preventDefault(){}});
 const positive=evalJS('r08Current.cases.find(c=>c.name==="Optimista")');
 const ex=r08Oracle.interaction.find(x=>x.case==='Control volumen/precio'&&x.scope==='Año');
 for(const [name,amount] of [['Volumen',Number(ex.vol)],['Precio',Number(ex.price)+Number(ex.interaction)]]){
  nearly(positive.bridge.steps.find(r=>r.step===name).change.sales,amount);
 }
 nearly(positive.totals.sales-220970,Number(ex.total));
 assert.equal(positive.monthly[0].sold,1100);assert.equal(positive.monthly[0].made,1150);
 assert.equal(evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.lotAllocation])'),before);
 for(const v of ['-30.1','50.1','']){
  ids['r08-volume'].value=v;ids['r08-volume'].oninput();ids['r08-form'].onsubmit({preventDefault(){}});
  assert.equal(evalJS('r08Current'),null);
  assert.equal(ids['r08-export'].disabled,true);assert.equal(ids['r08-print'].disabled,true);
  assert.match(ids.notice.textContent,/−30 % y \+50 %/);
 }
 const noSales=evalJS('r08DuPont(state.base.map(row=>({...row,sales:0})),state.data.opening)');
 assert.equal(noSales.margin,null);assert.equal(noSales.product,null);assert.equal(noSales.gap,null);
 const exactLimit=evalJS('r08Month({margin:.20,cif:2500,cash:0},state.data.policy,10)');
 assert.equal(exactLimit.issues.length,0);
 const roundingCif=evalJS('r08Month({margin:.20,cif:2500.004,cash:0},state.data.policy,10)');
 assert.equal(roundingCif.issues.length,0);
 const gap=evalJS('r08Month({margin:.1999,cif:2500.006,cash:-1},state.data.policy,10.1)');
 assert.equal(gap.issues.length,4);
 const hypothetical=evalJS('r08Report({...state.data,policy:{margen_minimo:.2,cif_max_s:10000,alza_mp_max:.1}},state.base,0)');
 assert.match(hypothetical.recommendation,/Elevar Optimista a revisión.*antes de aprobar/);
 assert.ok(hypothetical.cases.find(x=>x.name==='Optimista').eligible);
 assert.equal(hypothetical.cases.find(x=>x.name==='Pesimista').eligible,false);
 ids['r08-export'].onclick();assert.equal(output.size,0);
});

test('R10 ABC: template traces resources through activities, separates expense classes and reconciles exact January ledger',async()=>{
 const x=await r06Prepare(),{ids,evalJS,output}=x;
 const before=evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.lotAllocation,state.rolling])');
 ids['r10-ab-period'].value='0';ids['r10-ab-seed'].value='271828';ids['r10-ab-cases'].value='500';
 ids['r10-ab-exposure'].value='40';ids['r10-ab-floor'].value='4193.64';
 ids['r10-ab-form'].onsubmit({preventDefault(){}});
 assert.match(ids.notice.textContent,/Reparto conciliado/);
 const r=evalJS('r10AbCurrent.records'),risk=evalJS('r10AbCurrent.risk');
 assert.equal(r.lots[0].units,577);assert.equal(r.lots[1].units,473);
 nearly(r.lots[0].made,5098.9047619047615);nearly(r.lots[1].made,4451.0952380952385);
 nearly(r.lots[0].periodCost,638.3333333333333);nearly(r.lots[1].periodCost,461.6666666666667);
 assert.equal(r.crossChecks.length,9);
 for(const [_,v,ref] of r.crossChecks)nearly(v,ref);
 nearly(r.pnl.at(-1)[2],3398.181818181818);
 assert.ok(risk.holdoutMAE>=0);assert.ok(risk.belowCash>0&&risk.belowCash<500);assert.ok(risk.maxGap<.005);
 assert.ok(risk.intervals.every(p=>p.p10<=p.p50&&p.p50<=p.p90));
 ids['r10-ab-export'].onclick();
 const name='REYNA_ABC_Riesgo_2027-01.xlsx';
 const bytes=Buffer.from(await output.get(name).arrayBuffer());
 const p=spawnSync('python',[path.join(__dirname,'verify-r10-abc.py'),fixture],{input:bytes,encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
 if(process.env.REYNA_R10_ABC_EXPORT==='1')fs.writeFileSync(path.join(here,name),bytes);
 const template=JSON.parse(evalJS('JSON.stringify(R10_AB_DEFAULT)'));
 template.recursos[0].reparto=[{actividad:'CORTE',pct:60},{actividad:'ARMADO',pct:40}];
 ids['r10-ab-config'].value=JSON.stringify(template);
 ids['r10-ab-config'].oninput();assert.equal(ids['r10-ab-export'].disabled,true);
 ids['r10-ab-form'].onsubmit({preventDefault(){}});
 const changed=evalJS('r10AbCurrent.records');
 nearly(changed.resources[0].value,600);nearly(changed.resources[1].value,400);
 nearly(changed.activities.find(a=>a.id==='ARMADO').value,1400);
 assert.notEqual(changed.lots[0].made,r.lots[0].made);
 nearly(changed.lots[0].made+changed.lots[1].made,9550);
 nearly(changed.pnl.at(-1)[2],r.pnl.at(-1)[2]);
 assert.equal(evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.lotAllocation,state.rolling])'),before);
});
test('R10 stochastic output is seed-reproducible, zero-dispersion conserves baseline; genuine CIF movement reaches statements and balances',async()=>{
 const x=await r06Prepare(),{evalJS}=x;
 const run='r10AbRisk(state.data,state.base,{seed:271828,count:100,exposure:40,cashFloor:4193.6})';
 assert.equal(evalJS('JSON.stringify('+run+'.samples)'),evalJS('JSON.stringify('+run+'.samples)'));
 assert.notEqual(evalJS('JSON.stringify('+run+'.samples)'),evalJS('JSON.stringify('+run.replace('271828','271829')+'.samples)'));
 const zero=evalJS('r10AbRisk(state.data,state.base,{seed:0,count:100,exposure:0,cashFloor:0})');
 for(const p of zero.intervals)for(const u of ['p10','p50','p90'])nearly(p[u],p.original);
 const changed=evalJS('(()=>{const p={...state.data,plan:state.data.plan.map((row,i)=>i?row:{...row,cif_corte_s:row.cif_corte_s+100})};return budget(p)[0]})()');
 const base=evalJS('state.base[0]');
 nearly(changed.productionCost-base.productionCost,100);nearly(changed.cogs-base.cogs,1000/11);
 nearly(changed.inventory-base.inventory,100/11);nearly(changed.profit-base.profit,-700/11);
 nearly(changed.cash-base.cash,-800/11);nearly(changed.assets-base.assets,-700/11);nearly(changed.equity-base.equity,-700/11);
 nearly(changed.diff,0);nearly(base.productionCost,9550);nearly(base.cash,4193.636363636363);
 assert.throws(()=>evalJS('r10AbRisk({...state.data,history:[]},state.base,{seed:0,count:100,exposure:40,cashFloor:0})'),/seis observaciones/);
});
test('R10 rejects invalid percentages, duplicated or crossed pools, missing consumption and uncalibrated history without mutation',async()=>{
 const x=await r06Prepare(),{ids,evalJS}=x;
 for(const [id,k] of [['r10-ab-period','0'],['r10-ab-seed','0'],['r10-ab-cases','100'],['r10-ab-exposure','40'],['r10-ab-floor','0']])ids[id].value=k;
 const d=evalJS('JSON.stringify(state.base)');
 const defaultT=evalJS('JSON.stringify(R10_AB_DEFAULT)');
 for(const [change,pattern] of [
  [x=>x.recursos[0].reparto[0].pct=99,/sumar 100%/],
  [x=>x.recursos[1].id=x.recursos[0].id,/repetida/],
  [x=>x.recursos[0].reparto[0].actividad='CONTROL',/no se permite cruzar/],
  [x=>{x.actividades[0].a=0;x.actividades[0].b=0;},/sin consumo/],
  [x=>x.loteA_pct=100,/Participación/]
 ]){
  const cfg=JSON.parse(defaultT);change(cfg);
  ids['r10-ab-config'].value=JSON.stringify(cfg);ids['r10-ab-form'].onsubmit({preventDefault(){}});
  assert.match(ids.notice.textContent,pattern);
  assert.equal(ids['r10-ab-export'].disabled,true);
  assert.equal(evalJS('JSON.stringify(state.base)'),d);
 }
 ids['r10-ab-config'].value='{';ids['r10-ab-form'].onsubmit({preventDefault(){}});
 assert.match(ids.notice.textContent,/no es un JSON válido/);
});

const qf=path.join(here,'fixtures_r10q');
const r11Expected=JSON.parse(fs.readFileSync(path.join(qf,'ESPERADOS_R10Q.json'),'utf8'));
const qload=k=>JSON.parse(fs.readFileSync(path.join(qf,'CIERRE_'+k+'.json'),'utf8'));
function qopen(x,payload,name='cierre.json'){
 return x.ids['r10q-file'].onchange({target:{files:[file(typeof payload==='object'&&!Buffer.isBuffer(payload)?JSON.stringify(payload):payload,name)]}});
}
function qCompare(x,key){
 const want=r11Expected[key],got=x.evalJS('r10qActive');
 assert.equal(got.close.revised.length,12);
 assert.equal(got.annual.length,3);
 let n=0;
 for(const [g,w] of [[got.close.revised,want.months],[got.close.base,want.base],[got.annual,want.annual]]){
  for(let i=0;i<w.length;i++)for(const [k,v] of Object.entries(w[i])){
   if(k==='period'||k==='origin'||k==='year')assert.equal(g[i][k],v);
   else assert.ok(Math.abs(g[i][k]-Number(v))<.005001,[key,i,k,g[i][k],v].join(' | '));
   n++;
  }
 }
 return n;
}
async function qWorkbook(x,raw){
 const f=x.evalJS('(()=>{const b='+JSON.stringify(raw)+
  ';const meta=[["clave","valor"],...Object.entries(b.identity),["corte",b.cutoff],["base_sha256",b.base_sha256],["source_close_sha256",b.source_close_sha256]];'+
  'const keys=["period",...R06_INPUT];return excelBook([["ControlR06",meta],["CierreCompleto",[keys,...b.actuals.map(r=>keys.map(k=>k==="period"?r[k]:Number(r[k])))]]]);})()');
 return Buffer.from(await f.arrayBuffer());
}
test('R11 T1 to T4, preserves actuals and crosses three years; exact independent monthly/annual and export agreement',async()=>{
 const x=await r06Prepare(),ids=x.ids; 
 const original=x.evalJS('JSON.stringify([state.data,state.scenario,state.base,state.profiles,state.revisions,state.rolling,state.r08Report])');
 let comparisons=0; let prior=[];
 for(const key of ['T1','T2','T3','T4']){
  const body=qload(key);
  const wb=await qWorkbook(x,body);
  if(process.env.REYNA_STAGE_R11==='1')fs.writeFileSync(path.join(qf,'CIERRE_'+key+'.xlsx'),wb);
  await qopen(x,wb,'CIERRE_'+key+'.xlsx');
  assert.equal(ids['r10q-status'].dataset.error,'false',ids['r10q-status'].textContent);
  comparisons+=qCompare(x,key);
  const now=JSON.parse(x.evalJS('JSON.stringify(r10qActive.close.entries)'));
  assert.deepEqual(now.slice(0,prior.length),prior);
  prior=now;
  assert.equal(x.evalJS('JSON.stringify([state.data,state.scenario,state.base,state.profiles,state.revisions,state.rolling,state.r08Report])'),original);
  const keyMonthIndex=key==='T1'?4:12; ids['r10q-variance-month'].value=String(keyMonthIndex);ids['r10q-variance-month'].onchange();
  const capex=x.evalJS('r10qVariance(r10qActive.close,'+(keyMonthIndex-1)+','+keyMonthIndex+').at(-1)');
  if(key==='T1'){
   assert.equal(capex.observed,null);assert.equal(capex.delta,null);assert.equal(capex.rate,null);
   assert.match(ids['r10q-variance'].querySelector('td').textContent,/Plan|S\//);
  }else if(key==='T4'){assert.equal(capex.rate,null);}
  const carry=x.evalJS('[r10qActive.close.december.cash,...r10qActive.annual.map(q=>q.cash)]');
  const start=x.evalJS('r10qActive.annual.map(q=>q.openingCash)');
  assert.deepEqual(Array.from(carry).slice(0,3),Array.from(start));
 }
 assert.equal(x.evalJS('r10qActive.close.revised.every(r=>r.origin==="CIERRE_SINTETICO")'),true);
 ids['r10q-rates-units'].value='5';ids['r10q-rates-price'].value='-2';ids['r10q-rates-mp'].value='8';
 ids['r10q-rate-form'].onsubmit({preventDefault(){}});
 assert.equal(ids['r10q-status'].dataset.error,'false',ids['r10q-status'].textContent);
 comparisons+=qCompare(x,'T4_CAMBIO');
 assert.ok(comparisons>3000);
 const memo=x.evalJS('JSON.stringify(r10qActive)');
 ids['r10q-rates-mp'].value='51';ids['r10q-rate-form'].onsubmit({preventDefault(){}});
 assert.equal(ids['r10q-status'].dataset.error,'true');
 assert.equal(x.evalJS('JSON.stringify(r10qActive)'),memo);
 ids['r10q-export'].onclick();const got=Buffer.from(await x.output.get('R11_Cierres_y_Pronostico.xlsx').arrayBuffer());
 if(process.env.REYNA_STAGE_R11==='1')fs.writeFileSync(path.join(here,'R11_Cierres_y_Pronostico.xlsx'),got);
 const check=spawnSync('python',['-c',[
  'from openpyxl import load_workbook','import sys,io',
  'w=load_workbook(io.BytesIO(sys.stdin.buffer.read()),data_only=True)',
  'assert w.sheetnames==["Ficha","Meses","Tres años","Desvios rubros","Historico","Ref historica unitaria","Cortes"]',
  'assert w["Meses"].max_row==25 and w["Cortes"].max_row==5 and w["Tres años"].max_row==4',
  'rows=list(w["Desvios rubros"].values); assert any(r[-1]=="n/a" for r in rows)',
  'assert all(abs(y[-1])<0.000001 for y in list(w["Tres años"].values)[1:])'
 ].join('\n')],{input:got,encoding:'utf8'});
 if(check.status!==0)throw new Error(check.stderr);
 console.log('R11 comparaciones mensuales/anuales (datos e identificadores):',comparisons);
});
test('R11 rejects duplicate, old, skipped, missing, unbalanced, changed prior and incompatible closes atomically',async()=>{
 const x=await r06Prepare(),ids=x.ids;
 await qopen(x,qload('T1'));
 const current=()=>x.evalJS('JSON.stringify([r10qActive,state.data,state.base,state.scenario,state.profiles,state.revisions,state.rolling])');
 const before=current();
 const variants=[
  [qload('T1'),/ya existe/],[qload('T3'),/No saltes/],
  [qload('T2'),/no coinciden/,r=>r.identity.moneda='USD'],
  [qload('T2'),/huella del Excel/,r=>r.base_sha256='0'.repeat(64)],
  [qload('T2'),/saltos/,r=>r.actuals.splice(4,1)],
  [qload('T2'),/duplicados/,r=>r.actuals[4].period=r.actuals[3].period],
  [qload('T2'),/falta/,r=>delete r.actuals[5].ar],
  [qload('T2'),/no concilia/,r=>r.actuals[5].cash='0'],
  [qload('T2'),/modifica un cierre/,r=>{
   r.actuals[0].sales='14001';r.actuals[0].ar=String(Number(r.actuals[0].ar)+1);r.actuals[0].equity=String(Number(r.actuals[0].equity)+1);
  }],
  [qload('T2'),/Corte inválido/,r=>r.cutoff='2028-06']
 ];
 for(const [r,error,edit] of variants){if(edit)edit(r);await qopen(x,r);assert.match(ids['r10q-status'].textContent,error);assert.equal(current(),before);}
 await qopen(x,qload('T2'));
 const t2=current();await qopen(x,qload('T1'));
 assert.match(ids['r10q-status'].textContent,/anterior/);assert.equal(current(),t2);
 await ids.demo.onclick();assert.equal(x.evalJS('r10qActive===null'),true);
 await qopen(x,{...qload('T2'),base_sha256:'0'.repeat(64)});assert.match(ids['r10q-status'].textContent,/huella del Excel original/);
 assert.equal(x.evalJS('r10qActive===null'),true);
 await qopen(x,qload('T2'));assert.equal(x.evalJS('r10qActive.close.cutoff'),'2027-06');
});
test('R11 perturbations separate cash/cost and working capital: collection is not sales; CIF not counted twice',async()=>{
 const x=await r06Prepare();
 await qopen(x,qload('T1'));
 await qopen(x,qload('T2_COBRO'));
 assert.ok(qCompare(x,'T2_COBRO')>600);
 const s=r11Expected.T2.months,c=x.evalJS('r10qActive.close.revised');
 assert.ok(Math.abs(c[5].cash-Number(s[5].cash)-100)<.005001);
 assert.ok(Math.abs(c[5].ar-Number(s[5].ar)+100)<.005001);
 assert.equal(c[5].sales,Number(s[5].sales));
 assert.ok(Math.abs(c[6].openingCash-Number(s[6].openingCash)-100)<.005001);
 assert.ok(Math.abs(c[6].cash-Number(s[6].cash))<.005001);
 const y=await r06Prepare();await qopen(y,qload('T1'));await qopen(y,qload('T2'));await qopen(y,qload('T3_CIF'));
 assert.ok(qCompare(y,'T3_CIF')>600);
 const t=y.evalJS('r10qActive.close.revised[8]'),z=r11Expected.T3.months[8];
 assert.equal(t.profit,Number(z.profit));assert.equal(t.cogs,Number(z.cogs));
 assert.ok(Math.abs(t.cash-Number(z.cash)+100)<.005001);
 assert.ok(Math.abs(t.inventory-Number(z.inventory)-100)<.005001);
 assert.ok(Math.abs(t.assets-Number(z.assets))<.005001);
 const rub=y.evalJS('r10qVariance(r10qActive.close,8,9).find(r=>r.field==="cifCash")');
 assert.equal(rub.delta,rub.observed-rub.expected);assert.equal(rub.rate,rub.delta/Math.abs(rub.expected));
 console.log('R11 perturbaciones: cobro +100 cambia CxC y caja; CIF +100 capitalizado mantiene pronóstico contable separado.');
});

test('Serial R10→R11: reconcile manufacturing vs expenses once, and preserve ABC, risk, R06 and prior histories',async()=>{
 const x=await r06Prepare(),{ids,evalJS,output}=x;
 for(const [key,value] of [['period','0'],['seed','271828'],['cases','500'],['exposure','40'],['floor','4193.64']])ids['r10-ab-'+key].value=value;
 ids['r10-ab-form'].onsubmit({preventDefault(){}});
 assert.match(ids.notice.textContent,/Reparto conciliado/);
 await ids['r06-close'].onchange({target:{files:[file(fs.readFileSync(exactCloseXlsx),'CIERRE_T1_R06.xlsx')]}});
 assert.match(ids.notice.textContent,/Pronóstico integral calculado/);
 saveRevision(x,'Corte de comparación preservado',1,42000,30000);
 snap(x,'Base con R10 y cierre guardado');
 ids['r08-volume'].value='0';ids['r08-form'].onsubmit({preventDefault(){}});
 const preserve=()=>evalJS('JSON.stringify([state.data,state.base,state.scenario,state.revisions,state.profiles,state.lotAllocation,state.rolling,r08Current,r10AbCurrent])');
 const d0=preserve(), abname='REYNA_ABC_Riesgo_2027-01.xlsx';
 ids['r10-ab-export'].onclick();const before=Buffer.from(await output.get(abname).arrayBuffer());
 await qopen(x,qload('T1'));
 const initial=evalJS('r10qActive.close.base[0]'),comp=evalJS('r10qActive.close.revised[0]');
 nearly(initial.productionCost,9550);nearly(initial.overhead,1100);nearly(initial.profit,3398.181818181818);
 nearly(initial.cifCash,2000);nearly(initial.depreciation,200);
 nearly(initial.productionCost,initial.mp+initial.labor+initial.cifCash+initial.depreciation);
 nearly(initial.gross,initial.sales-initial.cogs);
 nearly(initial.pretax,initial.gross-initial.admin-initial.selling-initial.finance);
 nearly(comp.cash,evalJS('state.rolling.revised[0].cash'));
 nearly(comp.profit,evalJS('state.rolling.revised[0].profit'));
 for(const q of ['T2','T3','T4']){
  await qopen(x,qload(q));assert.equal(ids['r10q-status'].dataset.error,'false');
  assert.equal(preserve(),d0,'A previous front mutated: '+q);
 }
 const q4=evalJS('JSON.stringify(r10qActive)');
 ids['r10-ab-export'].onclick();const after=Buffer.from(await output.get(abname).arrayBuffer());
 assert.deepEqual(after,before);
 const matrix=JSON.parse(evalJS('JSON.stringify(R10_AB_DEFAULT)'));
 matrix.recursos[0].reparto=[{actividad:'CORTE',pct:60},{actividad:'ARMADO',pct:40}];
 ids['r10-ab-config'].value=JSON.stringify(matrix);ids['r10-ab-config'].oninput();ids['r10-ab-form'].onsubmit({preventDefault(){}});
 assert.match(ids.notice.textContent,/Reparto conciliado/);
 assert.equal(evalJS('JSON.stringify(r10qActive)'),q4,'ABC redistribution must not become a second cost in R11');
 assert.equal(evalJS('r10qActive.close.history.length'),4);
 assert.equal(evalJS('r10qActive.annual[0].openingCash'),46954.76);
 console.log('Serial R10→R11: export ABC idéntico antes/después de T1–T4; redistribución del recurso no altera cierre ni motor.');
});

const r13FixtureBase=process.env.REYNA_R13_FIXTURE_DIR||path.join(here,'fixtures_r10q');
const r13Prevent={preventDefault(){}};
async function r13Load(x,p,name,to){
 const bin=fs.readFileSync(p);await x.ids[to].onchange({target:{files:[file(bin,name)]}});
}
test('R13 master saves original XLSX + cumulative closes + portafolio and reopens every output exactly in clean session',async()=>{
 const x=setup(),{ids,evalJS,output}=x;
 await r13Load(x,fixture,'05_Carga.xlsx','xlsx');
 const idBefore=evalJS('JSON.stringify(state.base)');
 ids['profile-name'].value='Base';ids['profile-save'].onclick();
 ids.material.value='10';ids.price.value='-5';ids.scenario.onsubmit(r13Prevent);
 ids['profile-name'].value='Ajuste';ids['profile-save'].onclick();
 ids['profile-a'].value='V001';ids['profile-b'].value='V002';
 ids['r08-volume'].value='10';ids['r08-form'].onsubmit(r13Prevent);
 const pathA=path.join(r13FixtureBase,'CIERRE_T1.xlsx'),pathB=path.join(r13FixtureBase,'CIERRE_T2.xlsx');
 await r13Load(x,pathA,'CIERRE_T1.xlsx','r10q-file');await r13Load(x,pathB,'CIERRE_T2.xlsx','r10q-file');
 assert.equal(evalJS('r13Closes.length'),2);
 await r13Load(x,pathA,'CIERRE_T1_R06.xlsx','r06-close');
 assert.equal(evalJS('!!r13T1'),true);
 ids['r10q-rates-units'].value='4';ids['r10q-rates-price'].value='2';ids['r10q-rates-mp'].value='3';ids['r10q-rate-form'].onsubmit(r13Prevent);
 ids['r10q-variance-month'].value='5';ids['r10q-variance-month'].onchange();
 ids['r13-name'].value='ENVAPACK_T2_Academico';await ids['r13-save'].onclick();
 assert.match(ids.notice.textContent,/Maestro Excel guardado/);
 const name='REYNA_Maestro_ENVAPACK_T2_Academico.xlsx',saved=Buffer.from(await output.get(name).arrayBuffer());
 const c=setup();await c.ids['r13-input'].onchange({target:{files:[file(saved,name)]}});
 assert.match(c.ids.notice.textContent,/Maestro recuperado/);
 assert.equal(c.ids['r13-name'].value,'ENVAPACK_T2_Academico');
 for(const key of ['state.base','state.scenario','r10qActive','state.rolling','state.profiles','r08Current']){
  assert.equal(c.evalJS('JSON.stringify('+key+')'),evalJS('JSON.stringify('+key+')'),key);
 }
 assert.equal(c.evalJS('JSON.stringify(state.base)'),idBefore);
 assert.equal(c.ids['r10q-variance-month'].value,'5');assert.equal(c.ids['profile-a'].value,'V001');assert.equal(c.ids['profile-b'].value,'V002');
 const pp=spawnSync('python',[path.join(__dirname,'verify-r13.py'),fixture,pathA,pathB],{input:saved,encoding:'utf8'});
 assert.equal(pp.status,0,pp.stderr);
 if(process.env.REYNA_R13_EXPORT==='1')fs.writeFileSync(path.join(here,name),saved);
 await c.ids['r13-save'].onclick();
 const again=Buffer.from(await c.output.get(name).arrayBuffer());assert.equal(again.equals(saved),true);
 for(const kind of ['snapshot','hash','identity','byte','forged_source']){
  const bad=spawnSync('python',[path.join(__dirname,'corrupt-r13.py'),kind],{input:saved,maxBuffer:3*1024*1024});
  assert.equal(bad.status,0,bad.stderr.toString());
  const initial=setup();await initial.ids['r13-input'].onchange({target:{files:[file(bad.stdout,'Invalido.xlsx')]}});
  assert.match(initial.ids.notice.textContent,/Maestro no recuperado/);
  assert.equal(initial.evalJS('state.data'),null);
  const old=c.evalJS('JSON.stringify([state.data,state.base,state.profiles,r10qActive,state.rolling])');
  await c.ids['r13-input'].onchange({target:{files:[file(bad.stdout,'Invalido.xlsx')]}});
  assert.match(c.ids.notice.textContent,/Maestro no recuperado/);
  assert.equal(c.evalJS('JSON.stringify([state.data,state.base,state.profiles,r10qActive,state.rolling])'),old);
 }
 await c.ids['r13-input'].onchange({target:{files:[file(saved,name)]}});
 assert.match(c.ids.notice.textContent,/pestaña nueva/);
});
test('R13 roundtrip accepts distinct synthetic case, SKU and year using same executable and XLSX schema',async()=>{
 const x=setup(),{ids,evalJS,output}=x;
 await r13Load(x,fixture,'05_Carga.xlsx','xlsx');
 const blob=evalJS('(()=>{const t=JSON.parse(JSON.stringify(state.data.tables));t.Empresa[1][1]="EMPAQUES LIMA DEMO";t.Empresa[2][1]="CX-MINI-02 | Caja pequeña";for(const row of t.Plan.slice(1))row[0]="2028"+row[0].slice(4);t.Plan[1][1]+=200;return excelBook(Object.entries(t));})()');
 const bytes=Buffer.from(await blob.arrayBuffer());
 await ids.xlsx.onchange({target:{files:[file(bytes,'Caso2_Excel.xlsx')]}});
 assert.equal(evalJS('state.data.company.nombre'),'EMPAQUES LIMA DEMO');
 assert.equal(evalJS('state.base[0].productionCost'),10950);
 ids['r13-name'].value='SEGUNDO_CASO_2028';await ids['r13-save'].onclick();
 const saved=Buffer.from(await output.get('REYNA_Maestro_SEGUNDO_CASO_2028.xlsx').arrayBuffer());
 const c=setup();await c.ids['r13-input'].onchange({target:{files:[file(saved,'Segundo.xlsx')]}});
 assert.match(c.ids.notice.textContent,/Maestro recuperado/);
 assert.equal(c.evalJS('state.base[0].period'),'2028-01');assert.equal(c.evalJS('state.data.company.producto'),'CX-MINI-02 | Caja pequeña');
 assert.equal(c.evalJS('state.base[0].productionCost'),10950);
 assert.equal(c.evalJS('r13Closes.length'),0);assert.equal(c.evalJS('r10qActive'),null);
 assert.equal(c.evalJS('r13Plan.sha'),evalJS('r13Plan.sha'));
 if(process.env.REYNA_R13_EXPORT==='1'){
  fs.writeFileSync(path.join(here,'REYNA_Maestro_SEGUNDO_CASO_2028.xlsx'),saved);
  fs.writeFileSync(path.join(here,'Caso2_Excel.xlsx'),bytes);
 }
});

test('R13 serial T1→T4 reopens exact closed December, forbids overwriting while second case remains isolated',async()=>{
 const first=setup(),{ids,evalJS,output}=first;
 await r13Load(first,fixture,'05_Carga.xlsx','xlsx');
 for(let q=1;q<=4;q++){
  const n='CIERRE_T'+q+'.xlsx';
  await r13Load(first,path.join(r13FixtureBase,n),n,'r10q-file');
 }
 assert.equal(evalJS('r10qActive.close.cut'),12);
 assert.equal(evalJS('r13Closes.length'),4);
 nearly(evalJS('r10qActive.close.december.cash'),46954.76);
 ids['r13-name'].value='ENVAPACK_T4_Completo';await ids['r13-save'].onclick();
 const name='REYNA_Maestro_ENVAPACK_T4_Completo.xlsx';
 const buffer=Buffer.from(await output.get(name).arrayBuffer());
 const next=setup();await next.ids['r13-input'].onchange({target:{files:[file(buffer,name)]}});
 assert.equal(next.evalJS('JSON.stringify(r10qActive)'),evalJS('JSON.stringify(r10qActive)'));
 assert.equal(next.evalJS('r13Closes.length'),4);
 for(let q=1;q<=4;q++){
  const actual=fs.readFileSync(path.join(r13FixtureBase,'CIERRE_T'+q+'.xlsx'));
  assert.equal(next.evalJS('r13Closes['+(q-1)+'].sha'),require('node:crypto').createHash('sha256').update(actual).digest('hex'));
 }
 const old=next.evalJS('JSON.stringify([state.data,state.base,r10qActive])');
 const openAlternate=setup();
 await openAlternate.ids['r13-input'].onchange({target:{files:[file(buffer,name)]}});
 assert.equal(openAlternate.evalJS('r10qActive.close.cutoff'),'2027-12');
 await next.ids['r13-input'].onchange({target:{files:[file(buffer,name)]}});
 assert.match(next.ids.notice.textContent,/pestaña nueva/);
 assert.equal(next.evalJS('JSON.stringify([state.data,state.base,r10qActive])'),old);
 if(process.env.REYNA_R13_EXPORT==='1')fs.writeFileSync(path.join(here,name),buffer);
});

test('R15 novice path uses one real embedded XLSX parse, a quick price change, then saves and reopens the master',async()=>{
 const x=setup(),{ids,evalJS,output}=x;
 evalJS('globalThis.calledExample=0;const observedParse=parseXlsx;parseXlsx=async(...args)=>{calledExample++;return await observedParse(...args);};');
 assert.equal(evalJS('state.data'),null);
 await ids.demo.onclick();
 assert.equal(evalJS('calledExample'),1);
 assert.equal(evalJS('state.r06BaseFileSha'),evalJS('R15_DEMO_XLSX_SHA'));
 assert.equal(evalJS('r13Plan.sha'),evalJS('R15_DEMO_XLSX_SHA'));
 const filebytes=fs.readFileSync(fixture);
 assert.equal(evalJS('r13Hex(r13Plan.bytes)'),filebytes.toString('hex'));
 assert.equal(evalJS('state.data.company.nombre'),'ENVAPACK DEMO');
 assert.match(ids.notice.textContent,/Ejemplo sintético integrado.*correctamente/);
 assert.equal(ids.screen2.hidden,false);assert.equal(ids.go2.attrs['aria-current'],'step');
 const b=evalJS('JSON.stringify(state.base)');
 ids['r15-driver'].value='price';ids['r15-change'].value='-5';ids['r15-quick'].onsubmit(r13Prevent);
 assert.equal(evalJS('state.adjustment.price'),-5);
 assert.equal(evalJS('state.adjustment.material'),0);
 nearly(evalJS('aggregate(state.scenario).profit'),43725.78172925667);
 nearly(evalJS('aggregate(state.scenario).cash'),44588.37300889);
 assert.match(ids['r15-quick-result'].children[0].textContent,/El presupuesto original no cambió/);
 assert.equal(ids['r15-quick-error'].hidden,true);
 assert.equal(evalJS('JSON.stringify(state.base)'),b);
 ids['simGo'].onclick();ids['r13-name'].value='R15_Ejemplo_Guiado';await ids['r13-save'].onclick();
 const name='REYNA_Maestro_R15_Ejemplo_Guiado.xlsx', m=Buffer.from(await output.get(name).arrayBuffer()),y=setup();
 await y.ids['r13-input'].onchange({target:{files:[file(m,name)]}});
 assert.match(y.ids.notice.textContent,/Maestro recuperado/);
 assert.equal(y.evalJS('JSON.stringify(state.scenario)'),evalJS('JSON.stringify(state.scenario)'));
 assert.equal(y.evalJS('r13Hex(r13Plan.bytes)'),filebytes.toString('hex'));
 assert.equal(y.ids['r15-driver'].value,'price');assert.equal(y.ids['r15-change'].value,-5);
 if(process.env.REYNA_R15_SAVE==='1')fs.writeFileSync(path.join(here,name),m);
});
test('R15 malformed files and invalid cartón change recover safely; input error explains retry and keeps previous outputs',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.xlsx.onchange({target:{files:[file('malformed','invalido.xlsx')]}});
 assert.match(ids.notice.textContent,/No se pudo cargar.*Probar con datos de ejemplo/);
 assert.equal(evalJS('state.data'),null);
 await ids.demo.onclick();
 const original=evalJS('JSON.stringify(state.base)');
 ids['r15-driver'].value='material';ids['r15-change'].value='10';ids['r15-quick'].onsubmit(r13Prevent);
 assert.equal(evalJS('state.adjustment.price'),0);assert.equal(evalJS('state.adjustment.material'),10);
 nearly(evalJS('state.scenario[0].mp'),5775);
 const prior=evalJS('JSON.stringify(state.scenario)');
 ids['r15-change'].value='105';ids['r15-quick'].onsubmit(r13Prevent);
 assert.equal(ids['r15-quick-error'].hidden,false);
 assert.match(ids['r15-quick-error'].textContent,/resultado anterior/);
 assert.equal(evalJS('JSON.stringify(state.scenario)'),prior);
 await ids.xlsx.onchange({target:{files:[file('malformed','invalido.xlsx')]}});
 assert.match(ids.notice.textContent,/Se conservó el presupuesto anterior/);
 assert.equal(evalJS('JSON.stringify(state.scenario)'),prior);
 ids['r15-change'].value='0';ids['r15-quick'].onsubmit(r13Prevent);
 assert.equal(ids['r15-quick-error'].hidden,true);
 assert.match(ids['r15-quick-result'].children[0].textContent,/Se restauró/);
 assert.equal(evalJS('JSON.stringify(state.base)'),original);
 assert.equal(evalJS('JSON.stringify(state.scenario)'),original);
 await r13Load(x,fixture,'Mi_plan.xlsx','xlsx');
 assert.equal(evalJS('state.source'),'Excel importado');
 assert.equal(evalJS('r13Plan.name'),'Mi_plan.xlsx');
 assert.equal(evalJS('JSON.stringify(state.base)'),original);
});

const r16Fixture=path.join(here,'contrato_r16');
const r16Oracle=JSON.parse(fs.readFileSync(path.join(r16Fixture,'ORACULO_R16.json'),'utf8'));
async function r16Input(x,p){
 const z=fs.readFileSync(path.join(r16Fixture,p));
 return await x.ids['r16-input'].onchange({target:{files:[file(z,p)]}});
}
const r16Stable=x=>x.evalJS('JSON.stringify([state,r10qActive,r08Current,r10AbCurrent,r13Plan?.sha,r13Closes.map(c=>c.sha)])');
async function r16MakeBook(x,script){
 const xlsx=fs.readFileSync(path.join(r16Fixture,'R16_01_VALIDO.xlsx'));
 const js="(async()=>{const b=new Blob([r13Unhex('"+xlsx.toString('hex')+"')]);const t=await parseXlsx(b,R16_SHEETS);"+script+";return excelBook(Object.entries(t))})()";
 return Buffer.from(await (await x.evalJS(js)).arrayBuffer());
}
test('R16 actual workbook previews correct ledger and exact hashes; repeated/reformatted/conflicting lots cannot change active budget',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 assert.match(ids['r16-active'].textContent,/2027-01/);
 const before=r16Stable(x);
 await r16Input(x,'R16_01_VALIDO.xlsx');
 assert.match(ids['r16-status'].textContent,/Vista previa conciliada/);
 const p=evalJS('r16Preview');
 assert.equal(p.rhash,r16Oracle.raw_sha256);assert.equal(p.shash,r16Oracle.semantic_sha256);
 assert.equal(p.planHash.sha,evalJS('state.r06BaseFileSha'));
 assert.deepEqual(JSON.parse(evalJS('JSON.stringify(Object.fromEntries([...r16Preview.source.orders].map(([k,v])=>[k,v.cents])))')),r16Oracle.lotes_centimos);
 assert.equal(p.ledger.fabCents,955000);assert.equal(p.ledger.periodCents,110000);
 for(const [thisKey,orc] of [['productionCost','costo_fabricado'],['overhead','gastos_del_periodo'],['cogs','costo_de_ventas'],['inventory','inventario_pt_final'],['profit','utilidad_neta'],['cash','caja_final']]){
  assert.equal(p.ledger.simulation[thisKey].toFixed(2),r16Oracle.resultados_decimal[orc]);
 }
 assert.equal(r16Stable(x),before);
 const last=evalJS('r16Preview.rhash');
 await r16Input(x,'R16_01_VALIDO.xlsx');
 assert.match(ids['r16-status'].textContent,/ya se revisó en esta pestaña/);
 const reformatted=await r16MakeBook(x,"for(const k of Object.keys(t))t[k]=[t[k][0],...t[k].slice(1).reverse()];t.Control.find(row=>row[0]==='lote_id')[1]='ENV-RENOMBRADO'");
 await ids['r16-input'].onchange({target:{files:[file(reformatted,'Renombrado.xlsx')]}});
 assert.match(ids['r16-status'].textContent,/ya se revisó en esta pestaña/);
 const v2=await r16MakeBook(x,'t.Movimientos[1][5]+=100');
 await ids['r16-input'].onchange({target:{files:[file(v2,'Conflicto_lote.xlsx')]}});
 assert.match(ids['r16-status'].textContent,/E_LOTE_CONFLICTO/);
 const duplicatedMoves=await r16MakeBook(x,"t.Control.find(row=>row[0]==='lote_id')[1]='ENV-DOS';t.Movimientos[1][5]+=100");
 await ids['r16-input'].onchange({target:{files:[file(duplicatedMoves,'Otro_lote.xlsx')]}});
 assert.match(ids['r16-status'].textContent,/E_ID_REPETIDO/);
 const newLot=await r16MakeBook(x,"t.Control.find(row=>row[0]==='lote_id')[1]='ENV-DOS';for(const r of t.Movimientos.slice(1))r[0]='N-'+r[0]");
 await ids['r16-input'].onchange({target:{files:[file(newLot,'Otro_lote_sin_solape.xlsx')]}});
 assert.match(ids['r16-status'].textContent,/E_SEGUNDO_LOTE/);assert.equal(evalJS('r16Preview.rhash'),last);
 assert.equal(r16Stable(x),before);
 if(process.env.REYNA_R16_EXPORT==='1'){
  const manifest=evalJS('JSON.stringify({rhash:r16Preview.rhash,shash:r16Preview.shash,planSha:r16Preview.planHash.sha,ledger:r16Preview.ledger,orders:[...r16Preview.source.orders.values()].map(o=>[o.id,o.qty,o.cents])},null,2)');
  fs.writeFileSync(path.join(here,'R16_RESULTADO_PRODUCTO.json'),manifest);
 }
});
test('R16 rejects official invalid fixtures and unsafe workbook structures without registering any source',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();const before=r16Stable(x);
 for(const [name,want] of Object.entries(r16Oracle.rechazos)){
  await r16Input(x,name);
  assert.match(ids['r16-status'].textContent,new RegExp(want.rechazo));
  assert.match(ids['r16-status'].textContent,/No se aplicó nada/);
  assert.equal(evalJS('r16Seen.size'),0);assert.equal(evalJS('r16Preview'),null);assert.equal(r16Stable(x),before);
 }
 for(const [mode,msg] of [['hidden',/hojas ocultas/],['extra',/solo Control, Ordenes y Movimientos/],['formula',/fórmulas/],['external',/enlace externo/],['mismatch_total',/E_PRODUCCION/]]){
  const d=spawnSync('python',[path.join(__dirname,'r16-invalid-package.py'),mode],{input:fs.readFileSync(path.join(r16Fixture,'R16_01_VALIDO.xlsx'))});
  assert.equal(d.status,0,d.stderr.toString());
  await ids['r16-input'].onchange({target:{files:[file(d.stdout,'Defectuoso.xlsx')]}});
  assert.match(ids['r16-status'].textContent,msg);
  assert.equal(evalJS('r16Seen.size'),0);assert.equal(evalJS('r16Preview'),null);assert.equal(r16Stable(x),before);
 }
 for(const [field,v,rule] of [['naturaleza','COSTO_REAL','E_ORIGEN'],['moneda','USD','E_MONEDA'],['producto_codigo','OTRO-SKU','E_PRODUCTO'],['caso_id','OTRO_CASO','E_ALCANCE']]){
  const z=await r16MakeBook(x,"t.Control.find(row=>row[0]==="+JSON.stringify(field)+")[1]="+JSON.stringify(v));
  await ids['r16-input'].onchange({target:{files:[file(z,'Otra_fuente.xlsx')]}});
  assert.match(ids['r16-status'].textContent,new RegExp(rule));assert.equal(r16Stable(x),before);
 }
 await r16Input(x,'R16_01_VALIDO.xlsx');assert.match(ids['r16-status'].textContent,/Vista previa conciliada/);
});
test('R16 estimates changed CIF and admin on a copy and protects a selected month that later closes',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 const data=r16Stable(x);
 const changed=await r16MakeBook(x,"t.Movimientos.find(r=>r[0]==='MV-1-03')[5]+=10000;t.Movimientos.find(r=>r[0]==='MV-P-01')[5]+=5000");
 await ids['r16-input'].onchange({target:{files:[file(changed,'CIF_y_admin.xlsx')]}});
 const sim=evalJS('r16Preview.ledger.simulation'),base=evalJS('state.base[0]');
 nearly(sim.productionCost-base.productionCost,100);nearly(sim.overhead-base.overhead,50);nearly(sim.cogs-base.cogs,1000/11);
 nearly(sim.inventory-base.inventory,100/11);nearly(sim.profit-base.profit,-(1000/11+50)*.7);nearly(sim.cash-base.cash,-150+(1000/11+50)*.3);
 nearly(sim.diff,0);assert.equal(r16Stable(x),data);
 await r13Load(x,path.join(r13FixtureBase,'CIERRE_T1.xlsx'),'CIERRE_T1.xlsx','r10q-file');
 assert.match(ids['r10q-status'].textContent,/Cierre sintético 2027-03 conciliado/);
 assert.equal(evalJS('r16Preview'),null);
 const closed=r16Stable(x);
 await r16Input(x,'R16_01_VALIDO.xlsx');assert.match(ids['r16-status'].textContent,/E_CIERRE/);assert.equal(r16Stable(x),closed);
 ids.period.selectedIndex=4;ids.period.onchange();assert.match(ids['r16-active'].textContent,/2027-05/);
 await r16Input(x,'R16_01_VALIDO.xlsx');assert.match(ids['r16-status'].textContent,/E_PERIODO/);
});
