from zipfile import ZipFile,ZIP_DEFLATED
from xml.etree import ElementTree as E
import io,sys
f=ZipFile(io.BytesIO(sys.stdin.buffer.read()))
files={k:f.read(k) for k in f.namelist()}
m=sys.argv[1]
main='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
ns='{http://schemas.openxmlformats.org/package/2006/relationships}'
def update(name,call):
 root=E.fromstring(files[name]);call(root)
 files[name]=E.tostring(root,encoding='UTF-8',xml_declaration=True)
if m=='hidden':
 update('xl/workbook.xml',lambda s:s.find(main+'sheets/' +main+'sheet').set('state','hidden'))
if m=='extra':
 def change(s):E.SubElement(s.find(main+'sheets'),main+'sheet',{'name':'Fuera','sheetId':'4','{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id':'unused'})
 update('xl/workbook.xml',change)
if m=='formula':
 def change(s):
  c=next(c for c in s.iter(main+'c') if c.get('r')=='F2');E.SubElement(c,main+'f').text='288500'
 update('xl/worksheets/sheet3.xml',change)
if m=='external':
 update('_rels/.rels',lambda s:E.SubElement(s,ns+'Relationship',{'Id':'rIdTest','Type':'urn:dummy','Target':'urn:test:never-open','TargetMode':'External'}))
if m=='mismatch_total':
 def change(s):
  c=next(c for c in s.iter(main+'c') if c.get('r')=='D2');c.find(main+'v').text='576'
 update('xl/worksheets/sheet2.xml',change)
output = io.BytesIO()
with ZipFile(output,'w',ZIP_DEFLATED) as z:
 for k,v in files.items():z.writestr(k,v)
sys.stdout.buffer.write(output.getvalue())
