from openpyxl import load_workbook
from hashlib import sha256
from pathlib import Path
import sys,json
p,*paths=sys.argv[1:]
w=load_workbook(p,read_only=True,data_only=True)
assert w.sheetnames==['Ficha','Archivos','Carga binaria','Plan y escenario','Cierres','Proyeccion','Desvios','Comparativos','Versiones']
parts={}
for k,n,b in list(w['Carga binaria'].values)[1:]: parts.setdefault(k,[]).append((n,b))
embed={}
for k,name,size,count,digest in list(w['Archivos'].values)[1:]:
 blocks=parts[k]
 assert [i for i,_ in blocks]==list(range(1,count+1))
 b=bytes.fromhex(''.join(x for _,x in blocks));assert len(b)==size and sha256(b).hexdigest()==digest;embed[k]=b
for key,src in zip(['PLAN','Q1','Q2','Q3','Q4'],paths,strict=True):assert embed[key]==Path(src).read_bytes(),key
assert json.loads(embed['ESTADO'])['cutoff']=='2027-12'
a=[r for r in w['Cierres'].values if len(r)>1 and r[0] and r[1]=='CIERRE SINTÉTICO']
assert len(a)==12 and a[-1][0]=='2027-12'
print('R13 T4 XLSX abierto: nueve hojas, cinco originales comparados byte a byte, doce meses cerrados.')
