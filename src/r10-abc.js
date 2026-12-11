'use strict';
const R10_AB_POOLS=Object.freeze({
 COR:['FAB','Transformación','cif_corte_s','cutting'],ARM:['FAB','Ensamble','cif_armado_s','assembly'],DEP:['FAB','Activos de planta','depreciacion_s','dep'],
 ADM:['ADM','Administración','gasto_admin_s','admin'],VTA:['VTA','Comercial','gasto_ventas_s','selling'],FIN:['FIN','Tesorería','gasto_fin_s','finance']
});
const R10_AB_LABEL={FAB:'CIF inventariable',ADM:'Gasto de administración, no inventariable',VTA:'Gasto de ventas, no inventariable',FIN:'Gasto financiero, no inventariable'};
const R10_AB_IFRS='https://www.ifrs.org/supporting-implementation/supporting-materials-by-ifrs-standards/ifrs-18/key-terms/';
const R10_AB_DEFAULT=Object.freeze({schema:'reyna-abc/1',loteA_pct:55,
 actividades:[
  {id:'CORTE',nombre:'Cortar planchas',clase:'FAB',unidad:'minutos de corte',a:120,b:80},
  {id:'ARMADO',nombre:'Armar envases',clase:'FAB',unidad:'minutos de armado',a:70,b:130},
  {id:'PLANTA',nombre:'Uso de activos',clase:'FAB',unidad:'unidades producidas',a:1,b:1},
  {id:'CONTROL',nombre:'Control de operaciones',clase:'ADM',unidad:'documentos',a:7,b:3},
  {id:'COMERCIAL',nombre:'Gestionar pedidos',clase:'VTA',unidad:'pedidos',a:3,b:7},
  {id:'TESORERIA',nombre:'Financiar pedidos',clase:'FIN',unidad:'PEN-día',a:3500,b:2500}
 ],recursos:[
  {id:'COR',reparto:[{actividad:'CORTE',pct:100}]},{id:'ARM',reparto:[{actividad:'ARMADO',pct:100}]},
  {id:'DEP',reparto:[{actividad:'PLANTA',pct:100}]},{id:'ADM',reparto:[{actividad:'CONTROL',pct:100}]},
  {id:'VTA',reparto:[{actividad:'COMERCIAL',pct:100}]},{id:'FIN',reparto:[{actividad:'TESORERIA',pct:100}]}
 ]});
