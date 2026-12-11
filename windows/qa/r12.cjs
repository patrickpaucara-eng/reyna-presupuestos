'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
module.exports=async function ({client,click,q,set,emit,rows,transfer,download,verify,sameBase,poll,rootDir,value,assert}){
 const d=path.join(rootDir,'fixtures_r12'), expected=JSON.parse(await fs.readFile(path.join(d,'ESPERADOS.json'),'utf8')), hashes=JSON.parse(await fs.readFile(path.join(d,'MANIFIESTO.json'),'utf8'));
 const status=()=>q('#r10q-status'), monthly=()=>rows('#r10q-months tbody tr');
 async function plan(tag) {
  await click('#go1');
  await transfer('#xlsx',path.join(d,'PLAN_'+tag+'.xlsx'));
  await poll(async()=>/Excel importado cargado correctamente/.test(await q('#notice')),'Native plan '+tag);
  assert.equal(await client.evaluate('state.r06BaseFileSha'),hashes[tag].plan);
  await click('#simGo');
  if(!await client.evaluate("document.querySelector('#r10q-panel').open")) await click('#r10q-panel > summary');
 }
 async function close(tag,n,rx) {
  await transfer('#r10q-file',path.join(d,'CIERRE_'+n+'_'+tag+'.xlsx'));
  await poll(async()=>rx.test(await status()),'Native close '+tag+' '+n+' '+rx);
 }
 const act=()=>client.evaluate("JSON.stringify(r10qActive)");
 const actual=()=>client.evaluate("r10qActive.close.revised.map(r=>({period:r.period,origin:r.origin,cash:r.cash,profit:r.profit,cifCash:r.cifCash,assets:r.assets,gap:r.gap}))");
 const scope=[];
 for (const tag of ['ORIGINAL','A','B']) {
  await plan(tag);
  const base=await q('#monthly');
  if(tag!=='ORIGINAL'){
   const prev=await act();
   await close('ORIGINAL','T1',/huella del Excel/);
   assert.equal(await act(),prev);
   assert.deepEqual(await monthly(),[]);
   assert.equal(await q('#monthly'),base);
  }
  await close(tag,'T1',/2027-03 conciliado/);
  assert.equal(await client.evaluate('r10qActive.close.hash'),hashes[tag].plan);
  const good=await act(), r=await actual();
  assert.equal(r.length,12);
  for (const [i,p] of r.entries()) {
    const oracle=expected[tag].T1[i];
    assert.equal(p.origin,oracle.origin);
    for(const f of ['cash','profit','cifCash','assets','gap'])assert.ok(Math.abs(p[f]-Number(oracle.revised[f]))<.005001,[tag,i,f,p[f],oracle.revised[f]].join('/'));
  }
  await close(tag==='ORIGINAL'?'A':'ORIGINAL','T2',/huella del Excel/);
  assert.equal(await act(),good);
  assert.equal(await q('#monthly'),base);
  await set('#r10q-variance-month','4'); await emit('#r10q-variance-month','change');
  assert.ok((await rows('#r10q-variance tbody tr')).every(x=>x[2]==='N/D'&&x[3]==='N/D'));
  if(tag==='A'){
   const abc=await client.evaluate('state.base[0].productionCost'); assert.equal(abc,9650);
   await set('#r10q-variance-month','1'); await emit('#r10q-variance-month','change');
   const entry=(await rows('#r10q-variance tbody tr')).find(x=>value(x[1])===2100&&value(x[2])===950);
   assert.ok(entry);assert.equal(value(entry[3]),-1150);
  }
  if(tag==='B'){
   assert.equal(Number(r[3].cash.toFixed(2)),10947.59);
   assert.equal(Number(r[11].cash.toFixed(2)),48053.68);
   const ex=await download('#r10q-export','R11_Cierres_y_Pronostico.xlsx');
   console.log(verify('windows/qa/verify-r12.py',[ex.file]));
   scope.push({tag,apr_cash:r[3].cash,dec_cash:r[11].cash,excel_sha256:ex.digest});
   await close('B','T2',/2027-06 conciliado/);
   const next=await actual();
   assert.deepEqual(next.slice(0,3),r.slice(0,3));
   assert.equal(next[3].origin,'CIERRE_SINTETICO');
  } else scope.push({tag,apr_cash:r[3].cash,dec_cash:r[11].cash});
 }
 await plan('ORIGINAL'); await sameBase();
 console.log('PASS: original/A/B actual Excel imports, cross-linked T1 and incompatible T2 rejected without mutation, A accounting and B April cash/variance N/D, B T2 advances April to closed without changing T1.');
 return {same_exe:true,plans:scope,invalid_links_without_mutation:5,t1_all:true,b_t2:true};
};
