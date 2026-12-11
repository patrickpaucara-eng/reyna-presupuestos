'use strict';
const R08_MONEY_TOL=.005;
const R08_CASES=Object.freeze(PRESET_SCENARIOS.map(({name,material,price})=>Object.freeze({name,material,price})));
const R08_ORDER='Volumen de ventas → precio de venta → costo unitario de materia prima';
const R08_BASIS='El volumen cambia unidades vendidas redondeadas al entero por mes. La meta de inventario, CIF y demás supuestos se conservan; el plan vuelve a calcular producción, ventas, inventario, resultado y caja.';
let r08Current=null;
function r08Volume(n){
 if(typeof n!=='number'||!Number.isFinite(n)||n<-30||n>50)fail('Variación de volumen: ingresa un número entre −30 % y +50 %.');
 return n;
}
function r08Percent(x){return x===null?'No medible':pct(x);}
function r08DuPont(rows,opening){
 const d=dupont(rows,opening),end=rows.at(-1);
 const start=opening.caja_s+opening.activo_fijo_neto_s+opening.cxc_s+opening.stock_pt_s;
 const avgAssets=(start+end.assets)/2,avgEquity=(opening.patrimonio_s+end.equity)/2;
 const product=[d.margin,d.turnover,d.multiplier].every(x=>x!==null&&Number.isFinite(x))?d.margin*d.turnover*d.multiplier:null;
 const gap=product!==null&&d.roe!==null?product-d.roe:null;
 if(gap!==null&&Math.abs(gap)>1e-9)fail('No se pudo conciliar la identidad DuPont.');
 return {...d,avgAssets,avgEquity,product,gap};
}
function r08Month(row,policy,material){
 const issues=[];
 if(row.margin===null)issues.push('Margen no medible: sin ventas');
 else if(row.margin<policy.margen_minimo)issues.push('Margen inferior al mínimo');
 if(row.cif>policy.cif_max_s+R08_MONEY_TOL)issues.push('CIF superior al tope');
 if(material/100>policy.alza_mp_max)issues.push('Alza de materia prima superior al tope');
 if(row.cash<0)issues.push('Caja final negativa');
 return {period:row.period,sold:row.sold,made:row.made,sales:row.sales,profit:row.profit,margin:row.margin,minMargin:policy.margen_minimo,marginGap:row.margin===null?null:row.margin-policy.margen_minimo,cash:row.cash,cif:row.cif,maxCif:policy.cif_max_s,cifOver:Math.max(0,row.cif-policy.cif_max_s),maxMp:policy.alza_mp_max,status:issues.join('; ')||'Sin alertas',issues};
}
function r08Metrics(s){
 const a=aggregate(s);
 return {sales:a.sales,profit:a.profit,cash:a.cash};
}
function r08Bridge(base,volume,priced,end){
 const states=[['Base',base],['Volumen',volume],['Precio',priced],['Materia prima',end]];
 const keys=['sales','profit','cash'];let prior=null;
 const steps=states.map(([step,values])=>{
  const now=r08Metrics(values);
  const change=prior?Object.fromEntries(keys.map(k=>[k,now[k]-prior[k]])):Object.fromEntries(keys.map(k=>[k,0]));
  prior=now;return {step,...now,change};
 });
 const first=steps[0],last=steps.at(-1);
 const reconciliation=Object.fromEntries(keys.map(k=>[k,last[k]-first[k]-steps.reduce((n,s)=>n+s.change[k],0)]));
 if(Object.values(reconciliation).some(x=>Math.abs(x)>=R08_MONEY_TOL))fail('El puente de efectos no concilia con la comparación anual.');
 return {steps,reconciliation};
}
function r08Report(data,base,units){
 const rate=r08Volume(units);
 if(base.length!==12||!base[0].period.endsWith('-01'))fail('El informe anual requiere un plan de enero a diciembre.');
 const from=base[0].period,to=base.at(-1).period;
 const p=data.policy;
 const changed={...data,plan:data.plan.map(row=>({...row,unidades_venta:Math.round(row.unidades_venta*(1+rate/100))}))};
 const volume=rate===0?base:budget(changed);
 const cases=R08_CASES.map(c=>{
  const withPrice=c.price===0?volume:budget(changed,{material:0,price:c.price});
  const rows=c.material===0?withPrice:budget(changed,{material:c.material,price:c.price});
  const totals=aggregate(rows),dup=r08DuPont(rows,data.opening);
  const monthly=rows.map(r=>r08Month(r,p,c.material));
  const minCash=monthly.reduce((a,b)=>a.cash<=b.cash?a:b);
  const counts={margin:monthly.filter(x=>x.margin!==null&&x.margin<x.minMargin).length,notMeasured:monthly.filter(x=>x.margin===null).length,cif:monthly.filter(x=>x.cif>x.maxCif+R08_MONEY_TOL).length,material:monthly.filter(x=>c.material/100>x.maxMp).length,cash:monthly.filter(x=>x.cash<0).length};
  const flags=[];
  if(totals.margin===null)flags.push('margen anual no medible');
  else if(totals.margin<p.margen_minimo)flags.push('margen anual bajo el mínimo');
  if(counts.margin>0)flags.push(counts.margin+' meses bajo el margen mínimo');
  if(counts.notMeasured>0)flags.push(counts.notMeasured+' meses con margen no medible');
  if(counts.cif>0)flags.push('CIF sobre el tope en '+monthly.filter(x=>x.cif>x.maxCif+R08_MONEY_TOL).map(x=>x.period).join(', '));
  if(counts.material>0)flags.push('alza de materia prima sobre el límite');
  if(counts.cash>0)flags.push(counts.cash+' meses con caja negativa');
  if(dup.gap===null)flags.push('identidad DuPont no evaluable');
  return {...c,volume:rate,totals,dup,monthly,minCash,counts,eligible:!flags.length,flags,bridge:r08Bridge(base,volume,withPrice,rows)};
 });
 const eligible=cases.filter(x=>x.eligible).sort((a,b)=>b.totals.profit-a.totals.profit||b.totals.cash-a.totals.cash);
 const reference=cases.slice().sort((a,b)=>b.totals.profit-a.totals.profit||b.totals.cash-a.totals.cash)[0];
 const recommendation=eligible.length
  ? 'Elevar '+eligible[0].name+' a revisión: tiene la mayor utilidad entre las opciones sin alertas del modelo. Verificar demanda, costos e inductores con evidencia antes de aprobar.'
  : 'No elevar ningún escenario tal como está. Corregir las alertas de política y recalcular. '+reference.name+' tiene la mayor utilidad estimada, pero no queda habilitado para decisión.';
 return {volume:rate,from,to,company:data.company.nombre,product:data.company.producto,policy:p,cases,recommendation};
}
function r08Render(report){
 const o=$('r08-report');
 const pctPoints=x=>x===null?'No medible':moneyFmt.format(x*100)+' p.p.';
 const ratio=x=>x===null?'No medible':moneyFmt.format(x);
 const detail=x=>x===null?'No medible':Math.abs(x)<1e-9?'0.000000':x.toFixed(6);
 const cases=report.cases;
 o.replaceChildren(
  make('h2','Decisión gerencial de Presupuestos: '+report.from+' a '+report.to),
  make('p',report.company+' / '+report.product+' / Simulación de presupuesto, no resultados reales.','evidence'),
  make('p',report.recommendation,cases.some(c=>c.eligible)?'ok':'warn'),
  make('p','Margen mínimo '+pct(report.policy.margen_minimo)+'. Tope CIF mensual '+money(report.policy.cif_max_s)+'. Alza máxima de materia prima '+pct(report.policy.alza_mp_max)+'. No se tolera caja final negativa.'),
  printable('Comparación anual',['Caso','Volumen','Precio','Materia prima','Ventas','Utilidad neta','Margen','Caja al cierre','Caja mínima (mes)'],
   cases.map(c=>[c.name,pct(c.volume/100),pct(c.price/100),pct(c.material/100),money(c.totals.sales),money(c.totals.profit),r08Percent(c.totals.margin),money(c.totals.cash),money(c.minCash.cash)+' ('+c.minCash.period+')'])),
  printable('Políticas y condición de decisión',['Caso','Condición','Causas de revisión'],
   cases.map(c=>[c.name,c.eligible?'Candidato a revisión':'No elevar',c.flags.join('; ')||'Sin alertas con los supuestos probados'])),
  printable('Rentabilidad DuPont', ['Caso','Activo promedio','Patrimonio promedio','Margen neto','Rotación','Multiplicador','ROE directo','ROE DuPont','Diferencia'],
   cases.map(c=>[c.name,money(c.dup.avgAssets),money(c.dup.avgEquity),r08Percent(c.dup.margin),ratio(c.dup.turnover),ratio(c.dup.multiplier),r08Percent(c.dup.roe),r08Percent(c.dup.product),detail(c.dup.gap)])),
  make('p','DuPont usa el promedio de los saldos inicial y final de activo y patrimonio. El ROE directo es utilidad neta dividida por patrimonio promedio. No se aplica la identidad multiplicativa si faltan ventas o denominadores positivos.','evidence'),
  printable('Puente de variaciones vs. plan original',['Caso','Paso','Δ ventas','Δ utilidad','Δ caja final'],
   cases.flatMap(c=>c.bridge.steps.slice(1).map(x=>[c.name,x.step,money(x.change.sales),money(x.change.profit),money(x.change.cash)]))),
  make('p',R08_ORDER+'. Cada paso toma la interacción con cambios anteriores; un orden distinto puede cambiar el reparto, no el total. '+R08_BASIS,'evidence')
 );
 for(const c of cases)o.append(printable('Control mensual: '+c.name,['Mes','Margen','Brecha de margen','CIF','Exceso CIF','Caja final','Resultado'],
  c.monthly.map(m=>[m.period,r08Percent(m.margin),pctPoints(m.marginGap),money(m.cif),money(m.cifOver),money(m.cash),m.status])));
 o.append(make('p','Comparación determinista: no mide probabilidades de que ocurra cada escenario. Los límites de margen y CIF se aplican a cada mes; para CIF se conserva la tolerancia de medio céntimo del piloto.','evidence'));
}
function r08Workbook(report){
 const p=report.policy, cs=report.cases;
 return [['Ficha',[
  ['Campo','Valor'],['Contenido','Informe de decisión gerencial R08'],['Empresa',report.company],['Producto',report.product],
  ['Base de comparación','Plan original sin cambios'],['Período inicial',report.from],['Período final',report.to],['Moneda','PEN'],
  ['Volumen común (fracción)',report.volume/100],['Margen mínimo (fracción)',p.margen_minimo],['Tope CIF mensual S/',p.cif_max_s],['Alza máxima MP (fracción)',p.alza_mp_max],
  ['Modo','Simulación determinista, sin probabilidades de ocurrencia ni aprobación'],['Orden del puente',R08_ORDER],['Base de volumen',R08_BASIS],
  ['Tolerancia del CIF S/',R08_MONEY_TOL],['Recomendación condicionada',report.recommendation]
 ]],['Escenarios',[
  ['Caso','Volumen (fracción)','Precio (fracción)','MP (fracción)','Ventas S/','Utilidad neta S/','Margen (fracción)','Caja final S/','Caja mínima S/','Mes caja mínima','Meses margen bajo','Meses margen no medible','Meses CIF alto','Meses alza MP alta','Meses caja negativa','Condición','Motivo'],
  ...cs.map(c=>[c.name,c.volume/100,c.price/100,c.material/100,c.totals.sales,c.totals.profit,c.totals.margin,c.totals.cash,c.minCash.cash,c.minCash.period,c.counts.margin,c.counts.notMeasured,c.counts.cif,c.counts.material,c.counts.cash,c.eligible?'Candidato a revisión':'No elevar',c.flags.join('; ')||'Sin alertas con los supuestos probados'])
 ]],['DuPont',[
  ['Caso','Activo promedio S/','Patrimonio promedio S/','Margen','Rotación','Multiplicador','ROE directo','ROE por componentes','Diferencia'],
  ...cs.map(({name,dup:d})=>[name,d.avgAssets,d.avgEquity,d.margin,d.turnover,d.multiplier,d.roe,d.product,d.gap])
 ]],['Puente',[
  ['Caso','Paso','Ventas al paso S/','Utilidad al paso S/','Caja final al paso S/','Δ ventas S/','Δ utilidad S/','Δ caja final S/'],
  ...cs.flatMap(c=>[...c.bridge.steps.map(s=>[c.name,s.step,s.sales,s.profit,s.cash,s.change.sales,s.change.profit,s.change.cash]),
   [c.name,'Diferencia de conciliación',null,null,null,...['sales','profit','cash'].map(k=>c.bridge.reconciliation[k])]])
 ]],['Politicas',[
  ['Caso','Mes','Unidades vendidas','Unidades fabricadas','Ventas S/','Utilidad S/','Margen (fracción)','Mínimo (fracción)','Brecha margen (fracción)','CIF S/','Tope CIF S/','Exceso CIF S/','Caja final S/','Variación MP (fracción)','Máxima alza MP (fracción)','Estado'],
  ...cs.flatMap(c=>c.monthly.map(m=>[c.name,m.period,m.sold,m.made,m.sales,m.profit,m.margin,m.minMargin,m.marginGap,m.cif,m.maxCif,m.cifOver,m.cash,c.material/100,m.maxMp,m.status]))
 ]]];
}
function r08Controls(enabled){$('r08-export').disabled=!enabled;$('r08-print').disabled=!enabled;}
function r08Reset(){
 r08Current=null;$('r08-volume').value=0;r08Controls(false);$('r08-report').replaceChildren();
}
$('r08-volume').oninput=()=>{
 if(r08Current){r08Current=null;r08Controls(false);$('r08-report').replaceChildren(make('p','Volumen modificado. Recalcula el informe antes de exportarlo.','evidence'));}
};
$('r08-form').onsubmit=e=>{
 e.preventDefault();
 if(!state.data)return;
 try{
  const r=r08Report(state.data,state.base,$('r08-volume').valueAsNumber);
  r08Render(r);r08Current=r;r08Controls(true);
  status('Informe de decisión calculado. El presupuesto y sus revisiones no cambiaron.');
 }catch(err){status(err.message,true);}
};
$('r08-export').onclick=()=>{
 if(!r08Current)return;
 downloadBook(r08Workbook(r08Current),'R08_Informe_Decision_'+r08Current.from.slice(0,4)+'.xlsx');
};
$('r08-print').onclick=()=>{
 if(!r08Current)return;
 document.body.dataset.printR08='1';
 try{window.print();}
 finally{delete document.body.dataset.printR08;}
};
