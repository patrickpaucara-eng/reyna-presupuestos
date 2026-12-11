from openpyxl import load_workbook
from pathlib import Path
from hashlib import sha256
import json,sys
w=load_workbook(sys.argv[1],data_only=True,read_only=True)
assert w.sheetnames==['Ficha','Archivos','Carga binaria','Plan y escenario','Cierres','Proyeccion','Desvios','Comparativos','Versiones']
parts={}
for k,n,b in list(w['Carga binaria'].values)[1:]: parts.setdefault(k,[]).append((n,b))
embedded={}
for k,n,size,count,digest in list(w['Archivos'].values)[1:]:
 p=parts[k]; assert [i for i,_ in p]==list(range(1,count+1))
 b=bytes.fromhex(''.join(x for _,x in p)); assert size==len(b) and sha256(b).hexdigest()==digest; embedded[k]=b
assert embedded['PLAN']==Path(sys.argv[2]).read_bytes()
t=list(w['Plan y escenario'].values)
assert len(t)==25
for tag,profit,cash in [('PLAN BASE',51459.73,52021.10),('ESCENARIO',43725.78,44588.37)]:
 sel=[dict(zip(t[0],r)) for r in t[1:] if r[1]==tag]
 assert len(sel)==12,(tag,[r[1] for r in t[1:]])
 keys=t[0];m=next(k for k in keys if k.startswith('Utilidad neta')); c=next(k for k in keys if k.startswith('Caja final'))
 assert abs(sum(r[m] for r in sel)-profit)<.0051 and abs(sel[-1][c]-cash)<.0051
print('Maestro R15 reabierto: 9 hojas, 24 filas en las dos series, Excel 05 original byte a byte y escenario -5% confirmado.')
