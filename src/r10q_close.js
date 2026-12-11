// R10-Q: full-quarter rolling forecast; no mutation of R06 or the base plan.
const R10Q_CLOSE_SHEETS=['ControlR06','CierreCompleto'];
const R10Q_CUTS=[3,6,9,12];
const R10Q_RUBROS=[
 ['mp','Materia prima'],['labor','Mano de obra'],['cifCash','CIF sin depreciación'],['depreciation','Depreciación'],
 ['productionCost','Costo de fabricación'],['cogs','Costo de ventas'],['admin','Gastos administrativos'],['selling','Gastos de ventas'],
 ['finance','Gastos financieros'],['overhead','Total gastos del período'],['tax','Impuesto pagado'],['capex','Inversión (no es gasto)']
];
let r10qActive=null,r10qGeneration=0;
function r10qNormalizeActual(rawRow,last){
 const {period}=rawRow;
 const label=k=>R06_FIELDS.find(x=>x[0]===k)?.[1]??R06_INPUT_EXTRA[k]??k;
 const lacks=R06_INPUT.filter(k=>!Object.hasOwn(rawRow,k)||rawRow[k]===null||rawRow[k]===undefined||rawRow[k]==='');
 if(lacks.length||Object.keys(rawRow).length!==R06_INPUT.length+1)
  fail(period+': '+(lacks.length?'faltan '+lacks.map(label).join(', '):'se encontraron columnas no reconocidas')+'.');
 const r=Object.fromEntries(R06_INPUT.map(k=>[k,r06Number(rawRow[k],period+' · '+label(k),['units','made','sold'].includes(k),['cash','equity'].includes(k))]));
 const overhead=r.admin+r.selling+r.finance,productionCost=r.mp+r.labor+r.cifCash+r.depreciation;
 const gross=r.sales-r.cogs,pretax=gross-overhead,profit=pretax-r.tax;
 const operations=r.collections-r.supplier-r.labor-r.cifCash-overhead-r.tax;
 const assets=r.cash+r.fixed+r.ar+r.inventory,liabEquity=r.ap+r.debt+r.equity,gap=assets-liabEquity;
 const fields=[
  ['activo con pasivo y patrimonio',assets,liabEquity],['flujo de caja',r.cash,last.cash+operations-r.capex],
  ['cuentas por cobrar',r.ar,last.ar+r.sales-r.collections],['cuentas por pagar',r.ap,last.ap+r.mp-r.supplier],
  ['activo fijo neto',r.fixed,last.fixed+r.capex-r.depreciation],
  ['inventario valorizado',r.inventory,last.inventory+productionCost-r.cogs],
  ['patrimonio',r.equity,last.equity+profit],['deuda (este piloto no admite nueva financiación)',r.debt,last.debt]
 ];
 for(const [name,a,b] of fields)if(Math.abs(a-b)>.001)fail(period+': no concilia '+name+' ('+money(a-b)+').');
 if(r.units!==last.ending+r.made-r.sold)fail(period+': no concilian las unidades de inventario.');
 if(!r.units&&r.inventory)fail(period+': inventario con valor pero sin unidades.');
 // Keep raw rows in fixed order and normalized; format differences cannot rewrite a recognized closed month.
 return {entry:[period,...R06_INPUT.map(k=>r[k])],
  computed:{...r,period,origin:'CIERRE_SINTETICO',overhead,productionCost,gross,pretax,profit,openingCash:last.cash,operations,assets,liabEquity,gap},
  ending:{cash:r.cash,fixed:r.fixed,ar:r.ar,ap:r.ap,debt:r.debt,equity:r.equity,ending:r.units,inventory:r.inventory}};
}
function r10qProjectionRow(r){
 return {...r06PortfolioRow(r,'PROYECCION_DESDE_CIERRE'),overhead:r.overhead,productionCost:r.productionCost,mp:r.mp,depreciation:r.dep};
}
function r10qClose(data,base,hash,raw,old=null){
 if(!raw||!Array.isArray(raw.actuals))fail('Se requiere un cierre completo acumulado; el archivo de ventas y costo de R04 no sirve aquí.');
 if(!R06_SHA.test(hash??''))fail('Carga el Excel original del plan en el paso 1 antes del cierre.');
 if(base.length!==12||!base[0].period.endsWith('-01')||!base.at(-1).period.endsWith('-12'))fail('Se requiere un plan único de enero a diciembre.');
 if(!raw.identity||EMP.some(k=>raw.identity[k]!==data.company[k]))fail('Empresa, producto o moneda no coinciden.');
 if(hash!==raw.base_sha256)fail('La huella del Excel original no coincide con la del cierre.');
 if(!R06_SHA.test(raw.source_close_sha256??''))fail('Falta una huella de origen declarada válida.');
 const cut=R10Q_CUTS.find(c=>base[c-1].period===raw.cutoff);
 if(!cut)fail('Corte inválido: elige fin de marzo, junio, septiembre o diciembre del año abierto.');
 if(raw.actuals.length!==cut||raw.actuals.some((r,i)=>!r||typeof r!=='object'||Array.isArray(r)||r.period!==base[i].period))
  fail('Carga todos los meses desde enero hasta '+raw.cutoff+', en orden y sin saltos ni duplicados.');
 if(old&&old.cut+3!==cut)fail(cut<=old.cut?'Ese corte ya existe o es anterior. No se reemplazó un cierre.':'No saltes un trimestre: carga el corte inmediatamente posterior.');
 const o=data.opening;let last={cash:o.caja_s,fixed:o.activo_fijo_neto_s,ar:o.cxc_s,ap:o.cxp_s,debt:o.deuda_s,equity:o.patrimonio_s,ending:o.stock_pt_unidades,inventory:o.stock_pt_s};
 const baseR=base.map(r=>({...r10qProjectionRow(r),origin:'PLAN_BASE'})),entries=[],recognized=[];
 for(const row of raw.actuals){
  const m=r10qNormalizeActual(row,last);
  // No month already approved by the current session may change silently.
  if(old&&entries.length<old.cut&&JSON.stringify(m.entry)!==JSON.stringify(old.entries[entries.length]))
   fail(row.period+': el archivo modifica un cierre ya cargado. No se cambió el historial.');
  entries.push(m.entry);recognized.push(m.computed);last=m.ending;
 }
 const expected=cut===12?[]:budget({...data,plan:data.plan.slice(cut)},{material:0,price:0},last).map(r10qProjectionRow);
 const finish=[...recognized,...expected].at(-1);
 const december={cash:finish.cash,fixed:finish.fixed,ar:finish.ar,ap:finish.ap,debt:finish.debt,equity:finish.equity,ending:finish.units,inventory:finish.inventory};
 return freezeCopy({cut,cutoff:raw.cutoff,declaredOrigin:raw.source_close_sha256,hash,
  entries,recognized,base:baseR,revised:[...recognized,...expected],december,
  history:[...(old?.history??[]),{cutoff:raw.cutoff,months:cut,cash:recognized.at(-1).cash,origin:raw.source_close_sha256}]});
}
function r10qAnnual(data,close,rates){
 for(const k of ['units','price','material'])if(!Number.isFinite(rates[k])||rates[k]<-30||rates[k]>50)fail('Supuestos: usa porcentajes de −30 % a +50 %.');
 const y=Number(close.cutoff.slice(0,4));if(y>9996)fail('No se puede proyectar más allá de 9999.');
 const plan=[];
 for(let next=1;next<=3;next++){
  const f=k=>(1+rates[k]/100)**next;
  for(const p of data.plan)plan.push({...p,periodo:String(y+next).padStart(4,'0')+p.periodo.slice(4),
   unidades_venta:Math.round(p.unidades_venta*f('units')),stock_final_pt:Math.round(p.stock_final_pt*f('units')),
   precio_venta_s:p.precio_venta_s*f('price'),mp_s_unidad:p.mp_s_unidad*f('material')});
 }
 const rows=budget({...data,plan},{material:0,price:0},close.december).map(r10qProjectionRow);
 return Array.from({length:3},(_,i)=>{
  const yr=rows.slice(12*i,12*i+12),last=yr.at(-1);
  return {year:y+i+1,openingCash:yr[0].openingCash,sales:yr.reduce((a,r)=>a+r.sales,0),
   profit:yr.reduce((a,r)=>a+r.profit,0),cash:last.cash,ar:last.ar,ap:last.ap,fixed:last.fixed,inventory:last.inventory,debt:last.debt,equity:last.equity,
   assets:last.assets,liabEquity:last.liabEquity,gap:last.gap,maxMonthlyGap:Math.max(...yr.map(r=>Math.abs(r.gap)))};
 });
}
function r10qVariance(close,from=0,to=close.cut){
 const observedAvailable=from>=0&&from<to&&to<=close.cut,rows=observedAvailable?close.recognized.slice(from,to):[];
 return R10Q_RUBROS.map(([field,label])=>{
  const expected=close.base.slice(from,to).reduce((a,r)=>a+r[field],0);
  const observed=observedAvailable?rows.reduce((a,r)=>a+r[field],0):null,delta=observedAvailable?observed-expected:null;
  return {field,label,expected,observed,delta,rate:!observedAvailable||Math.abs(expected)<1e-7?null:delta/Math.abs(expected)};
 });
}
function r10qHistory(){
 if(!state.data)return;
 const h=$('r10q-historical'),history=state.data.history;
 h.replaceChildren(make('p','Histórico: el Excel trae costo total y ventas de períodos anteriores, no el detalle de gastos ni una base comparable por rubro. No se calcula una desviación histórica inventada.','evidence'));
 if(history.length)h.append(printable('Histórico informado: referencia de otro año',['Mes','Unidades producidas','Costo total informado','Ventas informadas'],history.map(r=>[r.periodo,int(r.unidades_producidas),money(r.costo_real_s),money(r.ventas_reales_s)])));
 else h.append(make('p','No se recibió histórico.'));
 const ref=budgetGraphics(state.data,state.base).variance;
 if(ref.length)h.append(printable('Referencia orientativa: costo fabricado por unidad vs. mismo mes anterior',
 ['Período del plan','Histórico','Plan por unidad','Costo informado por unidad','Plan − histórico S/','Plan − histórico %'],ref.map(r=>[r.period,r.prev,money(r.plan),money(r.historical),money(r.value),pct(Math.abs(r.historical)<1e-7?null:r.value/Math.abs(r.historical))])),
 make('p','Se conserva la métrica orientativa del Excel base. No sustituye una conciliación de costos y gastos por rubro.','evidence'));
}
function r10qStatus(t,error=false){
 const box=$('r10q-status');box.textContent=t;box.hidden=!t;box.dataset.error=String(error);
}
function r10qReset(){
 r10qGeneration++;r10qActive=null;r10qStatus('');
 $('r10q-contents').hidden=true;$('r10q-months').replaceChildren();$('r10q-annual').replaceChildren();$('r10q-variance').replaceChildren();
 $('r10q-rates-units').value=0;$('r10q-rates-price').value=0;$('r10q-rates-mp').value=0;
 r10qHistory();
}
function r10qVarianceView(){
 if(!r10qActive)return;
 const r=r10qActive.close,choice=$('r10q-variance-month').value;
 const ix=choice?Number(choice)-1:-1, v=ix<0?r10qVariance(r):r10qVariance(r,ix,ix+1);
 const fact=printable('Cierre sintético vs. plan · '+(ix<0?'acumulado al '+r.cutoff:r.base[ix].period),
  ['Rubro','Plan','Cierre sintético','Desvío S/','Desvío %'],v.map(row=>[row.label,money(row.expected),row.observed===null?'N/D':money(row.observed),row.delta===null?'N/D':money(row.delta),row.observed===null?'N/D':pct(row.rate)]));
 const box=$('r10q-variance');box.replaceChildren(fact);
 if(v[0].observed!==null){
  const group=v.filter(row=>['mp','labor','cifCash','depreciation','admin','selling','finance'].includes(row.field)).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  const chart=bars('Principales diferencias por rubro','No suma subtotales ni costo de ventas. Las barras positivas indican que el costo o gasto cerrado supera el plan.',group.map(r=>({label:r.label,value:r.delta})),money);
  const graph=make('div',undefined,'charts');graph.append(chart);box.append(graph);
 }
}
function r10qAnnualView(){
 if(!r10qActive)return;const saved=r10qActive;
 $('r10q-annual').replaceChildren(printable('Tres años futuros, arrastrando el cierre de diciembre',
  ['Año','Ventas','Utilidad neta','Caja inicial','Caja final','Activo total','Pasivo y patrimonio','Descuadre'],
  saved.annual.map(r=>[r.year,money(r.sales),money(r.profit),money(r.openingCash),money(r.cash),money(r.assets),money(r.liabEquity),money(r.gap)])));
}
function r10qView(){
 if(!r10qActive)return;const r=r10qActive.close;
 $('r10q-contents').hidden=false;
 $('r10q-months').replaceChildren(printable('Doce meses · corte '+r.cutoff,
  ['Mes','Procedencia','Utilidad plan','Utilidad revisada','Caja plan','Caja revisada','Activo revisado','Descuadre'],
  r.revised.map((a,i)=>[a.period,i<r.cut?'Cierre sintético':'Pronóstico',money(r.base[i].profit),money(a.profit),money(r.base[i].cash),money(a.cash),money(a.assets),money(a.gap)])));
 const select=$('r10q-variance-month');const all=make('option','Todos los meses cerrados');all.value='';
 select.replaceChildren(all,...r.base.map((m,i)=>{const item=make('option',m.period+(i<r.cut?'':' · sin cierre'));item.value=String(i+1);return item;}));select.value='';
 r10qVarianceView();r10qAnnualView();
}
$('r10q-panel').ontoggle=()=>{if($('r10q-panel').open)r10qHistory();};
$('r10q-file').onchange=async({target})=>{
 const f=target.files[0];if(!f)return;
 const ticket=++r10qGeneration,ref=state.data,hash=state.r06BaseFileSha;
 target.value='';r10qStatus('Leyendo cierre completo…');
 try{
  if(f.size>1024*1024)fail('El cierre supera 1 MB.');
  let raw;
  if(/\.xlsx$/i.test(f.name)){
   try{raw=r06Workbook(await parseXlsx(f,R10Q_CLOSE_SHEETS));}
   catch(e){if(e.message.includes('hoja llamada'))fail('No es un cierre completo. Debe incluir las hojas ControlR06 y CierreCompleto.');throw e;}
  }else if(/\.json$/i.test(f.name))raw=JSON.parse(await f.text());
  else fail('Elige un cierre en Excel o JSON.');
  if(ticket!==r10qGeneration||ref!==state.data)return;
  const close=r10qClose(ref,state.base,hash,raw,r10qActive?.close??null);
  const rates=r10qActive?.rates??{units:0,price:0,material:0};
  const annual=r10qAnnual(ref,close,rates);
  r10qActive=freezeCopy({close,rates,annual});r10qView();r10qStatus('Cierre sintético '+close.cutoff+' conciliado. Se conservó el plan base.');
 }catch(e){if(ticket===r10qGeneration&&ref===state.data)r10qStatus(e.message+' El corte anterior y el plan siguen intactos.',true);}
};
$('r10q-variance-month').onchange=r10qVarianceView;
$('r10q-rate-form').onsubmit=e=>{
 e.preventDefault();if(!r10qActive)return;
 try{
  const close=r10qActive.close,rates={units:$('r10q-rates-units').valueAsNumber,price:$('r10q-rates-price').valueAsNumber,material:$('r10q-rates-mp').valueAsNumber};
  const annual=r10qAnnual(state.data,close,rates);
  r10qActive=freezeCopy({close,rates,annual});r10qAnnualView();r10qStatus('Supuestos futuros aplicados. Los meses cerrados y el año del plan no cambiaron.');
 }catch(err){r10qStatus(err.message+' Se conservó la proyección anterior.',true);}
};
$('r10q-export').onclick=()=>{
 if(!r10qActive)return;const {close,rates,annual}=r10qActive;
 const fields=[...R06_FIELDS.map(([k,l])=>[k,l]),['mp','Materia prima'],['productionCost','Costo de fabricación'],['depreciation','Depreciación'],['overhead','Gastos del período']];
 const tape=[['Período','Base o revisado','Origen',...fields.map(x=>x[1])]];
 for(const [tag,rows] of [['Base',close.base],['Revisado',close.revised]])for(const r of rows)tape.push([r.period,tag,r.origin,...fields.map(([k])=>Number(r06Format(r[k])))]);
 const varTape=[['Período','Rubro','Plan S/','Cierre S/','Desvío S/','Desvío fracción']];
 for(const period of [null,...close.base.map((m,i)=>i)])for(const q of period===null?r10qVariance(close):r10qVariance(close,period,period+1))
  varTape.push([period===null?'Acumulado al '+close.cutoff:close.base[period].period,q.label,q.expected,q.observed??'N/D',q.delta??'N/D',q.observed===null?'N/D':q.rate??'n/a']);
 const yKeys=['year','openingCash','sales','profit','cash','ar','ap','fixed','inventory','debt','equity','assets','liabEquity','gap','maxMonthlyGap'];
 const years=[['Año','Caja inicial','Ventas','Utilidad neta','Caja final','CxC','CxP','Activo fijo','Inventario','Deuda','Patrimonio','Activo','Pasivo y patrimonio','Descuadre','Mayor descuadre mensual'],...annual.map(r=>yKeys.map(k=>r[k]))];
 const h=[['Período','Unidades producidas','Costo total informado','Ventas informadas'],...state.data.history.map(r=>[r.periodo,r.unidades_producidas,r.costo_real_s,r.ventas_reales_s])];
 const histRef=[['Período plan','Período histórico','Costo plan por unidad','Costo histórico por unidad','Plan menos histórico S/','Plan menos histórico fracción'],
  ...budgetGraphics(state.data,state.base).variance.map(r=>[r.period,r.prev,r.plan,r.historical,r.value,Math.abs(r.historical)<1e-7?'n/a':r.value/Math.abs(r.historical)])];
 const info=[['Campo','Valor'],['Caso',state.data.company.nombre],['Producto',state.data.company.producto],['Moneda',state.data.company.moneda],['Corte',close.cutoff],
  ['Año base SHA-256',close.hash],['Huella declarada del cierre',close.declaredOrigin],['Cambio anual unidades e inventario (%)',rates.units],
  ['Cambio anual precio (%)',rates.price],['Cambio anual MP (%)',rates.material],['Histórico','Sin desvío: costos de otro período sin rubros comparables.'],
  ['Origen','Cierres sintéticos, proyecciones de demostración, no información empresarial.'],['Desvío','Cierre − plan; porcentaje = desvío / valor absoluto del plan. Plan en cero: n/a.']];
 const cuts=[['Corte reconocido en sesión','Meses acumulados','Caja sintética de cierre','Huella declarada'],...close.history.map(x=>[x.cutoff,x.months,x.cash,x.origin])];
 downloadBook([['Ficha',info],['Meses',tape],['Tres años',years],['Desvios rubros',varTape],['Historico',h],['Ref historica unitaria',histRef],['Cortes',cuts]],'R11_Cierres_y_Pronostico.xlsx');
};
