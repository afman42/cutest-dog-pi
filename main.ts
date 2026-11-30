// A hand-painted, deterministic puppy portrait. Run with: node main.ts
// All geometry, rasterization, RGB pixels, and PNG chunks are authored here.
const fs = require('node:fs');
const zlib = require('node:zlib');
const W = 1024, H = 1024, SCALE = 2, SW = W * SCALE, SH = H * SCALE;
const pixels = new Uint8ClampedArray(SW * SH * 3);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * clamp(t));
const rgb = (hex) => hex.match(/[a-f\d]{2}/gi).map(v => parseInt(v, 16));
let transform = null;
const point = (x, y) => transform ? [512 + (x - 512) * transform.c - (y - 470) * transform.s, 470 + (x - 512) * transform.s + (y - 470) * transform.c] : [x, y];
const unpoint = (x, y) => transform ? [512 + (x - 512) * transform.c + (y - 470) * transform.s, 470 - (x - 512) * transform.s + (y - 470) * transform.c] : [x, y];
function blend(x, y, color, alpha = 1) {
  const k = (y * SW + x) * 3;
  for (let c = 0; c < 3; c++) pixels[k + c] += (color[c] - pixels[k + c]) * alpha;
}
function polygon(local, paint, opacity = 1) {
  const pts = local.map(p => point(p[0], p[1]));
  const ymin = Math.max(0, Math.floor(Math.min(...pts.map(p => p[1])) * SCALE));
  const ymax = Math.min(SH - 1, Math.ceil(Math.max(...pts.map(p => p[1])) * SCALE));
  for (let iy = ymin; iy <= ymax; iy++) {
    const y = (iy + 0.5) / SCALE, hits = [];
    for (let j = 0, k = pts.length - 1; j < pts.length; k = j++) {
      const a = pts[k], b = pts[j];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) hits.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
    }
    hits.sort((a, b) => a - b);
    for (let h = 0; h + 1 < hits.length; h += 2) {
      const start = Math.max(0, Math.ceil(hits[h] * SCALE - 0.5));
      const end = Math.min(SW - 1, Math.floor(hits[h + 1] * SCALE - 0.5));
      for (let ix = start; ix <= end; ix++) {
        const p = unpoint((ix + 0.5) / SCALE, y);
        blend(ix, iy, typeof paint === 'function' ? paint(p[0], p[1]) : paint, opacity);
      }
    }
  }
}
function pathPoints(data) {
  const tokens = data.match(/[MLCQZ]|-?\d*\.?\d+/g);
  const pts = []; let at = 0, x = 0, y = 0, command = '';
  const n = () => Number(tokens[at++]);
  while (at < tokens.length) {
    if (/^[A-Z]$/.test(tokens[at])) command = tokens[at++];
    if (command === 'Z') { command = ''; continue; }
    if (command === 'M' || command === 'L') {
      x = n(); y = n(); pts.push([x, y]); if (command === 'M') command = 'L';
    } else if (command === 'C') {
      const x0 = x, y0 = y, a = n(), b = n(), c = n(), d = n(), ex = n(), ey = n();
      const steps = Math.max(8, Math.ceil((Math.hypot(a-x,b-y)+Math.hypot(c-a,d-b)+Math.hypot(ex-c,ey-d))/6));
      for (let i=1;i<=steps;i++) { const t=i/steps,u=1-t; pts.push([u*u*u*x0+3*u*u*t*a+3*u*t*t*c+t*t*t*ex,u*u*u*y0+3*u*u*t*b+3*u*t*t*d+t*t*t*ey]); }
      x=ex;y=ey;
    } else if (command === 'Q') {
      const x0=x,y0=y,a=n(),b=n(),ex=n(),ey=n();
      for(let i=1;i<=24;i++){const t=i/24,u=1-t;pts.push([u*u*x0+2*u*t*a+t*t*ex,u*u*y0+2*u*t*b+t*t*ey]);} x=ex;y=ey;
    } else throw new Error('Unsupported path command');
  }
  return pts;
}
const shape = (data, paint, alpha = 1) => polygon(pathPoints(data), paint, alpha);
function ellipse(cx, cy, rx, ry, paint, angle = 0, alpha = 1) {
  const pts = [], c = Math.cos(angle), s = Math.sin(angle);
  for(let i=0;i<128;i++){const t=i*Math.PI/64,x=rx*Math.cos(t),y=ry*Math.sin(t);pts.push([cx+x*c-y*s,cy+x*s+y*c]);}
  polygon(pts,paint,alpha);
}
function line(a, b, color, width, opacity = 1) {
  const p=point(...a),q=point(...b),r=width/2;
  const x0=Math.max(0,Math.floor((Math.min(p[0],q[0])-r-1)*SCALE)),x1=Math.min(SW-1,Math.ceil((Math.max(p[0],q[0])+r+1)*SCALE));
  const y0=Math.max(0,Math.floor((Math.min(p[1],q[1])-r-1)*SCALE)),y1=Math.min(SH-1,Math.ceil((Math.max(p[1],q[1])+r+1)*SCALE));
  const dx=q[0]-p[0],dy=q[1]-p[1],len=dx*dx+dy*dy;
  for(let iy=y0;iy<=y1;iy++)for(let ix=x0;ix<=x1;ix++){
    const x=(ix+.5)/SCALE,y=(iy+.5)/SCALE,t=clamp(((x-p[0])*dx+(y-p[1])*dy)/(len||1));
    const cover=clamp((r-Math.hypot(x-p[0]-t*dx,y-p[1]-t*dy))*SCALE+.5);
    if(cover>0)blend(ix,iy,color,cover*opacity);
  }
}
function stroke(data, color, width, alpha = 1) {
  const pts=pathPoints(data); for(let i=1;i<pts.length;i++)line(pts[i-1],pts[i],color,width,alpha);
}
function glow(cx,cy,rx,ry,color,opacity){
  const p=point(cx,cy),limit=2.6;
  for(let iy=Math.max(0,Math.floor((p[1]-ry*limit)*SCALE));iy<Math.min(SH,(p[1]+ry*limit)*SCALE);iy++){
    for(let ix=Math.max(0,Math.floor((p[0]-rx*limit)*SCALE));ix<Math.min(SW,(p[0]+rx*limit)*SCALE);ix++){
      const uv=unpoint((ix+.5)/SCALE,(iy+.5)/SCALE),d=((uv[0]-cx)/rx)**2+((uv[1]-cy)/ry)**2;
      const a=Math.exp(-d*2)*opacity;if(a>.002)blend(ix,iy,color,a);
    }
  }
}
function fur(base, light, dark, cx,cy,rx,ry){
  return (x,y)=>{
    const u=(x-cx)/rx,v=(y-cy)/ry;
    const shade=clamp(.22+.33*v+.22*u+.28*(u*u+v*v));
    return mix(mix(base,light,.66*Math.exp(-((u+.35)**2+(v+.4)**2)*2)),dark,shade*.7);
  };
}
// Warm late-afternoon light, with quiet, out-of-focus garden accents.
for(let y=0;y<SH;y++)for(let x=0;x<SW;x++){
  const u=x/SCALE,v=y/SCALE;
  let c=mix(rgb('f7dfb6'),rgb('df9f86'),v/1250);
  c=mix(c,rgb('fff4d5'),.52*Math.exp(-(((u-410)/650)**2+((v-330)/670)**2)*2));
  const k=(y*SW+x)*3;pixels[k]=c[0];pixels[k+1]=c[1];pixels[k+2]=c[2];
}
glow(480,410,360,350,rgb('fff5dc'),.55);
for(const b of [[112,181,37],[870,263,53],[911,654,34],[118,616,24],[738,107,29]])glow(b[0],b[1],b[2],b[2],rgb('fff9e8'),.43);
// Small body and ears make the head the unmistakable focal point.
ellipse(528,825,194,214,fur(rgb('dca05c'),rgb('f7d59a'),rgb('92502c'),500,790,210,230));
ellipse(525,835,112,155,fur(rgb('f5dfb1'),rgb('fff3d8'),rgb('d19c65'),500,790,150,190));
transform={c:Math.cos(-.055),s:Math.sin(-.055)};
const earPaint=fur(rgb('bb733b'),rgb('e7b66b'),rgb('773d29'),490,405,350,340);
shape('M 293 326 C 236 295 186 339 172 406 C 150 489 155 612 192 672 C 215 709 266 711 299 668 C 337 612 350 396 293 326 Z',earPaint);
shape('M 735 322 C 793 288 841 332 855 404 C 873 490 863 608 830 659 C 807 697 765 704 737 666 C 699 616 685 389 735 322 Z',earPaint);
const head='M 257 402 C 263 305 325 236 425 223 C 444 197 465 182 490 183 C 478 197 480 209 487 216 C 511 188 540 184 556 193 C 539 201 537 213 539 218 C 642 214 728 263 765 346 C 786 392 791 446 795 490 C 811 524 810 562 794 587 C 803 590 804 592 810 595 C 797 616 789 623 773 633 C 751 700 647 742 529 742 C 409 742 311 707 278 647 C 260 637 248 622 242 608 L 258 605 C 238 569 237 540 246 507 C 238 467 244 428 257 402 Z';
shape(head,fur(rgb('e9b56c'),rgb('fff0c2'),rgb('b66c3b'),510,430,295,300));
// Refinement: a naturally irregular cream blaze and soft brow ridges.
shape('M 503 289 C 480 321 492 350 481 379 C 470 413 486 450 495 474 C 499 492 501 513 493 539 C 512 554 542 553 558 536 C 539 508 548 477 543 454 C 532 427 544 397 527 373 C 509 347 520 313 503 289 Z',fur(rgb('f9e6bc'),rgb('fff3d3'),rgb('e7bd88'),509,383,65,190),.72);
glow(379,333,79,38,rgb('fff0c2'),.23);
glow(647,322,75,36,rgb('ffe6ae'),.18);
// Small curved strokes follow the skull instead of covering the face with noise.
for(const [x,y,dx,dy] of [[303,360,12,-15],[319,332,15,-13],[342,305,18,-8],[371,283,19,-6],[405,266,15,-4],[585,256,20,3],[621,270,18,6],[656,287,15,9],[692,314,13,13],[719,347,9,15],[282,416,4,-15],[280,445,1,-13],[282,485,3,14],[287,527,5,15],[293,562,8,13],[303,595,10,10],[315,629,14,8],[342,654,15,8],[379,681,17,5],[419,698,17,3],[461,709,18,2],[587,710,19,-3],[630,698,17,-5],[672,680,15,-6],[709,658,13,-8],[738,622,10,-10],[754,579,5,-13],[761,538,3,-14],[762,405,-4,-14]]){
  stroke(`M ${x} ${y} Q ${x+dx*.2} ${y+dy*.75} ${x+dx} ${y+dy}`,rgb('fff0c4'),2.5,.35);
}
for(const [x,y,flip] of [[207,411,1],[196,464,1],[196,521,1],[203,579,1],[220,627,1],[812,399,-1],[824,451,-1],[823,505,-1],[815,557,-1],[798,613,-1]]){
  stroke(`M ${x} ${y} Q ${x-9*flip} ${y+22} ${x+2*flip} ${y+38}`,rgb('f1bd78'),2,.27);
}
// Bright, oversized eyes with warm irises and distinct light reflections.
function eye(cx,cy){
  ellipse(cx,cy+3,70,79,rgb('c3884c'));
  ellipse(cx,cy,64,72,rgb('fff6df'));
  ellipse(cx+3,cy+4,54,63,fur(rgb('613d26'),rgb('b88345'),rgb('291e1a'),cx,cy,55,65));
  ellipse(cx+6,cy-2,39,48,rgb('251e1b'));
  stroke(`M ${cx-28} ${cy+40} Q ${cx+5} ${cy+68} ${cx+36} ${cy+37}`,rgb('d5a15c'),4,.7);
  ellipse(cx-6,cy-30,34,17,rgb('d9d8ca'),-.3,.12);
  ellipse(cx-14,cy-24,18,21,rgb('fff9e9'),.18);
  ellipse(cx-19,cy-29,6,7,rgb('ffffff'),.18,.85);
  ellipse(cx+27,cy+23,7,8,rgb('fff4d5'));
  stroke(`M ${cx-37} ${cy+55} Q ${cx-17} ${cy+70} ${cx+5} ${cy+68}`,rgb('fff3d0'),2,.7);
  stroke(`M ${cx-54} ${cy-33} Q ${cx} ${cy-85} ${cx+52} ${cy-36}`,rgb('70432d'),6);
}
eye(403,462);eye(645,456);
stroke('M 345 365 Q 381 345 413 356',rgb('fff0c8'),11,.7);
stroke('M 631 349 Q 671 334 699 356',rgb('fff0c8'),11,.7);
// Puffy muzzle, a little open smile, and a soft pink tongue.
ellipse(521,614,94,63,rgb('79422d'));
shape('M 476 621 C 478 606 541 605 554 620 L 554 652 C 551 685 499 692 485 665 C 480 653 481 635 476 621 Z',fur(rgb('ed8b8b'),rgb('ffc0ae'),rgb('c65e70'),510,630,48,60));
stroke('M 519 639 Q 522 653 518 665',rgb('c46573'),2.5,.7);
ellipse(458,570,83,61,fur(rgb('f8e6bc'),rgb('fff5d9'),rgb('d7a46d'),445,554,95,80),-.13);
ellipse(585,569,83,61,fur(rgb('f8e6bc'),rgb('fff5d9'),rgb('d7a46d'),560,550,95,80),.13);
shape('M 492 533 C 506 525 538 525 552 533 C 565 543 548 567 528 571 C 512 571 481 546 492 533 Z',fur(rgb('514039'),rgb('8e7160'),rgb('261e1b'),516,536,40,40));
ellipse(511,536,13,4,rgb('d3b7a0'),-.1,.65);
stroke('M 525 568 L 525 591 Q 503 618 479 599',rgb('74472f'),5);
stroke('M 525 591 Q 548 618 574 597',rgb('74472f'),5);
glow(339,562,39,22,rgb('e88e7f'),.46);glow(697,552,40,23,rgb('e88e7f'),.4);
// Refinement: cheek whisker freckles and short, fluffy muzzle strokes.
for(const [x,y] of [[433,565],[452,580],[426,583],[601,563],[585,580],[608,581]])ellipse(x,y,2.1,1.8,rgb('b88c60'),0,.63);
for(const [x,y,dx] of [[404,552,12],[409,571,11],[417,601,12],[626,550,-12],[631,571,-11],[621,600,-12]])stroke(`M ${x} ${y} Q ${x+dx*.5} ${y+3} ${x+dx} ${y+2}`,rgb('fff5d6'),1.6,.65);
// A teal woven collar and a tiny, highlighted, heart-shaped brass tag.
shape('M 385 713 C 457 743 585 756 672 714 L 662 755 C 581 786 464 779 396 751 Z',fur(rgb('458b83'),rgb('8fc2ab'),rgb('28635f'),500,726,150,70));
ellipse(539,767,12,15,rgb('bd8444'));
ellipse(539,766,7,10,rgb('f5d798'));
shape('M 539 789 C 515 767 491 789 503 809 C 511 823 529 833 539 840 C 550 833 568 820 575 806 C 583 785 557 772 539 789 Z',fur(rgb('e6b55d'),rgb('fff0ad'),rgb('ba7838'),530,792,50,55));
transform=null;
// Mossy foreground ledge, with two little paws resting on it.
shape('M 0 905 C 177 873 302 902 459 892 C 685 879 846 887 1024 910 L 1024 1024 L 0 1024 Z',fur(rgb('778d66'),rgb('b8c398'),rgb('4b6d59'),420,880,700,250));
glow(523,913,230,23,rgb('3d5a48'),.28);
ellipse(352,860,94,61,fur(rgb('edbd7c'),rgb('fff0c6'),rgb('b77c43'),330,842,100,80),-.08);
ellipse(704,860,91,61,fur(rgb('e9b474'),rgb('ffe8b9'),rgb('ae723e'),680,842,100,80),.09);
for(const x of [324,364,676,715])stroke(`M ${x} 875 Q ${x-5} 888 ${x-2} 900`,rgb('ba8551'),2.5,.65);
// Refinement: a tender heart engraving, soft toe highlights, and garden daisies.
transform={c:Math.cos(-.055),s:Math.sin(-.055)};
stroke('M 509 795 C 505 788 518 782 527 788',rgb('fff2bf'),3,.8);
shape('M 539 807 C 530 798 522 807 529 814 L 539 822 L 549 813 C 555 804 546 799 539 807 Z',rgb('ac743d'),.67);
for(let i=0;i<12;i++){
  const x=409+i*20,y=744+10*Math.sin((x-395)/267*Math.PI);
  line([x,y],[x+4,y+1],rgb('c7dcc2'),1.5,.6);
}
transform=null;
for(const [x,y] of [[307,837],[347,832],[389,843],[663,841],[703,832],[744,841]])ellipse(x,y,11,4,rgb('fff0c8'),-.2,.24);
function leaf(x,y,scale,angle){ellipse(x,y,scale*13,scale*5,rgb('547b61'),angle);stroke(`M ${x-8*scale*Math.cos(angle)} ${y-8*scale*Math.sin(angle)} L ${x+8*scale*Math.cos(angle)} ${y+8*scale*Math.sin(angle)}`,rgb('acc29a'),.8,.6);}
function daisy(x,y,scale,lean){
  stroke(`M ${x+lean} ${y+65*scale} Q ${x-9} ${y+30*scale} ${x} ${y}`,rgb('4e755d'),3*scale);
  leaf(x-9,y+39*scale,scale,-.5);leaf(x+7,y+47*scale,scale,.45);
  for(let i=0;i<10;i++){const a=i*Math.PI/5;ellipse(x+Math.cos(a)*13*scale,y+Math.sin(a)*12*scale,11*scale,4.3*scale,rgb(i>4?'fff4d5':'fffae7'),a);}
  ellipse(x,y,7.5*scale,7*scale,rgb('ddb45c'));
  ellipse(x-2*scale,y-2*scale,3*scale,2.5*scale,rgb('f9d986'));
}
daisy(145,868,1.12,-14);daisy(879,888,.85,13);daisy(915,932,.6,-2);
for(const [x,y,s] of [[72,972,1.2],[206,951,.9],[813,974,1.1],[960,982,.8]]){
  stroke(`M ${x} ${y+22*s} Q ${x-3*s} ${y+2*s} ${x-12*s} ${y-8*s}`,rgb('526f57'),2*s,.6);
  stroke(`M ${x} ${y+22*s} Q ${x+2*s} ${y+5*s} ${x+13*s} ${y}`,rgb('526f57'),2*s,.6);
}
// Two faint floating hearts balance the otherwise quiet negative space.
shape('M 165 276 C 149 260 130 273 139 288 C 145 298 159 307 165 310 C 177 301 192 291 191 280 C 190 266 174 262 165 276 Z',rgb('d99682'),.4);
shape('M 867 176 C 855 165 844 176 851 185 L 867 199 C 880 188 891 178 880 172 C 875 169 870 171 867 176 Z',rgb('fdf1d5'),.65);

