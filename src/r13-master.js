'use strict';
const R13_FORMAT='reyna-maestro-xlsx/1';
const R13_LIMIT=768*1024;
const R13_CHUNK=10000;
const R13_SHEETS=['Ficha','Archivos','Carga binaria','Plan y escenario','Cierres','Proyeccion','Desvios','Comparativos','Versiones'];
const R13_ORIGIN='Original';
let r13Epoch=0,r13Plan=null,r13Closes=[],r13T1=null,r13Waiting=0;
function r13Keys(o,keys,name){
 if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))fail(name+': atributos incompletos o sobrantes.');
}
function r13Clone(x){return JSON.parse(JSON.stringify(x));}
function r13JSON(x){return JSON.stringify(x);}
function r13Equal(a,b,label){if(r13JSON(a)!==r13JSON(b))fail(label+' no coincide con lo recalculado.');}
function r13Name(s,label,n=80){
 if(typeof s!=='string'||!s.trim()||s.trim().length>n||/[\u0000-\u001f]/.test(s))fail(label+': se requiere texto de 1 a '+n+' caracteres.');
 return s.trim().normalize('NFC');
}
function r13FileName(s){
 const t=r13Name(s,'Nombre del archivo',120);
 if(/[\/\\]/.test(t)||!/(\.xlsx|\.json)$/i.test(t))fail('El original debe ser un Excel o JSON con nombre de archivo normal.');
 return t;
}
function r13Hex(bytes){return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');}
function r13Unhex(s){
 if(typeof s!=='string'||!s.length||s.length>R13_CHUNK*2||!/^[0-9a-f]+$/.test(s)||s.length%2)fail('Bloque binario inválido o demasiado largo.');
 const b=new Uint8Array(s.length/2);
 for(let i=0;i<b.length;i++)b[i]=Number.parseInt(s.slice(i*2,(i+1)*2),16);
 return b;
}
async function r13SHA(b){
 if(!globalThis.crypto?.subtle)fail('Se requiere SHA-256 del navegador. Abre el HTML local en Edge o Chrome actual.');
 return r13Hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));
}
async function r13Orig(id,f){
 if(!f||f.size<1||f.size>R13_LIMIT)fail('El archivo es demasiado grande para el maestro portátil.');
 return await r13Payload(id,r13FileName(f.name),new Uint8Array(await f.arrayBuffer()));
}
async function r13Payload(id,name,bytes){
 return {id,name,bytes,sha:await r13SHA(bytes)};
}
function r13Source(id,name,bytes){return {id,name,bytes,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),size:bytes.length};}
async function r13ReadClose(f){
 if(/\.xlsx$/i.test(f.name))return r06Workbook(await parseXlsx(r13Source(f.id,f.name,f.bytes),R10Q_CLOSE_SHEETS));
 try{return JSON.parse(utf.decode(f.bytes));}catch{fail('JSON de cierre inválido o con texto no compatible.');}
}
function r13Reset(){
 r13Epoch++;r13Plan=null;r13Closes=[];r13T1=null;r13Waiting=0;r19ResetBook();
 $('r13-name').value='';$('r13-status').textContent='Carga el Excel original del plan para crear un maestro.';
}
function r13Temp(before,epoch){return state.data===before&&r13Epoch===epoch;}
const r13PriorPlan=$('xlsx').onchange;
$('xlsx').onchange=async e=>{
 const f=e.target.files[0], previous=state.data;
 await r13PriorPlan(e);
 if(!f||previous===state.data||!state.r06BaseFileSha)return;
 const loaded=state.data,epoch=r13Epoch;
 try{
  const row=await r13Orig('PLAN',f);
  if(r13Temp(loaded,epoch)&&row.sha===state.r06BaseFileSha){
   r13Plan=row;
   $('r13-status').textContent='Original del plan listo para el maestro.';
  }
 }catch(e){if(r13Temp(loaded,epoch))$('r13-status').textContent=e.message;}
};
const r13PriorQ=$('r10q-file').onchange;
$('r10q-file').onchange=async e=>{
 const f=e.target.files[0],before=r10qActive?.close,active=state.data,epoch=r13Epoch;
 if(f)r13Waiting++;
 try{
  await r13PriorQ(e);
  const after=r10qActive?.close;
  if(!f||!after||before===after||!r13Temp(active,epoch))return;
  const row=await r13Orig('Q'+after.cut/3,f),raw=await r13ReadClose(row);
  if(!r13Temp(active,epoch)||r10qActive?.close!==after)return;
  const check=r10qClose(state.data,state.base,after.hash,raw);
  r13Equal(check.entries,after.entries,'Los meses del archivo');
  if(check.cutoff!==after.cutoff||check.declaredOrigin!==after.declaredOrigin)fail('El original del corte ya no corresponde al estado aceptado.');
  r13Closes=[...r13Closes,row];
 }catch(err){if(r13Temp(active,epoch))$('r13-status').textContent='El cierre es visible, pero no se conservó su original para el maestro: '+err.message;}
 finally{if(f&&r13Temp(active,epoch))r13Waiting--;}
};
const r13PriorT1=$('r06-close').onchange;
$('r06-close').onchange=async e=>{
 const f=e.target.files[0],before=state.rolling,active=state.data,epoch=r13Epoch;
 if(f)r13Waiting++;
 try{
  await r13PriorT1(e);
  const after=state.rolling;
  if(!f||!after||before===after||!r13Temp(active,epoch))return;
  const row=await r13Orig('T1_R06',f),raw=await r13ReadClose(row);
  if(!r13Temp(active,epoch)||state.rolling!==after)return;
  r13Equal(r06Calculate(state.data,state.base,state.r06BaseFileSha,raw),after,'El cierre integral T1');
  r13T1=row;
 }catch(err){if(r13Temp(active,epoch))$('r13-status').textContent='No se conservó el original de T1 para el maestro: '+err.message;}
 finally{if(f&&r13Temp(active,epoch))r13Waiting--;}
};
function r13Num(x){
 if(typeof x!=='number'||!Number.isFinite(x))return null;
 return Number(x.toFixed(6));
}
const R13_FIELDS=[['sold','Unidades vendidas'],['made','Unidades producidas'],['sales','Ventas S/'],['productionCost','Fabricación S/'],['cogs','Costo de ventas S/'],['gross','Utilidad bruta S/'],
 ['admin','Gastos adm. S/'],['selling','Gastos ventas S/'],['finance','Finanzas S/'],['tax','Impuesto S/'],['profit','Utilidad neta S/'],['openingCash','Caja inicial S/'],['collections','Cobros S/'],
 ['supplier','Pagos proveedores S/'],['cash','Caja final S/'],['inventory','Inventario final S/'],['ar','CxC S/'],['ap','CxP S/'],['fixed','Activo fijo S/'],['debt','Deuda S/'],['equity','Patrimonio S/'],
 ['assets','Activos S/'],['liabEquity','Pasivo más patrimonio S/'],['gap','Descuadre S/']];
