// Small, deterministic stored ZIP writer for generated OOXML. No interpretation of external input as code/formulas.
const enc=new TextEncoder();
const esc=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const xmlRoot='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function storedZip(entries){
 const locals=[],central=[];
 let position=0;
 function buf(n){const bytes=new Uint8Array(n);return [bytes,new DataView(bytes.buffer)];}
 for(const [path,content] of entries){
  const name=enc.encode(path),data=enc.encode(content),crc=crc32(data);
  const [local,l]=buf(30+name.length);local.set(name,30);
  l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);
  l.setUint32(14,crc,true);l.setUint32(18,data.length,true);l.setUint32(22,data.length,true);l.setUint16(26,name.length,true);
  const [header,h]=buf(46+name.length);header.set(name,46);
  h.setUint32(0,0x02014b50,true);h.setUint16(4,20,true);h.setUint16(6,20,true);h.setUint16(8,0x800,true);h.setUint16(14,33,true);
  h.setUint32(16,crc,true);h.setUint32(20,data.length,true);h.setUint32(24,data.length,true);h.setUint16(28,name.length,true);h.setUint32(42,position,true);
  locals.push(local,data);central.push(header);position+=local.length+data.length;
 }
 const [end,e]=buf(22);
 e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);
 e.setUint32(12,central.reduce((n,b)=>n+b.length,0),true);e.setUint32(16,position,true);
 return new Blob([...locals,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function excelColumn(n){let result='';for(n++;n>0;n=Math.floor((n-1)/26))result=String.fromCharCode(65+(n-1)%26)+result;return result;}
function excelBook(sheets){
 const paths=sheets.map((_,i)=>'xl/worksheets/sheet'+(i+1)+'.xml');
 const wbType='application/vnd.openxmlformats-officedocument.spreadsheetml.';
 const entries=[
  ['[Content_Types].xml',xmlRoot+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+wbType+'sheet.main+xml"/>'+paths.map(p=>'<Override PartName="/'+p+'" ContentType="'+wbType+'worksheet+xml"/>').join('')+'</Types>'],
  ['_rels/.rels',xmlRoot+'<Relationships xmlns="'+NS_PACKAGE+'"><Relationship Id="rId1" Type="'+NS_DOCREL+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
  ['xl/_rels/workbook.xml.rels',xmlRoot+'<Relationships xmlns="'+NS_PACKAGE+'">'+paths.map((p,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+NS_DOCREL+'/worksheet" Target="'+p.slice(3)+'"/>').join('')+'</Relationships>'],
  ['xl/workbook.xml',xmlRoot+'<workbook xmlns="'+NS_MAIN+'" xmlns:r="'+NS_DOCREL+'"><sheets>'+sheets.map(([name],i)=>'<sheet name="'+esc(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>']
 ];
 for(let i=0;i<sheets.length;i++){
  const rows=sheets[i][1].map((r,j)=>'<row r="'+(j+1)+'">'+r.map((v,k)=>{
   const ref=excelColumn(k)+(j+1);
   if(v===null||v===undefined)return '';
   if(typeof v==='number'&&Number.isFinite(v))return '<c r="'+ref+'"><v>'+v+'</v></c>';
   return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>';
  }).join('')+'</row>').join('');
  entries.push([paths[i],xmlRoot+'<worksheet xmlns="'+NS_MAIN+'"><sheetData>'+rows+'</sheetData></worksheet>']);
 }
 return storedZip(entries);
}
