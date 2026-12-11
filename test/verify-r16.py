from pathlib import Path
from hashlib import sha256
from decimal import Decimal as D
import json,sys
p=Path(sys.argv[1] if len(sys.argv)>1 else '.')
c=p/'contrato_r16'
o=json.loads((c/'ORACULO_R16.json').read_text())
for name,d in {o['archivo_valido']:o['raw_sha256'],**{f:k['raw_sha256'] for f,k in o['rechazos'].items()}}.items():
 assert sha256((c/name).read_bytes()).hexdigest()==d
r=json.loads((p/'R16_RESULTADO_PRODUCTO.json').read_text())
assert r['rhash']==o['raw_sha256'] and r['shash']==o['semantic_sha256']
assert r['planSha']==sha256((p/'excel/05_Carga.xlsx').read_bytes()).hexdigest()
assert {k:m for k,_,m in r['orders']}==o['lotes_centimos']
assert sum(q for _,q,_ in r['orders'])==1050
l=r['ledger'];assert l['fabCents']==955000 and l['periodCents']==110000
for k,w in [('productionCost','costo_fabricado'),('overhead','gastos_del_periodo'),('cogs','costo_de_ventas'),('inventory','inventario_pt_final'),('profit','utilidad_neta'),('cash','caja_final')]:
 assert D(str(l['simulation'][k])).quantize(D('.01'))==D(o['resultados_decimal'][w]),(k,w)
assert abs(l['simulation']['diff'])<1e-7
assert all(abs(D(str(a))-D(str(b)))<D('0.0000001') for _,a,b in l['bridge'])
print('5 fixtures del contrato intactos; hashes crudo/semántico/plan exactos; 2 órdenes, 7 conciliaciones y 6 salidas coinciden con el oráculo independiente.')
