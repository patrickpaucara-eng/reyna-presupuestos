const $=id=>document.getElementById(id);
const moneyFmt=new Intl.NumberFormat('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2});
const intFmt=new Intl.NumberFormat('es-PE');
const money=x=>'S/ '+moneyFmt.format(Math.abs(x)<.005?0:x);
const pct=x=>x===null?'No aplica':moneyFmt.format(x*100)+' %';
const int=x=>intFmt.format(x);
const state={data:null,base:null,scenario:null,adjustment:{material:0,price:0},source:'',month:0,lotAllocation:null,revisions:[],selectedRevision:null,profiles:[],profileOrigin:null};
let opened=0,actualOpening=0;
function make(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function show(n){
 if(n!==1&&!state.data)return;
 for(const i of [1,2,3]){$('screen'+i).hidden=i!==n;const b=$('go'+i);if(i===n)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');}
 $('screen'+n).querySelector('h1').setAttribute('tabindex','-1');$('screen'+n).querySelector('h1').focus();
}
function status(msg,error=false){const el=$('notice');el.textContent=msg;el.dataset.error=String(error);el.hidden=!msg;}
function printable(title,headers,records){
 const box=make('section',undefined,'detailbox');
 box.append(make('h2',title));
 const frame=make('div',undefined,'tablebox');frame.tabIndex=0;frame.setAttribute('aria-label',title);
 const table=make('table'),head=make('thead'),body=make('tbody'),thead=make('tr');
 for(const h of headers){const el=make('th',h);el.scope='col';thead.append(el);}
 head.append(thead);table.append(head,body);
 for(const rec of records){
  const row=make('tr');
  for(let i=0;i<rec.length;i++){
   const el=make(i?'td':'th',rec[i]);
   if(!i)el.scope='row';row.append(el);
  }
  body.append(row);
 }
 frame.append(table);box.append(frame);return box;
}
const lines=(title,rows)=>printable(title,['Concepto','Importe o cantidad'],rows);
function metric(caption,value){const item=make('div',undefined,'metric');item.append(make('span',caption),make('b',value));return item;}
function summaryRows(rows){return rows.map(r=>[r.period,int(r.made),money(r.sales),money(r.cogs),money(r.profit),money(r.cash),money(r.diff)]);}
function renderBase(){
 const a=aggregate(state.base),c=state.data.company;
 $('company').textContent=c.nombre+' · Presupuesto';
 $('source').textContent=c.producto+' · '+state.base[0].period+' a '+state.base.at(-1).period+' · '+state.source;
 $('metrics').replaceChildren(metric('Ventas del periodo',money(a.sales)),metric('Utilidad neta',money(a.profit)),metric('Margen neto',pct(a.margin)),metric('Caja al cierre',money(a.cash)));
 $('period').replaceChildren(...state.base.map(r=>make('option',r.period)));
 $('period').selectedIndex=state.month;
 $('monthly').replaceChildren(printable('Presupuesto por mes',['Mes','Producción (u)','Ventas','Costo de ventas','Utilidad neta','Caja final','Descuadre'],summaryRows(state.base)));
 renderDetails();renderGraphics();
}
function renderDetails(){
 const r=state.base[state.month];
 $('detail').replaceChildren(
  lines(r.period+' · Producción y costeo por actividad',[
   ['Inventario inicial (u)',int(r.begin)],['Ventas (u)',int(r.sold)],['Producción requerida (u)',int(r.made)],['Inventario final (u)',int(r.ending)],
   ['Materia prima directa',money(r.mp)],['Mano de obra directa',money(r.labor)],['CIF de corte',money(r.cutting)],['CIF de armado',money(r.assembly)],['Depreciación de planta',money(r.dep)],['Costo total de producción',money(r.productionCost)],['Costo unitario producido',money(r.unitNew)],['Costo promedio de unidades disponibles',money(r.unit)],['Costo de ventas',money(r.cogs)],['Valor final de productos terminados',money(r.inventory)]
  ]),
  lines(r.period+' · Estado de resultados',[
   ['Ventas',money(r.sales)],['Costo de ventas',money(r.cogs)],['Utilidad bruta',money(r.gross)],['Gastos administrativos',money(r.admin)],['Gastos de ventas',money(r.selling)],['Gastos financieros',money(r.finance)],['Resultado antes de impuestos',money(r.pretax)],['Impuesto estimado',money(r.tax)],['Utilidad neta',money(r.profit)],['Margen neto',pct(r.margin)]
  ]),
  lines(r.period+' · Flujo de caja',[
   ['Caja inicial',money(r.openingCash)],['Cobros de clientes',money(r.collections)],['Pagos a proveedores',money(r.supplier)],['Mano de obra pagada',money(r.labor)],['CIF pagado (sin depreciación)',money(r.cutting+r.assembly)],['Otros gastos pagados',money(r.overhead)],['Impuesto pagado',money(r.tax)],['Flujo operativo neto',money(r.operations)],['Inversión pagada',money(r.capex)],['Caja final',money(r.cash)]
  ]),
  lines(r.period+' · Balance',[
   ['Caja',money(r.cash)],['Cuentas por cobrar',money(r.ar)],['Inventario de productos terminados',money(r.inventory)],['Activo fijo neto',money(r.fixed)],['Total activo',money(r.assets)],['Cuentas por pagar',money(r.ap)],['Deuda',money(r.debt)],['Total pasivo',money(r.liabilities)],['Patrimonio',money(r.equity)],['Pasivo más patrimonio',money(r.liabEquity)],['Diferencia activo − pasivo y patrimonio',money(r.diff)]
  ])
 );
 const warnings=make('p',r.risks.join(' ')||'No se activaron alertas en este mes.',r.risks.length?'warn':'ok');
 $('detail').append(warnings);renderLots(true);
}
function renderComparison(){
 r15QuickView();
 const b=aggregate(state.base),s=aggregate(state.scenario),x=state.adjustment;
 const summary=make('p','Materia prima: '+pct(x.material/100)+' · Precio de venta: '+pct(x.price/100)+' · Meses con alertas: '+int(s.risky)+' de '+int(s.months));
 const rows=[['Ventas',money(b.sales),money(s.sales),money(s.sales-b.sales)],['Utilidad neta',money(b.profit),money(s.profit),money(s.profit-b.profit)],['Margen neto',pct(b.margin),pct(s.margin),b.margin===null||s.margin===null?'No aplica':moneyFmt.format((s.margin-b.margin)*100)+' p.p.'],['Caja al cierre',money(b.cash),money(s.cash),money(s.cash-b.cash)]];
 $('comparison').replaceChildren(summary,printable('Base frente al escenario',['Indicador','Base','Escenario','Diferencia'],rows));
 $('preset-comparison').replaceChildren(printable('Tres alternativas para decidir',['Caso','Cambio MP','Cambio precio','Ventas','Utilidad neta','Margen neto','Caja final'],presetComparison(state.data).map(r=>[r.name,pct(r.material/100),pct(r.price/100),money(r.sales),money(r.profit),pct(r.margin),money(r.cash)])),make('p','Los porcentajes son supuestos fijos del ejercicio, no estimaciones. Comparan los mismos meses y unidades. Usa el escenario personalizado para aplicar otros cambios.','evidence'));
 $('comparison').append(printable('Variación por mes',['Mes','Δ Ventas','Δ Utilidad','Δ Caja final','Alertas del escenario'],state.scenario.map((r,i)=>[r.period,money(r.sales-state.base[i].sales),money(r.profit-state.base[i].profit),money(r.cash-state.base[i].cash),r.risks.join(' ')||'Sin alertas'])));
 const h=state.data.history;
 renderAnalytics();
 const intro=make('p','Los datos históricos son descriptivos. No alimentan el plan ni constituyen un pronóstico.');
 if(!h.length){$('history').replaceChildren(make('h2','Histórico recibido'),intro,make('p','El archivo no tiene meses históricos.'));return;}
 $('history').replaceChildren(printable('Histórico recibido',['Mes','Producción (u)','Energía','Costo real','Ventas reales','Costo real por unidad'],h.map(r=>[r.periodo,int(r.unidades_producidas),money(r.energia_s),money(r.costo_real_s),money(r.ventas_reales_s),r.unidades_producidas?money(r.costo_real_s/r.unidades_producidas):'No aplica'])),intro);
}
function prepareWorking({tables,adjustment={material:0,price:0},period,annualRates,quarter,lot,revisions:portfolio,selectedRevision:selected},strict=false){
 const data=validate(tables),base=budget(data),scenario=budget(data,adjustment);
 const month=Math.max(0,base.findIndex(r=>r.period===period));
 const annual=annualRates?{rates:annualRates,rows:forecast(data,annualRates)}:null;
 const revision=quarter?{q:quarter.q,sales:quarter.sales,cogs:quarter.cogs,result:quarterRevision(base,quarter.q,quarter.sales,quarter.cogs)}:null;
 const revisions=restoreRevisions(base,portfolio);
 const selectedRevision=selected?revisions.find(r=>r.id===selected):null;
 if(selected&&!selectedRevision)fail('No se encontró la revisión activa del respaldo.');
 const active=selectedRevision||revision;
 const lotRow=lot&&base.find(r=>r.period===lot.period);
 if(strict&&lot&&!lotRow)fail('El lote guardado no pertenece al presupuesto.');
 if(strict&&period!==undefined&&!base.some(r=>r.period===period))fail('El mes seleccionado no pertenece al presupuesto.');
 const lotAllocation=lotRow?prepareLotView(lotRow,lot.inputs):null;
 return {data,base,scenario,adjustment,month,annual,revision:active,lotAllocation,revisions,selectedRevision:selectedRevision?.id??null};
}
function applyWorking(working,source,profileOrigin=null){
 if(r19Receipts.length)fail('Este maestro tiene costos guardados. Conserva el original: usa la comparación o abre otro trabajo en una pestaña nueva.');
 clearActualInput();
 Object.assign(state,working,{source,profileOrigin});
 r06Reset();r08Reset();r10qReset();r10AbcReset();r13Reset();r15ResetGuide();r16Reset();r212Clear();
 const {adjustment,annual,revision:active}=working;
 const selectedRevision=working.revisions.find(r=>r.id===working.selectedRevision);
 $('material').value=adjustment.material;$('price').value=adjustment.price;
 $('year-units').value=annual?.rates.units??0;$('year-price').value=annual?.rates.price??0;$('year-mp').value=annual?.rates.material??0;
 $('quarter-no').value=active?.q??1;$('actual-sales').value=active?.sales??'';$('actual-cogs').value=active?.cogs??'';$('revision-name').value=selectedRevision?.name??'';
 $('go2').disabled=false;$('go3').disabled=false;
 renderBase();renderComparison();renderForecast();renderQuarter();renderProfiles();show(2);status(source+' cargado correctamente.');
}
function load(tables,source,adjustment,period,annualRates,quarter,lot,revisions,selectedRevision){
 applyWorking(prepareWorking({tables,adjustment,period,annualRates,quarter,lot,revisions,selectedRevision}),source);
}
function download(content,type,name){
 const url=URL.createObjectURL(new Blob([content],{type}));
 const a=make('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportCsv(){
 const output=[['version','periodo','produccion_u','ventas_s','costo_ventas_s','utilidad_neta_s','caja_final_s','activos_s','pasivo_patrimonio_s','diferencia_s']];
 for(const [kind,series] of [['Base',state.base],['Escenario',state.scenario]])for(const r of series){
  const v=x=>(Math.abs(x)<.005?0:x).toFixed(2);
  output.push([kind,r.period,r.made,...[r.sales,r.cogs,r.profit,r.cash,r.assets,r.liabEquity,r.diff].map(v)]);
 }
 download('\ufeff'+output.map(r=>r.join(',')).join('\r\n'),'text/csv;charset=utf-8','REYNA-resultados.csv');
}
for(const i of [1,2,3])$('go'+i).onclick=()=>{status('');show(i);};
$('demo').onclick=()=>{opened++;try{load(DEMO,'Caso sintético integrado');}catch(e){status(e.message,true);}};
$('xlsx').onchange=async({target,demo=false})=>{
 const file=target.files[0];if(!file)return;
 const ticket=++opened;target.value='';status('Leyendo el Excel sin conexión…');
 try{
  if(!/\.xlsx$/i.test(file.name))fail('Elige un archivo .xlsx.');
  const tables=await parseXlsx(file,Object.keys(SCHEMA),{strictPlan:true});
  let baseHash=null;
  // SHA is needed only for R06. Previous offline behavior remains available if Web Crypto is unavailable.
  if(globalThis.crypto?.subtle){
   try{baseHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');}
   catch(_e){}
  }
  if(ticket===opened){load(tables,demo?'Ejemplo sintético integrado (Excel exacto)':'Excel importado');state.r06BaseFileSha=baseHash;}
 }catch(e){if(ticket===opened)status('No se pudo cargar. '+e.message+' '+(state.data?'Se conservó el presupuesto anterior. Elige otro archivo.':'Elige otro Excel o pulsa «Probar con datos de ejemplo».'),true);}
};
$('reopen').onchange=async({target})=>{
 const file=target.files[0];if(!file)return;
 const ticket=++opened;target.value='';
 try{
  if(file.size>2*1024*1024)fail('El respaldo supera 2 MB.');
  const saved=JSON.parse(await file.text());
  if(!saved||saved.format!=='reyna-presupuesto'||![1,2,3].includes(saved.version))fail('No es un respaldo compatible con este piloto.');
  if(ticket!==opened)return;
  if(saved.version===3){openPortablePortfolio(saved);return;}
  if(file.size>300*1024)fail('El respaldo de este formato supera 300 KB.');
  load(saved.tables,'Respaldo reabierto',saved.adjustment,saved.period,saved.annualRates,saved.quarter,saved.lot,saved.version===2?saved.revisions:undefined,saved.version===2?saved.selectedRevision:undefined);
 }catch(e){if(ticket===opened)status('No se pudo reabrir. '+e.message,true);}
};
$('simGo').onclick=()=>{status('');show(3);};
$('period').onchange=()=>{state.month=$('period').selectedIndex;renderDetails();r16Reset();r212Result('abc');};
$('scenario').onsubmit=e=>{
 e.preventDefault();
 try{
  const adjustment={material:$('material').valueAsNumber,price:$('price').valueAsNumber};
  state.scenario=budget(state.data,adjustment);state.adjustment=adjustment;renderComparison();status('Escenario recalculado. El plan base no se modificó.');
 }catch(e){status(e.message,true);}
};
$('save').onclick=()=>{
 if(state.profiles.length){savePortablePortfolio();return;}
 download(JSON.stringify({format:'reyna-presupuesto',version:2,...workingPayload(state)},null,2),'application/json;charset=utf-8','REYNA-respaldo.json');
 status('Respaldo generado con el último escenario calculado.');
};
$('csv').onclick=()=>{exportCsv();status('CSV generado con el último escenario calculado.');};
$('print').onclick=()=>window.print();
for(const [sheet,fields] of Object.entries(SCHEMA)){
 const keys={Empresa:EMP,Apertura:OPEN,Politicas:POL}[sheet];
 const p=make('p');p.append(make('b',sheet+': '),document.createTextNode(fields.join(', ')+(keys?' · Claves: '+keys.join(', '):'')));
 $('schema').append(p);
}
$('schema').append(make('p','Usa aaaa-mm como texto, porcentajes como números (0,30 = 30 %) y pega las fórmulas como valores.'));
for(const p of [
 'Un producto en soles. Cada mes se fabrica lo vendido más el inventario final requerido, menos el inventario inicial. Los costos de materia prima y mano de obra se cargan directamente.',
 'Corte y armado son dos bolsas mensuales de actividad asignadas al único producto. La depreciación se muestra por separado dentro del CIF. No se cobra dos veces ni sale de caja. No hay inductores entre productos, inventario de materia prima ni producción en proceso.',
 'Se usa promedio ponderado mensual de productos terminados. Los gastos administrativos, de venta y financieros no forman parte del costo de fabricación.',
 'Al mes siguiente se cobra y paga el saldo de cuentas por cobrar y pagar. El pago a crédito se aplica únicamente a materia prima; mano de obra, CIF sin depreciación, gastos, impuesto e inversión se pagan ese mes.',
 'El impuesto presupuestado aplica sobre utilidad positiva y no recoge diferencias tributarias. La deuda no cambia; no hay aportes ni dividendos. No se redondea hasta mostrar los resultados.',
 'La simulación cambia solo precio y materia prima. Las alertas de margen, aumento de materia prima, CIF y caja sirven para revisar; no son recomendaciones automáticas.'
])$('assumptions').append(make('p',p));

function ratio(x){return x===null?'No aplica':moneyFmt.format(x)+'×';}
function duPontRows(b,s){
 return [['Margen neto',pct(b.margin),pct(s.margin)],['Rotación de activos',ratio(b.turnover),ratio(s.turnover)],['Multiplicador patrimonial',ratio(b.multiplier),ratio(s.multiplier)],['Rentabilidad del patrimonio (ROE)',pct(b.roe),pct(s.roe)]];
}
function renderAnalytics(){
 const base=dupont(state.base,state.data.opening), sc=dupont(state.scenario,state.data.opening);
 const a=$('analysis'),x=state.adjustment;
 const meaning=[];
 if(x.price)meaning.push('El precio '+(x.price>0?'sube':'baja')+' '+pct(Math.abs(x.price)/100)+'; cambia ventas y cobros sin modificar unidades.');
 if(x.material)meaning.push('La materia prima '+(x.material>0?'sube':'baja')+' '+pct(Math.abs(x.material)/100)+'; cambia producción valorizada, pagos y costo de ventas.');
 if(!meaning.length)meaning.push('No hay un cambio aplicado; ambos planes tienen las mismas premisas.');
 const b=aggregate(state.base),s=aggregate(state.scenario);
 meaning.push('El efecto neto del escenario en utilidad es '+money(s.profit-b.profit)+'. La caja final cambia '+money(s.cash-b.cash)+'.');
 if(base.roe!==null&&sc.roe!==null&&base.turnover!==null&&sc.turnover!==null&&base.margin!==null&&sc.margin!==null&&base.multiplier!==null&&sc.multiplier!==null){
  const fields=[['margen',(sc.margin-base.margin)*base.turnover*base.multiplier],['rotación',sc.margin*(sc.turnover-base.turnover)*base.multiplier],['apalancamiento',sc.margin*sc.turnover*(sc.multiplier-base.multiplier)]];
  fields.sort((aa,bb)=>Math.abs(bb[1])-Math.abs(aa[1]));
  if(Math.abs(fields[0][1])>.00005)meaning.push('En la descomposición del cambio de ROE, el mayor aporte viene de '+fields[0][0]+' ('+moneyFmt.format(fields[0][1]*100)+' p.p., orden margen → rotación → apalancamiento).');
 }
 a.replaceChildren(printable('DuPont: rentabilidad del patrimonio',['Componente','Base','Escenario'],duPontRows(base,sc)),make('p','Promedios simples de saldos inicial y final; rentabilidad sobre el horizonte importado, no anualizada.', 'evidence'),make('p',meaning.join(' ')));
 const p=state.data.policy;
 const maxCif=Math.max(...state.scenario.map(r=>r.cif));
 const observedMargin=state.scenario.map(r=>r.margin).filter(v=>v!==null);
 a.append(printable('Control de políticas',['Política','Límite','Observado','Resultado'],[
  ['Margen neto mensual mínimo',pct(p.margen_minimo),observedMargin.length?pct(Math.min(...observedMargin)):'No aplica',observedMargin.length?(Math.min(...observedMargin)<p.margen_minimo?'Revisar':'Cumple'):'Sin ventas'],
  ['Aumento máximo de materia prima',pct(p.alza_mp_max),pct(state.adjustment.material/100),state.adjustment.material/100>p.alza_mp_max?'Revisar':'Cumple'],
  ['CIF mensual máximo (incluye depreciación)',money(p.cif_max_s),money(maxCif),maxCif>p.cif_max_s+.005?'Revisar':'Cumple']
 ]),make('p','Caja negativa: '+state.scenario.filter(r=>r.cash<0).length+' de '+s.months+' meses.'));
 const regression=historyRegression(state.data.history);
 const risk=residualStress(state.scenario,state.data.plan,regression,p.margen_minimo);
 if(!regression){a.append(make('p','Sin ajuste de energía: se necesitan por lo menos seis meses y variación en unidades producidas.'));return;}
 a.append(lines('Energía estimada: relación con la producción',[
  ['Meses observados',int(regression.n)],['Energía por unidad adicional (pendiente)',money(regression.slope)],['Energía fija del modelo (intercepto)',money(regression.intercept)],
  ['R² dentro de la muestra',pct(regression.r2)],['Error cuadrático medio (raíz)',money(regression.rmse)],['Simulaciones reproducibles',risk?int(risk.simulations):'No aplica'],
  ['Simulaciones bajo el margen mínimo del horizonte',risk?pct(risk.frequency):'No aplica'],['Utilidad percentil 10',risk?money(risk.p10):'No aplica'],['Utilidad percentil 90',risk?money(risk.p90):'No aplica']
 ]),make('p','Ajuste lineal: energía (S/) = intercepto + pendiente × unidades producidas. La banda P10–P90 aplica cuantiles empíricos de los residuos históricos (no es un intervalo estadístico calibrado). Se limita energía a cero y se marca proyección fuera del volumen observado.','evidence'),
 printable('Energía mensual según volumen programado',['Mes','Producción (u)','Estimación','Banda P10','Banda P90','Frente al histórico'],energyProjection(state.scenario,regression).map(r=>[r.period,int(r.made),money(r.energy),money(r.p10),money(r.p90),r.extrapolated?'Fuera del rango':'Dentro del rango'])),
 make('p','Estrés: el costo de ventas del escenario recibe sólo el desvío frente a energía estimada, no la energía completa, para no duplicarla. Se remuestrean 1 000 veces los residuos históricos con semilla 314159265. No se cambia inventario ni caja. Los resultados no son probabilidad calibrada ni evidencia de causalidad.','evidence'));
}
function renderForecast(){
 const o=$('forecast-output');
 if(!state.annual){o.replaceChildren();return;}
 const {rates,rows}=state.annual;
 o.replaceChildren(printable('Proyección desde el plan base',['Año','Ventas','Utilidad neta','Caja final','Activos','Patrimonio','Descuadre'],rows.map(r=>[String(r.year),money(r.sales),money(r.profit),money(r.cash),money(r.assets),money(r.equity),money(r.diff)])),
 make('p','Supuestos compuestos por año: unidades '+pct(rates.units/100)+', precio '+pct(rates.price/100)+', materia prima '+pct(rates.material/100)+'. Se repite el resto del patrón mensual del año base, incluidas inversiones y depreciación. El saldo de cierre se arrastra al año siguiente. No es un pronóstico estadístico.','evidence'));
}
function renderQuarter(){
 const o=$('quarter-output');
 renderRevisionHistory();
 if(!state.revision){o.replaceChildren();return;}
 const {q,result:r}=state.revision;
 const earlier=state.selectedRevision?previousSameQuarter(state.revisions,state.revision):null;
 const marker=state.selectedRevision?state.selectedRevision+' · '+state.revision.name:'Borrador (no agregado al historial)';
 const selected=make('p',marker,'evidence');
 o.replaceChildren(selected,printable('Cierre T'+q+' · Acumulado observado',['Indicador','Base acumulada','Real acumulado','Desvío'],[
 ['Ventas',money(r.plannedSales),money(r.actualSales),money(r.actualSales-r.plannedSales)],['Costo de ventas',money(r.plannedCogs),money(r.actualCogs),money(r.actualCogs-r.plannedCogs)]]),
 printable('Estimación de cierre anual',['Indicador','Base aprobada','Estimación','Desvío'],[
 ['Ventas',money(r.fullSales),money(r.expectedSales),money(r.expectedSales-r.fullSales)],['Costo de ventas',money(r.fullCogs),money(r.expectedCogs),money(r.expectedCogs-r.fullCogs)],['Utilidad bruta',money(r.fullGross),money(r.expectedGross),money(r.expectedGross-r.fullGross)]]),
 make('p','Para los meses restantes se ajustan por separado ventas y costo con su factor real/base acumulado: '+ratio(r.salesRatio)+' y '+ratio(r.cogsRatio)+'. En T4 no quedan meses por proyectar.','evidence'));
 if(earlier)o.append(lines('Dos versiones de T'+q+' · '+state.revision.id+' frente a '+earlier.id,[
  [earlier.id+' · Utilidad bruta estimada',money(earlier.result.expectedGross)],
  [state.revision.id+' · Utilidad bruta estimada',money(r.expectedGross)],
  ['Cambio de utilidad bruta estimada',money(r.expectedGross-earlier.result.expectedGross)]
 ]));
}
$('forecast').onsubmit=e=>{
 e.preventDefault();
 try{
  const rates={units:$('year-units').valueAsNumber,price:$('year-price').valueAsNumber,material:$('year-mp').valueAsNumber};
  state.annual={rates,rows:forecast(state.data,rates)};renderForecast();status('Proyección anual calculada sin cambiar el presupuesto base.');
 }catch(e){status(e.message,true);}
};
$('quarter').onsubmit=e=>{
 e.preventDefault();
 try{
  const q=Number($('quarter-no').value),sales=$('actual-sales').valueAsNumber,cogs=$('actual-cogs').valueAsNumber;
  state.revision={q,sales,cogs,result:quarterRevision(state.base,q,sales,cogs)};state.selectedRevision=null;renderQuarter();status('Pronóstico revisado como borrador. Guárdalo como nueva revisión para agregarlo al historial.');
 }catch(e){status(e.message,true);}
};
function downloadBook(sheets,name){
 const blob=excelBook(sheets);
 download(blob,blob.type,name);
 status('Archivo Excel generado con los resultados calculados.');
}
function bookMetadata(description){return [
 ['Campo','Valor'],['Contenido',description],['Empresa',state.data.company.nombre],['Producto',state.data.company.producto],['Moneda','PEN'],
 ['Fuente',state.source],['Versión','Piloto académico'],['Convención','Los números se guardan con precisión de cálculo; no son asientos a céntimos.'],
 ['Escenario MP (fracción)',state.adjustment.material/100],['Escenario precio (fracción)',state.adjustment.price/100]
];}
$('export06').onclick=()=>{
 const cols=[
 ['Mes','period'],['Ventas unidades','sold'],['Producción unidades','made'],['Inventario final unidades','ending'],['Ventas S/','sales'],
 ['Materia prima S/','mp'],['Mano de obra S/','labor'],['CIF corte S/','cutting'],['CIF armado S/','assembly'],['Depreciación S/','dep'],['Costo producido S/','productionCost'],['Costo promedio PT S/','unit'],['Inventario final S/','inventory'],['Costo de ventas S/','cogs'],['Utilidad bruta S/','gross'],
 ['Administración S/','admin'],['Ventas gasto S/','selling'],['Financieros S/','finance'],['Antes de impuestos S/','pretax'],['Impuesto S/','tax'],['Utilidad neta S/','profit'],
 ['Caja inicial S/','openingCash'],['Cobros S/','collections'],['Pago proveedores S/','supplier'],['Flujo operativo S/','operations'],['Inversión S/','capex'],['Caja final S/','cash'],
 ['CxC S/','ar'],['CxP S/','ap'],['Activo fijo S/','fixed'],['Deuda S/','debt'],['Patrimonio S/','equity'],['Activos S/','assets'],['Pasivo y patrimonio S/','liabEquity'],['Diferencia S/','diff']
 ];
 const sheet=rows=>[cols.map(c=>c[0]),...rows.map(r=>cols.map(c=>r[c[1]]))];
 const out=[['Ficha',bookMetadata('Presupuesto maestro por mes')],['Base',sheet(state.base)],['Escenario',sheet(state.scenario)]];
 const r=state.lotAllocation?.result;
 if(r)out.push(['CosteoLotes',[
  ['Periodo',r.period],['Tasa corte S/ por minuto',r.cutRate],['Tasa armado S/ por minuto',r.armRate],['Depreciación S/ por unidad',r.depRate],['Costo total repartido S/',r.sum],['Diferencia con producción S/',r.diff],
  ['Lote','Unidades','Minutos corte','Minutos armado','MP S/','MOD S/','Corte S/','Armado S/','Depreciación S/','Total S/','Unitario S/'],
  ...r.lots.map(l=>[l.lot,l.units,l.cutMinutes,l.armMinutes,l.mp,l.mod,l.cut,l.arm,l.dep,l.total,l.unitCost])
 ]]);
 downloadBook(out,'06_Resultados_REYNA.xlsx');
};
$('export07').onclick=()=>{
 const pair=[dupont(state.base,state.data.opening),dupont(state.scenario,state.data.opening)];
 const keys=[['Margen neto (fracción)','margin'],['Rotación activos','turnover'],['Multiplicador','multiplier'],['ROE (fracción)','roe']];
 const dup=[['Componente','Base','Escenario'],...keys.map(([label,key])=>[label,...pair.map(q=>q[key])])];
 const rg=historyRegression(state.data.history),rs=residualStress(state.scenario,state.data.plan,rg,state.data.policy.margen_minimo);
 const risk=[['Indicador','Valor'],['Naturaleza','Regresión descriptiva; simulación no calibrada'],['Observaciones',rg?.n],['Pendiente de energía por unidad',rg?.slope],['Intercepto de energía',rg?.intercept],['Producción máxima observada',rg?.maxUnits],['R2',rg?.r2],['RMSE',rg?.rmse],['Simulaciones',rs?.simulations],['Semilla',rs?.seed],['Frecuencia bajo margen mínimo del horizonte',rs?.frequency],['Utilidad P10 S/',rs?.p10],['Utilidad P90 S/',rs?.p90]];
 const p=state.data.policy;
 const alerts=[['Periodo','Margen mensual','Mínimo margen','Cambio MP','Máximo alza MP','CIF S/','Tope CIF S/','Caja final S/','Alertas'],
 ...state.scenario.map(r=>[r.period,r.margin,p.margen_minimo,state.adjustment.material/100,p.alza_mp_max,r.cif,p.cif_max_s,r.cash,r.risks.join(' · ')||'Sin alertas'])];
 const hist=[HIST,...state.data.history.map(r=>HIST.map(k=>r[k]))];
 const energy=[['Periodo','Producción (u)','Energía prevista S/','P10 S/','P90 S/','Volumen fuera del rango histórico'],...energyProjection(state.scenario,rg).map(r=>[r.period,r.made,r.energy,r.p10,r.p90,r.extrapolated?'Sí':'No'])];
 downloadBook([['Ficha',bookMetadata('DuPont, políticas, energía estimada por volumen y estrés de sus residuos')],['DuPont',dup],['Politicas',alerts],['Historico',hist],['Riesgo',risk],['Energia',energy]],'07_Analitica_REYNA.xlsx');
};
$('export08').onclick=()=>{
 const q=state.revision,a=state.annual,hist=state.revisions;
 const meta=bookMetadata('Alternativas, proyección anual y actualización de cierre');
 const alternatives=[['Caso','Cambio MP (fracción)','Cambio precio (fracción)','Ventas S/','Utilidad neta S/','Margen neto','Caja final S/'],
 ...presetComparison(state.data).map(r=>[r.name,r.material/100,r.price/100,r.sales,r.profit,r.margin,r.cash])];
 const sheets=[['Ficha',meta],['Alternativas',alternatives]];
 if(a){
  meta.push(['Variación anual unidades',a.rates.units/100],['Variación anual precio',a.rates.price/100],['Variación anual materia prima',a.rates.material/100],['Modelo anual','Repite los demás supuestos del plan base y arrastra saldos; no es un pronóstico estadístico.']);
  sheets.push(['Proyeccion',[['Año','Ventas S/','Utilidad neta S/','Caja final S/','Activos S/','Patrimonio S/','Diferencia S/'],...a.rows.map(r=>[r.year,r.sales,r.profit,r.cash,r.assets,r.equity,r.diff])]]);
 }
 if(q){
  const r=q.result;meta.push(['Trimestre cerrado',q.q],['Revisión abierta',q.id?q.id+' · '+q.name:'Borrador sin guardar'],['Modelo trimestral','Extrapola el factor real/base de ventas y costo a los meses pendientes. Solo resultados brutos.']);
  sheets.push(['Revision',[['Concepto','Base','Actualizado'],['Ventas acumuladas',r.plannedSales,r.actualSales],['Costo ventas acumulado',r.plannedCogs,r.actualCogs],['Ventas cierre',r.fullSales,r.expectedSales],['Costo ventas cierre',r.fullCogs,r.expectedCogs],['Utilidad bruta cierre',r.fullGross,r.expectedGross]]]);
 }
 if(hist.length){
  const cols=[['ID','id'],['Nombre','name'],['Trimestre','q'],['Ventas base acum. S/','plannedSales'],['Ventas reales acum. S/','actualSales'],['Costo base acum. S/','plannedCogs'],['Costo real acum. S/','actualCogs'],['Ventas base año S/','fullSales'],['Ventas estimadas año S/','expectedSales'],['Costo base año S/','fullCogs'],['Costo estimado año S/','expectedCogs'],['Utilidad bruta base año S/','fullGross'],['Utilidad bruta estimada S/','expectedGross']];
  const changes=hist.map(r=>{
   const older=previousSameQuarter(hist,r);
   return cols.map(([,k])=>r[k]??r.result[k]).concat(r.sales-r.result.plannedSales,r.cogs-r.result.plannedCogs,r.result.expectedSales-r.result.fullSales,r.result.expectedCogs-r.result.fullCogs,r.result.expectedGross-r.result.fullGross,older?.id??null,older?r.result.expectedGross-older.result.expectedGross:null);
  });
  const labels=cols.map(c=>c[0]).concat('Desvío ventas acum. S/','Desvío costo acum. S/','Desvío ventas estimadas año S/','Desvío costo estimado año S/','Desvío utilidad bruta S/','Versión anterior del mismo trimestre','Cambio de utilidad bruta frente a versión anterior S/');
  sheets.push(['Historial trimestral',[labels,...changes]]);
  meta.push(['Alcance historial','Ventas, costo de ventas y utilidad bruta. No estima caja, balance ni utilidad neta.'],['Cortes comparables','Los importes son acumulados del mismo ejercicio; se contrastan con la última revisión de los otros trimestres.']);
 }
 downloadBook(sheets,'08_Proyecciones_REYNA.xlsx');
};

const lotFields={unitsA:'abc-units',cutA:'abc-cut-a',cutB:'abc-cut-b',armA:'abc-arm-a',armB:'abc-arm-b'};
function renderLots(reset){
 const period=state.base[state.month].period, stored=state.lotAllocation;
 const active=stored&&stored.result.period===period?stored:null;
 if(reset){
  for(const [k,id] of Object.entries(lotFields))$(id).value=active?.inputs[k]??'';
  r07Fill(active?.inputs.r07);
 }
 r07Render(active?.trace);
 const o=$('abc-output');
 if(!active){
  o.replaceChildren(make('p','Mes activo: '+period+' · '+int(state.base[state.month].made)+' unidades que repartir.'));
  if(stored)o.append(make('p','El respaldo y el Excel conservarán el último reparto calculado, correspondiente a '+stored.result.period+'.'));
  return;
 }
 const r=active.result;
 o.replaceChildren(lines(r.period+' · Reparto de los costos de fabricación',[
  ['Tasa de corte por minuto',money(r.cutRate)],['Tasa de armado por minuto',money(r.armRate)],['Depreciación por unidad',money(r.depRate)],['Costo total repartido',money(r.sum)],['Diferencia con producción',money(r.diff)]
 ]),
 printable('Costeo por lote',['Lote','Unidades','MP directa','MOD directa','Corte','Armado','Depreciación','Costo total','Costo unitario'],
 r.lots.map(l=>[l.lot,int(l.units),money(l.mp),money(l.mod),money(l.cut),money(l.arm),money(l.dep),money(l.total),money(l.unitCost)])),
 make('p','MP y MOD se distribuyen por unidades del mismo producto, igual que la depreciación. Corte y armado se reparten por sus minutos específicos. Los valores sintéticos no representan mediciones de planta.','evidence'));
}
$('abc-demo').onclick=()=>{
 const r=state.base[state.month];
 if(r.made<2){status('Se requieren al menos dos unidades producidas.',true);return;}
 const sample={unitsA:Math.floor(r.made*.55),cutA:120,cutB:80,armA:70,armB:130};
 for(const [k,id] of Object.entries(lotFields))$(id).value=sample[k];
 r07Fill(R07_DEMO);
 status('Inductores sintéticos cargados. Pulsa Calcular el reparto.');
};
$('abc').onsubmit=e=>{
 e.preventDefault();
 try{
  const inputs=Object.fromEntries(Object.entries(lotFields).map(([k,id])=>[k,$(id).valueAsNumber]));
  const extended=r07ReadFields();
  if(extended)inputs.r07=extended;
  const view=prepareLotView(state.base[state.month],inputs);
  state.lotAllocation=view;
  renderLots(false);status(view.trace?'Costos reconciliados. Los gastos del período no entraron al inventario ni cambiaron el presupuesto.':'Costos asignados y reconciliados con la producción del mes. El plan no cambió.');
 }catch(e){status(e.message+(state.lotAllocation?.result.period===state.base?.[state.month]?.period?' No se aplicaron los cambios. Se conserva el último reparto válido.':''),true);}
};

let chartId=0;
function bars(title,caption,values,format){
 const figure=make('figure',undefined,'chart');
 figure.append(make('h3',title));
 if(!values.length){figure.append(make('p',caption));return figure;}
 const n=values.length, height=n*23+12;
 const low=Math.min(0,...values.map(r=>r.value)),high=Math.max(0,...values.map(r=>r.value));
 const pos=v=>157+(v-low)*230/(high-low||1),zero=pos(0),ns='http://www.w3.org/2000/svg';
 const svg=document.createElementNS(ns,'svg'); svg.setAttribute('viewBox','0 0 510 '+height);svg.setAttribute('role','img');
 const id='chart-title-'+(++chartId);svg.setAttribute('aria-labelledby',id);
 function add(tag,attrs,content,parent=svg){
  const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));
  if(content!==undefined)e.textContent=content;
  parent.append(e);return e;
 }
 add('title',{id},title+'. Los valores están disponibles en la tabla debajo.');
 add('line',{x1:zero,y1:5,x2:zero,y2:height-3,stroke:'#91a1a2'});
 values.forEach((r,i)=>{
  const x=pos(r.value),y=i*23+8;
  add('text',{x:5,y:y+11,fill:'#172932','font-size':11},r.label);
  add('rect',{x:Math.min(x,zero),y,width:Math.max(1,Math.abs(x-zero)),height:14,rx:2,fill:r.value<0?'#a63b37':'#087b6d'});
  add('text',{x:397,y:y+11,fill:'#172932','font-size':11},format(r.value));
 });
 figure.append(svg,make('figcaption',caption));
 return figure;
}
function chartValues(figure,heading,headers,rows){
 if(!rows.length)return figure;
 const d=make('details');d.append(make('summary','Ver valores del gráfico'),printable(heading,headers,rows));figure.append(d);return figure;
}
function renderGraphics(){
 const d=budgetGraphics(state.data,state.base);
 const lookup=d.variance.map(v=>({label:v.period,value:v.value}));
 const cost=chartValues(bars('1. Costo total de producción','Materia prima + mano de obra + CIF (incluida depreciación).',d.cost,money),
 'Costo por mes',['Mes','Costo total'],d.cost.map(r=>[r.label,money(r.value)]));
 const margin=chartValues(bars('2. Margen neto','Utilidad neta como porcentaje de ventas. Si no hay ventas, no se calcula el margen.',d.margin,pct),
 'Margen por mes',['Mes','Margen'],d.margin.map(r=>[r.label,pct(r.value)]));
 const variance=chartValues(bars('3. Variación aproximada de costo unitario','Costo producido por unidad: presupuesto menos histórico del mismo mes del año previo. Solo se muestran meses comparables con producción positiva. Diferencias de mezcla/condiciones no se ajustan.',lookup,money),
 'Comparación histórica aproximada',['Mes plan','Mes histórico','Costo unitario plan','Costo unitario histórico','Diferencia'],d.variance.map(r=>[r.period,r.prev,money(r.plan),money(r.historical),money(r.value)]));
 const drivers=chartValues(bars('4. Tres mayores partidas de fabricación','Ordenadas por importe del horizonte. Las demás partidas se muestran en Otros. Total '+money(d.total)+'; diferencia de conciliación '+money(d.diff)+'.',d.grouped.map(([label,value])=>({label,value})),money),
 'Partidas que explican el total',['Partida','Importe'],[...d.grouped.map(([label,value])=>[label,money(value)]),['Total producción',money(d.total)],['Diferencia',money(d.diff)]]);
 $('graphics').replaceChildren(cost,margin,variance,drivers);
}

function renderRevisionHistory(){
 const region=$('revision-history');
 region.replaceChildren(make('h2','Historial de revisiones guardadas'));
 if(!state.revisions.length){region.append(make('p','No hay revisiones guardadas. Puedes conservar un borrador en tu respaldo o guardarlo con un nombre para empezar el historial.'));return;}
 const items=state.revisions.slice().reverse();
 const base=state.revisions[0].result;
 region.append(make('p','Base anual común de utilidad bruta: '+money(base.fullGross)+'. Reabre un corte para ver su cálculo junto al presupuesto base y, si existe, contra su versión anterior del mismo trimestre. Los acumulados de trimestres diferentes cubren periodos distintos. El respaldo JSON conserva todas las revisiones.','evidence'));
 const grid=printable('Comparación de cierres guardados',['Revisión','Trimestre','Ventas reales acum.','Costo real acum.','Utilidad bruta estimada','Desvío frente a base','Abrir'],
  items.map(x=>[x.id+' · '+x.name,'T'+x.q,money(x.sales),money(x.cogs),money(x.result.expectedGross),money(x.result.expectedGross-x.result.fullGross),'']));
 const rows=grid.querySelector('tbody');
 if(rows?.children.length)items.forEach((r,i)=>{
  const b=make('button',r.id===state.selectedRevision?'Revisión abierta':'Abrir '+r.id);
  b.type='button';b.disabled=r.id===state.selectedRevision;
  b.setAttribute('aria-label','Abrir revisión '+r.id+' de T'+r.q+': '+r.name);
  b.onclick=()=>openSavedRevision(r.id);
  rows.children[i].lastElementChild.append(b);
 });
 region.append(grid);
}
function openSavedRevision(id){
 const r=state.revisions.find(x=>x.id===id);
 if(!r)return;
 clearActualInput();
 state.revision=r;state.selectedRevision=r.id;
 $('quarter-no').value=r.q;$('actual-sales').value=r.sales;$('actual-cogs').value=r.cogs;$('revision-name').value=r.name;
 renderQuarter();const heading=$('quarter-output').querySelector('h2');if(heading){heading.setAttribute('tabindex','-1');heading.focus();}
 status(r.id+' abierta. Para guardar cambios, crea una nueva revisión.');
}
$('revision-save').onclick=()=>{
 try{
  const q=Number($('quarter-no').value),sales=$('actual-sales').valueAsNumber,cogs=$('actual-cogs').valueAsNumber;
  const snapshot=revisionRecord(state.base,state.revisions,$('revision-name').value,q,sales,cogs);
  state.revisions=[...state.revisions,snapshot];openSavedRevision(snapshot.id);
  status(snapshot.id+' guardada en el historial de esta sesión. Guarda el respaldo JSON para conservarla.');
 }catch(e){status(e.message,true);}
};

function clearActualInput(){
 actualOpening++;
 const info=$('actual-xlsx-detail');info.hidden=true;info.textContent='';
 if($('notice').textContent.startsWith('Leyendo cierre real'))status('');
}
for(const key of ['actual-sales','actual-cogs'])$(key).oninput=clearActualInput;
$('quarter-no').onchange=clearActualInput;
$('actual-xlsx').onchange=async({target})=>{
 const file=target.files[0];if(!file||!state.base)return;
 target.value='';
 const q=Number($('quarter-no').value),base=state.base,ticket=++actualOpening;
 const before=[$('actual-sales').value,$('actual-cogs').value];
 try{
  if(!/\.xlsx$/i.test(file.name))fail('Elige un archivo .xlsx.');
  status('Leyendo cierre real sin cambiar el pronóstico guardado…');
  const tables=await parseXlsx(file,[ACTUAL_SHEET]);
  if(ticket!==actualOpening||base!==state.base||q!==Number($('quarter-no').value)||before[0]!==$('actual-sales').value||before[1]!==$('actual-cogs').value)return;
  const r=actualQuarter(base,tables[ACTUAL_SHEET],q);
  $('actual-sales').value=r.sales;$('actual-cogs').value=r.cogs;
  const info=$('actual-xlsx-detail');
  info.textContent='T'+r.q+' ('+r.quarterStart+' a '+r.end+'): '+r.used+' de '+r.available+' filas acumuladas, de '+r.start+' a '+r.end+'.'+(r.available>r.used?' No se usaron las filas posteriores al corte.':'');
  info.hidden=false;
  status('Acumulados reales rellenados. Revisa el cierre o ponle un nombre y guárdalo como nueva revisión.');
 }catch(e){
  if(ticket===actualOpening&&base===state.base)status('No se pudo cargar el cierre real. '+e.message,true);
 }
};

function workingPayload(x){
 return {tables:x.data.tables,adjustment:x.adjustment,period:x.base[x.month].period,annualRates:x.annual?.rates,
  revisions:x.revisions.map(({id,name,q,sales,cogs})=>({id,name,q,sales,cogs})),selectedRevision:x.selectedRevision??undefined,
  quarter:x.revision?{q:x.revision.q,sales:x.revision.sales,cogs:x.revision.cogs}:undefined,
  lot:x.lotAllocation?{period:x.lotAllocation.result.period,inputs:x.lotAllocation.inputs}:undefined};
}
function profileName(name){const clean=validText(name,'Nombre de la versión').normalize('NFC');if(clean.length>64)fail('Nombre de la versión: usa hasta 64 caracteres.');return clean;}
function profileRecord(profiles,name,payload){
 const clean=profileName(name);
 if(profiles.length>=MAX_PROFILES)fail('El portafolio admite hasta 24 versiones completas.');
 if(profiles.some(p=>p.name.toLocaleLowerCase('es')===clean.toLocaleLowerCase('es')))fail('Ya existe ese nombre. Usa otro nombre: ninguna versión se sobrescribe.');
 if(!payload||typeof payload!=='object'||Array.isArray(payload)||!payload.tables||!payload.adjustment||!Array.isArray(payload.revisions))fail('Faltan datos de la versión completa.');
 const working=prepareWorking(payload,true),identity=budgetIdentity(working.data);
 const id='V'+String(profiles.length+1).padStart(3,'0');
 return freezeCopy({id,name:clean,identity,payload:workingPayload(working),metrics:budgetMetrics(working.base)});
}
function packProfiles(profiles){
 return profiles.map(({id,name,payload})=>({id,name,payload}));
}
function restoreProfiles(raw){
 if(!Array.isArray(raw)||raw.length<1||raw.length>MAX_PROFILES)fail('El portafolio no contiene un historial de versiones válido.');
 const profiles=[];
 for(const r of raw){
  if(!r||typeof r!=='object')fail('El portafolio no contiene un historial de versiones válido.');
  const profile=profileRecord(profiles,r.name,r.payload);
  if(r.id!==profile.id)fail('El portafolio contiene identificadores incorrectos o duplicados.');
  profiles.push(profile);
 }
 return profiles;
}
function savePortablePortfolio(){
 try{
  if(r19Receipts.length)fail('Guarda el maestro Excel para conservar el costo, los originales y su procedencia; el JSON no es una base alterna.');
  const body=JSON.stringify({format:'reyna-presupuesto',version:3,working:workingPayload(state),savedProfiles:packProfiles(state.profiles),profileOrigin:state.profileOrigin??undefined},null,2);
  if(new Blob([body]).size>2*1024*1024)fail('El portafolio excede 2 MB; guarda menos versiones en una sesión nueva.');
  download(body,'application/json;charset=utf-8','REYNA-portafolio.json');
  status('Portafolio generado con '+state.profiles.length+' versiones completas y tu copia de trabajo.');
 }catch(e){status(e.message,true);}
}
function openPortablePortfolio(saved){
 const profiles=restoreProfiles(saved.savedProfiles);
 if(!saved.working||typeof saved.working!=='object')fail('Falta la copia de trabajo del portafolio.');
 const working=prepareWorking(saved.working,true);
 if(saved.profileOrigin&&!profiles.some(p=>p.id===saved.profileOrigin))fail('La versión de origen del respaldo no existe.');
 if(state.profiles.length&&JSON.stringify(packProfiles(state.profiles))!==JSON.stringify(packProfiles(profiles)))fail('No se reemplazó el portafolio abierto. Guárdalo y abre el otro portafolio en una pestaña nueva.');
 state.profiles=profiles;
 applyWorking(working,'Portafolio reabierto',saved.profileOrigin??null);
}
function openProfile(id){
 const p=state.profiles.find(r=>r.id===id);if(!p)return;
 try{opened++;applyWorking(prepareWorking(p.payload,true),p.id+' · '+p.name,p.id);status('Copia de trabajo de '+p.id+' abierta. La versión guardada no cambió.');}
 catch(e){status(e.message,true);}
}
function renderProfiles(){
 const section=$('profiles-list'),items=state.profiles;
 $('profile-origin').textContent=state.profileOrigin?'Origen de la copia de trabajo: '+state.profileOrigin+'. Puedes guardar otra versión sin reemplazar la anterior.':'La copia actual no está vinculada a una versión guardada.';
 $('profile-comparison').replaceChildren();
 $('profile-name').value='';
 $('profile-compare-controls').hidden=items.length<2;
 const af=$('profile-a'),bf=$('profile-b');
 for(const field of [af,bf]){field.replaceChildren();for(const p of items){const opt=make('option',p.id+' · '+p.name);opt.value=p.id;field.append(opt);}}
 if(items.length){af.value=items[0].id;bf.value=items.at(-1).id;}
 if(!items.length){section.replaceChildren(make('p','Todavía no hay versiones completas guardadas.'));return;}
 const grid=printable('Portafolio de presupuestos guardados',['Versión','Caso','Año','Abrir'],items.map(p=>[p.id+' · '+p.name,p.identity.nombre,p.identity.year,'']));
 const body=grid.querySelector('tbody');
 if(body?.children.length)items.forEach((p,i)=>{
  const b=make('button','Abrir '+p.id);b.type='button';
  b.setAttribute('aria-label','Abrir copia de trabajo de '+p.id+': '+p.name);b.onclick=()=>openProfile(p.id);
  body.children[i].lastElementChild.append(b);
 });
 section.replaceChildren(grid);
}
$('profile-save').onclick=()=>{
 try{
  const item=profileRecord(state.profiles,$('profile-name').value,workingPayload(state));
  state.profiles=[...state.profiles,item];state.profileOrigin=item.id;
  renderProfiles();status(item.id+' guardada en este portafolio. Descarga el respaldo JSON para conservarlo.');
 }catch(e){status(e.message,true);}
};
$('profile-compare').onclick=()=>{
 const out=$('profile-comparison');out.replaceChildren();
 try{
  const a=state.profiles.find(p=>p.id===$('profile-a').value),b=state.profiles.find(p=>p.id===$('profile-b').value);
  if(!a||!b||a===b)fail('Elige dos versiones completas distintas.');
  if(a.identity.key!==b.identity.key)fail('Solo se comparan versiones del mismo caso, producto, moneda y año.');
  const rows=[['Ventas anuales','sales'],['Utilidad neta anual','profit'],['Caja de diciembre','cash'],['Descuadre de balance en diciembre','balanceGap'],['Máximo descuadre mensual (valor absoluto)','maxBalanceGap']];
  out.append(printable('Presupuestos base · '+a.identity.nombre+' '+a.identity.year,['Indicador',a.id+' · '+a.name,b.id+' · '+b.name,'Segunda − primera'],rows.map(([label,key])=>[label,money(a.metrics[key]),money(b.metrics[key]),money(b.metrics[key]-a.metrics[key])])),make('p','La comparación usa el presupuesto base de cada versión, no su escenario personalizado ni su historial trimestral.','evidence'));
  status('Versiones completas comparadas sin cambiar el presupuesto abierto.');
 }catch(e){status(e.message,true);}
};
