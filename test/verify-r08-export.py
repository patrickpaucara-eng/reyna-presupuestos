from decimal import Decimal
from openpyxl import load_workbook
from pathlib import Path
from itertools import groupby
import io,json,sys
src=sys.argv[1] if len(sys.argv)>1 else io.BytesIO(sys.stdin.buffer.read())
oracle=(Path(__file__).resolve().parent.parent/'R08_ESPERADOS.json')
d=json.loads(oracle.read_text())
b=load_workbook(src,read_only=True,data_only=True)
assert b.sheetnames==['Ficha','Escenarios','DuPont','Puente','Politicas']
meta=dict(b['Ficha'].values)
def near(x,y):
    assert x is not None and abs(Decimal(str(x))-Decimal(y))<Decimal('.0000001'), (x,y)
assert meta['Modo']=='Simulación determinista, sin probabilidades de ocurrencia ni aprobación'
assert 'No elevar ningún escenario' in meta['Recomendación condicionada']
near(meta['Margen mínimo (fracción)'],d['rules']['margen_minimo'])
near(meta['Tope CIF mensual S/'],d['rules']['cif_max_s'])
annual={x['case']:x for x in d['cases'] if x['scope']=='Año'}
num=0
for row in list(b['Escenarios'].values)[1:]:
    c=annual[row[0]]
    for idx,k in [(4,'sales'),(5,'profit'),(6,'margin'),(7,'cash'),(8,'min_cash')]:
        near(row[idx],c[k]);num+=1
    assert row[9]==c['min_period'] and row[10]==len(c['margin_months']) and row[12]==len(c['cif_months'])
    assert row[13]==0 and row[14]==0 and row[15]=='No elevar'
    assert all(m in row[16] for m in c['cif_months'])
for row in list(b['DuPont'].values)[1:]:
    c=annual[row[0]]
    for idx,k in enumerate(['avg_assets','avg_equity','margin','turnover','multiplier','roe','roe','check'],start=1):
        near(row[idx],c[k]);num+=1
expected={(x['case'],x['driver']):x for x in d['bridge'] if x['scope']=='Año'}
for name, rows in groupby(list(b['Puente'].values)[1:],key=lambda x:x[0]):
    bridge=list(rows)
    assert [r[1] for r in bridge]==['Base','Volumen','Precio','Materia prima','Diferencia de conciliación']
    for r in bridge[1:-1]:
        for i,k in [(5,'sales'),(6,'profit'),(7,'cash')]:
            near(r[i],expected[name,r[1]][k]);num+=1
    for i in range(5,8):
        near(bridge[-1][i],0);num+=1
    for i,k in [(2,'sales'),(3,'profit'),(4,'cash')]:
        near(bridge[-2][i],annual[name][k]);num+=1
months=list(b['Politicas'].values)[1:]
assert len(months)==36
jans={x['case']:x for x in d['cases'] if x['scope']=='Enero'}
for row in months:
    name,m=row[:2]; c=annual[name]
    assert ('Margen inferior' in row[-1])==(m in c['margin_months'])
    assert ('CIF superior' in row[-1])==(m in c['cif_months'])
    assert ('Caja final negativa' in row[-1])==(m in c['cash_months'])
    near(row[7],d['rules']['margen_minimo']);near(row[10],d['rules']['cif_max_s']);num+=2
    if m.endswith('-01'):
        for idx,k in [(4,'sales'),(5,'profit'),(6,'margin'),(12,'cash')]:
            near(row[idx],jans[name][k]);num+=1
assert num==168, num
print(f'{num} cifras comparadas (Decimal), más banderas de los 36 meses; nada de probabilidades ni aprobación.')
