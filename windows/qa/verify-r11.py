from decimal import Decimal as D
from openpyxl import load_workbook
import json,sys
w=load_workbook(sys.argv[1],read_only=True,data_only=True)
d=json.load(open(sys.argv[2],encoding='utf-8'))
assert w.sheetnames==['Ficha','Meses','Tres años','Desvios rubros','Historico','Ref historica unitaria','Cortes']
meta=dict(list(w['Ficha'].values)[1:]); assert meta['Corte']=='2027-12'
assert [meta['Cambio anual '+k+' (%)'] for k in ['unidades e inventario','precio','MP']]==[5,-2,8]
close=lambda x,y: abs(D(str(x))-D(str(y)))<D('.005001')
variants={'Base':d['T4']['base'],'Revisado':d['T4']['months']}
table=list(w['Meses'].values); assert len(table)==25
rows=[dict(zip(table[0],row)) for row in table[1:]]
for v,oracle in variants.items():
 selected=[r for r in rows if r['Base o revisado']==v]
 assert len(selected)==len(oracle)==12
 for r,m in zip(selected,oracle,strict=True):
  assert r['Período']==m['period']
  assert close(r['Caja final'],m['cash']) and close(r['Utilidad neta'],m['profit']) and close(r['Descuadre'],0)
annual=list(w['Tres años'].values)
for row,m in zip(annual[1:],d['T4_CAMBIO']['annual'],strict=True):
 assert row[0]==m['year'] and close(row[1],m['openingCash']) and close(row[4],m['cash']) and close(row[-1],0)
assert [r[0] for r in list(w['Cortes'].values)[1:]]==['2027-03','2027-06','2027-09','2027-12']
assert any(r[-1]=='n/a' for r in list(w['Desvios rubros'].values)[1:])
print('R11 Excel abierto: 7 hojas, 24 filas mensuales cotejadas, 4 cortes y 3 años futuro contra oráculo.')
