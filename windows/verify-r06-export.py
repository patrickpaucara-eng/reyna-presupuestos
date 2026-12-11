from openpyxl import load_workbook
from decimal import Decimal as D
import json,sys
xlsx,actual_file,expected_file=sys.argv[1:]
actual=json.load(open(actual_file,encoding='utf-8'),parse_float=D,parse_int=D)
expected=json.load(open(expected_file,encoding='utf-8'),parse_float=D,parse_int=D)
assert actual['format']=='reyna-resultado-r06' and actual['cutoff']=='2027-03'
assert actual['base_sha256']=='7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a'
n=0
for k in ('base','revised'):
 assert len(actual[k])==len(expected[k])==12
 for i,(a,e) in enumerate(zip(actual[k],expected[k])):
  assert set(a)==set(e)
  for key in a:
   if key in ('period','origin'):assert a[key]==e[key]
   else:
    assert a[key]==D(str(e[key])),(k,i,key,a[key],e[key])
    n+=1
assert n==648
wb=load_workbook(xlsx,data_only=True)
assert wb.sheetnames==['Ficha','Resultados','Caja','Balance']
meta=dict(list(wb['Ficha'].values)[1:])
assert meta['Corte']=='2027-03' and meta['Huella Excel plan']==actual['base_sha256']
groups={'Resultados':['sales','cogs','gross','admin','selling','finance','pretax','tax','profit'],'Caja':['openingCash','collections','supplier','labor','cifCash','operations','capex','cash'],'Balance':['fixed','ar','ap','debt','equity','units','inventory','assets','liabEquity','gap']}
m=0
for sheet,names in groups.items():
 table=list(wb[sheet].values)[1:]
 assert len(table)==12*len(names)
 for i in range(12):
  for j,key in enumerate(names):
   row=table[i*len(names)+j]
   assert row[0]==actual['base'][i]['period']
   assert row[1]==('Cierre sintético T1' if i<3 else 'Pronóstico desde cierre')
   b=D(str(row[4])); a=D(str(row[5])); dx=D(str(row[6]))
   assert b==D(str(expected['base'][i][key])) and a==D(str(expected['revised'][i][key])),(sheet,i,key,row)
   assert dx==a-b
   m+=1
assert m==324
print('PASS: downloaded browser Excel reopened in openpyxl: 4 tabs, 324 matching data rows; browser JSON: 648 exact values against independent oracle.')
