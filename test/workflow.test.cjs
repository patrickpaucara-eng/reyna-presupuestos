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
 querySelector(tag){return new El(tag);}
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
 const ctx=vm.createContext({document,DOMParser,Blob,TextDecoder,TextEncoder,DecompressionStream,URL:{createObjectURL:b=>{const id='blob:'+ ++uuid;downloads.set(id,b);return id;},revokeObjectURL:id=>downloads.delete(id)},setTimeout:fn=>fn(),window:{print(){}}});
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
 ids.demo.onclick();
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
 ids.demo.onclick();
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
 ids.demo.onclick();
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
test('energy OLS identifies known slope, rejects no x variation and predicts exact planned volumes',()=>{
 const x=setup(),{ids,evalJS}=x;
 ids.demo.onclick();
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
 ids.demo.onclick();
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
test('three fixed alternatives order financial results and all graphics reconcile without changing approved base',()=>{
 const x=setup(),{ids,evalJS}=x;
 ids.demo.onclick();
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
