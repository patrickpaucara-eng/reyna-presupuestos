'use strict';
const R15_DEMO_XLSX_HEX='__R15_DEMO_XLSX_HEX__';
const R15_DEMO_XLSX_SHA='7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a';
const R15_OPTIONS={price:'Precio de venta',material:'Costo del cartón (materia prima)'};
$('demo').onclick=async()=>{
 const control=$('demo');
 if(control.disabled)return;
 control.disabled=true;
 try{
  const bytes=r13Unhex(R15_DEMO_XLSX_HEX);
  const example=Object.assign(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),{name:'05_Carga.xlsx'});
  // Same loader, validation, close fingerprint and master archive capture as a chosen user's workbook.
  await $('xlsx').onchange({target:{files:[example],value:''},demo:true});
 }catch(e){status('No se pudo abrir el ejemplo. '+e.message+' Todavía puedes cargar tu Excel.',true);}
 finally{control.disabled=false;}
};
function r15Diff(earlier,later,formatter){
 const d=later-earlier,display=Math.abs(d)<.005?0:d;
 return (display>0?'+':display<0?'−':'')+formatter(Math.abs(display));
}
function r15QuickView(){
 const out=$('r15-quick-result');
 if(!state.data){out.replaceChildren();return;}
 const {material,price}=state.adjustment;
 const b=aggregate(state.base),s=aggregate(state.scenario),changed=(material!==0||price!==0);
 const desc=changed?(material!==0&&price!==0?'Escenario avanzado activo: cambia precio y materia prima. Si aplicas un cambio rápido, sustituirá este escenario, no el presupuesto original.':(material!==0?R15_OPTIONS.material+': '+pct(material/100)+'.':R15_OPTIONS.price+': '+pct(price/100)+'.')+' El presupuesto original no cambió.'):'Aquí verás qué cambia en tu presupuesto.';
 if(!changed){out.replaceChildren(make('p',desc,'evidence'));return;}
 out.replaceChildren(make('p',desc,'evidence'),printable('Resultado del período',['Indicador','Presupuesto original','Con el cambio','Diferencia'],
  [['Utilidad neta',money(b.profit),money(s.profit),r15Diff(b.profit,s.profit,money)],
   ['Caja al cierre',money(b.cash),money(s.cash),r15Diff(b.cash,s.cash,money)],
   ['Margen neto',b.margin===null?'No medible':pct(b.margin),s.margin===null?'No medible':pct(s.margin),b.margin===null||s.margin===null?'No medible':r15Diff(100*b.margin,100*s.margin,v=>moneyFmt.format(v)+' p.p.')]]));
}
function r15ResetGuide(){
 const {material,price}=state.adjustment,kind=material!==0&&price===0?'material':'price';
 $('r15-driver').value=kind;$('r15-change').value=(material!==0&&price!==0)?'':(state.adjustment[kind]||'');
}
$('r15-quick').onsubmit=e=>{
 e.preventDefault();if(!state.data)return;
 const kind=$('r15-driver').value,amount=$('r15-change').valueAsNumber;
 const err=$('r15-quick-error');
 const previous=state.scenario,prior={material:$('material').value,price:$('price').value};
 err.hidden=true;
 if(!Object.hasOwn(R15_OPTIONS,kind)||!Number.isFinite(amount)||amount<-100||amount>100){
  err.textContent='Elige una variable y escribe un porcentaje entre −100 y 100. El resultado anterior sigue disponible.';
  err.hidden=false;return;
 }
 $('material').value=kind==='material'?amount:0;
 $('price').value=kind==='price'?amount:0;
 $('scenario').onsubmit(e);
 if(state.scenario===previous){
  $('material').value=prior.material;$('price').value=prior.price;
  err.textContent=$('notice').textContent;
  err.hidden=false;return;
 }
 if(amount===0){$('r15-quick-result').replaceChildren(make('p','Se restauró el presupuesto original como escenario.','evidence'));}
};
