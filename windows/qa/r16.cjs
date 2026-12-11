'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
module.exports=async ({client,click,q,transfer,sameBase,poll,rootDir,assert})=>{
 const dir=path.join(rootDir,'contrato_r16');
 const oracle=JSON.parse(await fs.readFile(path.join(dir,'ORACULO_R16.json'),'utf8'));
 await click('#r16-panel > summary');
 assert.match(await q('#r16-active'),/2027-01/);
 const snap=()=>client.evaluate('JSON.stringify([state,r10qActive,r08Current,r10AbCurrent,r13Plan?.sha,r13Closes.map(c=>c.sha)])');
 const prior=await snap();
 const send=async (name,pattern)=>{
  await transfer('#r16-input',path.join(dir,name));
  await poll(async()=>pattern.test(await q('#r16-status')),name+' / '+pattern);
  assert.equal(await snap(),prior);await sameBase();
 };
 await send('R16_01_VALIDO.xlsx',/Vista previa conciliada/);
 const output=await q('#r16-output');
 assert.match(output,/No se aplicó nada/);
 assert.match(output,/Conciliación \(no aplicada\)/);
 const x=await client.evaluate('({raw:r16Preview.rhash,semantic:r16Preview.shash,manufacturing:r16Preview.ledger.fabCents,expenses:r16Preview.ledger.periodCents,profit:r16Preview.ledger.simulation.profit.toFixed(2),cash:r16Preview.ledger.simulation.cash.toFixed(2)})');
 assert.equal(x.raw,oracle.raw_sha256);assert.equal(x.semantic,oracle.semantic_sha256);
 assert.equal(x.manufacturing,955000);assert.equal(x.expenses,110000);
 assert.equal(x.profit,oracle.resultados_decimal.utilidad_neta);assert.equal(x.cash,oracle.resultados_decimal.caja_final);
 const rejected=[];
 for(const [file,pattern] of [
  ['R16_02_EMPRESA_AJENA.xlsx',/E_EMPRESA/],
  ['R16_03_PERIODO_AJENO.xlsx',/E_PERIODO/],
  ['R16_04_UNIDAD_NO_COMPATIBLE.xlsx',/E_UNIDAD/],
  ['R16_05_MOVIMIENTO_REPETIDO.xlsx',/E_ID_REPETIDO/],
  ['R16_01_VALIDO.xlsx',/ya se revisó en esta pestaña/]
 ]){
  await send(file,pattern);assert.equal(await q('#r16-output'),output);rejected.push({file,reason:await q('#r16-status')});
 }
 console.log('PASS: offline native Excel preview only; S/9550 manufactured and S/1100 expenses distinct; 5 invalid/repeated uploads retained original preview and budget.');
 return {...x,rejected,preview_only:true,budget_unchanged:true};
};