const R10_AB_TOL=.005;
let r10AbCurrent=null;
function r10CheckKeys(x,keys,label){
 if(!x||Array.isArray(x)||typeof x!=='object'||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))fail(label+': estructura no compatible.');
}
function r10Threshold(n,label,min,max,int=false){
 if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max||(int&&!Number.isInteger(n)))fail(label+': debe estar entre '+min+' y '+max+(int?' y ser entero.':'.'));
 return n;
}
function r10NormalizeAb(raw){
 r10CheckKeys(raw,['schema','loteA_pct','actividades','recursos'],'Configuración ABC');
 if(raw.schema!=='reyna-abc/1')fail('Versión de configuración no compatible.');
 r10Threshold(raw.loteA_pct,'Participación del lote A',1,99);
 if(!Array.isArray(raw.actividades)||!raw.actividades.length||raw.actividades.length>16)fail('Ingresa de una a 16 actividades.');
 if(!Array.isArray(raw.recursos)||raw.recursos.length!==6)fail('Se necesitan las seis bolsas únicas del plan.');
 const acts=new Map(),seen=new Set(),targeted=new Set();
 for(const a of raw.actividades){
  r10CheckKeys(a,['id','nombre','clase','unidad','a','b'],'Actividad');
  if(typeof a.id!=='string'||!/^[A-Z][A-Z0-9_-]{0,19}$/.test(a.id)||acts.has(a.id)||!Object.hasOwn(R10_AB_LABEL,a.clase))fail('Actividad con identificador repetido, inválido o clase desconocida.');
  const name=validText(a.nombre,'Nombre de actividad'),unit=validText(a.unidad,'Unidad del inductor');
  if(unit==='unidades producidas'&&(a.clase!=='FAB'||a.a!==1||a.b!==1))fail('Inductor unidades producidas: usa clase FAB y a=1, b=1 (se derivan del volumen).');
  acts.set(a.id,{id:a.id,name,unit,cls:a.clase,a:numeric(a.a,a.id+' lote A'),b:numeric(a.b,a.id+' lote B')});
 }
 const sources=[];
 for(const r of raw.recursos){
  r10CheckKeys(r,['id','reparto'],'Bolsa');
  if(!Object.hasOwn(R10_AB_POOLS,r.id)||seen.has(r.id))fail('Bolsa desconocida o repetida: '+String(r.id)+'.');
  const [cls,center,source,key]=R10_AB_POOLS[r.id];seen.add(r.id);
  if(!Array.isArray(r.reparto)||!r.reparto.length||r.reparto.length>16)fail(r.id+': falta reparto a actividades.');
  const seenA=new Set(),edges=[];
  for(const e of r.reparto){
   r10CheckKeys(e,['actividad','pct'],r.id+' reparto');
   if(!acts.has(e.actividad)||seenA.has(e.actividad))fail(r.id+': actividad desconocida o repetida.');
   if(acts.get(e.actividad).cls!==cls)fail(r.id+': no se permite cruzar fabricación con gastos ni familias de gasto.');
   const pct=r10Threshold(e.pct,r.id+' porcentaje',.000001,100);
   seenA.add(e.actividad);targeted.add(e.actividad);edges.push({id:e.actividad,pct});
  }
  if(Math.abs(edges.reduce((s,e)=>s+e.pct,0)-100)>1e-9)fail(r.id+': el reparto proporcional debe sumar 100%.');
  sources.push({id:r.id,cls,center,source,key,edges});
 }
 if(targeted.size!==acts.size)fail('Hay una actividad no vinculada a ninguna bolsa.');
 return {lotPct:raw.loteA_pct,acts,sources};
}
function r10AbRecords(row,config){
 const aUnits=Math.floor(row.made*config.lotPct/100),bUnits=row.made-aUnits;
 if(aUnits<1||bUnits<1)fail(row.period+': la proporción no deja unidades en los dos lotes.');
 const resources=config.sources.flatMap(r=>r.edges.map(e=>({pool:r.id,center:r.center,field:'Plan.'+r.source,cls:r.cls,id:e.id,sourceTotal:row[r.key],pct:e.pct,value:row[r.key]*e.pct/100})));
 const activities=[...config.acts.values()].map(ac=>{
  const value=resources.filter(r=>r.id===ac.id).reduce((s,r)=>s+r.value,0);
  const a=ac.unit==='unidades producidas'?aUnits:ac.a,b=ac.unit==='unidades producidas'?bUnits:ac.b;
  if(value>0&&a+b===0)fail(ac.id+': hay una bolsa positiva sin consumo medido.');
  const rate=a+b>0?value/(a+b):0;
  const aValue=a*rate,bValue=b*rate;
  return {...ac,value,a,b,rate,aValue,bValue,gap:value-aValue-bValue};
 });
 const by=cls=>activities.filter(r=>r.cls===cls).reduce((s,r)=>s+r.value,0);
 const expected={FAB:row.cif,ADM:row.admin,VTA:row.selling,FIN:row.finance};
 const lots=[['A',aUnits,'aValue'],['B',bUnits,'bValue']].map(([id,units,prop])=>{
  const abc=cls=>activities.filter(r=>r.cls===cls).reduce((s,r)=>s+r[prop],0);
  const direct=row.mp*units/row.made+row.labor*units/row.made, fab=abc('FAB'),admin=abc('ADM'),selling=abc('VTA'),fin=abc('FIN');
  return {id,units,direct,fab,made:direct+fab,admin,selling,fin,periodCost:admin+selling+fin,analytic:direct+fab+admin+selling+fin};
 });
 const total=(rows,k)=>rows.reduce((s,r)=>s+r[k],0);
 const crossChecks=[...Object.keys(expected).map(k=>[R10_AB_LABEL[k],by(k),expected[k]]),['Costo producido',total(lots,'made'),row.productionCost],
  ['Gasto del período de los lotes',total(lots,'periodCost'),row.overhead],
  ['Descuadre por actividad',Math.max(0,...activities.map(r=>Math.abs(r.gap))),0],['Descuadre en balance del presupuesto',row.diff,0]];
 const op=row.sales-row.cogs-by('ADM')-by('VTA'),fin=-by('FIN'),tax=-row.tax;
 const pnl=[['Operación','Ventas',row.sales],['Operación','Costo de ventas',-row.cogs],['Operación','Administración',-by('ADM')],['Operación','Ventas, gasto',-by('VTA')],['Subtotal','Resultado operativo',op],['Inversión','Sin partidas del caso',0],['Subtotal','Antes de financiación e impuesto',op],['Financiación','Gasto financiero del plan',fin],['Subtotal','Antes de impuesto',op+fin],['Impuesto a las ganancias','Impuesto estimado',tax],['Operaciones discontinuadas','Sin partidas del caso',0],['Total','Utilidad neta conciliada',op+fin+tax]];
 crossChecks.push(['Utilidad neta en la cédula',op+fin+tax,row.profit]);
 if(crossChecks.some(([,calc,ref])=>Math.abs(calc-ref)>=R10_AB_TOL))fail('Los repartos no concilian con el presupuesto original.');
 return {period:row.period,resources,activities,lots,crossChecks,pnl};
}
function r10AbRisk(data,base,{seed,count,exposure,cashFloor}){
 r10Threshold(seed,'Semilla',0,4294967295,true);
 r10Threshold(count,'Corridas',100,1500,true);
 r10Threshold(exposure,'CIF de corte expuesto (%)',0,100);
 r10Threshold(cashFloor,'Piso de caja mensual',0,1e10);
 if(base.length!==12||!base[0].period.endsWith('-01')||base.some(r=>!Number.isFinite(r.cutting)))fail('La simulación requiere los doce meses de enero a diciembre.');
 const regression=historyRegression(data.history);
 if(!regression)fail('El histórico de energía requiere al menos seis observaciones de producción con variación.');
 const fitted=data.history.map(h=>regression.intercept+regression.slope*h.unidades_producidas);
 if(fitted.some(v=>!Number.isFinite(v)||v<=0))fail('Regresión de energía sin ajuste positivo para todas las observaciones; no se calcula riesgo.');
 const raw=regression.residuals.map((res,i)=>res/fitted[i]),avg=raw.reduce((a,b)=>a+b,0)/raw.length;
 const errors=raw.map(e=>e-avg),projections=energyProjection(base,regression);
 const holdout=data.history.slice(-3), train=historyRegression(data.history.slice(0,-3));
 const holdoutMAE=train?holdout.reduce((n,h)=>n+Math.abs(h.energia_s-Math.max(0,train.intercept+train.slope*h.unidades_producidas)),0)/holdout.length:null;
 const baseTotal=aggregate(base);
 if(baseTotal.margin===null)fail('El margen no se puede medir cuando el plan anual no tiene ventas.');
 let gen=seed, belowMargin=0, belowCash=0, maxGap=0, clipped=0;
 const originalMin=Math.min(...base.map(r=>r.cash));
 const samples=[],draw=()=>{gen=(Math.imul(1664525,gen)+1013904223)>>>0;return errors[Math.floor((gen/4294967296)*errors.length)];};
 const cashBaseFloor=exposure/100;
 for(let i=0;i<count;i++){
  const changed={...data,plan:data.plan.map(row=>{
   const idx=1+draw();if(idx<0)clipped++;
   return {...row,cif_corte_s:row.cif_corte_s*((1-cashBaseFloor)+cashBaseFloor*Math.max(0,idx))};
  })};
  const rows=budget(changed),tot=aggregate(rows);
  const minCash=Math.min(...rows.map(r=>r.cash));
  const missMargin=tot.margin<data.policy.margen_minimo,missCash=minCash<cashFloor;
  belowMargin+=Number(missMargin);belowCash+=Number(missCash);
  maxGap=Math.max(maxGap,...rows.map(r=>Math.abs(r.diff)));
  samples.push({run:i+1,margin:tot.margin,profit:tot.profit,closeCash:tot.cash,minCash,missMargin,missCash});
 }
 if(maxGap>=R10_AB_TOL)fail('Una corrida no concilia el balance; no se publican frecuencias.');
 const intervals=[['margin','Margen neto anual',baseTotal.margin],['profit','Utilidad neta anual',baseTotal.profit],['closeCash','Caja de diciembre',baseTotal.cash],['minCash','Menor caja mensual',originalMin]].map(([k,label,original])=>{
  const sorted=samples.map(s=>s[k]).sort((a,b)=>a-b);
  return {k,label,original,p10:quantile(sorted,.1),p50:quantile(sorted,.5),p90:quantile(sorted,.9)};
 });
 return {seed,count,exposure,cashFloor,regression,projections,intervals,samples,belowMargin,belowCash,maxGap,clipped,holdoutMAE,marginFloor:data.policy.margen_minimo};
}
function r10AbReal(){
 if(!state.data)return;
 const raw=$('r10-ab-config').value;
 if(raw&&raw.length>24000)fail('La configuración supera 24 KB.');
 let config;try{config=r10NormalizeAb(raw.trim()?JSON.parse(raw):R10_AB_DEFAULT);}catch(e){if(e instanceof SyntaxError)fail('La configuración no es un JSON válido. Usa la plantilla.');throw e;}
 const idx=Number($('r10-ab-period').value);
 if(!Number.isInteger(idx)||idx<0||idx>=state.base.length)fail('Selecciona el mes cuyo reparto quieres revisar.');
 const records=r10AbRecords(state.base[idx],config);
 const risk=r10AbRisk(state.data,state.base,{seed:$('r10-ab-seed').valueAsNumber,count:$('r10-ab-cases').valueAsNumber,exposure:$('r10-ab-exposure').valueAsNumber,cashFloor:$('r10-ab-floor').valueAsNumber});
 return {records,risk};
}
function r10AbNumber(v){return v===null?'No medible':new Intl.NumberFormat('es-PE',{maximumFractionDigits:4}).format(v);}
function r10AbRender({records:r,risk:s}){
 $('r10-ab-out').replaceChildren(
  printable(r.period+' | Recursos a actividades',['Bolsa / centro','Fuente','Actividad','Clase','Participación','Reparto'],
   r.resources.map(x=>[x.pool+' / '+x.center,x.field,x.id,R10_AB_LABEL[x.cls],pct(x.pct/100),money(x.value)])),
  printable('Actividades a lotes',['Actividad','Inductor','Consumo A','Consumo B','Tasa S/','Asignado A','Asignado B'],
   r.activities.map(a=>[a.name,a.unit,r10AbNumber(a.a),r10AbNumber(a.b),r10AbNumber(a.rate),money(a.aValue),money(a.bValue)])),
  printable('Lotes del mismo SKU',['Lote','Unidades','Directos','CIF','Costo producido','Adm.','Ventas','Finanzas','Costo ampliado¹'],
   r.lots.map(x=>[x.id,int(x.units),money(x.direct),money(x.fab),money(x.made),money(x.admin),money(x.selling),money(x.fin),money(x.analytic)])),
  make('p','¹ El costo ampliado es analítico; los gastos del período no entran al inventario ni se descuentan dos veces.'),
  printable('Mapa didáctico de presentación NIIF 18',['Categoría','Partida','Importe'],r.pnl.map(([c,n,v])=>[c,n,money(v)])),
  make('p','El piloto no tiene partidas de inversión en resultados ni operaciones discontinuadas. La clasificación es específica del caso y no certifica cumplimiento.'),
  printable('Conciliación con el presupuesto',['Concepto','Calculado','Base','Diferencia'],r.crossChecks.map(([n,x,y])=>[n,money(x),money(y),money(x-y)])),
  printable('Simulación anual: percentiles del resultado modelado',['Métrica','Base','P10','P50','P90'],s.intervals.map(({k,label,original,p10,p50,p90})=>[label,...[original,p10,p50,p90].map(x=>k==='margin'?pct(x):money(x))])),
  make('p','Margen anual menor que '+pct(s.marginFloor)+': '+s.belowMargin+'/'+s.count+' corridas. Menor caja mensual por debajo de '+money(s.cashFloor)+': '+s.belowCash+'/'+s.count+' corridas. Máximo descuadre de balance: '+money(s.maxGap)+'.'),
  make('p','Semilla '+s.seed+'. Se remuestrean con reemplazo los residuos relativos centrados de energía ('+s.regression.n+' meses sintéticos) y se ajusta '+pct(s.exposure/100)+' del CIF de corte; los demás costos y el plan de ventas no cambian. Los residuos se simulan independientemente entre meses. Estos resultados describen el modelo, no la probabilidad real de la empresa.','evidence'),
  make('p','R² de calibración: '+r10AbNumber(s.regression.r2)+'. Meses fuera del rango histórico de producción: '+s.projections.filter(r=>r.extrapolated).length+'. Comparación interna: ajuste con los meses anteriores y error absoluto medio en los últimos tres: '+(s.holdoutMAE===null?'no medible':money(s.holdoutMAE))+'. Los P10/P50/P90 no son intervalos de confianza; no hay validación con datos de mercado.','evidence')
 );
}
function r10AbExcel({records:r,risk:s}){
 return [['Ficha',[
  ['Contenido','Costeo por actividades y simulación presupuestaria'],['Empresa',state.data.company.nombre],['Producto',state.data.company.producto],['Mes de reparto',r.period],
  ['Calibración','Histórico sintético de energía vs unidades. OLS y remuestreo mensual i.i.d. de residuos relativos centrados con reemplazo.'],
  ['Aplicación','Exposición en CIF de corte. Se conserva el resto del presupuesto y se recalculan estado de resultados, caja y balance.'],
  ['Alcance','Un SKU, dos objetos/lotes; la distribución no cambia el presupuesto oficial. No representa probabilidad empresarial ni NIIF 18 certificado.'],
  ['Fuente NIIF 18',R10_AB_IFRS],['Semilla',s.seed],['Corridas',s.count],['Exposición (%)',s.exposure],['Piso de caja S/',s.cashFloor],
  ['Margen mínimo',s.marginFloor],['Corridas margen por debajo',s.belowMargin],['Corridas caja por debajo',s.belowCash],['R2 de energía',s.regression.r2],['Observaciones',s.regression.n],['MAE de los últimos 3 meses S/',s.holdoutMAE],
  ['Ajustes de energía truncados a cero',s.clipped],['Máximo descuadre de balance',s.maxGap]
 ]],['Recursos',[
  ['Bolsa','Centro','Fuente','Clase','Actividad','Costo bolsa','Participación (%)','Costo repartido'],...r.resources.map(x=>[x.pool,x.center,x.field,R10_AB_LABEL[x.cls],x.id,x.sourceTotal,x.pct,x.value])
 ]],['Actividades',[
  ['ID','Actividad','Clase','Inductor','Costo','Consumo A','Consumo B','Tasa','Reparto A','Reparto B','Descuadre'],...r.activities.map(x=>[x.id,x.name,R10_AB_LABEL[x.cls],x.unit,x.value,x.a,x.b,x.rate,x.aValue,x.bValue,x.gap])
 ]],['Lotes',[
  ['Lote','Unidades','Directos','CIF','Fabricación','Gasto Administración','Gasto ventas','Gasto finanzas','Costo analítico'],...r.lots.map(x=>[x.id,x.units,x.direct,x.fab,x.made,x.admin,x.selling,x.fin,x.analytic])
 ]],['Presentacion',[
  ['Categoría','Partida','Importe S/'],...r.pnl
 ]],['Conciliacion',[
  ['Concepto','Calculado','Base','Diferencia'],...r.crossChecks.map(([n,a,b])=>[n,a,b,a-b])
 ]],['Percentiles',[
  ['Métrica (margen en fracción)','Base','P10','P50','P90'],...s.intervals.map(x=>[x.label,x.original,x.p10,x.p50,x.p90])
 ]],['Corridas',[
  ['Corrida','Margen neto anual','Utilidad anual','Caja final','Menor caja mensual','Margen bajo umbral (0/1)','Caja bajo piso (0/1)'],...s.samples.map(x=>[x.run,x.margin,x.profit,x.closeCash,x.minCash,Number(x.missMargin),Number(x.missCash)])
 ]]];
}
function r10AbInvalidate(text){
 r10AbCurrent=null;$('r10-ab-export').disabled=true;
 $('r10-ab-out').replaceChildren(...(text?[make('p',text,'evidence')]:[]));
}
function r10AbcReset(){
 const m=$('r10-ab-period');
 m.replaceChildren(...state.base.map((r,i)=>{const o=make('option',r.period);o.value=String(i);return o;}));
 m.value=String(state.month);
 $('r10-ab-config').value='';r10AbInvalidate();
}
for(const k of ['period','config','seed','cases','exposure','floor']){
 $('r10-ab-'+k).oninput=()=>{if(r10AbCurrent)r10AbInvalidate('Cambiaste los insumos. Vuelve a calcular antes de exportar.');};
}
$('r10-ab-template').onclick=()=>download(JSON.stringify(R10_AB_DEFAULT,null,2),'application/json;charset=utf-8','REYNA_ABC_Configuracion_Ejemplo.json');
$('r10-ab-form').onsubmit=e=>{
 e.preventDefault();
 try{const result=r10AbReal();if(!result)return;r10AbRender(result);r10AbCurrent=result;$('r10-ab-export').disabled=false;status('Reparto conciliado y simulación calculada sin cambiar el plan.');}
 catch(e){r10AbInvalidate();status(e.message,true);}
};
$('r10-ab-export').onclick=()=>{if(r10AbCurrent)downloadBook(r10AbExcel(r10AbCurrent),'REYNA_ABC_Riesgo_'+r10AbCurrent.records.period+'.xlsx');};
