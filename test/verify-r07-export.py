from decimal import Decimal as D
from openpyxl import load_workbook
import sys, io
src=sys.argv[1] if len(sys.argv)>1 else io.BytesIO(sys.stdin.buffer.read())
w=load_workbook(src,read_only=True,data_only=True)
assert w.sheetnames==['Ficha','Trazabilidad','Lotes','Conciliacion']
assert dict(w['Ficha'].values)['Periodo']=='2027-01'
A,B=D(577),D(473)
near=lambda u,v:abs(D(str(u))-D(v))<D('.0000001')
pools=[('CIF-COR','minuto',1000,120,80),('CIF-ARM','minuto',1000,70,130),('CIF-DEP','unidad',200,A,B),('G-ADM','documento',700,7,3),('G-VTA','pedido',300,3,7),('G-FIN','PEN-día',100,3500,2500)]
calc=[]
for r,(key,unit,v,d1,d2) in zip(list(w['Trazabilidad'].values)[1:],pools,strict=True):
    k,center,origin,title,kind,driver,cost,a,b,total,rate,pa,pb,gap=r
    assert k==key and center and origin.startswith('Plan.') and title and driver==unit and kind==('CIF de fabricación' if key.startswith('CIF') else 'Gasto del período')
    n,m,t=D(d1),D(d2),D(v)
    split=(t*n/(n+m),t*m/(n+m))
    assert all(near(x,y) for x,y in zip([cost,a,b,total,rate,pa,pb,gap],[t,n,m,n+m,t/(n+m),*split,0],strict=True)),r
    calc.append(split)
totA=A*7+sum(p[0] for p in calc[:3]);totB=B*7+sum(p[1] for p in calc[:3]);a_exp=sum(p[0] for p in calc[3:]);b_exp=sum(p[1] for p in calc[3:])
for row,unit,i,total,other in zip(list(w['Lotes'].values)[1:],[A,B],range(2),[totA,totB],[a_exp,b_exp],strict=True):
    assert row[0]=='AB'[i]
    expected=[unit,unit*5,unit*2,total-unit*7,total,total/unit,*(p[i] for p in calc[3:]),other,total+other]
    assert all(near(x,y) for x,y in zip(row[1:],expected,strict=True)),row
inventory=(D(400)+totA+totB)/D(1100)*100
cogs=inventory*10
profit=(D(15000)-cogs-(a_exp+b_exp))*D('.7')
checks=[2200,9550,1100,10650,0,0,0,inventory,cogs,profit]
assert all(near(r[1],v) for r,v in zip(list(w['Conciliacion'].values)[1:],checks,strict=True))
print('Validado por Decimal: 6 bolsas, 2 lotes, 10 conciliaciones, separación contable y valores XLSX.')
