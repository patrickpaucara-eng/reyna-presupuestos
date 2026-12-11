from pathlib import Path
import hashlib,json
here=Path(__file__).resolve().parent
src=here/'src'
out=here/'dist'/'Presupuestos.html'
out.parent.mkdir(exist_ok=True)
def content(name): return (src/name).read_text(encoding='utf-8')
fixture=json.dumps(json.loads(content('demo.json')),ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
html=content('shell.html').replace('/* CSS */',content('style.css')).replace('/* JAVASCRIPT */','\n'.join(content(p) for p in ('engine.js','xlsx.js','export.js','ui.js','r06.js','r07.js','r08.js','r10q_close.js','r10-abc.js','r13-master.js','r15-guide.js','r16-preview.js','r19-receive.js','r212-examples.js')))
html=html.replace('/* DEMO_JSON */ null',fixture)
example=(here/'excel'/'05_Carga.xlsx').read_bytes()
if hashlib.sha256(example).hexdigest()!='7c3b30b4976c3a65d568f02548248bdbb2ad6d2f295526d3dda6d866cc33a59a':
 raise ValueError('No se puede integrar un ejemplo distinto del Excel 05 validado.')
if html.count('__R15_DEMO_XLSX_HEX__')!=1:
 raise ValueError('Falta el anclaje único de la fuente Excel integrada.')
html=html.replace('__R15_DEMO_XLSX_HEX__',example.hex())
for token,source,expected in (
 ('__R212_Q1__','fixtures_r10q/CIERRE_T1.xlsx','bea8190e4fd190a93d8327ad4d2645e3b93a86bb74ece1c96f67735d3eb2730f'),
 ('__R212_COST__','contrato_r19/R19_02_CIF_CORTE_MAS_100.xlsx','25dd41bdfb08b422ee47538d2aacb1856fd03c438965978528a02b2bda4bdb63'),
):
 data=(here/source).read_bytes()
 if hashlib.sha256(data).hexdigest()!=expected or html.count(token)!=1:
  raise ValueError('El original de demostración no coincide: '+source)
 html=html.replace(token,data.hex())
out.write_text(html,encoding='utf-8')
print(out)
