from hashlib import sha256
from openpyxl import load_workbook
from zipfile import ZipFile
import io,sys
src=io.BytesIO(sys.stdin.buffer.read())
assert ZipFile(src).testzip() is None
w=load_workbook(src,data_only=True,read_only=True)
assert w.sheetnames==['Ficha','Archivos','Carga binaria','Plan y escenario','Cierres','Proyeccion','Desvios','Comparativos','Versiones']
manifest=list(w['Archivos'].values)[1:]; parts=list(w['Carga binaria'].values)[1:]
bufs={}
for i,n,b in parts:bufs.setdefault(i,[]).append((n,b))
m={}
for i,name,size,count,sha in manifest:
 blocks=bufs[i]
 assert len(blocks)==count and list(n for n,_ in blocks)==list(range(1,count+1))
 data=bytes.fromhex(''.join(s for _,s in blocks))
 assert len(data)==size and sha256(data).hexdigest()==sha
 m[i]=data
for k,p in zip(['PLAN','Q1','Q2','T1_R06'],[sys.argv[1],sys.argv[2],sys.argv[3],sys.argv[2]]):
 assert m[k]==open(p,'rb').read(),k
import json
state=json.loads(m['ESTADO'])
assert state['cutoff']=='2027-06' and state['compare']==['V001','V002']
assert state['rates']=={'units':4,'price':2,'material':3}
assert state['varianceMonth']=='5'
p=list(w['Plan y escenario'].values)
assert p[1][0:2]==('2027-01','PLAN BASE') and len(p)==25
clos=list(w['Cierres'].values)
data=[r for r in clos if len(r)>1 and r[0] and r[1] in ['CIERRE SINTÉTICO','PRONÓSTICO']]
assert len(data)==12 and sum(r[1]=='CIERRE SINTÉTICO' for r in data)==6
ds=list(w['Desvios'].values)
assert sum(r[3]=='N/D' for r in ds)==72
assert len(list(w['Proyeccion'].values))==4
print('Maestro reabierto: 9 hojas; 4 fuentes comparadas byte a byte; seis meses de cierre y 72 rubros futuros N/D.')
