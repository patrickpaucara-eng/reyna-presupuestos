'use strict';
const R19_COST_BYTES=150*1024;
let r19Receipts=[],r19Armed=null,r19Busy=false;
function r19Disarm(){
 r19Armed=null;$('r19-confirm').disabled=true;$('r19-cancel').disabled=true;
}
function r19ResetBook(){r19Receipts=[];r19Disarm();r19RenderReceipts();}
function r19ContextFingerprint(){
 return [state.data,state.base,state.profiles,state.month,r13Plan,state.rolling,r10qActive?.close,state.profileOrigin];
}
function r19EqualRefs(a,b){return a.every((x,i)=>x===b[i]);}
function r19Arm(p){
 r19Armed={p,refs:r19ContextFingerprint()};
 const confirmed=r19Receipts.some(r=>r.scope===p.target.scope);
 $('r19-confirm').disabled=confirmed;
 $('r19-cancel').disabled=false;
}
function r19RenderReceipts(){
 const el=$('r19-receipts');el.replaceChildren();
 if(!r19Receipts.length)return;
 el.append(printable('Costos incorporados a copias',['Mes','Lote','Versión nueva','Fabricación','Utilidad nueva','Caja nueva'],r19Receipts.map(r=>{
  const p=state.profiles.find(x=>x.id===r.profile);
  const m=p?budget(validate(p.payload.tables)).find(x=>x.period===r.period):null;
  return [r.period,r.batch,r.profile,m?money(m.productionCost):'No disponible',m?money(m.profit):'No disponible',m?money(m.cash):'No disponible'];
 })));
 const b=make('button','Ir a Guardar maestro Excel');b.type='button';b.onclick=()=>{show(3);$('r13-panel').open=true;$('r13-name').focus();if(typeof $('r13-panel').scrollIntoView==='function')$('r13-panel').scrollIntoView({block:'start'});};
 el.append(make('p','La versión original sigue activa. Conserva las versiones y su procedencia en un solo maestro Excel.','evidence'),b);
}
function r19Tables(original,period,source){
 const tables=r13Clone(original.tables);
 const index=tables.Plan[0].indexOf('periodo'),row=tables.Plan.slice(1).find(r=>r[index]===period);
 r16Check(index>=0&&row,'E_PERIODO','El mes no existe en el Excel del plan.');
 for(const [code,col] of Object.entries(R16_FIELDS)){
  const j=tables.Plan[0].indexOf(col.key),sol=source.funds.get(code)/100;
  r16Check(j>=0,'E_CONTRATO','No existe una columna prevista en el plan.');
  row[j]=col.rate?sol/source.units:sol;
 }
 return tables;
}
function r19PackReceipt(p,profile,plan){
 const parts=[];for(let off=0;off<p.bytes.length;off+=R13_CHUNK)parts.push(r13Hex(p.bytes.subarray(off,off+R13_CHUNK)));
 return {profile,period:p.target.cur.period,scope:p.target.scope,batch:p.source.c.get('lote_id'),raw:p.rhash,semantic:p.shash,base:plan.sha,name:r13FileName(p.fileName),ids:[...p.source.movementIds].sort(),parts};
}
function r19Guard(receipts,scope,batch,hash,semantic,ids){
 const accepted=receipts.filter(x=>x.scope===scope);
 for(const x of accepted){
  r16Check(x.raw!==hash&&x.semantic!==semantic,'E_YA_APLICADO','Este costeo ya está en la versión '+x.profile+'. No se creó otra copia.');
  r16Check(x.batch!==batch,'E_LOTE_CONFLICTO','El mismo lote tiene importes diferentes; no se reemplazó.');
  r16Check(!ids.some(k=>x.ids.includes(k)),'E_ID_YA_APLICADO','El mes ya tiene movimientos con estos IDs; no se sumaron.');
 }
 r16Check(!accepted.length,'E_SEGUNDO_LOTE','Este mes ya tiene un lote aplicado. No se acumula ni reemplaza con otro.');
}
async function r19Recover(p,profiles,plan,original){
 if(!Object.hasOwn(p,'costReceipts'))return [];
 const rs=p.costReceipts;
 r16Check(Array.isArray(rs)&&rs.length>0&&rs.length<=12,'E_RECIBOS','Registro de costos no válido.');
 let nbytes=0;const seen=[],versionIds=new Set();
 for(const rec of rs){
  r13Keys(rec,['profile','period','scope','batch','raw','semantic','base','name','ids','parts'],'Recibo de costos');
  const cur=original.base.find(row=>row.period===rec.period),sku=original.data.company.producto.split(/\s*\|\s*/)[0];
  r16Check(cur&&original.data.company.nombre===R16_CASE.company&&sku===R16_CASE.sku&&original.data.company.moneda===R16_CASE.currency&&cur.period.startsWith(R16_CASE.year+'-'),'E_RECIBOS','Caso del recibo no coincide con el plan.');
  const scope=[R16_CASE.project,R16_CASE.caseId,sku,cur.period,R16_CASE.currency].join('|');
  const target={cur,sku,scope};
  const profile=profiles.find(x=>x.id===rec.profile);
  r16Check(rec.scope===scope&&rec.base===plan.sha&&profile&&!versionIds.has(rec.profile),'E_RECIBOS','Destino, base o versión de costo no coinciden.');
  versionIds.add(rec.profile);
  r13FileName(rec.name);
  r16Check(/\.xlsx$/i.test(rec.name)&&Array.isArray(rec.parts)&&rec.parts.length>0&&rec.parts.length<=16,'E_RECIBOS','Original de costos inválido.');
  const chunks=rec.parts.map(r13Unhex);
  r16Check(chunks.slice(0,-1).every(x=>x.length===R13_CHUNK),'E_RECIBOS','Partes de origen incompletas.');
  const len=chunks.reduce((a,x)=>a+x.length,0);nbytes+=len;
  r16Check(nbytes<=R19_COST_BYTES,'E_RECIBOS','Originales de costos exceden el límite.');
  const file=new Uint8Array(len);let pos=0;for(const x of chunks){file.set(x,pos);pos+=x.length;}
  r16Check(await r13SHA(file)===rec.raw,'E_RECIBOS','Cambió la huella del Excel de costos original.');
  const book=await parseXlsx(r13Source('COSTOS',rec.name,file),R16_SHEETS,{safePackage:true,maxFile:R19_COST_BYTES,maxParts:64,maxPart:2*1024*1024,maxAll:4*1024*1024,maxRows:501,exactSheets:true,visible:true});
  const source=r16Normalize(book,target);
  r13Equal([...source.movementIds].sort(),rec.ids,'Los movimientos del recibo');
  r16Check(rec.batch===source.c.get('lote_id')&&rec.semantic===await r13SHA(enc.encode(JSON.stringify(source.canonical))),'E_RECIBOS','Lote o huella de contenido inconsistente.');
  r19Guard(seen,scope,rec.batch,rec.raw,rec.semantic,rec.ids);
  r13Equal(profile.payload.tables,r19Tables(original.data,cur.period,source),'La versión derivada del Excel de costos');
  r16Check(profile.payload.adjustment.material===0&&profile.payload.adjustment.price===0&&profile.payload.period===cur.period&&profile.payload.revisions.length===0&&!profile.payload.quarter&&!profile.payload.lot,'E_RECIBOS','La copia de costos incorpora otro escenario o cierre.');
  seen.push(rec);
 }
 return seen;
}
function r19Visible(receipts){
 return receipts.map(r=>[r.profile,r.period,r.batch,r.name,r.raw,r.semantic,r.base,r.ids.length]);
}
$('r19-cancel').onclick=()=>{
 const p=r19Armed?.p;if(p)r16Seen.delete(p.target.scope);
 r16Reset();r19RenderReceipts();r16Status('Vista cancelada. No se creó ninguna versión ni se cambió el presupuesto.');
};
$('r19-confirm').onclick=async()=>{
 if(r19Busy)return;
 const q=r19Armed;if(!q)return;
 const name=$('r19-name').value.trim();
 r19Busy=true;$('r19-confirm').disabled=true;
 try{
  r16Check(r19EqualRefs(q.refs,r19ContextFingerprint()),'E_PREVIA_CADUCADA','Cambió el plan, el mes o el cierre. Vuelve a cargar el Excel.');
  const p=q.p,target=r16Target(state.data,state.base,state.month);
  r16Check(p.target.scope===target.scope,'E_PREVIA_CADUCADA','El destino cambió; vuelve a revisar el archivo.');
  r16Check(r13Plan&&r13Plan.sha===state.r06BaseFileSha&&p.planHash.sha===r13Plan.sha,'E_ORIGINAL','Carga el Excel original del plan para guardar la fuente en el maestro.');
  r16Check(!r13Waiting,'E_CIERRE','Espera a que termine la lectura del cierre.');
  const ids=[...p.source.movementIds];
  r19Guard(r19Receipts,target.scope,p.source.c.get('lote_id'),p.rhash,p.shash,ids);
  const item=profileRecord(state.profiles,name||('Costos '+p.target.cur.period+' · '+p.source.c.get('lote_id')).slice(0,64),
   {tables:r19Tables(state.data,p.target.cur.period,p.source),adjustment:{material:0,price:0},period:p.target.cur.period,revisions:[]});
  const rec=r19PackReceipt(p,item.id,r13Plan),pending=[...r19Receipts,rec],profiles=[...state.profiles,item];
  const m=r13Context($('r13-name').value.trim()||'ENVAPACK con costos');
  m.profiles=packProfiles(profiles);m.costReceipts=pending;
  await r13Pack(r13Plan,m,[...r13Closes],r13T1);
  r16Check(r19Armed===q&&r19EqualRefs(q.refs,r19ContextFingerprint()),'E_PREVIA_CADUCADA','Cambió el trabajo antes de confirmar. No se creó la versión.');
  state.profiles=profiles;r19Receipts=pending;r16Reset();r19RenderReceipts();renderProfiles();
  r16Status('Se creó '+item.id+' como copia. El plan y los cierres siguen intactos. Guarda el maestro Excel para conservar esta versión y el lote.');
 }catch(err){
  r16Status(err.message+' No se aplicó nada.',true);
  if(r19Armed===q&&r19EqualRefs(q.refs,r19ContextFingerprint()))$('r19-confirm').disabled=false;
 }finally{r19Busy=false;}
};
