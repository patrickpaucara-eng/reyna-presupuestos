
const r16Fixture=path.join(here,'contrato_r16');
const r16Oracle=JSON.parse(fs.readFileSync(path.join(r16Fixture,'ORACULO_R16.json'),'utf8'));
async function r16Input(x,p){
 const z=fs.readFileSync(path.join(r16Fixture,p));
 return await x.ids['r16-input'].onchange({target:{files:[file(z,p)]}});
}
const r16Stable=x=>x.evalJS('JSON.stringify([state,r10qActive,r08Current,r10AbCurrent,r13Plan?.sha,r13Closes.map(c=>c.sha)])');
async function r16MakeBook(x,script){
 const xlsx=fs.readFileSync(path.join(r16Fixture,'R16_01_VALIDO.xlsx'));
 const js="(async()=>{const b=new Blob([r13Unhex('"+xlsx.toString('hex')+"')]);const t=await parseXlsx(b,R16_SHEETS);"+script+";return excelBook(Object.entries(t))})()";
 return Buffer.from(await (await x.evalJS(js)).arrayBuffer());
}
test('R16 actual workbook previews correct ledger and exact hashes; repeated/reformatted/conflicting lots cannot change active budget',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 assert.match(ids['r16-active'].textContent,/2027-01/);
 const before=r16Stable(x);
 await r16Input(x,'R16_01_VALIDO.xlsx');
 assert.match(ids['r16-status'].textContent,/Vista previa conciliada/);
 const p=evalJS('r16Preview');
 assert.equal(p.rhash,r16Oracle.raw_sha256);assert.equal(p.shash,r16Oracle.semantic_sha256);
 assert.equal(p.planHash.sha,evalJS('state.r06BaseFileSha'));
 assert.deepEqual(JSON.parse(evalJS('JSON.stringify(Object.fromEntries([...r16Preview.source.orders].map(([k,v])=>[k,v.cents])))')),r16Oracle.lotes_centimos);
 assert.equal(p.ledger.fabCents,955000);assert.equal(p.ledger.periodCents,110000);
 for(const [thisKey,orc] of [['productionCost','costo_fabricado'],['overhead','gastos_del_periodo'],['cogs','costo_de_ventas'],['inventory','inventario_pt_final'],['profit','utilidad_neta'],['cash','caja_final']]){
  assert.equal(p.ledger.simulation[thisKey].toFixed(2),r16Oracle.resultados_decimal[orc]);
 }
 assert.equal(r16Stable(x),before);
 const last=evalJS('r16Preview.rhash');
 await r16Input(x,'R16_01_VALIDO.xlsx');
 assert.match(ids['r16-status'].textContent,/ya se revisó en esta pestaña/);
 const reformatted=await r16MakeBook(x,"for(const k of Object.keys(t))t[k]=[t[k][0],...t[k].slice(1).reverse()];t.Control.find(row=>row[0]==='lote_id')[1]='ENV-RENOMBRADO'");
 await ids['r16-input'].onchange({target:{files:[file(reformatted,'Renombrado.xlsx')]}});
 assert.match(ids['r16-status'].textContent,/ya se revisó en esta pestaña/);
 const v2=await r16MakeBook(x,'t.Movimientos[1][5]+=100');
 await ids['r16-input'].onchange({target:{files:[file(v2,'Conflicto_lote.xlsx')]}});
 assert.match(ids['r16-status'].textContent,/E_LOTE_CONFLICTO/);
 const duplicatedMoves=await r16MakeBook(x,"t.Control.find(row=>row[0]==='lote_id')[1]='ENV-DOS';t.Movimientos[1][5]+=100");
 await ids['r16-input'].onchange({target:{files:[file(duplicatedMoves,'Otro_lote.xlsx')]}});
 assert.match(ids['r16-status'].textContent,/E_ID_REPETIDO/);
 const newLot=await r16MakeBook(x,"t.Control.find(row=>row[0]==='lote_id')[1]='ENV-DOS';for(const r of t.Movimientos.slice(1))r[0]='N-'+r[0]");
 await ids['r16-input'].onchange({target:{files:[file(newLot,'Otro_lote_sin_solape.xlsx')]}});
 assert.match(ids['r16-status'].textContent,/E_SEGUNDO_LOTE/);assert.equal(evalJS('r16Preview.rhash'),last);
 assert.equal(r16Stable(x),before);
 if(process.env.REYNA_R16_EXPORT==='1'){
  const manifest=evalJS('JSON.stringify({rhash:r16Preview.rhash,shash:r16Preview.shash,planSha:r16Preview.planHash.sha,ledger:r16Preview.ledger,orders:[...r16Preview.source.orders.values()].map(o=>[o.id,o.qty,o.cents])},null,2)');
  fs.writeFileSync(path.join(here,'R16_RESULTADO_PRODUCTO.json'),manifest);
 }
});
test('R16 rejects official invalid fixtures and unsafe workbook structures without registering any source',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();const before=r16Stable(x);
 for(const [name,want] of Object.entries(r16Oracle.rechazos)){
  await r16Input(x,name);
  assert.match(ids['r16-status'].textContent,new RegExp(want.rechazo));
  assert.match(ids['r16-status'].textContent,/No se aplicó nada/);
  assert.equal(evalJS('r16Seen.size'),0);assert.equal(evalJS('r16Preview'),null);assert.equal(r16Stable(x),before);
 }
 for(const [mode,msg] of [['hidden',/hojas ocultas/],['extra',/solo Control, Ordenes y Movimientos/],['formula',/fórmulas/],['external',/enlace externo/],['mismatch_total',/E_PRODUCCION/]]){
  const d=spawnSync('python',[path.join(__dirname,'r16-invalid-package.py'),mode],{input:fs.readFileSync(path.join(r16Fixture,'R16_01_VALIDO.xlsx'))});
  assert.equal(d.status,0,d.stderr.toString());
  await ids['r16-input'].onchange({target:{files:[file(d.stdout,'Defectuoso.xlsx')]}});
  assert.match(ids['r16-status'].textContent,msg);
  assert.equal(evalJS('r16Seen.size'),0);assert.equal(evalJS('r16Preview'),null);assert.equal(r16Stable(x),before);
 }
 for(const [field,v,rule] of [['naturaleza','COSTO_REAL','E_ORIGEN'],['moneda','USD','E_MONEDA'],['producto_codigo','OTRO-SKU','E_PRODUCTO'],['caso_id','OTRO_CASO','E_ALCANCE']]){
  const z=await r16MakeBook(x,"t.Control.find(row=>row[0]==="+JSON.stringify(field)+")[1]="+JSON.stringify(v));
  await ids['r16-input'].onchange({target:{files:[file(z,'Otra_fuente.xlsx')]}});
  assert.match(ids['r16-status'].textContent,new RegExp(rule));assert.equal(r16Stable(x),before);
 }
 await r16Input(x,'R16_01_VALIDO.xlsx');assert.match(ids['r16-status'].textContent,/Vista previa conciliada/);
});
test('R16 estimates changed CIF and admin on a copy and protects a selected month that later closes',async()=>{
 const x=setup(),{ids,evalJS}=x;
 await ids.demo.onclick();
 const data=r16Stable(x);
 const changed=await r16MakeBook(x,"t.Movimientos.find(r=>r[0]==='MV-1-03')[5]+=10000;t.Movimientos.find(r=>r[0]==='MV-P-01')[5]+=5000");
 await ids['r16-input'].onchange({target:{files:[file(changed,'CIF_y_admin.xlsx')]}});
 const sim=evalJS('r16Preview.ledger.simulation'),base=evalJS('state.base[0]');
 nearly(sim.productionCost-base.productionCost,100);nearly(sim.overhead-base.overhead,50);nearly(sim.cogs-base.cogs,1000/11);
 nearly(sim.inventory-base.inventory,100/11);nearly(sim.profit-base.profit,-(1000/11+50)*.7);nearly(sim.cash-base.cash,-150+(1000/11+50)*.3);
 nearly(sim.diff,0);assert.equal(r16Stable(x),data);
 await r13Load(x,path.join(r13FixtureBase,'CIERRE_T1.xlsx'),'CIERRE_T1.xlsx','r10q-file');
 assert.match(ids['r10q-status'].textContent,/Cierre sintético 2027-03 conciliado/);
 assert.equal(evalJS('r16Preview'),null);
 const closed=r16Stable(x);
 await r16Input(x,'R16_01_VALIDO.xlsx');assert.match(ids['r16-status'].textContent,/E_CIERRE/);assert.equal(r16Stable(x),closed);
 ids.period.selectedIndex=4;ids.period.onchange();assert.match(ids['r16-active'].textContent,/2027-05/);
 await r16Input(x,'R16_01_VALIDO.xlsx');assert.match(ids['r16-status'].textContent,/E_PERIODO/);
});
