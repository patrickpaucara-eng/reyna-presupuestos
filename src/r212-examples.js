'use strict';
const R212_Q1='__R212_Q1__';
const R212_COST='__R212_COST__';
const R212_NAMES=['compare','cause','forecast','abc'];
let r212Token=0;
function r212Clear(){
 ++r212Token;
 for(const key of R212_NAMES)$('r212-'+key+'-result').replaceChildren();
}
function r212Result(key,...nodes){$('r212-'+key+'-result').replaceChildren(...nodes);}
function r212Err(key,e){r212Result(key,make('p',e.message,'notice'));}
function r212Compare(title,a,b,keys){
 return printable(title,['Indicador','Plan original','Prueba','Diferencia'],keys.map(([label,key])=>[label,money(a[key]),money(b[key]),r15Diff(a[key],b[key],money)]));
}
function r212DemoAllowed(){
 return !!state.data&&state.r06BaseFileSha===R15_DEMO_XLSX_SHA&&state.data.company.nombre==='ENVAPACK DEMO'&&state.data.company.moneda==='PEN'&&state.data.company.producto.startsWith('CJ-COR-01')&&state.base[0].period==='2027-01';
}
function r212File(bytes,name){return Object.assign(new Blob([r13Unhex(bytes)]),{name});}
$('r212-compare').onclick=()=>{
 try{
  if(!state.data)fail('Carga un plan desde el paso 1.');
  const base=aggregate(state.base),changed=aggregate(budget(state.data,{price:-5,material:0}));
  r212Result('compare',make('p','Prueba no aprobada: −5 % de precio en todos los meses, manteniendo volumen y materia prima. No reemplaza tu escenario de trabajo.'),r212Compare('Cobros y rentabilidad',base,changed,[['Utilidad neta','profit'],['Caja al cierre','cash']]),make('p','Si el resultado amerita una revisión, configura el precio que quieres simular en Ajustes del escenario.','evidence'));
 }catch(e){r212Err('compare',e);}
};
$('r212-cause').onclick=()=>{
 try{
  if(!state.data)fail('Carga un plan desde el paso 1.');
  const priced=budget(state.data,{price:-5,material:0}),combined=budget(state.data,{price:-5,material:10});
  const b=r08Bridge(state.base,state.base,priced,combined);
  const effects=b.steps.slice(2),drivers=effects.map(r=>[r.step,r15Diff(0,r.change.profit,money),r15Diff(0,r.change.cash,money)]);
  const strongest=effects.reduce((a,c)=>Math.abs(c.change.profit)>Math.abs(a.change.profit)?c:a);
  const conclusion=Math.abs(strongest.change.profit)<.005?'Los cambios de prueba no producen un efecto medible en la utilidad.':'En esta prueba, '+strongest.step.toLowerCase()+' explica el mayor efecto sobre la utilidad; revisa primero ese supuesto.';
  r212Result('cause',make('p','Prueba no aprobada: precio −5 % y materia prima +10 %. El histórico y el escenario abierto no cambian.'),printable('Puente de efectos sobre el plan actual',['Factor','Cambio en utilidad','Cambio en caja'],drivers),make('p',conclusion,'evidence'));
 }catch(e){r212Err('cause',e);}
};
$('r212-forecast').onclick=async()=>{
 const token=++r212Token,data=state.data,base=state.base;
 try{
  if(!r212DemoAllowed())fail('El cierre de ejemplo solo corresponde al Excel original de ENVAPACK. Tu caso no cambia. Puedes cargar tu propio cierre en la sección de abajo.');
  if(r10qActive||state.rolling||state.revisions.length||state.revision)fail('Ya hay un cierre o una revisión en este plan. No se reemplazó nada.');
  const file=r212File(R212_Q1,'CIERRE_T1_SINTETICO.xlsx');
  const raw=r06Workbook(await parseXlsx(file,R10Q_CLOSE_SHEETS));
  if(token!==r212Token||data!==state.data||base!==state.base||!r212DemoAllowed()||r10qActive||state.rolling||state.revisions.length||state.revision)return;
  const c=r10qClose(data,base,state.r06BaseFileSha,raw);
  const march=[c.base[c.cut-1].cash,c.recognized.at(-1).cash],dec=[c.base.at(-1).cash,c.december.cash];
  r212Result('forecast',make('p','Vista previa: Excel sintético de enero a marzo. Usa el cierre solo para probar la proyección; no lo registra ni sustituye tu historial.'),printable('Caja: plan y pronóstico',['Corte','Plan original','Con cierre de ejemplo','Diferencia'],[['Marzo',...march.map(money),r15Diff(...march,money)],['Diciembre',...dec.map(money),r15Diff(...dec,money)]]),make('p',(dec[1]<dec[0]?'La caja proyectada cae: revisa cobros y pagos antes de ajustar el plan.':'La caja proyectada no cae en esta prueba: revisa el detalle antes de cambiar supuestos.')+' Para registrar tu cierre, usa «Cargar cierre trimestral».','evidence'));
 }catch(e){if(token===r212Token)r212Err('forecast',e);}
};
$('r212-abc').onclick=()=>{
 $('abc-panel').open=true;
 try{
  if(!state.data)fail('Carga un plan desde el paso 1.');
  const row=state.base[state.month];if(row.made<2)fail('Este mes necesita al menos dos unidades producidas para simular dos lotes. No se cambiaron tus inductores.');
  const sample={unitsA:Math.floor(row.made*.55),cutA:120,cutB:80,armA:70,armB:130};
  const r=prepareLotView(row,sample).result;
  r212Result('abc',make('p',row.period+' · Minutos de prueba: corte 120 / 80; armado 70 / 130. El total de fabricación no cambia y no se guardan inductores.'),printable('Cómo se reparte el costo entre dos lotes',['Lote','Unidades','Costo corte','Costo armado','Costo total','Por unidad'],r.lots.map(l=>[l.lot,int(l.units),money(l.cut),money(l.arm),money(l.total),money(l.unitCost)])));
 }catch(e){r212Err('abc',e);}
};
$('r212-costs').onclick=async()=>{
 if(!r212DemoAllowed()||state.base[state.month]?.period!=='2027-01'){$('r16-status').textContent='El archivo de prueba solo corresponde al demo ENVAPACK de enero de 2027. No se reemplazó ninguna vista previa.';$('r16-status').hidden=false;return;}
 if(r16Preview){$('r16-status').textContent='Ya hay una vista previa abierta. Revísala o cancélala antes de probar otro archivo; no se cambió la actual.';return;}
 await $('r16-input').onchange({target:{files:[r212File(R212_COST,'COSTOS_ENVAPACK_MAS_100_PRUEBA.xlsx')],value:''}});
};
