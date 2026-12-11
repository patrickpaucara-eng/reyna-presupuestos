from decimal import Decimal as D, localcontext
from pathlib import Path
from hashlib import sha256
from openpyxl import load_workbook
from io import BytesIO
from zipfile import ZipFile
import json, sys
GOLDEN='7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a'
DEFAULT=Path(__file__).resolve().parents[2]/'excel'/'05_Carga.xlsx'
def source(path):
 if path.suffix.lower()=='.zip':
  with ZipFile(path) as z: return z.read('05_Carga.xlsx')
 return path.read_bytes()
def amount(x): return D(str(x))
def compute(path):
 raw=source(path); assert sha256(raw).hexdigest()==GOLDEN
 w=load_workbook(BytesIO(raw),data_only=True,read_only=True)
 o={k:amount(v) for k,v in list(w['Apertura'].values)[1:]}
 inv=o['stock_pt_s']; stock=o['stock_pt_unidades']; months=[]
 for month,*raw in list(w['Plan'].values)[1:]:
  sold,price,target,mats,labor,cut,assembly,_,_,_,_,dep,*_=map(amount,raw)
  made=sold+target-stock
  production=made*(mats+labor)+cut+assembly+dep
  unit=(inv+production)/(stock+made)
  sales=sold*price; cogs=sold*unit
  months.append({'periodo':month,'ventas_s':sales,'costo_ventas_s':cogs,'utilidad_bruta_s':sales-cogs})
  stock=target; inv=target*unit
 assert [m['periodo'] for m in months]==[f'2027-{n:02}' for n in range(1,13)]
 def sums(n):
  return {k:sum(row[k] for row in months[:n]) for k in ('ventas_s','costo_ventas_s','utilidad_bruta_s')}
 base=sums(12)
 assert base['ventas_s']==D('220970')
 def project(q,sales,cost):
  done=sums(3*q)
  sf=sales/done['ventas_s']; cf=cost/done['costo_ventas_s']
  salehat=sales+(base['ventas_s']-done['ventas_s'])*sf
  costhat=cost+(base['costo_ventas_s']-done['costo_ventas_s'])*cf
  return {'acumulado_base':done,'acumulado_real_simulado':{'ventas_s':sales,'costo_ventas_s':cost},
  'factores':{'ventas':sf,'costo_ventas':cf},'proyeccion_anual':{'ventas_s':salehat,'costo_ventas_s':costhat,
    'utilidad_bruta_s':salehat-costhat,'margen_bruto':(salehat-costhat)/salehat}}
 records=[]
 for key,q,version,s,c in [
  ('2027-Q1-v1',1,1,'41040','30548.93924050633'),
  ('2027-Q1-v2',1,2,'43000','29000'),
  ('2027-Q2-v1',2,1,'96000','60200')]:
  records.append({'id_fixture':key,'anio':2027,'trimestre':q,'version_relativa':version,
   **project(q,D(s),D(c))})
 def cents(x): return x.quantize(D('.01'))
 assert [cents(records[0]['proyeccion_anual'][k]) for k in ('ventas_s','costo_ventas_s','utilidad_bruta_s')]==[D('198873'),D('146537.71'),D('52335.29')]
 def comparable(a,b):return a['anio']==b['anio'] and a['trimestre']==b['trimestre'] and a['version_relativa']!=b['version_relativa']
 same=records[:2];assert comparable(*same);assert not comparable(records[0],records[2]);assert not comparable(records[1],records[2])
 deltas={k:same[1]['proyeccion_anual'][k]-same[0]['proyeccion_anual'][k] for k in same[0]['proyeccion_anual']}
 anomalies=[
  {'id':'NEGATIVO','trimestre':2,'ventas_s':'-1','costo_ventas_s':'60200','motivo':'ventas acumuladas negativas'},
  {'id':'CXC_VENTAS_RETROCEDE','trimestre':2,'ventas_s':'42000','costo_ventas_s':'60200','motivo':'ventas Q2 menores que último Q1 vigente (43000)'},
  {'id':'COSTO_RETROCEDE','trimestre':2,'ventas_s':'96000','costo_ventas_s':'28999','motivo':'costo Q2 menor que último Q1 vigente (29000)'},
  {'id':'Q1_ROMPE_Q2_POSTERIOR','trimestre':1,'ventas_s':'97000','costo_ventas_s':'29000','motivo':'si se valida retrospectivamente, rebasa ventas del Q2 vigente (96000); requiere remediar o rechazar sin alterar versiones ya guardadas'}
 ]
 assert D(anomalies[0]['ventas_s'])<0
 assert D(anomalies[1]['ventas_s'])<D('43000') and D(anomalies[1]['ventas_s'])>D('41040')
 assert D(anomalies[2]['costo_ventas_s'])<D('29000')
 assert D(anomalies[3]['ventas_s'])>D('96000')
 # Downward correction v1 -> v2 is valid within a quarter; compare only against neighboring active closures.
 assert D('29000')<D('30548.93924050633')
 return {'source':{'file':'05_Carga.xlsx','sha256':GOLDEN,'release':'v0.1.0-piloto.2','synthetic':True},'periodos_base':[m['periodo'] for m in months],
  'tolerancia_absoluta_importe_s':'0.000001','base_anual':base,
  'base_acumulada_Q1':sums(3),'base_acumulada_Q2':sums(6),'revisiones':records,
  'migracion_respaldo_estable':{'archivo':'exact-rev2/RESPALDO_REV2_Q1_ORIGINAL.json','trimestre':1,'versiones_esperadas':1,'distinto_del_ejemplo_08':True,**project(1,D('42000'),D('30000'))},
  'comparaciones':[{'origen':'2027-Q1-v1','destino':'2027-Q1-v2','comparable':True,'delta_destino_menos_origen':deltas},
   {'origen':'2027-Q1-v2','destino':'2027-Q2-v1','comparable':False,'motivo':'distinto trimestre/corte acumulado'},
   {'origen':'2027-Q1-v2','destino':'2027-Q1-v2','comparable':False,'motivo':'misma revisión'}],
  'rechazos':anomalies}
if __name__=='__main__':
 with localcontext() as c:
  c.prec=45
  print(json.dumps(compute(Path(sys.argv[1] if len(sys.argv)>1 else DEFAULT)),indent=2,default=str,ensure_ascii=False))
