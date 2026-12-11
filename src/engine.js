'use strict';
const KEY_HEADERS=['clave','valor'];
const PLAN=['periodo','unidades_venta','precio_venta_s','stock_final_pt','mp_s_unidad','mod_s_unidad','cif_corte_s','cif_armado_s','gasto_admin_s','gasto_ventas_s','gasto_fin_s','inversion_s','depreciacion_s','tasa_impuesto','cobro_contado_pct','pago_contado_pct'];
const HIST=['periodo','unidades_producidas','energia_s','costo_real_s','ventas_reales_s'];
const OPEN=['caja_s','activo_fijo_neto_s','cxc_s','cxp_s','deuda_s','patrimonio_s','stock_pt_unidades','stock_pt_s'];
const POL=['margen_minimo','alza_mp_max','cif_max_s'];
const EMP=['nombre','producto','moneda'];
const SCHEMA={Empresa:KEY_HEADERS,Plan:PLAN,Historico:HIST,Apertura:KEY_HEADERS,Politicas:KEY_HEADERS};
const DEMO=/* DEMO_JSON */ null;
function fail(message){throw new Error(message);}
function numeric(v,where,{rate=false,int=false,signed=false}={}){
 if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e10||(!signed&&v<0)||(rate&&v>1)||(int&&!Number.isInteger(v)))fail(where+': se esperaba '+(rate?'un porcentaje entre 0 % y 100 %.':int?'un número entero no negativo.':signed?'un número válido.':'un número no negativo.'));
 return v;
}
function month(v,where){
 if(typeof v!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(v))fail(where+': ingresa un texto en formato aaaa-mm.');
 return v;
}
function validText(v,where){
 if(typeof v!=='string'||!v.trim()||v.trim().length>100)fail(where+': ingresa texto (hasta 100 caracteres).');
 return v.trim();
}
function validate(tables){
 if(!tables||typeof tables!=='object')fail('No se encontraron datos.');
 const records={};
 for(const [sheet,fields] of Object.entries(SCHEMA)){
  const rows=tables[sheet];
  if(!Array.isArray(rows)||!Array.isArray(rows[0])||rows.length>241)fail('Falta la hoja '+sheet+' o supera el máximo de 240 filas.');
  const header=rows[0].map(x=>typeof x==='string'?x.trim():x);
  const ix=fields.map(k=>header.indexOf(k));
  if(ix.some(i=>i<0)||fields.some(k=>header.filter(h=>h===k).length!==1))fail(sheet+': columnas faltantes o repetidas. Usa: '+fields.join(', ')+'.');
  records[sheet]=rows.slice(1).flatMap((r,i)=>{
   if(!Array.isArray(r))fail(sheet+': fila inválida.');
   if(!r.some(x=>x!==null&&x!==undefined&&x!==''))return [];
   return [{row:i+2,...Object.fromEntries(fields.map((k,j)=>[k,r[ix[j]]]))}];
  });
 }
 function kv(sheet,keys,formatter){
  const known=Object.create(null);
  for(const r of records[sheet]){
   const k=typeof r.clave==='string'?r.clave.trim():'';
   if(!keys.includes(k)||Object.hasOwn(known,k))fail(sheet+' fila '+r.row+': clave desconocida o duplicada.');
   known[k]=formatter(r.valor,sheet+' · '+k,k);
  }
  for(const k of keys)if(!Object.hasOwn(known,k))fail(sheet+': falta '+k+'.');
  return {...known};
 }
 const company=kv('Empresa',EMP,validText);
 if(!['PEN','S/','S/.'].includes(company.moneda.toUpperCase()))fail('Empresa · moneda: este piloto trabaja únicamente en soles (PEN).');
 const opening=kv('Apertura',OPEN,(v,w,k)=>numeric(v,w,{int:k==='stock_pt_unidades',signed:k==='patrimonio_s'}));
 const policy=kv('Politicas',POL,(v,w,k)=>numeric(v,w,{rate:k!=='cif_max_s'}));
 const opDiff=opening.caja_s+opening.activo_fijo_neto_s+opening.cxc_s+opening.stock_pt_s-opening.cxp_s-opening.deuda_s-opening.patrimonio_s;
 if(Math.abs(opDiff)>.005)fail('Apertura: activos no cuadran con pasivo más patrimonio (diferencia S/ '+opDiff.toFixed(2)+').');
 if(!opening.stock_pt_unidades&&opening.stock_pt_s)fail('Apertura: el inventario tiene valor pero no tiene unidades.');
 function series(sheet,fields,ints=[],rates=[]){
  const values=records[sheet].map(r=>Object.fromEntries(fields.map(k=>{
   const w=sheet+' fila '+r.row+' · '+k;
   return [k,k==='periodo'?month(r[k],w):numeric(r[k],w,{int:ints.includes(k),rate:rates.includes(k)})];
  }))).sort((a,b)=>a.periodo.localeCompare(b.periodo));
  if(new Set(values.map(v=>v.periodo)).size!==values.length)fail(sheet+': hay periodos duplicados.');
  return values;
 }
 const plan=series('Plan',PLAN,['unidades_venta','stock_final_pt'],['tasa_impuesto','cobro_contado_pct','pago_contado_pct']);
 if(plan.length===0||plan.length>48)fail('Plan: carga de 1 a 48 periodos.');
 const index=p=>Number(p.slice(0,4))*12+Number(p.slice(5));
 for(let i=1;i<plan.length;i++)if(index(plan[i].periodo)-index(plan[i-1].periodo)!==1)fail('Plan: los meses deben ser consecutivos.');
 const history=series('Historico',HIST,['unidades_producidas']);
 if(history.some(h=>h.periodo>=plan[0].periodo))fail('Historico: sus meses deben ser anteriores al primer mes del Plan.');
 const toKV=(keys,v)=>[KEY_HEADERS,...keys.map(k=>[k,v[k]])];
 const toRows=(keys,v)=>[keys,...v.map(r=>keys.map(k=>r[k]))];
 return {company,opening,policy,plan,history,tables:{Empresa:toKV(EMP,company),Plan:toRows(PLAN,plan),Historico:toRows(HIST,history),Apertura:toKV(OPEN,opening),Politicas:toKV(POL,policy)}};
}
function budget(data,s={material:0,price:0},openingOverride=null){
 if(!s||typeof s!=='object'||['material','price'].some(k=>typeof s[k]!=='number'||!Number.isFinite(s[k])||s[k]<-100||s[k]>100))fail('El escenario debe contener porcentajes de −100 a +100.');
 const o=data.opening;
 let last=openingOverride??{cash:o.caja_s,fixed:o.activo_fijo_neto_s,ar:o.cxc_s,ap:o.cxp_s,debt:o.deuda_s,equity:o.patrimonio_s,ending:o.stock_pt_unidades,inventory:o.stock_pt_s};
 return data.plan.map(p=>{
  const period=p.periodo,sold=p.unidades_venta,ending=p.stock_final_pt,begin=last.ending;
  const made=sold+ending-begin;
  if(made<0)fail(period+': la venta más el inventario final no cubren el inventario inicial. Revisa el plan.');
  const sales=sold*p.precio_venta_s*(1+s.price/100),mp=made*p.mp_s_unidad*(1+s.material/100),labor=made*p.mod_s_unidad;
  const cutting=p.cif_corte_s,assembly=p.cif_armado_s,dep=p.depreciacion_s,cif=cutting+assembly+dep;
  if(!made&&cif)fail(period+': hay CIF o depreciación sin producción; el piloto no capitaliza costos sin unidades.');
  const productionCost=mp+labor+cif,unitNew=made?productionCost/made:0,available=begin+made;
  const unit=available?(last.inventory+productionCost)/available:0;
  const cogs=sold*unit,inventory=ending*unit,gross=sales-cogs;
  const overhead=p.gasto_admin_s+p.gasto_ventas_s+p.gasto_fin_s;
  const pretax=gross-overhead,tax=Math.max(0,pretax*p.tasa_impuesto),profit=pretax-tax;
  const ar=sales*(1-p.cobro_contado_pct),collections=last.ar+sales*p.cobro_contado_pct;
  const ap=mp*(1-p.pago_contado_pct),supplier=last.ap+mp*p.pago_contado_pct;
  const capex=p.inversion_s,operations=collections-supplier-labor-cutting-assembly-overhead-tax;
  const cash=last.cash+operations-capex,fixed=last.fixed+capex-dep;
  if(fixed<-.005)fail(period+': la depreciación deja el activo fijo neto en negativo.');
  const debt=last.debt,equity=last.equity+profit;
  const assets=cash+fixed+ar+inventory,liabilities=ap+debt,liabEquity=liabilities+equity;
  const diff=assets-liabEquity;
  if(Math.abs(diff)>.01)fail(period+': saldo descuadrado. Revisa los importes del plan.');
  const margin=sales?profit/sales:null;
  const risks=[];
  if(cash<0)risks.push('Caja negativa: revisa cobros y desembolsos.');
  if(margin===null)risks.push('Sin ventas: no hay margen que medir.');
  else if(margin<data.policy.margen_minimo)risks.push('Margen neto por debajo del mínimo.');
  if(s.material/100>data.policy.alza_mp_max)risks.push('Alza de materia prima por encima del máximo.');
  if(cif>data.policy.cif_max_s+.005)risks.push('CIF total por encima del máximo.');
  const r={period,sold,made,begin,ending,sales,mp,labor,cutting,assembly,dep,cif,productionCost,unitNew,unit,cogs,inventory,gross,admin:p.gasto_admin_s,selling:p.gasto_ventas_s,finance:p.gasto_fin_s,overhead,pretax,tax,profit,margin,openingCash:last.cash,collections,supplier,operations,capex,cash,fixed,ar,ap,debt,equity,assets,liabilities,liabEquity,diff,risks};
  last=r;return r;
 });
}
function aggregate(rows){
 const total=k=>rows.reduce((s,r)=>s+r[k],0);
 const sales=total('sales'),profit=total('profit');
 return {sales,profit,margin:sales?profit/sales:null,cash:rows.at(-1).cash,months:rows.length,risky:rows.filter(r=>r.risks.length).length};
}
if(typeof module!=='undefined'&&module.exports)module.exports={SCHEMA,DEMO,OPEN,POL,EMP,validate,budget,aggregate};

