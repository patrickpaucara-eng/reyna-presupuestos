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
function budget(data,s={material:0,price:0}){
 if(!s||typeof s!=='object'||['material','price'].some(k=>typeof s[k]!=='number'||!Number.isFinite(s[k])||s[k]<-100||s[k]>100))fail('El escenario debe contener porcentajes de −100 a +100.');
 const o=data.opening;
 let last={cash:o.caja_s,fixed:o.activo_fijo_neto_s,ar:o.cxc_s,ap:o.cxp_s,debt:o.deuda_s,equity:o.patrimonio_s,ending:o.stock_pt_unidades,inventory:o.stock_pt_s};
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
function historyRegression(rows){
 const n=rows.length;if(n<6)return null;
 const avg=k=>rows.reduce((a,r)=>a+r[k],0)/n;
 const x=avg('unidades_producidas'),z=avg('energia_s'),y=avg('costo_real_s');
 let xx=0,xz=0,zz=0,xy=0,zy=0,yy=0;
 for(const r of rows){
  const a=r.unidades_producidas-x,b=r.energia_s-z,c=r.costo_real_s-y;
  xx+=a*a;xz+=a*b;zz+=b*b;xy+=a*c;zy+=b*c;yy+=c*c;
 }
 const det=xx*zz-xz*xz;
 if(xx===0||zz===0||det<=xx*zz*1e-10||!yy)return null;
 const units=(xy*zz-zy*xz)/det,energy=(zy*xx-xy*xz)/det,intercept=y-units*x-energy*z;
 const residuals=rows.map(r=>r.costo_real_s-(intercept+units*r.unidades_producidas+energy*r.energia_s));
 const sse=residuals.reduce((a,v)=>a+v*v,0);
 return {n,units,energy,intercept,residuals,r2:1-sse/yy,rmse:Math.sqrt(sse/n)};
}
function residualStress(rows,plan,regression,minimum){
 if(!regression)return null;
 const simulations=1000,seed=314159265;
 let prng=seed;
 const draw=()=>{prng=(Math.imul(1664525,prng)+1013904223)>>>0;return regression.residuals[Math.floor((prng/4294967296)*regression.n)];};
 const sales=rows.reduce((s,r)=>s+r.sales,0);if(!sales)return null;
 let hits=0;const samples=[];
 for(let i=0;i<simulations;i++){
  const profit=rows.reduce((total,r,j)=>{
   const before=r.pretax-draw();
   return total+before-Math.max(0,before*plan[j].tasa_impuesto);
  },0);
  samples.push(profit);if(profit/sales<minimum)hits++;
 }
 samples.sort((a,b)=>a-b);
 return {simulations,seed,frequency:hits/simulations,p10:samples[Math.floor(simulations*.10)],p90:samples[Math.floor(simulations*.90)]};
}
