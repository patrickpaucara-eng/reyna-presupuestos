// Bounded OOXML subset. Read worksheets/strings only; reject formulas and ignore external/macro relationships.
const MAX_FILE=8*1024*1024,MAX_PART=2*1024*1024,MAX_ALL=14*1024*1024;
const NS_MAIN='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_DOCREL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PACKAGE='http://schemas.openxmlformats.org/package/2006/relationships';
const utf=new TextDecoder('utf-8',{fatal:true});
function xmlDecode(bytes,path){
 const source=utf.decode(bytes);
 if(/<!\s*(DOCTYPE|ENTITY)/i.test(source))fail('El Excel tiene una definición XML no permitida.');
 const doc=new DOMParser().parseFromString(source,'application/xml');
 if(doc.getElementsByTagName('parsererror').length)fail('Excel dañado: '+path);
 return doc;
}
const direct=(p,ns,name)=>Array.from(p.children).filter(n=>n.namespaceURI===ns&&n.localName===name);
const only=(p,ns,name)=>direct(p,ns,name)[0];
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let b=0;b<8;b++)i=(i>>>1)^((i&1)?0xedb88320:0);return i;});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=(c>>>8)^crcTable[(c^b)&255];return (c^0xffffffff)>>>0;}
async function unpack(bytes){
 if(bytes.length<22||bytes.length>MAX_FILE)fail('Se necesita un Excel .xlsx de hasta 8 MB.');
 const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u16=p=>dv.getUint16(p,true),u32=p=>dv.getUint32(p,true);
 let end=-1;
 for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){end=p;break;}
 if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))fail('El archivo no es un Excel .xlsx normal.');
 const count=u16(end+10),start=u32(end+16),cdEnd=start+u32(end+12);
 if(count<1||count>128||start<1||cdEnd!==end)fail('Excel: contenedor no compatible.');
 const files=new Map();let p=start,total=0;
 for(let i=0;i<count;i++){
  if(p+46>end||u32(p)!==0x02014b50)fail('Excel: índice ZIP inválido.');
  const flag=u16(p+8),method=u16(p+10),crc=u32(p+16),comp=u32(p+20),size=u32(p+24),n=u16(p+28),extra=u16(p+30),comment=u16(p+32),at=u32(p+42);
  total+=size;
  if(p+46+n+extra+comment>end||n>240||!n||(flag&1)||u16(p+34)||size>MAX_PART||total>MAX_ALL||!(method===0||method===8))fail('Excel: contenedor protegido, demasiado grande o con compresión no compatible.');
  const name=utf.decode(bytes.subarray(p+46,p+46+n));
  if(files.has(name)||/(?:^|\/)\.\.(?:\/|$)|\\|^\//.test(name)||at+30>start||u32(at)!==0x04034b50||u16(at+6)!==flag||u16(at+8)!==method)fail('Excel: entrada ZIP inválida.');
  const len=u16(at+26),data=at+30+len+u16(at+28);
  if(data+comp>start||utf.decode(bytes.subarray(at+30,at+30+len))!==name||(method===0&&comp!==size))fail('Excel: tamaños ZIP inválidos.');
  files.set(name,{method,crc,comp,size,data});p+=46+n+extra+comment;
 }
 if(p!==end)fail('Excel: índice ZIP incompleto.');
 return async function read(path,optional=false){
  const f=files.get(path);
  if(!f){if(optional)return null;fail('No se encontró '+path+' en el Excel.');}
  const blob=bytes.subarray(f.data,f.data+f.comp);
  let result=blob;
  if(f.method===8){
   let stream;try{stream=new DecompressionStream('deflate-raw');}catch{fail('Este navegador no abre Excel comprimidos. Usa una versión actual de Edge o Chrome.');}
   const reader=new Blob([blob]).stream().pipeThrough(stream).getReader();
   result=new Uint8Array(f.size);let consumed=0;
   try{for(;;){const {value,done}=await reader.read();if(done)break;if(consumed+value.length>f.size){await reader.cancel();fail('Excel: tamaño descomprimido inválido.');}result.set(value,consumed);consumed+=value.length;}}
   catch{fail('Excel: no se pudo descomprimir '+path+'.');}
   if(consumed!==f.size)fail('Excel: tamaño ZIP inválido.');
  }
  if(crc32(result)!==f.crc)fail('Excel: datos dañados en '+path+'.');
  return xmlDecode(result,path);
 };
}
function textRuns(node){
 return direct(node,NS_MAIN,'t').map(t=>t.textContent).join('')+direct(node,NS_MAIN,'r').map(r=>only(r,NS_MAIN,'t')?.textContent||'').join('');
}
function sheetRows(doc,name,strings){
 if(doc.documentElement.namespaceURI!==NS_MAIN||doc.documentElement.localName!=='worksheet')fail(name+': hoja no compatible.');
 const sheetData=only(doc.documentElement,NS_MAIN,'sheetData');
 if(!sheetData)fail(name+': hoja sin datos.');
 const rows=[];let next=1;
 for(const row of direct(sheetData,NS_MAIN,'row')){
  const r=Number(row.getAttribute('r')||next);
  if(!Number.isInteger(r)||r<next||r>241)fail(name+': máximo 240 filas más el encabezado y sin filas duplicadas.');
  next=r+1;
  while(rows.length<r)rows.push([]);
  let col=0;
  for(const cell of direct(row,NS_MAIN,'c')){
   if(only(cell,NS_MAIN,'f'))fail(name+' '+cell.getAttribute('r')+': pega los datos como valores; no se aceptan fórmulas.');
   const ref=cell.getAttribute('r');
   const match=ref?.match(/^([A-Z]{1,3})([1-9][0-9]*)$/);
   if(ref&&(!match||Number(match[2])!==r))fail(name+': referencia de celda inválida.');
   const ci=match?[...match[1]].reduce((acc,ch)=>acc*26+ch.charCodeAt(0)-64,0):col+1;
   if(ci<=col||ci>64)fail(name+': máximo 64 columnas y sin celdas duplicadas.');
   col=ci;
   const type=cell.getAttribute('t')||'n', val=only(cell,NS_MAIN,'v');
   let v=null;
   if(type==='inlineStr'){const inline=only(cell,NS_MAIN,'is');if(inline)v=textRuns(inline);}
   else if(val){
    const raw=val.textContent;
    if(type==='s'){const index=Number(raw);if(!/^\d+$/.test(raw)||index>=strings.length)fail(name+': texto de Excel inválido.');v=strings[index];}
    else if(type==='str')v=raw;
    else if(type==='n'&&raw.trim()&&Number.isFinite(Number(raw)))v=Number(raw);
    else fail(name+' '+ref+': valor no admitido. Usa números y texto.');
   }
   rows[r-1][ci-1]=v;
  }
 }
 return rows;
}
async function parseXlsx(file,requiredSheets=Object.keys(SCHEMA)){
 if(file.size>MAX_FILE)fail('Selecciona un Excel de hasta 8 MB.');
 const read=await unpack(new Uint8Array(await file.arrayBuffer()));
 const workbook=(await read('xl/workbook.xml')).documentElement;
 const rel=(await read('xl/_rels/workbook.xml.rels')).documentElement;
 if(workbook.namespaceURI!==NS_MAIN||workbook.localName!=='workbook'||rel.namespaceURI!==NS_PACKAGE||rel.localName!=='Relationships')fail('No se puede leer la estructura del Excel.');
 const rels=new Map();
 for(const r of direct(rel,NS_PACKAGE,'Relationship')){
  const id=r.getAttribute('Id');
  if(!id||rels.has(id))fail('Excel: relaciones inválidas.');
  if(r.getAttribute('TargetMode')!=='External')rels.set(id,{type:r.getAttribute('Type'),target:r.getAttribute('Target')});
 }
 const strDoc=await read('xl/sharedStrings.xml',true);
 const strings=strDoc?direct(strDoc.documentElement,NS_MAIN,'si').map(textRuns):[];
 if(strings.length>20000)fail('Excel: demasiadas cadenas de texto.');
 const sheetList=only(workbook,NS_MAIN,'sheets');
 if(!sheetList)fail('El Excel no tiene hojas.');
 const sheets=direct(sheetList,NS_MAIN,'sheet'), out={};
 for(const name of requiredSheets){
  const matching=sheets.filter(s=>s.getAttribute('name')===name);
  if(matching.length!==1)fail('Se necesita exactamente una hoja llamada '+name+'.');
  const r=rels.get(matching[0].getAttributeNS(NS_DOCREL,'id'));
  if(!r||r.type!==NS_DOCREL+'/worksheet'||typeof r.target!=='string')fail(name+': hoja no compatible.');
  const path=r.target.startsWith('/')?r.target.slice(1):'xl/'+r.target;
  if(!/^xl\/worksheets\/[A-Za-z0-9_-]+\.xml$/.test(path))fail(name+': ruta interna no permitida.');
  out[name]=sheetRows(await read(path),name,strings);
 }
 return out;
}