function dupont(rows,opening){
 const total=k=>rows.reduce((acc,r)=>acc+r[k],0), last=rows.at(-1);
 const sales=total('sales'),profit=total('profit');
 const avgAssets=(opening.caja_s+opening.activo_fijo_neto_s+opening.cxc_s+opening.stock_pt_s+last.assets)/2;
 const avgEquity=(opening.patrimonio_s+last.equity)/2;
 return {margin:sales?profit/sales:null,turnover:avgAssets>0?sales/avgAssets:null,multiplier:avgAssets>0&&avgEquity>0?avgAssets/avgEquity:null,roe:avgEquity>0?profit/avgEquity:null};
}
function forecast(data,rates){
 for(const k of ['units','price','material'])if(!Number.isFinite(rates[k])||rates[k]<-30||rates[k]>50)fail('Usa supuestos anuales de −30 % a +50 %.');
 if(data.plan.length!==12||!data.plan[0].periodo.endsWith('-01'))fail('La proyección anual requiere un plan base de enero a diciembre.');
 const year=Number(data.plan[0].periodo.slice(0,4));if(year>9996)fail('No se pueden proyectar años posteriores a 9999.');
 const extended={...data,plan:data.plan.slice()};
 for(let n=1;n<=3;n++){
  const f=k=>(1+rates[k]/100)**n;
  for(const p of data.plan){
   extended.plan.push({...p,periodo:String(year+n).padStart(4,'0')+p.periodo.slice(4),unidades_venta:Math.round(p.unidades_venta*f('units')),stock_final_pt:Math.round(p.stock_final_pt*f('units')),precio_venta_s:p.precio_venta_s*f('price'),mp_s_unidad:p.mp_s_unidad*f('material')});
  }
 }
 const rows=budget(extended);
 return Array.from({length:3},(_,i)=>{
  const section=rows.slice(12*(i+1),12*(i+2)),end=section.at(-1);
  return {year:year+i+1,...aggregate(section),assets:end.assets,equity:end.equity,diff:end.diff};
 });
}
function quarterRevision(base,q,actualSales,actualCogs){
 if(base.length!==12||!base[0].period.endsWith('-01'))fail('La revisión trimestral requiere un plan base de enero a diciembre.');
 if(!Number.isInteger(q)||q<1||q>4)fail('Selecciona un trimestre del 1 al 4.');
 numeric(actualSales,'Ventas realizadas acumuladas');numeric(actualCogs,'Costo de ventas realizado acumulado');
 const sum=(rs,k)=>rs.reduce((acc,r)=>acc+r[k],0);
 const closed=base.slice(0,3*q),remaining=base.slice(3*q);
 const plannedSales=sum(closed,'sales'),plannedCogs=sum(closed,'cogs');
 const ratio=(actual,planned,label)=>{
  if(remaining.length&&!planned&&actual)fail('No es posible extrapolar '+label+' desde una base de cero.');
  return planned?actual/planned:1;
 };
 const salesRatio=ratio(actualSales,plannedSales,'ventas'),cogsRatio=ratio(actualCogs,plannedCogs,'costo de ventas');
 const fullSales=sum(base,'sales'),fullCogs=sum(base,'cogs');
 const expectedSales=actualSales+sum(remaining,'sales')*salesRatio,expectedCogs=actualCogs+sum(remaining,'cogs')*cogsRatio;
 return {plannedSales,plannedCogs,actualSales,actualCogs,salesRatio,cogsRatio,fullSales,fullCogs,expectedSales,expectedCogs,
  fullGross:fullSales-fullCogs,expectedGross:expectedSales-expectedCogs};
}
function quantile(sorted,probability){
 const position=(sorted.length-1)*probability,lower=Math.floor(position),fraction=position-lower;
 return sorted[lower]+(sorted[Math.min(lower+1,sorted.length-1)]-sorted[lower])*fraction;
}
function historyRegression(rows){
 const n=rows.length;if(n<6)return null;
 const x=rows.reduce((a,r)=>a+r.unidades_producidas,0)/n;
 const y=rows.reduce((a,r)=>a+r.energia_s,0)/n;
 let xx=0,xy=0,yy=0;
 for(const r of rows){
  const a=r.unidades_producidas-x,b=r.energia_s-y;
  xx+=a*a;xy+=a*b;yy+=b*b;
 }
 if(!xx)return null;
 const slope=xy/xx,intercept=y-slope*x,known=rows.map(r=>r.unidades_producidas);
 const residuals=rows.map(r=>r.energia_s-(intercept+slope*r.unidades_producidas));
 const sse=residuals.reduce((a,v)=>a+v*v,0);
 return {n,slope,intercept,residuals,r2:yy?Math.max(0,Math.min(1,1-sse/yy)):null,rmse:Math.sqrt(sse/n),minUnits:Math.min(...known),maxUnits:Math.max(...known)};
}
function energyProjection(rows,regression){
 if(!regression)return [];
 const sorted=regression.residuals.slice().sort((a,b)=>a-b),q10=quantile(sorted,.10),q90=quantile(sorted,.90);
 return rows.map(r=>{
  const linear=regression.intercept+regression.slope*r.made;
  return {period:r.period,made:r.made,energy:Math.max(0,linear),p10:Math.max(0,linear+q10),p90:Math.max(0,linear+q90),linear,extrapolated:r.made<regression.minUnits||r.made>regression.maxUnits};
 });
}
function residualStress(rows,plan,regression,minimum){
 if(!regression)return null;
 const simulations=1000,seed=314159265,projected=energyProjection(rows,regression);
 let prng=seed;
 const draw=()=>{prng=(Math.imul(1664525,prng)+1013904223)>>>0;return regression.residuals[Math.floor((prng/4294967296)*regression.n)];};
 const sales=rows.reduce((s,r)=>s+r.sales,0);if(!sales)return null;
 let hits=0;const samples=[];
 for(let i=0;i<simulations;i++){
  const profit=rows.reduce((total,r,j)=>{
   const p=projected[j];
   const shock=Math.max(0,p.linear+draw())-p.energy;
   const before=r.pretax-shock;
   return total+before-Math.max(0,before*plan[j].tasa_impuesto);
  },0);
  samples.push(profit);if(profit/sales<minimum)hits++;
 }
 samples.sort((a,b)=>a-b);
 return {simulations,seed,frequency:hits/simulations,p10:quantile(samples,.10),p90:quantile(samples,.90)};
}

