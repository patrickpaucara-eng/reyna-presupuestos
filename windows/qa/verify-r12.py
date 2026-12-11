from openpyxl import load_workbook
import sys
w=load_workbook(sys.argv[1],data_only=True)
assert w.sheetnames==['Ficha','Meses','Tres años','Desvios rubros','Historico','Ref historica unitaria','Cortes']
lines=list(w['Meses'].values); h=lines[0]
line=next(r for r in lines[1:] if r[0]=='2027-04' and r[1]=='Revisado')
assert line[2]=='PROYECCION_DESDE_CIERRE' and abs(line[h.index('Caja final')]-10947.59)<.001
b=next(r for r in list(w['Desvios rubros'].values)[1:] if r[0]=='2027-04' and r[2]==2170)
assert b[3:]==('N/D','N/D','N/D')
print('R12 Excel B abierto: abril proyectado S/10,947.59; realizado y desviación N/D. 7 hojas.')
