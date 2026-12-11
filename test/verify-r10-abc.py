from decimal import Decimal as D, getcontext
from openpyxl import load_workbook as L
from pathlib import Path
import io,sys
getcontext().prec=44
d=lambda x:D(str(x))
w=L(sys.argv[1],read_only=True,data_only=True)
v=L(Path(sys.argv[2]) if len(sys.argv)>2 else io.BytesIO(sys.stdin.buffer.read()),read_only=True,data_only=True)
rows=lambda wb,s:list(wb[s].values)
pairs=lambda wb,s:[dict(zip(rows(wb,s)[0],r)) for r in rows(wb,s)[1:]]
h=pairs(w,'Historico'); plan=pairs(w,'Plan')
opening={k:d(n) for k,n in rows(w,'Apertura')[1:]}
policy={k:d(n) for k,n in rows(w,'Politicas')[1:]}
expected_sheets=['Ficha','Recursos','Actividades','Lotes','Presentacion','Conciliacion','Percentiles','Corridas']
assert v.sheetnames==expected_sheets
f=dict(rows(v,'Ficha')); n=f['Corridas']; seed=f['Semilla']; exp=d(f['Exposición (%)'])/100; floor=d(f['Piso de caja S/'])
assert n==len(rows(v,'Corridas'))-1
def close(g,ex,tol=D('0.0000001')):
 assert g is not None and abs(d(g)-d(ex))<tol,(g,ex)
def ols(records):
 x=[d(a['unidades_producidas']) for a in records];y=[d(a['energia_s']) for a in records]; l=len(x);mx=sum(x)/l;my=sum(y)/l
 a=sum((xx-mx)*(yy-my) for xx,yy in zip(x,y))/sum((xx-mx)**2 for xx in x); b=my-a*mx
 return a,b,[(a*xx+b) for xx in x]
a,b,m=ols(h)
rel=[(d(v['energia_s'])-p)/p for v,p in zip(h,m)];mean=sum(rel)/len(rel);err=[e-mean for e in rel]
atr,btr,_=ols(h[:-3])
mae=sum(abs(d(v['energia_s'])-max(0,atr*d(v['unidades_producidas'])+btr)) for v in h[-3:])/3
close(f['MAE de los últimos 3 meses S/'],mae)
sales_tot=sum(d(p['unidades_venta'])*d(p['precio_venta_s']) for p in plan)
def recalc(offsets):
 inv=opening['stock_pt_s'];units=opening['stock_pt_unidades'];cash=opening['caja_s'];ar=opening['cxc_s'];ap=opening['cxp_s'];fixed=opening['activo_fijo_neto_s'];equity=opening['patrimonio_s'];debt=opening['deuda_s'];profit=D(0); minimum=None
 for p,offset in zip(plan,offsets):
  qty=d(p['unidades_venta']);end=d(p['stock_final_pt']);prod=qty+end-units; sales=d(p['precio_venta_s'])*qty
  mp=d(p['mp_s_unidad'])*prod; labor=d(p['mod_s_unidad'])*prod
  corte=d(p['cif_corte_s'])*(1-exp+exp*max(0,1+offset));arm=d(p['cif_armado_s']);dep=d(p['depreciacion_s']);expens=sum(d(p[k]) for k in ['gasto_admin_s','gasto_ventas_s','gasto_fin_s'])
  build=mp+labor+corte+arm+dep;pu=(inv+build)/(units+prod)
  cogs=qty*pu;inv=end*pu;units=end;pre=sales-cogs-expens;tax=max(0,pre*d(p['tasa_impuesto']));net=pre-tax;profit+=net
  cp=d(p['pago_contado_pct']);cc=d(p['cobro_contado_pct']);capex=d(p['inversion_s'])
  cash+=sales*cc+ar-mp*cp-ap-labor-corte-arm-expens-tax-capex
  fixed+=capex-dep;ar=sales*(1-cc);ap=mp*(1-cp);equity+=net
  assert abs(cash+fixed+ar+inv-debt-ap-equity)<D('1e-30')
  minimum=cash if minimum is None else min(cash,minimum)
 return profit/sales_tot,profit,cash,minimum
samples=[];lo=0;lc=0
for i,r in enumerate(rows(v,'Corridas')[1:],start=1):
 offsets=[]
 for _ in plan:
  seed=(1664525*seed+1013904223)%2**32
  offsets.append(err[seed*len(err)//2**32])
 ms=recalc(offsets); samples.append(ms)
 flags=int(ms[0]<policy['margen_minimo']),int(ms[3]<floor)
 lo+=flags[0];lc+=flags[1]
 for g,want in zip(r,(i,*ms,*flags),strict=True):close(g,want)
assert f['Corridas margen por debajo']==lo and f['Corridas caja por debajo']==lc
def percent(ls,q):
 x=sorted(ls)
 p=d(len(x)-1)*d(q); k=int(p)
 return x[k]+(x[min(k+1,len(x)-1)]-x[k])*(p-k)
base=recalc([D(0)]*len(plan))
for j,rr in enumerate(rows(v,'Percentiles')[1:]):
 for g,e in zip(rr[1:],(base[j],*[percent([s[j] for s in samples],x) for x in ['0.1','0.5','0.9']]),strict=True):close(g,e)
by={n:i for _,n,i in rows(v,'Presentacion')[1:]};close(by['Utilidad neta conciliada'],D(37380)/11);close(by['Resultado operativo'],D(54500)/11)
assert len(rows(v,'Recursos'))==7 and len(rows(v,'Actividades'))==7
for _,calc,ref,gap in rows(v,'Conciliacion')[1:]:close(calc,ref);close(gap,0)
print(f'{n} corridas y percentiles reconstruidos por Decimal; margen bajo {lo}, caja bajo {lc}; 9 reconciliaciones y puente al resultado.')