function twoLotAllocation(r,input){
 if(r.made<2)fail('Se requieren al menos dos unidades producidas para dividir en dos lotes.');
 const aUnits=numeric(input.unitsA,'Unidades lote A',{int:true}),bUnits=r.made-aUnits;
 if(aUnits<1||bUnits<1)fail('Cada lote debe tener al menos una unidad y ambos deben completar la producción del mes.');
 const aCut=numeric(input.cutA,'Minutos de corte del lote A'),bCut=numeric(input.cutB,'Minutos de corte del lote B');
 const aArm=numeric(input.armA,'Minutos de armado del lote A'),bArm=numeric(input.armB,'Minutos de armado del lote B');
 if(aCut+bCut<=0||aArm+bArm<=0)fail('Ingresa minutos en cada actividad para poder repartir su costo.');
 const cutRate=r.cutting/(aCut+bCut),armRate=r.assembly/(aArm+bArm),depRate=r.dep/r.made;
 const lots=[['A',aUnits,aCut,aArm],['B',bUnits,bCut,bArm]].map(([lot,units,cutMinutes,armMinutes])=>{
  const fraction=units/r.made,mp=r.mp*fraction,mod=r.labor*fraction,cut=cutRate*cutMinutes,arm=armRate*armMinutes,dep=depRate*units;
  const total=mp+mod+cut+arm+dep;
  return {lot,units,cutMinutes,armMinutes,mp,mod,cut,arm,dep,total,unitCost:total/units};
 });
 const sum=lots.reduce((acc,l)=>acc+l.total,0),diff=sum-r.productionCost;
 if(Math.abs(diff)>.01)fail('El reparto de los lotes no concilia con el costo mensual.');
 return {period:r.period,lots,cutRate,armRate,depRate,sum,diff};
}

