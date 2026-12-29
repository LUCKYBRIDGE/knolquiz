// node scripts/render-medalists.mjs <hub>/games/knol-jump/assets/pixels
// Build indexed PNGs from the same palette and front poses as the profile editor.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writeFileSync} from 'node:fs';
import {crc32,deflateSync} from 'node:zlib';
import {medalCenters} from '../public/together/award-art.js';
const source = file=>pathToFileURL(resolve(process.argv[2],file));
await import(source('format.js'));
const {heroes}=await import(source('heroes.js'));
const {alphabet,palette,unpack,width:w,height:h}=globalThis.KnolPixels;
const costumes = {
  sejong: ['R','T','f','6','p','q'],
  leesunsin: ['g','4','T','M','I','J'],
  heonanseolheon: ['9','a','b','u','q','s'],
};

function pose(name, frame) {
  const src=unpack('~'+heroes[name].poses.front);
  const [dark,cloth,light,cuff,skin,shine]=costumes[name];
  const pixels=Array(w*h).fill('.');
  const ink=(x,y,c)=>{if(x>=0&&x<w&&y>=0&&y<h)pixels[y*w+x]=c};
  // A round brush along a segment, with tapered sleeve width.
  function stroke([a,b],[c,d],r,s,color) {
    const dx=c-a,dy=d-b;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
      if((a+t*dx-x)**2+(b+t*dy-y)**2<=(r+(s-r)*t)**2)ink(x,y,color);
    }
  }
  const shift=([x,y],dx,dy)=>[x+dx,y+dy];
  function sleeve(a,b,r,s) {
    stroke(a,b,r+2,s+2,'h');
    stroke(a,b,r,s,dark);
    stroke(shift(a,0,-2),shift(b,0,-2),r-2,s-2,cloth);
    stroke(shift(a,0,1-r),shift(b,0,1-s),1,1,light);
  }
  function hand(point,side) {
    function bar(x,y,u,v,r,color){
      stroke(shift(point,side*x,y),shift(point,side*u,v),r,r,color);
    }
    bar(-3,0,3,0,6,'h');
    bar(-3,0,3,0,4,'m');
    bar(-3,-1,3,-1,3,skin);
    for(const x of [-3,0,3])bar(x,-3,x,-1,1,shine);
    bar(-5,1,-3,2,3,'3');
    bar(-5,0,-3,1,2,skin);
  }
  const [mx,my]=medalCenters[frame];
  for(const side of [-1,1]){
    const shoulder=[64+side*19,94];
    const elbow=frame?[64+side*37,72]:[64+side*26,118];
    const fist=frame?(side===1?[mx,my+15]:frame===1?[13,43]:[13,24]):[64+side*16,121];
    const wrist=shift(fist,0,10);
    sleeve(shoulder,elbow,10,9);
    if(frame){
      sleeve(elbow,wrist,9,11);
      stroke(shift(wrist,0,-1),shift(wrist,0,-4),11,10,'h');
      stroke(shift(wrist,0,-1),shift(wrist,0,-4),9,9,cuff);
      stroke(shift(wrist,-7,-3),shift(wrist,7,-3),1,1,name==='heonanseolheon'?'t':'E');
      hand(fist,side);
    }
  }
  // Retain the original head, embroidery and hem. Omit old sleeves and sword.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const dist=Math.abs(x-63.5);
    let color=src[y*w+x];
    const poet=name==='heonanseolheon';
    const end=poet?128:name==='leesunsin'?156:145;
    if(y>=82&&y<end) {
      const limit=18+Math.max(0,y-118)*(poet?.86:.22);
      if(dist>limit)continue;
      if(dist>limit-2)color='h';
    }
    if(poet&&y>=115&&y<133&&dist<21){
      const fold=Math.round(8-(y-115)*.42);
      color=dist>=17?'9':x<64?'a':'_';
      if(Math.abs(x-54-fold)<2)color='9';
      if(x>=64&&x<=67)color='9';
      if(x>=53&&x<=57)color=x===53?'h':'4';
      if(y===130||y===131)color='M';
    }
    if(color!=='.')ink(x,y,color);
  }
  if(frame) {
    // The ends of the moustache stay visible around the smile.
    const top=name==='heonanseolheon'?71:73;
    const smile=['h111111h','.hRRRRh.','..hffh..','...hh...'];
    smile.forEach((line,i)=>[...line].forEach((c,x)=>{if(c!=='.')ink(60+x,top+i,c)}));
    hand(frame===1?[13,43]:[13,24],-1);
  }
  if(!frame){
    for(const side of [-1,1]){
      const at=(x,y)=>[64+side*x,y];
      sleeve(at(26,117),at(23,122),9,10);
      stroke(at(21,117),at(20,126),5,5,'h');
      stroke(at(21,117),at(20,126),3,3,cuff);
      hand(at(15,121),side);
    }
  }
  return pixels.map(c=>alphabet.indexOf(c));
}

function int(n){const b=Buffer.alloc(4); b.writeUInt32BE(n); return b}
function chunk(type,bytes){
  const data=Buffer.concat([Buffer.from(type),Buffer.from(bytes)]);
  return Buffer.concat([int(bytes.length),data,int(crc32(data))]);
}
const rows=Object.keys(costumes).map(name=>medalCenters.map((_,i)=>pose(name,i)));
const scanlines=[];
for(const row of rows)for(let y=0;y<h;y++)scanlines.push(0,...row.flatMap(f=>f.slice(y*w,y*w+w)));
writeFileSync(new URL('../public/together/medalists.png',import.meta.url),Buffer.concat([
  Buffer.from('89504e470d0a1a0a','hex'),
  chunk('IHDR',[...int(w*3),...int(h*3),8,3,0,0,0]),
  chunk('PLTE',Buffer.from(palette.map(c=>c||'000000').join(''),'hex')),
  chunk('tRNS',[0]),chunk('IDAT',deflateSync(Buffer.from(scanlines))),chunk('IEND',[])
]));