// Average four high-resolution samples into a final, truecolor RGB image.
const out=Buffer.alloc(W*H*3);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  // Coordinate-hashed, monochromatic paper grain: no clock or random source.
  let hash=Math.imul(x+17,374761393)^Math.imul(y+29,668265263);
  hash=Math.imul(hash^(hash>>>13),1274126177);hash^=hash>>>16;
  const grain=((hash>>>0)/4294967295-.5)*.68;
  for(let c=0;c<3;c++){
    const k=((y*2)*SW+x*2)*3+c;
    out[(y*W+x)*3+c]=Math.round(clamp((pixels[k]+pixels[k+3]+pixels[k+SW*3]+pixels[k+SW*3+3])/4+grain,0,255));
  }
}
const crcTable=new Uint32Array(256);
for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;crcTable[n]=c>>>0;}
function chunk(type,data){
  const name=Buffer.from(type),result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length,0);name.copy(result,4);data.copy(result,8);
  let crc=0xffffffff;for(const b of Buffer.concat([name,data]))crc=crcTable[(crc^b)&255]^(crc>>>8);
  result.writeUInt32BE((crc^0xffffffff)>>>0,result.length-4);return result;
}
function paeth(a,b,c){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
const raw=Buffer.alloc(H*(W*3+1));
for(let y=0;y<H;y++){
  const row=y*(W*3+1);raw[row]=4;
  for(let x=0;x<W*3;x++){
    const k=y*W*3+x,a=x>=3?out[k-3]:0,b=y?out[k-W*3]:0,c=y&&x>=3?out[k-W*3-3]:0;
    raw[row+1+x]=(out[k]-paeth(a,b,c)+256)&255;
  }
}
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(W,0);ihdr.writeUInt32BE(H,4);ihdr[8]=8;ihdr[9]=2;
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
const png=Buffer.concat([signature,chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
if(!png.subarray(0,8).equals(signature))throw new Error('Invalid PNG signature');
if(png.toString('ascii',12,16)!=='IHDR'||png.readUInt32BE(16)!==W||png.readUInt32BE(20)!==H||W>1024||H>1024)throw new Error('Invalid PNG dimensions');
if(png.length>1048576)throw new Error(`PNG exceeds size limit: ${png.length}`);
fs.mkdirSync('/output', { recursive: true });
fs.writeFileSync('/output/entry.png',png);
console.log(`/output/entry.png: ${png.length} bytes, ${W}x${H} pixels`);