const PRESET_SCENARIOS=[
 {name:'Pesimista',material:10,price:-5},
 {name:'Base',material:0,price:0},
 {name:'Optimista',material:-5,price:5}
];
function presetComparison(data){
 return PRESET_SCENARIOS.map(({name,material,price})=>({name,material,price,...aggregate(budget(data,{material,price}))}));
}
function budgetGraphics(data,rows){
 const prev=new Map(data.history.map(h=>[h.periodo,h]));
 const variance=rows.flatMap(r=>{
  const key=String(Number(r.period.slice(0,4))-1).padStart(4,'0')+r.period.slice(4),h=prev.get(key);
  if(!h||!r.made||!h.unidades_producidas)return [];
  const historical=h.costo_real_s/h.unidades_producidas;
  return [{period:r.period,prev:key,plan:r.unitNew,historical,value:r.unitNew-historical}];
 });
 const all=[['Materia prima','mp'],['Mano de obra','labor'],['CIF de corte','cutting'],['CIF de armado','assembly'],['Depreciación fabril','dep']]
  .map(([name,key])=>[name,rows.reduce((a,r)=>a+r[key],0)]).sort((a,b)=>b[1]-a[1]);
 const total=rows.reduce((a,r)=>a+r.productionCost,0);
 const grouped=[...all.slice(0,3),['Otros costos de fabricación',all.slice(3).reduce((a,r)=>a+r[1],0)]];
 const diff=total-grouped.reduce((a,r)=>a+r[1],0);
 return {cost:rows.map(r=>({label:r.period,value:r.productionCost})),margin:rows.filter(r=>r.margin!==null).map(r=>({label:r.period,value:r.margin})),variance,grouped,total,diff};
}

