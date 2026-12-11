'use strict';
const R16_SHEETS=['Control','Ordenes','Movimientos'];
const R16_HEADERS={Control:['campo','valor'],Ordenes:['orden_id','producto_codigo','unidad','unidades_terminadas'],Movimientos:['movimiento_id','orden_id','documento_id','clasificacion','concepto','importe_cent']};
const R16_CONTROL=['esquema','proyecto_id','caso_id','empresa','producto_codigo','moneda','periodo','lote_id','naturaleza'];
const R16_CASE={company:'ENVAPACK DEMO',project:'REYNA_MN02',caseId:'ENVAPACK_DEMO',sku:'CJ-COR-01',year:'2027',currency:'PEN',unit:'UND'};
const R16_FIELDS={
 MP_DIRECTA:{label:'Materia prima directa',key:'mp_s_unidad',current:'mp',factory:true,rate:true},
 MOD_DIRECTA:{label:'Mano de obra directa',key:'mod_s_unidad',current:'labor',factory:true,rate:true},
 CIF_CORTE:{label:'CIF corte (efectivo)',key:'cif_corte_s',current:'cutting',factory:true},
 CIF_ARMADO:{label:'CIF armado (efectivo)',key:'cif_armado_s',current:'assembly',factory:true},
 DEP_FABRIL:{label:'Depreciación fabril (no efectivo)',key:'depreciacion_s',current:'dep',factory:true},
 ADMINISTRACION:{label:'Gasto de administración',key:'gasto_admin_s',current:'admin',factory:false},
 VENTAS:{label:'Gasto de ventas',key:'gasto_ventas_s',current:'selling',factory:false},
 FINANCIACION:{label:'Gasto de financiación',key:'gasto_fin_s',current:'finance',factory:false}
};
const R16_FAB=Object.keys(R16_FIELDS).filter(k=>R16_FIELDS[k].factory);
const R16_LOCALE=new Intl.NumberFormat('es-PE',{minimumFractionDigits:2,maximumFractionDigits:6});
const r16Seen=new Map();
let r16Ticket=0,r16Preview=null;
const r16Lex=(x,y)=>x<y?-1:x>y?1:0;
function r16Check(ok,code,message){if(!ok)fail(code+' | '+message);}
function r16Token(x){return typeof x==='string'&&/^[A-Z0-9][A-Z0-9_-]{0,47}$/.test(x);}
function r16Rows(sheet,header,name){
 r16Check(Array.isArray(sheet)&&sheet.length>=2&&(sheet[0]?.length??0)===header.length&&header.every((x,i)=>sheet[0][i]===x),'E_CABECERA',name+': usa exactamente las columnas de la plantilla.');
 return sheet.slice(1).map((row,i)=>{
  r16Check(Array.isArray(row)&&row.length===header.length&&row.some(x=>x!==null&&x!==undefined),'E_CABECERA',name+' fila '+(i+2)+': completa todas las columnas requeridas y elimina filas vacías.');
  return Array.from(row,x=>x===undefined?null:x);
 });
}
function r16Target(data,base,idx){
 const cur=base[idx],sku=data.company.producto.split(/\s*\|\s*/)[0];
 r16Check(cur&&data.company.nombre===R16_CASE.company&&sku===R16_CASE.sku&&data.company.moneda===R16_CASE.currency&&cur.period.startsWith(R16_CASE.year+'-'),'E_ALCANCE','Este puente de prueba admite únicamente el caso ENVAPACK DEMO, CJ-COR-01, PEN 2027. Conserva tu otro caso; no se importó nada.');
 const q=r10qActive?.close.cutoff??null;
 const t=state.rolling?.cutoff??null;
 r16Check(![q,t].some(m=>m&&m>=cur.period),'E_CIERRE','El mes '+cur.period+' ya pertenece a un cierre en la sesión. Elige un mes abierto; no se cambia un cierre.');
 return {cur,sku,scope:[R16_CASE.project,R16_CASE.caseId,sku,cur.period,R16_CASE.currency].join('|')};
}
function r16Normalize(book,target){
 const control=r16Rows(book.Control,R16_HEADERS.Control,'Control');
 const c=new Map();
 for(const [k,v] of control){
  r16Check(R16_CONTROL.includes(k)&&!c.has(k)&&typeof v==='string'&&v.length>0&&v.length<=100,'E_CONTROL','Control: hay un campo desconocido, repetido o sin texto.');
  c.set(k,v);
 }
 r16Check(R16_CONTROL.every(k=>c.has(k)),'E_CONTROL','Control: faltan campos obligatorios.');
 r16Check(c.get('esquema')==='REYNA_COSTOS_PRESUPUESTOS_1','E_ESQUEMA','Usa la plantilla de intercambio Costos → Presupuestos versión 1.');
 r16Check(c.get('naturaleza')==='PLAN_COSTEO_SIMULADO','E_ORIGEN','Solo se acepta un costeo de plan simulado. No uses asientos, resultados reales ni archivos de cierre.');
 r16Check(c.get('empresa')===R16_CASE.company,'E_EMPRESA','El archivo corresponde a otra empresa. Elige el Excel de '+R16_CASE.company+'.');
 r16Check(c.get('proyecto_id')===R16_CASE.project&&c.get('caso_id')===R16_CASE.caseId,'E_ALCANCE','Proyecto o caso no coincide con el presupuesto abierto.');
 r16Check(c.get('producto_codigo')===target.sku,'E_PRODUCTO','El producto del archivo no es '+target.sku+'.');
 r16Check(c.get('moneda')===R16_CASE.currency,'E_MONEDA','La moneda debe ser PEN; no se convierten importes.');
 r16Check(c.get('periodo')===target.cur.period,'E_PERIODO','El archivo es de '+c.get('periodo')+' y estás revisando '+target.cur.period+'. Cambia el mes o selecciona el Excel correcto.');
 r16Check(r16Token(c.get('lote_id')),'E_LOTE','Identificador de lote inválido.');
 const orderRows=r16Rows(book.Ordenes,R16_HEADERS.Ordenes,'Ordenes'),orders=new Map();
 for(const [id,sku,unit,qty] of orderRows){
  r16Check(r16Token(id)&&!orders.has(id),'E_ORDEN','Orden inválida o repetida. Cada orden lleva un identificador distinto.');
  r16Check(sku===target.sku,'E_PRODUCTO','La orden '+id+' no corresponde al producto abierto.');
  r16Check(unit===R16_CASE.unit&&typeof qty==='number'&&Number.isInteger(qty)&&qty>0&&qty<=100000,'E_UNIDAD','La orden '+id+' debe indicar UND y unidades terminadas enteras y positivas; no se convierte de KG ni de texto.');
  orders.set(id,{id,qty,cents:0,covered:new Set()});
 }
 const units=[...orders.values()].reduce((n,x)=>n+x.qty,0);
 r16Check(units===target.cur.made,'E_PRODUCCION','Las órdenes suman '+units+' UND y el presupuesto requiere '+target.cur.made+'. Corrige cantidades o revisa el plan.');
 const movRows=r16Rows(book.Movimientos,R16_HEADERS.Movimientos,'Movimientos'),movementIds=new Set(),funds=new Map(Object.keys(R16_FIELDS).map(k=>[k,0]));
 for(const [id,order,doc,kind,key,amount] of movRows){
  r16Check(r16Token(id)&&r16Token(doc),'E_ID','Usa identificadores válidos de movimiento y documento.');
  r16Check(!movementIds.has(id),'E_ID_REPETIDO','El movimiento '+id+' aparece dos veces. Corrige el Excel; no se sumó.');
  movementIds.add(id);
  r16Check(typeof amount==='number'&&Number.isSafeInteger(amount)&&amount>0&&amount<=10000000000,'E_IMPORTE','Movimiento '+id+': importe_cent debe ser un entero positivo en céntimos, sin fórmula ni texto.');
  r16Check(Object.hasOwn(R16_FIELDS,key),'E_CLASIFICACION','El concepto de '+id+' no está en la plantilla; no se crean bolsas nuevas.');
  const m=R16_FIELDS[key];
  if(m.factory){
   r16Check(kind==='FABRICACION'&&orders.has(order),'E_CLASIFICACION','La fabricación debe corresponder a una orden declarada.');
   const bag=orders.get(order);bag.cents+=amount;bag.covered.add(key);
  }else r16Check(kind==='GASTO_PERIODO'&&order===null,'E_CLASIFICACION','Los gastos del período no van a una orden de fabricación; deja orden_id vacío.');
  const total=funds.get(key)+amount;
  r16Check(Number.isSafeInteger(total),'E_IMPORTE','El total de la bolsa excede el rango admitido.');
  funds.set(key,total);
 }
 r16Check([...funds.values()].every(x=>x>0)&&[...orders.values()].every(o=>R16_FAB.every(k=>o.covered.has(k))),'E_COBERTURA','Falta un concepto obligatorio para alguna orden o gasto; no se interpreta como cero.');
 const canonical=[[...c].filter(([k])=>k!=='lote_id').sort(([x],[y])=>r16Lex(x,y)),orderRows.slice().sort(([x],[y])=>r16Lex(x,y)),movRows.slice().sort(([x],[y])=>r16Lex(x,y))];
 return {c,orders,units,funds,movementIds,canonical,movRows};
}
function r16Ledger(source,target,data,idx){
 const changes={},calc=[],base=target.cur;
 let periodCents=0,fabCents=0;
 for(const [k,m] of Object.entries(R16_FIELDS)){
  const cents=source.funds.get(k),sol=cents/100;
  const v=m.rate?sol/source.units:sol;
  if(m.rate)r16Check(Math.abs(v*source.units*100-cents)<.00001,'E_TASA','La tasa de '+m.label+' no reproduce el importe a céntimos.');
  changes[m.key]=v;
  calc.push({key:k,label:m.label,base:base[m.current],proposed:sol,rate:m.rate?v:null,factory:m.factory});
  if(m.factory)fabCents+=cents;else periodCents+=cents;
 }
 r16Check([...source.orders.values()].reduce((n,o)=>n+o.cents,0)===fabCents,'E_CONCILIACION','El costo de fabricación no concilia con la suma por orden.');
 const privatePlan=data.plan.map((row,i)=>i===idx?{...row,...changes}:row);
 const simulation=budget({...data,plan:privatePlan})[idx];
 r16Check(Math.abs(simulation.productionCost*100-fabCents)<.00001&&Math.abs(simulation.overhead*100-periodCents)<.00001&&Math.abs(simulation.diff)<.005,'E_CONCILIACION','La propuesta no concilia fabricación, gastos o balance; conserva el original.');
 const bridge=[
  ['Fabricación del mes',base.productionCost,simulation.productionCost],
  ['Gastos del período (no inventariables)',base.overhead,simulation.overhead],
  ['Costo de ventas del mes',base.cogs,simulation.cogs],
  ['Inventario final de productos',base.inventory,simulation.inventory],
  ['Utilidad neta',base.profit,simulation.profit],
  ['Caja final',base.cash,simulation.cash],['Descuadre balance',base.diff,simulation.diff]
 ];
 return {calc,bridge,simulation,periodCents,fabCents};
}
function r16Status(message,isError=false){
 const el=$('r16-status');el.textContent=message;el.dataset.error=String(isError);el.hidden=!message;
}
function r16Reset(){
 r16Ticket++;r16Preview=null;r19Disarm();
 r16Status('');$('r16-output').replaceChildren();
 $('r16-active').textContent=state.base?.[state.month]?'Mes abierto en la pantalla: '+state.base[state.month].period+'.':'Carga el presupuesto primero.';
}
function r16Render(preview){
 const {source,ledger,target,rhash,shash,planHash,fileName}=preview;
 const c=source.c;
 $('r16-output').replaceChildren(
  make('h2','Vista previa de costeo simulado: '+target.cur.period),
  make('p','No se aplicó nada. La comparación se calcula sobre una copia temporal; el presupuesto, el Excel maestro y los cierres quedan iguales.','evidence'),
  printable('Origen y destino',['Dato','Valor'],[
   ['Archivo local',fileName],['Proyecto / caso',c.get('proyecto_id')+' / '+c.get('caso_id')],
   ['Empresa / producto',c.get('empresa')+' / '+c.get('producto_codigo')],['Mes / moneda',c.get('periodo')+' / '+c.get('moneda')],['Lote',c.get('lote_id')],
   ['Proveniencia',c.get('naturaleza')],['SHA-256 del archivo',rhash],['SHA-256 del contenido',shash],
   ['Versión del plan',state.profileOrigin??'Copia activa sin nombre de versión'],['SHA-256 del plan '+(planHash.kind==='original'?'Excel original':'(datos normalizados)'),planHash.sha]
  ]),
  printable('Órdenes conciliadas',['Orden','Terminadas (UND)','Fabricación asignada'],[...source.orders.values()].map(o=>[o.id,int(o.qty),money(o.cents/100)])),
  printable('Partidas de Costos',['Concepto','Tratamiento','Plan abierto','Excel de Costos','Diferencia','Tasa MP / MOD'],ledger.calc.map(v=>
   [v.label,v.factory?'Fabricación':'Gasto del período',money(v.base),money(v.proposed),money(v.proposed-v.base),v.rate===null?'No aplica':R16_LOCALE.format(v.rate)+' S/ por UND'])),
  printable('Conciliación (no aplicada)',['Concepto','Presupuesto base','Simulación con el Excel','Diferencia'],ledger.bridge.map(([k,a,b])=>[k,money(a),money(b),money(b-a)])),
  make('p','Los gastos del período no se capitalizan; la depreciación fabril no es un pago adicional. Costo de ventas e inventario resultan de la valorización del plan, no son importes que traiga el archivo. Las huellas detectan cambios, no autentican al emisor.','evidence')
 );
}
$('r16-input').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;e.target.value='';r19Disarm();
 const ticket=++r16Ticket,data=state.data,idx=state.month,base=state.base,previousClosure=[r10qActive?.close,state.rolling];
 const fresh=()=>ticket===r16Ticket&&data===state.data&&idx===state.month&&base===state.base&&previousClosure[0]===r10qActive?.close&&previousClosure[1]===state.rolling;
 try{
  r16Status('Leyendo el Excel local…');
  r16Check(data,'E_ALCANCE','Carga el presupuesto antes de abrir un costeo.');
  const target=r16Target(data,base,idx);
  r16Check(/\.xlsx$/i.test(f.name)&&f.size>0&&f.size<=2*1024*1024,'E_ARCHIVO','Elige un Excel .xlsx de hasta 2 MiB.');
  const bytes=new Uint8Array(await f.arrayBuffer());
  const book=await parseXlsx(r13Source('COSTOS',f.name,bytes),R16_SHEETS,{safePackage:true,maxFile:2*1024*1024,maxParts:64,maxPart:2*1024*1024,maxAll:4*1024*1024,maxRows:501,exactSheets:true,visible:true});
  const source=r16Normalize(book,target),rhash=await r13SHA(bytes),shash=await r13SHA(enc.encode(JSON.stringify(source.canonical)));
  const original=state.r06BaseFileSha,planHash=original?{kind:'original',sha:original}:{kind:'normalized',sha:await r13SHA(enc.encode(JSON.stringify(data.tables)))};
  if(!fresh())return;
  r19Guard(r19Receipts,target.scope,source.c.get("lote_id"),rhash,shash,[...source.movementIds]);
  const seen=r16Seen.get(target.scope);
  if(seen&&(seen.rhash===rhash||seen.shash===shash)){
   r16Status('Este mismo costeo ya se revisó en esta pestaña, aunque se haya renombrado o reformateado. No se cargó dos veces ni se cambió el presupuesto.');
   return;
  }
  if(seen){
   r16Check(seen.batch!==source.c.get('lote_id'),'E_LOTE_CONFLICTO','El mismo ID de lote trae importes o movimientos diferentes. Solicita un archivo corregido al emisor.');
   r16Check(![...source.movementIds].some(x=>seen.ids.has(x)),'E_ID_REPETIDO','Hay movimientos que ya figuran en otra vista previa de este mes. No se acumularon.');
   fail('E_SEGUNDO_LOTE | Ya hay una vista previa para este mes. R16 no reemplaza ni suma otro lote.');
  }
  const ledger=r16Ledger(source,target,data,idx);
  const preview={source,ledger,target,rhash,shash,planHash,fileName:f.name,bytes};
  r16Render(preview);
  r16Preview=preview;r19Arm(preview);
  r16Seen.set(target.scope,{rhash,shash,batch:source.c.get('lote_id'),ids:source.movementIds});
  r16Status('Vista previa conciliada. No se modificó ningún dato del presupuesto.');
 }catch(err){
  if(fresh())r16Status((err.message??'Archivo inválido')+' No se aplicó nada; se conserva el trabajo anterior.',true);
 }
};

// When a recognized close changes, hide any preview calculated before that close.
for(const [id,readClose] of [['r10q-file',()=>r10qActive?.close],['r06-close',()=>state.rolling]]){
 const prior=$(id).onchange;
 $(id).onchange=async e=>{const old=readClose();try{await prior(e);}finally{if(old!==readClose())r16Reset();}};
}
