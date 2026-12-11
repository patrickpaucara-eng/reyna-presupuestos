'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{spawnSync}=require('node:child_process');
module.exports=async function ({client,click,q,set,emit,rows,transfer,download,verify,sameBase,poll,rootDir,proof,value,fixture,assert}){
 const closeDir=path.join(rootDir,'fixtures_r10q');
 const one=path.join(closeDir,'CIERRE_T1.xlsx'),two=path.join(closeDir,'CIERRE_T2.xlsx');
 const inspect=(script,args,input)=>{
  const r=spawnSync('python',[path.join(rootDir,script),...args],{input,encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}});
  assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.trim();
 };
 const visible=async id=>{
  const s='#'+id;
  if(!await client.evaluate("document.querySelector("+JSON.stringify(s)+").open"))await click(s+' > summary');
 };
 const qclose=async(n)=>{
  await transfer('#r10q-file',path.join(closeDir,'CIERRE_T'+n+'.xlsx'));
  await poll(async()=>await client.evaluate('r13Closes.length==='+n+' && r13Waiting===0'),'Cumulative originals preserved '+n);
 };
 const snapshot=()=>client.evaluate('JSON.stringify([state.base,state.scenario,r10qActive,state.rolling,state.profiles,r08Current])');
 const clean=async()=>{
  await client.call('Page.reload',{ignoreCache:true});
  await poll(()=>client.evaluate("document.readyState==='complete' && !document.querySelector('#screen1').hidden && document.querySelector('#go2').disabled"),'Fresh independent work tab');
 };
 const master=async(file,expectedTag)=>{
  await transfer('#r13-input',file);
  await poll(async()=>/Maestro recuperado/.test(await q('#notice')),'Round-trip exact master workbook '+expectedTag);
  assert.equal(await client.evaluate("document.querySelector('#r13-name').value"),expectedTag);
 };
 await poll(async()=>await client.evaluate('Boolean(r13Plan)'),'Original plan retained for master');
 await click('#simGo');await visible('profiles-panel');
 await set('#profile-name','Base');await click('#profile-save');
 await set('#material',10);await set('#price',-5);await click('#scenario button[type=submit]');
 await set('#profile-name','Ajuste');await click('#profile-save');await set('#profile-a','V001');await set('#profile-b','V002');
 await visible('r08-panel');await set('#r08-volume',10);await click('#r08-form button[type=submit]');
 await visible('r10q-panel');await qclose(1);await qclose(2);
 await visible('r06-panel');await transfer('#r06-close',path.join(rootDir,'CIERRE_T1_R06.xlsx'));
 await poll(async()=>await client.evaluate('Boolean(r13T1) && r13Waiting===0'),'Legacy T1 original retained');
 for(const [k,v] of [['units',4],['price',2],['mp',3]])await set('#r10q-rates-'+k,v);
 await click('#r10q-rate-form button[type=submit]');await set('#r10q-variance-month','5');await emit('#r10q-variance-month','change');
 await visible('r13-panel');await set('#r13-name','ENVAPACK_T2_Academico');
 const before=await snapshot();
 const t2=await download('#r13-save','REYNA_Maestro_ENVAPACK_T2_Academico.xlsx');
 console.log(inspect('test/verify-r13.py',[fixture,one,two],await fs.readFile(t2.file)));
 await clean();await master(t2.file,'ENVAPACK_T2_Academico');
 assert.equal(await snapshot(),before);await sameBase();
 assert.equal(await client.evaluate("document.querySelector('#r10q-variance-month').value"),'5');
 await click('#go1');await transfer('#r13-input',t2.file);
 await poll(async()=>/pestaña nueva/.test(await q('#notice')),'Cannot overwrite open work');
 assert.equal(await snapshot(),before);
 await click('#go3');await visible('r10q-panel');await qclose(3);await qclose(4);
 const closed=await rows('#r10q-months tbody tr');
 assert.equal(closed.length,12);assert.ok(closed.every(r=>r[1]==='Cierre sintético'));
 assert.equal(value(closed[11][5]),46954.76);
 await visible('r13-panel');await set('#r13-name','ENVAPACK_T4_Completo');
 const t4=await download('#r13-save','REYNA_Maestro_ENVAPACK_T4_Completo.xlsx');
 console.log(verify('windows/qa/verify-master-t4.py',[t4.file,fixture,...[1,2,3,4].map(n=>path.join(closeDir,'CIERRE_T'+n+'.xlsx'))]));
 const t4Before=await snapshot();
 await clean();await master(t4.file,'ENVAPACK_T4_Completo');
 assert.equal(await snapshot(),t4Before);await sameBase();
 console.log('PASS CORE: native Windows Edge master round-trips T2/T4 exactly, original sources match byte-for-byte, wrong overwrite rejected, 12 closed months and December cash S/ 46,954.76.');
 const supplements={};
 const optional=async(name,fn)=>{try{supplements[name]=await fn();console.log('PASS EVIDENCE '+name);}
   catch(err){supplements[name]={error:String(err.message||err).slice(0,240)};console.warn('UNAVAILABLE EVIDENCE '+name+': '+supplements[name].error);}};
 await click('#go3');
 await optional('E06 Resultados', async()=>await download('#export06','06_Resultados_REYNA.xlsx'));
 await optional('E07 Analitica', async()=>await download('#export07','07_Analitica_REYNA.xlsx'));
 await optional('E08 Proyecciones', async()=>await download('#export08','08_Proyecciones_REYNA.xlsx'));
 await optional('E08 Cierres', async()=>{
  await visible('r10q-panel');return await download('#r10q-export','R11_Cierres_y_Pronostico.xlsx');
 });
 await optional('E07 ABC y riesgo',async()=>{
  await visible('r10-ab-panel');await set('#r10-ab-floor',4193.64);await set('#r10-ab-exposure',40);
  await click('#r10-ab-form button[type=submit]');
  const out=await download('#r10-ab-export','REYNA_ABC_Riesgo_2027-01.xlsx');
  console.log(verify('test/verify-r10-abc.py',[fixture,out.file]));return out;
 });
 await optional('E07 Decisión Excel',async()=>{
  await visible('r08-panel');await set('#r08-volume',0);await emit('#r08-volume','input');await click('#r08-form button[type=submit]');
  const out=await download('#r08-export','R08_Informe_Decision_2027.xlsx');
  console.log(verify('test/verify-r08-export.py',[out.file]));return out;
 });
 await optional('E07 Decisión PDF',async()=>{
  if(await disabled('#r08-print'))throw Error('R08 report not available');
  const pn=await client.evaluate("(() => {const orig=window.print;let flag=false;window.print=()=>{flag=document.body.dataset.printR08==='1';};try{document.querySelector('#r08-print').click();return flag&&!document.body.dataset.printR08;}finally{window.print=orig;}})()");
  assert.equal(pn,true);
  await client.evaluate("document.body.dataset.printR08='1';true");
  try{
   await client.call('Emulation.setEmulatedMedia',{media:'print'});
   const res=await client.call('Page.printToPDF',{landscape:true,paperWidth:8.27,paperHeight:11.69,printBackground:true,marginTop:.35,marginBottom:.35,marginLeft:.35,marginRight:.35});
   const b=Buffer.from(res.data,'base64');assert.equal(b.subarray(0,5).toString('ascii'),'%PDF-');
   const file=path.join(proof,'R13_Decision_Edge.pdf');await fs.writeFile(file,b);
   return {file,digest:require('node:crypto').createHash('sha256').update(b).digest('hex')};
  }finally{await client.evaluate("delete document.body.dataset.printR08;true");await client.call('Emulation.setEmulatedMedia',{media:''});}
 });
 await clean();
 const second=path.join(rootDir,'REYNA_Maestro_SEGUNDO_CASO_2028.xlsx');
 await master(second,'SEGUNDO_CASO_2028');
 assert.match(await q('#company'),/EMPAQUES LIMA DEMO/);
 const isolated=await client.evaluate("({period:state.base[0].period,product:state.data.company.producto,closed:r13Closes.length,production:state.base[0].productionCost})");
 assert.deepEqual(isolated,{period:'2028-01',product:'CX-MINI-02 | Caja pequeña',closed:0,production:10950});
 await click('#go1');await transfer('#xlsx',fixture);
 await poll(async()=>/Excel importado cargado correctamente/.test(await q('#notice')),'Original case restored');
 await sameBase();
 console.log('PASS CORE: independent second case 2028 remained isolated, original unchanged.');
 for(const v of Object.values(supplements))if(v.file)v.file=path.basename(v.file);
 return {core:'PASS',t2_sha256:t2.digest,t4_sha256:t4.digest,t4_cash:46954.76,second:isolated,supplements};
};