const MAX_REVISIONS=60;
function revisionRecord(base,history,name,q,sales,cogs){
 const clean=validText(name,'Nombre de la revisión');
 if(clean.length>64)fail('Nombre de la revisión: usa hasta 64 caracteres.');
 if(history.length>=MAX_REVISIONS)fail('El respaldo admite hasta 60 revisiones. Conserva una copia antes de empezar otro historial.');
 const result=quarterRevision(base,q,sales,cogs);
 const latest=new Map(history.map(r=>[r.q,r]));
 for(const r of latest.values()){
  if(r.q===q)continue;
  if((r.q<q&&(sales<r.sales||cogs<r.cogs))||(r.q>q&&(sales>r.sales||cogs>r.cogs))){
   fail('Los acumulados no son compatibles con la última revisión de T'+r.q+' ('+r.name+'). Ventas y costo acumulados no pueden bajar entre trimestres comparables.');
  }
 }
 const id='R'+String(history.length+1).padStart(3,'0');
 return Object.freeze({id,name:clean,q,sales,cogs,result:Object.freeze(result)});
}
function restoreRevisions(base,raw){
 if(raw===undefined)return [];
 if(!Array.isArray(raw)||raw.length>MAX_REVISIONS)fail('Historial de revisiones no compatible.');
 const history=[];
 for(const record of raw){
  if(!record||typeof record!=='object')fail('Historial de revisiones no compatible.');
  const restored=revisionRecord(base,history,record.name,record.q,record.sales,record.cogs);
  if(record.id!==restored.id)fail('El historial contiene identificadores incorrectos o repetidos.');
  history.push(restored);
 }
 return history;
}
function previousSameQuarter(history,r){
 const position=history.findIndex(x=>x.id===r.id);
 return position>0?history.slice(0,position).findLast(x=>x.q===r.q)??null:null;
}

