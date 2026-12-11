'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
module.exports=async function ({client,click,q,set,emit,rows,transfer,download,verify,sameBase,poll,rootDir,value,assert,proof}){
  const root=path.join(rootDir,'fixtures_r10q'), expected=JSON.parse(await fs.readFile(path.join(root,'ESPERADOS_R10Q.json'),'utf8'));
  const open=async(name,success)=>{
    await transfer('#r10q-file',path.join(root,'CIERRE_'+name+'.xlsx'));
    const status=await poll(async()=>{const txt=await q('#r10q-status');return !txt.startsWith('Leyendo')&&success.test(txt)?txt:null;},'Native cumulative close '+name);
    return status;
  };
  const monthly=()=>rows('#r10q-months tbody tr'), annual=()=>rows('#r10q-annual tbody tr');
  const yearShown=async(ref)=>{
    const a=await annual();assert.equal(a.length,3);assert.deepEqual(a.map(x=>[value(x[0]),value(x[3]),value(x[4]),value(x[7])]),ref.annual.map(x=>[x.year,Number(x.openingCash),Number(x.cash),0]));return a;
  };
  const check=async(name,n)=>{
    const shown=await monthly(), ref=expected[name];
    assert.equal(shown.length,12);
    assert.deepEqual(shown.map(x=>[x[0],value(x[3]),value(x[5]),value(x[6]),value(x[7])]),ref.months.map(x=>[x.period,Number(x.profit),Number(x.cash),Number(x.assets),0]));
    assert.equal(shown.filter(x=>x[1]==='Cierre sintético').length,n);await yearShown(ref);return shown;
  };
  const r10Verify = async () => {
    if(!await client.evaluate("document.querySelector('#r10-ab-panel').open"))await click('#r10-ab-panel > summary');
    await set('#r10-ab-period','0');await set('#r10-ab-seed',271828);
    await set('#r10-ab-cases',500);await set('#r10-ab-exposure',40);await set('#r10-ab-floor',4193.64);
    await click('#r10-ab-form button[type=submit]');
    assert.ok((await q('#r10-ab-out')).includes('249/500 corridas'));
    const x=await download('#r10-ab-export','REYNA_ABC_Riesgo_2027-01.xlsx');
    assert.equal(x.digest,'d0c12436d0b13c4b2e7e37a8d4fc7ddd742e5284329e009413d48d2c6bbbde15');
    return x;
  };
  await click('#simGo');
  const abcBefore=await r10Verify();
  await fs.rename(abcBefore.file,path.join(proof,'REYNA_ABC_Riesgo_antes.xlsx'));
  await click('#r10q-panel > summary');
  await open('T1',/2027-03 conciliado/); const a=await check('T1',3);
  await set('#r10q-variance-month','4');await emit('#r10q-variance-month','change');
  assert.ok((await rows('#r10q-variance tbody tr')).every(x=>x[2]==='N/D'&&x[3]==='N/D'));
  await open('T3',/No saltes/);assert.deepEqual(await monthly(),a);
  await open('T2',/2027-06 conciliado/);const b=await check('T2',6);assert.deepEqual(b.slice(0,3),a.slice(0,3));
  await open('T3',/2027-09 conciliado/);const c=await check('T3',9);assert.deepEqual(c.slice(0,6),b.slice(0,6));
  await open('T4',/2027-12 conciliado/);const d=await check('T4',12);assert.deepEqual(d.slice(0,9),c.slice(0,9));
  await open('T3',/anterior/);assert.deepEqual(await monthly(),d);
  assert.equal(value(d[11][5]),46954.76);
  assert.deepEqual((await annual()).map(x=>value(x[4])),[97415.66,147854.33,198293.01]);
  await set('#r10q-rates-units',5);await set('#r10q-rates-price',-2);await set('#r10q-rates-mp',8);
  await click('#r10q-rate-form button[type=submit]');
  assert.match(await q('#r10q-status'),/Supuestos futuros aplicados/);
  assert.deepEqual(await monthly(),d);
  await yearShown(expected.T4_CAMBIO);
  const e=await download('#r10q-export','R11_Cierres_y_Pronostico.xlsx');
  console.log(verify('windows/qa/verify-r11.py',[e.file,path.join(root,'ESPERADOS_R10Q.json')]));
  const abcAfter=await r10Verify();
  assert.equal(abcAfter.digest,abcBefore.digest);
  await sameBase();
  console.log('PASS: R10 ABC plus seeded scenarios exported before and after closes; exact bytes match R10 reference.');
  console.log('PASS: four cumulative cuts, preserved settled months, no jump/rewind, 3-year forecasts carry December cash and edited future-only assumptions, exported independently reopened.');
  return {closed_quarters:4,months_balanced:12,dec_cash:46954.76,forecast_cash:[97415.66,147854.33,198293.01],exclusions_verified:true,edited_future_only:true,excel_sha256:e.digest,abc_sha256:abcAfter.digest};
};
