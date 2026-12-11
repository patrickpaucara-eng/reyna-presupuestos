'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
module.exports=async function ({client,click,q,rows,disabled,download,verify,sameBase,proof,assert}){
 await click('#simGo');await click('#r08-panel > summary');
 await click('#r08-form button[type=submit]');
 assert.match(await q('#r08-report'),/No elevar ningún escenario/);
 assert.equal((await rows('#r08-report section.detailbox:first-of-type tbody tr')).length,3);
 assert.equal(await disabled('#r08-print'),false);
 const native=await client.evaluate("(() => {const old=window.print; let flag=false;window.print=()=>{flag=document.body.dataset.printR08==='1';};try{document.querySelector('#r08-print').click();return flag&&!document.body.dataset.printR08;}finally{window.print=old;}})()");
 assert.equal(native,true);
 await client.evaluate("document.body.dataset.printR08='1';true");
 let pdf;
 try{
  await client.call('Emulation.setEmulatedMedia',{media:'print'});
  const css=await client.evaluate("(() => {const s=x=>getComputedStyle(document.querySelector(x)).display!=='none';return [s('#r08-report'),s('#comparison'),s('#r08-form'),s('#r10q-panel'),s('#r13-panel')];})()");
  assert.deepEqual(css,[true,false,false,false,false]);
  const r=await client.call('Page.printToPDF',{landscape:true,paperWidth:8.27,paperHeight:11.69,printBackground:true,marginTop:.35,marginBottom:.35,marginLeft:.35,marginRight:.35});
  pdf=Buffer.from(r.data,'base64');
  assert.ok(pdf.length>10000 && pdf.subarray(0,5).toString('ascii')==='%PDF-');
 }finally{
  await client.evaluate("delete document.body.dataset.printR08;true");
  await client.call('Emulation.setEmulatedMedia',{media:''});
 }
 await fs.writeFile(path.join(proof,'R13_Decision_Edge.pdf'),pdf);
 const x=await download('#r08-export','R08_Informe_Decision_2027.xlsx');
 assert.equal(x.digest,'74d39f5c5a0f8d9b52e11d17817667f0c0831f8e1c65e29bbdc8fc09b4726691');
 console.log(verify('test/verify-r08-export.py',[x.file]));
 await sameBase();
 console.log('PASS: exact reused R13 Windows candidate; R08 report-only print flag exercised; Edge automated PDF generated; known 5-sheet decision Excel re-opened; no rebuild.');
 return {pdf:'R13_Decision_Edge.pdf',pdf_sha256:createHash('sha256').update(pdf).digest('hex'),excel_sha256:x.digest,compiled:false,manual_print_dialog:false};
};
