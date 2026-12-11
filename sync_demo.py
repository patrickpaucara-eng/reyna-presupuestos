"""Read the independently prepared synthetic workbook and update the checked-in demo fixture.
Requires openpyxl only for syncing (not building or running)."""
from pathlib import Path
import argparse, hashlib, json
import openpyxl
parser=argparse.ArgumentParser()
parser.add_argument("workbook",type=Path,nargs="?",default=Path(__file__).resolve().parent.parent/'excel'/'05_Carga.xlsx')
args=parser.parse_args()
book=openpyxl.load_workbook(args.workbook,read_only=True,data_only=False,keep_links=False)
names=('Empresa','Plan','Historico','Apertura','Politicas')
rows={}
for name in names:
    result=[]
    for row in book[name].iter_rows():
        if any(c.data_type=='f' for c in row): raise ValueError(f'Unexpected formula in {name}')
        values=[c.value for c in row]
        while values and values[-1] is None: values.pop()
        if values: result.append(values)
    rows[name]=result
out=Path(__file__).resolve().parent/'src'/'demo.json'
out.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('Workbook SHA-256',hashlib.sha256(args.workbook.read_bytes()).hexdigest())
