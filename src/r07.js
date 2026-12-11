'use strict';
const R07_FIELDS=Object.freeze({
 adminA:['r07-admin-a','Documentos administrativos A',true],adminB:['r07-admin-b','Documentos administrativos B',true],
 salesA:['r07-sales-a','Pedidos gestionados A',true],salesB:['r07-sales-b','Pedidos gestionados B',true],
 capitalA:['r07-capital-a','Capital financiado A (PEN-día)',false],capitalB:['r07-capital-b','Capital financiado B (PEN-día)',false]
});
const R07_DEMO=Object.freeze({adminA:7,adminB:3,salesA:3,salesB:7,capitalA:3500,capitalB:2500});
const R07_TOL=.005;
function r07Input(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==Object.keys(R07_FIELDS).length)fail('Completa los seis inductores de administración, ventas y finanzas, o deja el bloque completo en blanco.');
 return Object.fromEntries(Object.entries(R07_FIELDS).map(([key,[,label,int]])=>[key,numeric(raw[key],label,{int})]));
}
function r07Activity(id,center,source,activity,category,driver,amount,a,b,rate=null,split=null){
 const denom=a+b;
 if(amount>0&&denom<=0)fail(activity+': hay costo, pero no hay consumo para repartirlo.');
 const rateApplied=rate??(denom>0?amount/denom:0);
 const [lotA,lotB]=split??[rateApplied*a,rateApplied*b];
 const gap=amount-lotA-lotB;
 if(Math.abs(gap)>=R07_TOL)fail(activity+': el reparto no concilia con la bolsa del Excel.');
 return {id,center,source,activity,category,driver,amount,a,b,denom,rate:rateApplied,lotA,lotB,gap};
}
function r07Trace(r,factory,x){
 const [a,b]=factory.lots;
 const g=r07Activity;
 const trace=[
  g('CIF-COR','Transformación','Plan.cif_corte_s','Corte','CIF de fabricación','minuto',r.cutting,a.cutMinutes,b.cutMinutes,factory.cutRate,[a.cut,b.cut]),
  g('CIF-ARM','Ensamble','Plan.cif_armado_s','Armado','CIF de fabricación','minuto',r.assembly,a.armMinutes,b.armMinutes,factory.armRate,[a.arm,b.arm]),
  g('CIF-DEP','Activos de planta','Plan.depreciacion_s','Uso de activos de planta','CIF de fabricación','unidad',r.dep,a.units,b.units,factory.depRate,[a.dep,b.dep]),
  g('G-ADM','Administración','Plan.gasto_admin_s','Gestión administrativa','Gasto del período','documento',r.admin,x.adminA,x.adminB),
  g('G-VTA','Comercial','Plan.gasto_ventas_s','Atención comercial','Gasto del período','pedido',r.selling,x.salesA,x.salesB),
  g('G-FIN','Tesorería','Plan.gasto_fin_s','Financiamiento','Gasto del período','PEN-día',r.finance,x.capitalA,x.capitalB)
 ];
 const lots=factory.lots.map((lot,i)=>{
  const [admin,selling,finance]=trace.slice(3).map(pool=>i?pool.lotB:pool.lotA);
  const fungible=lot.cut+lot.arm+lot.dep,periodCost=admin+selling+finance;
  return {lot:lot.lot,units:lot.units,mp:lot.mp,labor:lot.mod,cif:fungible,production:lot.total,unit:lot.unitCost,admin,selling,finance,periodCost,analytic:lot.total+periodCost};
 });
 const periodCost=lots[0].periodCost+lots[1].periodCost;
 const cif=trace.slice(0,3).reduce((n,p)=>n+p.amount,0);
 const differences={cif,production:factory.sum-r.productionCost,periodCost:periodCost-(r.admin+r.selling+r.finance),allocation:trace.reduce((n,p)=>n+p.gap,0)};
 if(Math.abs(differences.production)>=R07_TOL||Math.abs(differences.periodCost)>=R07_TOL||Math.abs(differences.allocation)>=R07_TOL)fail('El ejercicio no concilia con el presupuesto activo.');
 return {period:r.period,lots,activities:trace,production:factory.sum,periodCost,analytic:factory.sum+periodCost,differences,budget:{cogs:r.cogs,inventory:r.inventory,gross:r.gross,profit:r.profit}};
}
function prepareLotView(row,raw){
 const inputs={...raw};
 const result=twoLotAllocation(row,inputs);
 if(Object.prototype.hasOwnProperty.call(inputs,'r07'))inputs.r07=r07Input(inputs.r07);
 return {inputs,result,trace:inputs.r07?r07Trace(row,result,inputs.r07):null};
}
function r07ReadFields(){
 if(Object.values(R07_FIELDS).every(([id])=>$(id).value===''))return null;
 return r07Input(Object.fromEntries(Object.entries(R07_FIELDS).map(([key,[id]])=>[key,$(id).valueAsNumber])));
}
function r07Fill(x={}){
 for(const [k,[id]] of Object.entries(R07_FIELDS))$(id).value=x[k]??'';
}
function r07ActivityRow(p){
 return [p.id,p.center,p.source,p.activity,p.category,p.driver,p.amount,p.a,p.b,p.denom,p.rate,p.lotA,p.lotB,p.gap];
}
function r07Summary(t){
 return [
  ['CIF de fabricación',t.differences.cif],['Producción reconciliada',t.production],
  ['Gastos del período asignados (solo análisis)',t.periodCost],['Costo analítico ampliado (no inventariable)',t.analytic],
  ['Descuadre de producción',t.differences.production],['Descuadre de gastos del período',t.differences.periodCost],['Descuadre de bolsas',t.differences.allocation],
  ['Inventario final del presupuesto (sin cambio)',t.budget.inventory],['Costo de ventas del presupuesto (sin cambio)',t.budget.cogs],
  ['Utilidad neta del presupuesto (sin cambio)',t.budget.profit]
 ];
}
function r07ExportSheets(t){
 return [['Ficha',[
  ['Campo','Valor'],['Contenido','Reparto por actividades de dos lotes de un SKU'],['Periodo',t.period],
  ['Empresa',state.data.company.nombre],['Producto',state.data.company.producto],['Moneda',state.data.company.moneda],
  ['Fuente de bolsas',state.source],['Alcance','Costos del plan y consumos ingresados en un ejercicio. No modifica el presupuesto ni el inventario.'],
  ['Convención','Gastos de administración, ventas y finanzas no inventariables. El costo analítico ampliado no es el costo de ventas.'],
  ['Tolerancia S/',R07_TOL]
 ]],['Trazabilidad',[
  ['Bolsa','Centro','Campo fuente','Actividad','Clase','Unidad de inductor','Costo fuente S/','Consumo A','Consumo B','Consumo total','Tasa S/ por inductor','Reparto A S/','Reparto B S/','Descuadre S/'],...t.activities.map(r07ActivityRow)
 ]],['Lotes',[
  ['Lote','Unidades','MP directa S/','MOD directa S/','CIF fábrica S/','Costo producción S/','Costo producción S/ por unidad','Administración S/','Gastos de ventas S/','Finanzas S/','Gastos del período S/','Costo analítico ampliado S/'],
  ...t.lots.map(p=>[p.lot,p.units,p.mp,p.labor,p.cif,p.production,p.unit,p.admin,p.selling,p.finance,p.periodCost,p.analytic])
 ]],['Conciliacion',[['Concepto','Importe S/'],...r07Summary(t)]]];
}
function r07Render(t){
 const o=$('r07-output');
 $('r07-export').disabled=!t;
 if(!t){o.replaceChildren();return;}
 const precise=n=>'S/ '+new Intl.NumberFormat('es-PE',{minimumFractionDigits:2,maximumFractionDigits:4}).format(n);
 o.replaceChildren(
  printable(t.period+' | Trazabilidad de bolsa a lote',['Bolsa, fuente y centro','Actividad y clase','Inductor','Costo fuente','Consumo A','Consumo B','Tasa por inductor','Asignado A','Asignado B'],
   t.activities.map(p=>[p.id+' / '+p.source+' / '+p.center,p.activity+' / '+p.category,p.driver,money(p.amount),int(p.a),int(p.b),precise(p.rate),money(p.lotA),money(p.lotB)])),
  printable('Gastos del período por lote, solo análisis',['Lote','Administración','Ventas','Finanzas','Total gastos','Producción más gastos'],
   t.lots.map(p=>[p.lot,money(p.admin),money(p.selling),money(p.finance),money(p.periodCost),money(p.analytic)])),
  lines('Conciliación con el presupuesto',r07Summary(t).map(([label,v])=>[label,money(v)])),
  make('p','La producción entra al presupuesto tal como fue calculada antes del reparto. Administración, ventas y finanzas se mantienen fuera del inventario. El reparto sirve para analizar dos lotes de un SKU; no acredita NIIF 18 ni ABC integral.','evidence')
 );
}
$('r07-export').onclick=()=>{
 const trace=state.lotAllocation?.trace;
 if(!trace||trace.period!==state.base?.[state.month]?.period){status('Calcula la trazabilidad para el mes activo antes de exportar.',true);return;}
 downloadBook(r07ExportSheets(trace),'R07_Costeo_Actividades_'+trace.period+'.xlsx');
};
