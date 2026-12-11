// R06: separate rolling close. Legacy quarter comparisons and portable R05 backups are unchanged.
const R06_FIELDS=[
 ['sales','Ventas','Resultados'],['cogs','Costo de ventas','Resultados'],['gross','Utilidad bruta','Resultados'],
 ['admin','Gastos administrativos','Resultados'],['selling','Gastos de venta','Resultados'],['finance','Gastos financieros','Resultados'],
 ['pretax','Resultado antes de impuestos','Resultados'],['tax','Impuesto','Resultados'],['profit','Utilidad neta','Resultados'],
 ['openingCash','Caja inicial','Caja'],['collections','Cobros de clientes','Caja'],['supplier','Pago a proveedores','Caja'],
 ['labor','Mano de obra pagada','Caja'],['cifCash','CIF sin depreciación','Caja'],['operations','Flujo operativo neto','Caja'],
 ['capex','Inversión','Caja'],['cash','Caja final','Caja'],['fixed','Activo fijo neto','Balance'],['ar','Cuentas por cobrar','Balance'],
 ['ap','Cuentas por pagar','Balance'],['debt','Deuda','Balance'],['equity','Patrimonio','Balance'],['units','Unidades en inventario','Balance'],
 ['inventory','Inventario valorizado','Balance'],['assets','Activo total','Balance'],['liabEquity','Pasivo más patrimonio','Balance'],['gap','Descuadre','Balance']
];
const R06_INPUT=['sales','cogs','cash','fixed','ar','ap','debt','equity','units','inventory','admin','selling','finance','tax','collections','supplier','labor','cifCash','capex','mp','depreciation','made','sold'];
const R06_INPUT_EXTRA={mp:'Compras y consumo de materia prima',depreciation:'Depreciación',made:'Unidades producidas',sold:'Unidades vendidas'};
const R06_ORIGINS={PLAN_BASE:'Plan base',CIERRE_SINTETICO_T1:'Cierre sintético T1',PRONOSTICO_DESDE_CIERRE:'Pronóstico desde cierre'};
const R06_SHA=/^[0-9a-f]{64}$/;
const R06_VERSION='R06';
function r06Format(x) {
 const a=Math.abs(x), unit=Math.round((a + Number.EPSILON*a)*100)/100;
 return String(unit===0?0:Math.sign(x)*unit);
}
function r06PortfolioRow(r,origin) {
 const all={...r,units:r.ending,cifCash:r.cutting+r.assembly,gap:r.diff};
 return {period:r.period,origin,...Object.fromEntries(R06_FIELDS.map(([k])=>[k,all[k]]))};
}
function r06Number(v,label,int,signed){
 // The fixture uses plain decimal strings; workbook cells may be actual numbers.
 if(typeof v==='string'&&/^-?\d{1,11}(?:\.\d{1,2})?$/.test(v))v=Number(v);
 const n=numeric(v,label,{int,signed});
 if(!int&&Math.abs(n*100-Math.round(n*100))>Math.max(0.000001,Math.abs(n)*Number.EPSILON*200))fail(label+': usa soles con hasta dos decimales.');
 return n;
}
function r06Workbook(tables){
 const meta=tables.ControlR06,detail=tables.CierreCompleto;
 if(!Array.isArray(meta)||!Array.isArray(detail))fail('Este Excel no contiene cierre completo. El archivo R04 de ventas y costo no acredita caja ni balance. Usa el cierre completo con ControlR06 y CierreCompleto.');
 const header=['clave','valor'];
 const metadataKeys=['nombre','producto','moneda','corte','base_sha256','source_close_sha256'];
 if(meta.length!==metadataKeys.length+1||!Array.isArray(meta[0])||JSON.stringify(meta[0])!==JSON.stringify(header))fail('ControlR06: se esperan las columnas clave y valor.');
 const kv=new Map();
 for(const r of meta.slice(1)){
  if(!Array.isArray(r)||r.length!==2||!metadataKeys.includes(r[0])||kv.has(r[0]))fail('ControlR06: falta una clave, hay una clave duplicada o hay columnas adicionales.');
  kv.set(r[0],r[1]);
 }
 const names=['period',...R06_INPUT];
 if(!Array.isArray(detail[0])||JSON.stringify(detail[0])!==JSON.stringify(names))fail('CierreCompleto: usa los encabezados de la plantilla sin agregar ni quitar columnas.');
 const actuals=detail.slice(1).map((r,i)=>{
  if(r.length!==names.length)fail('CierreCompleto: faltan celdas o sobran columnas en fila '+(i+2)+'.');
  return Object.fromEntries(names.map((k,j)=>[k,r[j]]));
 });
 return {identity:Object.fromEntries(['nombre','producto','moneda'].map(k=>[k,kv.get(k)])),cutoff:kv.get('corte'),base_sha256:kv.get('base_sha256'),source_close_sha256:kv.get('source_close_sha256'),actuals};
}
function r06Calculate(data,base,baseHash,raw) {
 if(!raw||typeof raw!=='object'||!Array.isArray(raw.actuals))fail('Faltan los tres estados mensuales. El cierre parcial R04 no puede utilizarse para una revisión integral.');
 if(!R06_SHA.test(baseHash??''))fail('Carga primero el Excel original del plan en el paso 1 para verificar su huella. No se admite una reapertura JSON ni el ejemplo integrado para este cierre.');
 if(base.length!==12||!base[0].period.endsWith('-01')||!base.at(-1).period.endsWith('-12'))fail('El pronóstico integral requiere un plan de enero a diciembre.');
 if(!raw.identity||EMP.some(k=>raw.identity[k]!==data.company[k]))fail('Empresa, producto o moneda distintos del presupuesto abierto.');
 if(raw.base_sha256!==baseHash)fail('La huella del Excel no coincide con la del cierre. Abre el plan original asociado.');
 if(!R06_SHA.test(raw.source_close_sha256??''))fail('Falta una huella de origen declarada válida.');
 if(raw.cutoff!==base[2].period)fail('Esta versión admite únicamente T1, con corte '+base[2].period+'.');
 if(raw.actuals.length!==3||!raw.actuals.every((row,i)=>row?.period===base[i].period))fail('El cierre T1 debe contener enero, febrero y marzo en orden, sin saltos ni duplicados.');
 const o=data.opening;
 let last={cash:o.caja_s,fixed:o.activo_fijo_neto_s,ar:o.cxc_s,ap:o.cxp_s,debt:o.deuda_s,equity:o.patrimonio_s,ending:o.stock_pt_unidades,inventory:o.stock_pt_s};
 const result=[];
 for(const row of raw.actuals) {
  const period=row.period, label=k=>R06_FIELDS.find(x=>x[0]===k)?.[1]??R06_INPUT_EXTRA[k]??k;
  if(Object.keys(row).length!==R06_INPUT.length+1||R06_INPUT.some(k=>!Object.hasOwn(row,k)||row[k]===null||row[k]===undefined||row[k]==='')){
   const missing=R06_INPUT.filter(k=>!Object.hasOwn(row,k)||row[k]===null||row[k]===undefined||row[k]==='').map(label);
   fail(period+': '+(missing.length?'faltan '+missing.join(', '):'hay columnas no reconocidas')+'.');
  }
  const r=Object.fromEntries(R06_INPUT.map(k=>[k,r06Number(row[k],period+' · '+label(k),['units','made','sold'].includes(k),['cash','equity'].includes(k))]));
  const overhead=r.admin+r.selling+r.finance;
  const gross=r.sales-r.cogs,pretax=gross-overhead,profit=pretax-r.tax;
  const operations=r.collections-r.supplier-r.labor-r.cifCash-overhead-r.tax;
  const assets=r.cash+r.fixed+r.ar+r.inventory,liabEquity=r.ap+r.debt+r.equity,gap=assets-liabEquity;
  function agrees(a,b,topic){if(Math.abs(a-b)>.001)fail(period+': no concilia '+topic+' (diferencia '+money(a-b)+').');}
  agrees(assets,liabEquity,'activo contra pasivo y patrimonio');
  agrees(r.cash,last.cash+operations-r.capex,'flujo de caja');
  agrees(r.ar,last.ar+r.sales-r.collections,'cuentas por cobrar');
  agrees(r.ap,last.ap+r.mp-r.supplier,'cuentas por pagar');
  agrees(r.fixed,last.fixed+r.capex-r.depreciation,'activo fijo');
  agrees(r.inventory,last.inventory+r.mp+r.labor+r.cifCash+r.depreciation-r.cogs,'valor del inventario');
  if(r.units!==last.ending+r.made-r.sold)fail(period+': no concilian las unidades de inventario.');
  if(!r.units&&r.inventory)fail(period+': inventario con valor pero sin unidades.');
  agrees(r.equity,last.equity+profit,'patrimonio');
  agrees(r.debt,last.debt,'deuda (R06 no admite nueva financiación)');
  result.push({...r,period,origin:'CIERRE_SINTETICO_T1',gross,pretax,profit,openingCash:last.cash,operations,assets,liabEquity,gap});
  last={cash:r.cash,fixed:r.fixed,ar:r.ar,ap:r.ap,debt:r.debt,equity:r.equity,ending:r.units,inventory:r.inventory};
 }
 const future=budget({...data,plan:data.plan.slice(3)},{material:0,price:0},last).map(r=>r06PortfolioRow(r,'PRONOSTICO_DESDE_CIERRE'));
 const baseline=base.map(r=>r06PortfolioRow(r,'PLAN_BASE'));
 return freezeCopy({base:baseline,revised:[...result,...future],cutoff:raw.cutoff,baseHash,declaredOrigin:raw.source_close_sha256});
}
function r06View(){
 const out=$('r06-output'),actions=$('r06-actions'),r=state.rolling;
 actions.hidden=!r;
 if(!r){out.replaceChildren();return;}
 const totals=(rows,k)=>['sales','profit'].includes(k)?rows.reduce((a,b)=>a+b[k],0):rows.at(-1)[k];
 const summary=['sales','profit','cash','assets'].map(k=>{
  const title=k==='cash'?'Caja final en diciembre':k==='assets'?'Activo total en diciembre':R06_FIELDS.find(x=>x[0]===k)[1]+' anual';
  const b=totals(r.base,k),a=totals(r.revised,k);
  return [title,money(b),money(a),money(a-b)];
 });
 const rows=r.revised.map((a,i)=>[a.period,R06_ORIGINS[a.origin],money(r.base[i].profit),money(a.profit),money(r.base[i].cash),money(a.cash),money(a.assets),money(a.gap)]);
 out.replaceChildren(make('p','Corte '+r.cutoff+' · Enero–marzo: cierre sintético. Abril–diciembre: pronóstico a partir de ese cierre.','evidence'),
  printable('Resumen Base frente a Revisado',['Indicador','Base','Revisado','Cambio'],summary),
  printable('Los 12 meses',['Mes','Origen','Utilidad base','Utilidad revisada','Caja base','Caja revisada','Activo revisado','Descuadre'],rows));
}
let r06Ticket=0;
function r06Status(message,error=false){
 const el=$('r06-message');
 el.textContent=message;el.hidden=!message;el.dataset.error=String(error);
}
function r06Reset(baseFileSha=null){
 r06Ticket++;state.rolling=null;state.r06BaseFileSha=baseFileSha;r06Status('');r06View();
}
$('r06-close').onchange=async({target})=>{
 const file=target.files[0];if(!file)return;
 const ticket=++r06Ticket,reference=state.data,baseHash=state.r06BaseFileSha;
 target.value='';r06Status('Leyendo el cierre completo sin conexión…');
 try{
  if(file.size>1024*1024)fail('El cierre supera 1 MB.');
  let raw;
  if(/\.xlsx$/i.test(file.name)){
   let tables;
   try{tables=await parseXlsx(file,['ControlR06','CierreCompleto']);}
   catch(e){
    if(e.message.includes('hoja llamada'))fail('Este Excel no contiene cierre completo: se necesitan ControlR06 y CierreCompleto. R04 solo contiene ventas y costo, no caja ni balance.');
    throw e;
   }
   raw=r06Workbook(tables);
  }
  else if(/\.json$/i.test(file.name))raw=JSON.parse(await file.text());
  else fail('Selecciona un archivo .xlsx o .json de cierre completo.');
  if(ticket!==r06Ticket||state.data!==reference)return;
  const trial=r06Calculate(reference,state.base,baseHash,raw);
  state.rolling=trial;r06View();
  status('Pronóstico integral calculado desde el cierre '+trial.cutoff+'. El presupuesto base no se modificó.');
  r06Status('Cierre '+trial.cutoff+' conciliado. Revisa los importes o descarga el Excel.');
 }catch(e){if(ticket===r06Ticket&&state.data===reference){
  const note='No se calculó el pronóstico integral. '+e.message+' Se conservó el trabajo anterior.';
  r06Status(note,true);status(note,true);
 }}
};
$('r06-export').onclick=()=>{
 const r=state.rolling;if(!r)return;
 const groups=['Resultados','Caja','Balance'].map(group=>{
  const header=['Periodo','Origen revisado','Partida','Unidad','Base','Revisado','Diferencia'];
  const rows=[header];
  r.revised.forEach((a,i)=>R06_FIELDS.filter(x=>x[2]===group).forEach(([k,label])=>{
   const b=Number(r06Format(r.base[i][k])),v=Number(r06Format(a[k]));
   rows.push([a.period,R06_ORIGINS[a.origin],label,k==='units'?'unidades':'PEN',b,v,Number(r06Format(v-b))]);
  }));
  return [group,rows];
 });
 downloadBook([['Ficha',[
  ['Campo','Valor'],['Versión',R06_VERSION],['Empresa',state.data.company.nombre],['Producto',state.data.company.producto],
  ['Moneda',state.data.company.moneda],['Corte',r.cutoff],['Huella Excel plan',r.baseHash],
  ['Huella declarada del antecedente',r.declaredOrigin],['Alcance','Cierre sintético T1; no son datos reales de una empresa.'],
  ['Plan', 'La versión Base no cambió.']]],...groups],'R06_Base_vs_Revisado.xlsx');
};
$('r06-export-json').onclick=()=>{
 const r=state.rolling;if(!r)return;
 const exportRows=rows=>rows.map(row=>({period:row.period,origin:row.origin,...Object.fromEntries(R06_FIELDS.map(([k])=>[k,Number(r06Format(row[k]))]))}));
 download(JSON.stringify({format:'reyna-resultado-r06',cutoff:r.cutoff,base_sha256:r.baseHash,base:exportRows(r.base),revised:exportRows(r.revised)},null,2),'application/json;charset=utf-8','R06_Comparativo_Auditoria.json');
};