function r13DayRow(r,presentation){
 const detail=[...R13_FIELDS.map(([k])=>r13Num(k==='gap'?(r.gap??r.diff):r[k]))];
 return [r.period,presentation,...detail];
}
function r13Periods(table){
 return [['Mes','Tipo',...R13_FIELDS.map(x=>x[1])],...table];
}
function r13VarRows(q,sel){
 if(!q)return [['Mes / corte','Rubro','Plan','Cierre sintético','Desvío','Fracción']];
 const every=q.base.flatMap((m,i)=>r10qVariance(q,i,i+1).map(x=>[m.period,x]));
 const cut=r10qVariance(q).map(x=>['Acumulado '+q.cutoff,x]);
 return [['Mes / corte','Rubro','Plan','Cierre sintético','Desvío','Fracción'],...[...cut,...every].map(([where,v])=>[where,v.label,r13Num(v.expected),v.observed===null?'N/D':r13Num(v.observed),r13Num(v.delta),r13Num(v.rate)])];
}
function r13GetPair(p,a,b){
 const ids=p.map(k=>k.id);
 return a&&b&&a!==b&&ids.includes(a)&&ids.includes(b)?[a,b]:null;
}
function r13Context(overrideName){
 const pair=r13GetPair(state.profiles,$('profile-a').value,$('profile-b').value);
 return {
  label:r13Name(overrideName??$('r13-name').value,'Versión académica',64), source:r13Name(state.source,'Origen del trabajo',160),
  working:workingPayload(state), profiles:packProfiles(state.profiles),profileOrigin:state.profileOrigin??null,
  compare:pair,
  qids:r13Closes.map(x=>x.id),cutoff:r10qActive?.close.cutoff??null,t1:!!state.rolling,
  rates:r10qActive?.rates??null,varianceMonth:r10qActive?String($('r10q-variance-month').value):'',r08:r08Current?.volume??null,...(r19Receipts.length?{costReceipts:r19Receipts}:{} )
 };
}
function r13Identity(working){
 const y=budgetIdentity(working.data);
 return {nombre:y.nombre,producto:y.producto,moneda:working.data.company.moneda,year:y.year,key:y.key};
}
async function r13Recover(plan,p,clos,legacy){
 if(!plan||plan.id!=='PLAN'||!/\.xlsx$/i.test(plan.name))fail('Falta el Excel original del plan.');
 if(!p||typeof p!=='object'||!p.working)fail('Falta el estado de la versión del maestro.');
 r13Keys(p,['label','source','working','profiles','profileOrigin','compare','qids','cutoff','t1','rates','varianceMonth','r08',...(Object.hasOwn(p,'costReceipts')?['costReceipts']:[])],'Estado del maestro');
 r13Name(p.label,'Versión académica',64);r13Name(p.source,'Origen del trabajo',160);
 if(typeof p.t1!=='boolean'||typeof p.varianceMonth!=='string'||!Array.isArray(p.qids)||p.qids.length>4||new Set(p.qids).size!==p.qids.length)fail('El índice de cierres no es válido.');
 let originalTables;
 try{originalTables=await parseXlsx(r13Source(plan.id,plan.name,plan.bytes),Object.keys(SCHEMA),{strictPlan:true});}
 catch(err){fail('El Excel original del plan no se puede validar. '+err.message+' El maestro no se modificó. Contrasta la fuente con la plantilla; conserva el maestro y todos los datos relevantes.');}
 const original=prepareWorking({tables:originalTables},true);
 const working=prepareWorking(p.working,true);
 r13Equal(working.data.tables,original.data.tables,'El Excel original del plan');
 const identity=r13Identity(working);
 if(working.base.length!==12||!working.base[0].period.endsWith('-01'))fail('El maestro se limita a ejercicios anuales de enero a diciembre.');
 if(!Array.isArray(p.profiles))fail('Lista de versiones inválida.');
 const profiles=p.profiles.length?restoreProfiles(p.profiles):[];
 if(profiles.some(k=>k.identity.key!==identity.key))fail('El maestro admite un solo caso, producto, moneda y año por archivo.');
 if(p.profileOrigin!==null&&!profiles.some(x=>x.id===p.profileOrigin))fail('La versión guardada de origen no existe.');
 if(p.compare!==null&&(!Array.isArray(p.compare)||p.compare.length!==2||!r13GetPair(profiles,...p.compare)))fail('La selección de comparación no existe.');
 r13Equal(p.qids,clos.map(o=>o.id),'El orden de originales de cierre');
 if(!!legacy!==p.t1||legacy&&legacy.id!=='T1_R06')fail('No coincide el cierre T1 heredado.');
 let quarterly=null,rolling=null;
 for(const source of clos){
  const candidate=await r13ReadClose(source);
  const q=r10qClose(working.data,working.base,plan.sha,candidate,quarterly);
  if(source.id!=='Q'+q.cut/3)fail('El original no corresponde al trimestre declarado.');
  quarterly=q;
 }
 if((quarterly?.cutoff??null)!==p.cutoff)fail('No coincide el último corte declarado.');
 let rates=null,annual=null;
 if(quarterly){
  r13Keys(p.rates,['units','price','material'],'Supuestos futuros');rates=p.rates;
  if(!/^(?:[1-9]|1[0-2])?$/.test(p.varianceMonth))fail('Mes de desvío activo inválido.');
  annual=r10qAnnual(working.data,quarterly,rates);
 }else if(p.rates!==null||p.varianceMonth!=='')fail('No se puede seleccionar un cierre que no existe.');
 if(legacy)rolling=r06Calculate(working.data,working.base,plan.sha,await r13ReadClose(legacy));
 const costReceipts=await r19Recover(p,profiles,plan,original);
 return {identity,working,profiles,costReceipts,quarterly,rates,annual,rolling,decision:p.r08===null?null:r08Report(working.data,working.base,p.r08)};
}
function r13Outputs(r,p){
 const x=r.working,q=r.quarterly;
 const plan=r13Periods([...x.base.map(z=>r13DayRow(z,'PLAN BASE')),...x.scenario.map(z=>r13DayRow(z,'ESCENARIO'))]);
 const clos=[['Corte','Meses reconocidos','Caja al corte S/','SHA antecedente declarado'],...(q?.history??[]).map(x=>[x.cutoff,x.months,r13Num(x.cash),x.origin]),[],...r13Periods((q?.revised??[]).map((z,i)=>r13DayRow(z,i<q.cut?'CIERRE SINTÉTICO':'PRONÓSTICO')))];
 if(r.rolling)clos.push([],['T1 heredado R06'],...r13Periods(r.rolling.revised.map((z,i)=>r13DayRow(z,i<3?'T1 SINTÉTICO':'PRONÓSTICO R06'))));
 const af=['year','openingCash','sales','profit','cash','ar','ap','fixed','inventory','debt','equity','assets','liabEquity','gap','maxMonthlyGap'];
 const project=[['Año','Caja inicial','Ventas','Utilidad neta','Caja final','CxC','CxP','Activo fijo','Inventario','Deuda','Patrimonio','Activo','Pasivo más patrimonio','Descuadre','Máximo descuadre'],...(r.annual??[]).map(o=>af.map(k=>r13Num(o[k])))];
 const compare=[['ID A','ID B','Métrica','A','B','B menos A']];
 if(p.compare){
  const [a,b]=p.compare.map(id=>r.profiles.find(x=>x.id===id));
  for(const key of ['sales','profit','cash','balanceGap','maxBalanceGap'])compare.push([a.id,b.id,key,r13Num(a.metrics[key]),r13Num(b.metrics[key]),r13Num(b.metrics[key]-a.metrics[key])]);
 }
 if(r.decision){
  compare.push([],['Escenarios R08','Volumen (%)','Ventas','Utilidad neta','Margen (fracción)','Caja de diciembre','Recomendación'],...r.decision.cases.map(x=>[x.name,x.volume,r13Num(x.totals.sales),r13Num(x.totals.profit),r13Num(x.totals.margin),r13Num(x.totals.cash),x.eligible?'Revisar':'No elevar']));
 }
 const versions=[['ID','Nombre','Empresa','Producto','Moneda','Año','Ventas','Utilidad neta','Caja final'],...r.profiles.map(z=>[z.id,z.name,z.identity.nombre,z.identity.producto,z.identity.moneda,z.identity.year,z.metrics.sales,z.metrics.profit,z.metrics.cash].map(a=>typeof a==='number'?r13Num(a):a))];
 if(r.costReceipts.length)versions.push([],['Versión costos','Mes','Lote','Excel original','SHA archivo','SHA contenido','SHA plan original','Movimientos'],...r19Visible(r.costReceipts));
 return [plan,clos,project,r13VarRows(q,p.varianceMonth),compare,versions];
}
function r13BookHeaders(){
 return [['Formato','Versión académica','Empresa','Producto','Moneda','Año','Origen','Corte sintético','SHA del estado','SHA del Excel original','Advertencia']];
}
function r13NormRows(sheet){
 const normalized=sheet.map(r=>Array.from(r,x=>x===undefined?null:x));
 for(const row of normalized)while(row.length&&row.at(-1)===null)row.pop();
 while(normalized.length&&!normalized.at(-1).length)normalized.pop();
 return normalized;
}
function r13MatchSheet(a,b,label){
 const x=r13NormRows(a),y=r13NormRows(b);
 if(x.length!==y.length)fail(label+': cantidad de filas distinta de lo recalculado.');
 for(let i=0;i<x.length;i++){
  if(x[i].length!==y[i].length)fail(label+': columnas incorrectas en fila '+(i+1)+'.');
  for(let j=0;j<x[i].length;j++){
   const u=x[i][j],v=y[i][j];
   if(typeof u==='number'&&typeof v==='number'&&Math.abs(u-v)<1e-7)continue;
   if(u!==v)fail(label+': cifra o etiqueta incompatible en fila '+(i+1)+', columna '+(j+1)+'.');
  }
 }
}
function r13CountParts(n){return Math.ceil(n/R13_CHUNK);}
async function r13Pack(plan,p,clos,legacy){
 const r=await r13Recover(plan,p,clos,legacy);
 const stateFile=await r13Payload('ESTADO','Estado_REYNA.json',enc.encode(r13JSON(p)));
 const bag=[plan,...clos,...(legacy?[legacy]:[]),stateFile];
 if(bag.reduce((n,p)=>n+p.bytes.length,0)>R13_LIMIT)fail('Originales y estado exceden 768 KiB. Usa un caso más pequeño o conserva los respaldos independientes.');
 const list=[['ID','Archivo original','Bytes','Partes','SHA-256']];
 const Bin=[['ID','Parte','Hexadecimal']];
 for(const p of bag){
  list.push([p.id,p.name,p.bytes.length,r13CountParts(p.bytes.length),p.sha]);
  for(let i=0;i<r13CountParts(p.bytes.length);i++)Bin.push([p.id,i+1,r13Hex(p.bytes.subarray(i*R13_CHUNK,(i+1)*R13_CHUNK))]);
 }
 const info=[...r13BookHeaders(),[R13_FORMAT,p.label,r.identity.nombre,r.identity.producto,r.identity.moneda,r.identity.year,p.source,p.cutoff??'Sin cierre',stateFile.sha,plan.sha,'Cierres y proyecciones identificados por separado. Las huellas no autentican autoría.']];
 const tabs=[info,list,Bin,...r13Outputs(r,p)];
 return excelBook(R13_SHEETS.map((k,i)=>[k,tabs[i]]));
}
async function r13ReadMaster(file){
 const data=await parseXlsx(file,R13_SHEETS);
 const [info,list,Bin,...tabs]=R13_SHEETS.map(k=>data[k]);
 if(info.length!==2||info[1][0]!==R13_FORMAT||info[1].length!==11)fail('Ficha del maestro inválida.');
 r13MatchSheet([info[0]],r13BookHeaders(),'Cabecera Ficha');
 r13Equal(list[0],['ID','Archivo original','Bytes','Partes','SHA-256'],'Índice de archivos');
 r13Equal(Bin[0],['ID','Parte','Hexadecimal'],'Cabecera de carga');
 if(list.length<3||list.length>8||Bin.length<3||Bin.length>90)fail('Número de originales inválido.');
 let total=0,pos=1;const pack=new Map();
 for(const [id,name,size,n,sha,...rest] of list.slice(1)){
  if(rest.length||typeof id!=='string'||!(/^(?:PLAN|Q[1-4]|T1_R06|ESTADO)$/).test(id)||pack.has(id))fail('Índice de originales inválido o duplicado.');
  r13FileName(name);
  if(!Number.isInteger(size)||size<1||size>R13_LIMIT||!R06_SHA.test(sha??'')||n!==r13CountParts(size)||(total+=size)>R13_LIMIT)fail('Tamaño de originales fuera de límite.');
  let offset=0;const bytes=new Uint8Array(size);
  for(let i=1;i<=n;i++){
   const row=Bin[pos++];
   if(!row||row.length!==3||row[0]!==id||row[1]!==i)fail('Partes binarias faltantes, repetidas o reordenadas.');
   const b=r13Unhex(row[2]);
   if(b.length!==Math.min(R13_CHUNK,size-offset))fail('Tamaño de parte incompatible.');
   bytes.set(b,offset);offset+=b.length;
  }
  const h=await r13SHA(bytes);if(h!==sha)fail('SHA-256 incompatible: '+id+'.');
  pack.set(id,{id,name,bytes,sha:h});
 }
 if(pos!==Bin.length||!pack.has('ESTADO')||!pack.has('PLAN'))fail('El maestro tiene originales faltantes o bloques sobrantes.');
 let p;try{p=JSON.parse(utf.decode(pack.get('ESTADO').bytes));}catch{fail('Estado maestro no válido.');}
 const plan=pack.get('PLAN'),clos=[...pack.values()].filter(x=>/^Q[1-4]$/.test(x.id)),legacy=pack.get('T1_R06')??null;
 const r=await r13Recover(plan,p,clos,legacy);
 const metaExpected=[R13_FORMAT,p.label,r.identity.nombre,r.identity.producto,r.identity.moneda,r.identity.year,p.source,p.cutoff??'Sin cierre',pack.get('ESTADO').sha,plan.sha,'Cierres y proyecciones identificados por separado. Las huellas no autentican autoría.'];
 r13MatchSheet([info[1]],[metaExpected],'Identidad y procedencia');
 r13Outputs(r,p).forEach((rows,i)=>r13MatchSheet(tabs[i],rows,R13_SHEETS[i+3]));
 return {p,r,plan,clos,legacy};
}
function r13Apply(bundle){
 const {p,r,plan,clos,legacy}=bundle;
 opened++;
 state.profiles=r.profiles;
 applyWorking(r.working,p.source,p.profileOrigin);
 state.r06BaseFileSha=plan.sha;r13Plan=plan;r13Closes=clos;r13T1=legacy;r19Receipts=r.costReceipts;r19RenderReceipts();
 state.rolling=r.rolling;r06View();
 if(r.quarterly){
  r10qActive=freezeCopy({close:r.quarterly,rates:r.rates,annual:r.annual});
  for(const [k,id] of [['units','units'],['price','price'],['material','mp']])$('r10q-rates-'+id).value=r.rates[k];
  r10qView();$('r10q-variance-month').value=p.varianceMonth;r10qVarianceView();
 }
 if(r.decision){r08Current=r.decision;$('r08-volume').value=r.decision.volume;r08Render(r.decision);r08Controls(true);}
 if(p.compare){$('profile-a').value=p.compare[0];$('profile-b').value=p.compare[1];$('profile-compare').onclick();}
 $('r13-name').value=p.label;
 $('r13-status').textContent='Maestro '+p.label+' recuperado. Originales y reportes conciliados'+(p.cutoff?', cierre sintético '+p.cutoff:'')+'.';
 status('Maestro recuperado sin crear nuevos cierres ni cambiar su procedencia.');
}
$('r13-input').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 e.target.value='';const epoch=r13Epoch,old=state.data,ticket=++r13OpenTicket;
 try{
  if(!/\.xlsx$/i.test(f.name))fail('Selecciona un maestro .xlsx.');
  const prepared=await r13ReadMaster(f);
  if(!r13Temp(old,epoch)||ticket!==r13OpenTicket)return;
  if(old)fail('Para no sobreescribir tu trabajo, abre el maestro en una pestaña nueva.');
  r13Apply(prepared);
 }catch(err){if(r13Temp(old,epoch)&&ticket===r13OpenTicket)status('Maestro no recuperado: '+err.message,true);}
};
let r13OpenTicket=0;
$('r13-save').onclick=async()=>{
 const old=state.data,epoch=r13Epoch;
 try{
  if(!old||!r13Plan||r13Plan.sha!==state.r06BaseFileSha)fail('Carga el Excel original del plan primero.');
  if(r13Waiting)fail('Todavía se están leyendo los originales del cierre.');
  if((r10qActive?.close.history.length??0)!==r13Closes.length||(!!state.rolling)!==(!!r13T1))fail('Falta un original de cierre. No se guardará una copia incompleta.');
  const p=r13Context(),plan=r13Plan,clos=[...r13Closes],legacy=r13T1;
  const book=await r13Pack(plan,p,clos,legacy);
  if(!r13Temp(old,epoch)||!r13Plan||r13Plan!==plan||r13JSON(p)!==r13JSON(r13Context()))fail('El caso cambió durante el guardado; vuelve a exportar.');
  const safe=p.label.replace(/[^a-z0-9_-]/gi,'_').slice(0,64);
  download(book,book.type,'REYNA_Maestro_'+safe+'.xlsx');status('Maestro Excel guardado con originales, estado y reportes verificables.');
 }catch(err){if(r13Temp(old,epoch))status(err.message,true);}
};
