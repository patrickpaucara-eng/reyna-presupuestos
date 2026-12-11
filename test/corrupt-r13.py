from zipfile import ZipFile, ZIP_DEFLATED
import sys,io,re
from xml.etree import ElementTree as E
from hashlib import sha256
xml='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
def find(sheet,ref):
 for cell in sheet.iter(f'{xml}c'):
  if cell.get('r')==ref:return cell.find(f'{xml}v') if cell.get('t','n')=='n' else cell.find(f'{xml}is/{xml}t')
 raise AssertionError(ref)
r=ZipFile(io.BytesIO(sys.stdin.buffer.read()))
kind=sys.argv[1]
entries={name:r.read(name) for name in r.namelist()}
n=lambda i:f'xl/worksheets/sheet{i}.xml'
def setcell(i,cell,text):
 s=E.fromstring(entries[n(i)]);t=find(s,cell);t.text=text
 entries[n(i)]=E.tostring(s,encoding='UTF-8',xml_declaration=True)
if kind=='snapshot':setcell(4,'E2','15001')
if kind=='hash':setcell(2,'E2','f'*64)
if kind=='identity':setcell(1,'D2','Otro caso')
if kind in ('byte','forged_source'):
 orig=find(E.fromstring(entries[n(3)]),'C2').text
 changed=('a' if orig[0]!='a' else 'b')+orig[1:]
 setcell(3,'C2',changed)
 if kind=='forged_source':
  h=sha256(bytes.fromhex(changed)).hexdigest()
  setcell(2,'E2',h);setcell(1,'J2',h)
with ZipFile(sys.stdout.buffer,'w',ZIP_DEFLATED) as w:
 for k,v in entries.items():w.writestr(k,v)