const ACTUAL_SHEET='CierreReal';
const ACTUAL_HEADERS=['periodo','ventas_realizadas_s','costo_ventas_realizado_s'];
function actualQuarter(base,rows,q){
 if(base.length!==12||!base[0].period.endsWith('-01'))fail('El cierre real requiere una base de enero a diciembre.');
 if(!Number.isInteger(q)||q<1||q>4)fail('Selecciona primero el trimestre.');
 if(!Array.isArray(rows)||!Array.isArray(rows[0])||rows.length<2||rows.length>13)fail('CierreReal debe contener de 1 a 12 meses más el encabezado.');
 const header=rows[0];
 if(ACTUAL_HEADERS.some((k,i)=>header[i]!==k)||header.slice(3).some(v=>v!==null&&v!==undefined&&v!==''))fail('CierreReal: el encabezado debe ser '+ACTUAL_HEADERS.join(', ')+'.');
 const baseYear=base[0].period.slice(0,4),limit=q*3,seen=new Set();
 const monthly=rows.slice(1).map((r,i)=>{
  if(!Array.isArray(r)||r.slice(3).some(v=>v!==null&&v!==undefined&&v!==''))fail('CierreReal fila '+(i+2)+': usa solo las tres columnas del contrato.');
  const label='CierreReal fila '+(i+2);
  const want=baseYear+'-'+String(i+1).padStart(2,'0');
  if(r.every(v=>v===null||v===undefined||v===''))fail(label+': falta el mes '+want+'.');
  const period=month(r[0],label+' · periodo');
  if(!period.startsWith(baseYear+'-'))fail(label+': el periodo '+period+' no pertenece al año base '+baseYear+'.');
  if(seen.has(period))fail(label+': periodo '+period+' duplicado.');
  seen.add(period);
  if(period!==want)fail(label+': se esperaba '+want+'. Empieza en enero y ordena los meses sin saltos.');
  const sales=numeric(r[1],label+' · ventas realizadas'),cogs=numeric(r[2],label+' · costo de ventas realizado');
  return {period,sales,cogs};
 });
 const end=base[limit-1].period;
 if(monthly.length<limit)fail('Faltan meses reales hasta '+end+' para T'+q+'. El archivo llega a '+monthly.at(-1).period+'.');
 const sum=k=>monthly.slice(0,limit).reduce((total,r)=>total+r[k],0);
 const sales=sum('sales'),cogs=sum('cogs');
 numeric(sales,'Ventas realizadas acumuladas');numeric(cogs,'Costo de ventas realizado acumulado');
 return {q,start:base[0].period,end,quarterStart:base[limit-3].period,available:monthly.length,used:limit,sales,cogs};
}

const MAX_PROFILES=24;
function freezeCopy(value){
 const clean=JSON.parse(JSON.stringify(value));
 function deep(v){if(v&&typeof v==='object'){Object.values(v).forEach(deep);Object.freeze(v);}return v;}
 return deep(clean);
}
function budgetIdentity(data){
 if(data.plan.length!==12||!data.plan[0].periodo.endsWith('-01'))fail('Para guardar una versión anual, carga un presupuesto de enero a diciembre.');
 const year=data.plan[0].periodo.slice(0,4),{nombre,producto}=data.company;
 const key=JSON.stringify([nombre,producto].map(x=>x.trim().normalize('NFC').toLocaleLowerCase('es')),null,0)+':PEN:'+year;
 return {year,nombre,producto,key};
}
function budgetMetrics(rows){
 const summary=aggregate(rows);
 return {sales:summary.sales,profit:summary.profit,cash:summary.cash,maxBalanceGap:Math.max(...rows.map(r=>Math.abs(r.diff))),balanceGap:rows.at(-1).diff};
}
