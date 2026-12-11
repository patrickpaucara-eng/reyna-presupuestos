from pathlib import Path
import hashlib,json
here=Path(__file__).resolve().parent
src=here/'src'
out=here/'dist'/'Presupuestos.html'
out.parent.mkdir(exist_ok=True)
def content(name): return (src/name).read_text(encoding='utf-8')
fixture=json.dumps(json.loads(content('demo.json')),ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
html=content('shell.html').replace('/* CSS */',content('style.css')).replace('/* JAVASCRIPT */','\n'.join(content(p) for p in ('engine.js','xlsx.js','export.js','ui.js','r06.js','r07.js','r08.js','r10q_close.js','r10-abc.js','r13-master.js','r15-guide.js','r16-preview.js','r19-receive.js')))
html=html.replace('/* DEMO_JSON */ null',fixture)
example=(here/'excel'/'05_Carga.xlsx').read_bytes()
if hashlib.sha256(example).hexdigest()!='7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a':
 raise ValueError('No se puede integrar un ejemplo distinto del Excel 05 validado.')
if html.count('__R15_DEMO_XLSX_HEX__')!=1:
 raise ValueError('Falta el anclaje único de la fuente Excel integrada.')
html=html.replace('__R15_DEMO_XLSX_HEX__',example.hex())
out.write_text(html,encoding='utf-8')
print(out)
