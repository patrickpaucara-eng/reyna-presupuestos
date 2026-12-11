'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
module.exports=async ({client,click,q,transfer,set,download,sameBase,poll,rootDir,proof,assert})=>{
 const dir=path.join(rootDir,'contrato_r19'), good=path.join(dir,'R19_02_CIF_CORTE_MAS_100.xlsx');
 const wrong=path.join(rootDir,'contrato_r16','R16_02_EMPRESA_AJENA.xlsx');
 const initial=()=>client.evaluate('JSON.stringify([state.base,state.month,state.adjustment,r13Plan.sha,r13Closes.map(x=>x.sha)])');
 const before=await initial();
 const hash=async f=>createHash('sha256').update(await fs.readFile(f)).digest('hex');
 const expectedHash=await hash(good);
 const proofDir=proof;
 const original=b=>b.toString('hex');
 const demo=original(await fs.readFile(path.join(rootDir,'excel','05_Carga.xlsx')));
 const evaluateAsync=async exp=>{
  const r=await client.call('Runtime.evaluate',{expression:exp,awaitPromise:true,returnByValue:true});
  if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
 };
 const illegalChecks=[];
 await click('#go1');
 for(const [tag,mutator,expected] of [
  ['extra_column',"for(const [i,r] of t.Plan.entries())r.push(i?'SINTETICA':'sede')",/columna Q.*sede.*no admitida/],
  ['extra_sheet',"t.Sedes=[['sede'],['SINTETICA']]",/Hoja no admitida.*Sedes/]
 ]){
  const bytes=await evaluateAsync("(async()=>{const t=await parseXlsx(new Blob([r13Unhex("+JSON.stringify(demo)+")]),Object.keys(SCHEMA));"+mutator+";return r13Hex(new Uint8Array(await excelBook(Object.entries(t)).arrayBuffer()));})()");
  const f=path.join(proofDir,'TEMP_QA_'+tag+'.xlsx');
  await fs.writeFile(f,Buffer.from(bytes,'hex'));
  await transfer('#xlsx',f);
  await poll(async()=>expected.test(await q('#notice')),'unsupported '+tag);
  assert.match(await q('#notice'),/Se conservó el presupuesto anterior/);
  assert.equal(await initial(),before);await sameBase();
  illegalChecks.push({check:tag,reason:await q('#notice')});
  await fs.unlink(f);
 }
 await click('#go2');
 await click('#r16-panel > summary');
 const confirmEnabled=()=>client.evaluate('!document.querySelector("#r19-confirm").disabled');
 await transfer('#r16-input',wrong);
 await poll(async()=>/E_EMPRESA/.test(await q('#r16-status')),'wrong organization rejected');
 assert.equal(await confirmEnabled(),false);assert.equal(await initial(),before);
 await transfer('#r16-input',good);
 await poll(async()=>/Vista previa conciliada/.test(await q('#r16-status')),'valid cost preview');
 assert.equal(await confirmEnabled(),true);assert.equal(await initial(),before);
 const render=await q('#r16-output');assert.match(render,/No se aplicó nada/);
 await click('#r19-cancel');assert.equal(await confirmEnabled(),false);assert.equal(await initial(),before);
 await transfer('#r16-input',good);
 await poll(confirmEnabled,'staged exact same XLSX after cancel');
 await set('#r19-name','QA CIF mas 100');await click('#r19-confirm');
 await poll(async()=>/Se creó/.test(await q('#r16-status')),'new cost version confirmed');
 const read=()=>client.evaluate('JSON.parse(JSON.stringify({count:r19Receipts.length,raw:r19Receipts[0]?.raw,sem:r19Receipts[0]?.semantic,version:r19Receipts[0]?.profile,cost:budget(validate(state.profiles.find(p=>p.id===r19Receipts[0].profile).payload.tables))[0]}))');
 const x=await read();assert.equal(x.count,1);assert.equal(x.raw,expectedHash);
 assert.deepEqual(['productionCost','cogs','inventory','profit','cash'].map(k=>x.cost[k].toFixed(2)),['9650.00','9136.36','913.64','3334.55','4120.91']);
 assert.equal(await initial(),before);await sameBase();
 await transfer('#r16-input',good);
 await poll(async()=>/ya|repetid|aplicad/i.test(await q('#r16-status')),'economic duplicate is blocked');
 assert.equal(await confirmEnabled(),false);assert.deepEqual(await read(),x);
 await click('#go3');await click('#r13-panel > summary');await set('#r13-name','R19_Costos_QA');
 const file=await download('#r13-save','REYNA_Maestro_R19_Costos_QA.xlsx');
 await client.call('Page.reload',{ignoreCache:true});
 await poll(()=>client.evaluate("document.readyState==='complete' && !document.querySelector('#screen1').hidden && document.querySelector('#go2').disabled"),'fresh R19 page');
 await transfer('#r13-input',file.file);
 await poll(async()=>/Maestro recuperado/.test(await q('#notice')),'workbook reopened');
 assert.deepEqual(await read(),x);assert.equal(await initial(),before);await sameBase();
 console.log('PASS R19: atomic wrong company and cancel, confirmed change only as copy, duplicate blocked, XLSX master reopens with source and unchanged active plan.',x.cost.productionCost,x.cost.cash);
 return {illegal_checks:illegalChecks,copy_cents:Math.round(x.cost.productionCost*100),cogs_cents:Math.round(x.cost.cogs*100),stock_cents:Math.round(x.cost.inventory*100),profit_cents:Math.round(x.cost.profit*100),cash_cents:Math.round(x.cost.cash*100),active_stable:true,source_sha256:x.raw,master_sha256:file.digest,source_reopened:true,duplicate_blocked:true,invalid_atomic:true};
};
