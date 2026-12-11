from pathlib import Path
import json
here=Path(__file__).resolve().parent
src=here/'src'
out=here/'dist'/'Presupuestos.html'
out.parent.mkdir(exist_ok=True)
def content(name): return (src/name).read_text(encoding='utf-8')
fixture=json.dumps(json.loads(content('demo.json')),ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
html=content('shell.html').replace('/* CSS */',content('style.css')).replace('/* JAVASCRIPT */','\n'.join(content(p) for p in ('engine.js','xlsx.js','export.js','ui.js','r06.js','r07.js','r08.js','r10q_close.js','r10-abc.js','r13-master.js')))
html=html.replace('/* DEMO_JSON */ null',fixture)
out.write_text(html,encoding='utf-8')
print(out)
