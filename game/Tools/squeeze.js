// Lossless byte layouts for Tools/bake.js blocks, so gzip finds more to share.
// squeeze() runs at pack time (Tools/pack.mjs) and picks, per chunk, the layout
// that gzips smallest. unsqueeze() runs in the page's worker and returns the
// original block byte for byte (pack.mjs checks that before writing).
//
// (Tools/bake-worker.js is the worker.) Layouts: [0] as is · [1,w] bytes of w-byte integers in planes ·
// [2,w,n] zigzag of each integer minus the one n places before (n=0: itself),
// then planes · [3,row,px] PNG row filters (none, left, up, average, Paeth),
// one filter byte per row in front · [4,row,px] each channel in its own plane,
// every byte minus left + up - corner.
const WIDTH={Float64Array:8,Float32Array:4,Int32Array:4,Uint32Array:4,Int16Array:2,Uint16Array:2};
const view=(b,w)=>w===2?new Int16Array(b.buffer,b.byteOffset,b.length/2):new Int32Array(b.buffer,b.byteOffset,b.length/4);
function planes(b,w){const n=b.length/w,o=new Uint8Array(b.length);for(let k=0,at=0;k<w;k++)for(let i=k;at<(k+1)*n;i+=w)o[at++]=b[i];return o;}
function unplanes(b,w){const n=b.length/w,o=new Uint8Array(b.length);for(let k=0,at=0;k<w;k++)for(let i=k;at<(k+1)*n;i+=w)o[i]=b[at++];return o;}
// Differences wrap at the integer's own width, so any input survives.
function zigzag(b,w,n){
  const a=view(b,w),o=new Uint8Array(b.length),z=view(o,w),shift=32-8*w;
  for(let i=0;i<a.length;i++){const d=(n&&i>=n?a[i]-a[i-n]:a[i])<<shift>>shift;z[i]=d<<1^d>>31;}
  return planes(o,w);
}
function unzigzag(b,w,n){
  const o=unplanes(b,w),a=view(o,w),mask=w===2?0xffff:0xffffffff;
  for(let i=0;i<a.length;i++){const z=a[i]&mask,d=z>>>1^-(z&1);a[i]=n&&i>=n?d+a[i-n]:d;}
  return o;
}
function paeth(a,b,c){const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c;}
const guess=(f,l,u,c)=>f===0?0:f===1?l:f===2?u:f===3?l+u>>1:paeth(l,u,c);
function filterRows(b,row,px){
  const rows=b.length/row,o=new Uint8Array(b.length+rows),line=new Uint8Array(row);
  for(let y=0;y<rows;y++){
    let least=Infinity;const at=y*row,to=rows+at;
    for(let f=0;f<5;f++){
      let sum=0;
      for(let x=0;x<row;x++){
        const p=at+x,l=x>=px?b[p-px]:0,u=y?b[p-row]:0,c=x>=px&&y?b[p-row-px]:0;
        const v=line[x]=b[p]-guess(f,l,u,c);sum+=(v&255)<128?v&255:256-(v&255);
      }
      if(sum<least){least=sum;o[y]=f;o.set(line,to);}
    }
  }
  return o;
}
function unfilterRows(b,row,px){
  const rows=b.length/(row+1),o=new Uint8Array(rows*row);
  for(let y=0;y<rows;y++){
    const f=b[y],at=y*row;
    for(let x=0;x<row;x++){
      const p=at+x,l=x>=px?o[p-px]:0,u=y?o[p-row]:0,c=x>=px&&y?o[p-row-px]:0;
      o[p]=b[rows+p]+guess(f,l,u,c);
    }
  }
  return o;
}
function gradient(b,row,px){
  const o=planes(b,px),w=row/px,n=b.length/px,out=new Uint8Array(o.length);
  for(let k=0;k<px;k++)for(let i=0;i<n;i++){
    const p=k*n+i,l=i%w,u=i>=w;
    out[p]=o[p]-((l?o[p-1]:0)+(u?o[p-w]:0)-(l&&u?o[p-w-1]:0));
  }
  return out;
}
function ungradient(b,row,px){
  const w=row/px,n=b.length/px,o=b;
  for(let k=0;k<px;k++)for(let i=0;i<n;i+=w){
    let p=k*n+i,left=0,corner=0;
    for(let x=0;x<w;x++,p++){const up=i?o[p-w]:0;left=o[p]=o[p]+left+up-corner&255;corner=up;}
  }
  return unplanes(o,px);
}
const encode=(b,[kind,x,y])=>kind===0?b:kind===1?planes(b,x):kind===2?zigzag(b,x,y):kind===3?filterRows(b,x,y):gradient(b,x,y);
const restore=(b,[kind,x,y])=>kind===0?b:kind===1?unplanes(b,x):kind===2?unzigzag(b,x,y):kind===3?unfilterRows(b,x,y):ungradient(b,x,y);

// size(bytes) is the compressed length to minimise. strides: the row widths to try.
// images: {chunk length: [row bytes, pixel bytes]} for picture-like chunks.
export function squeeze(bytes,size,{strides=[1,2,3,5],images={}}={}){
  const n=new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true),head=Math.ceil((4+n)/8)*8;
  const {meta}=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+n)));
  const plan=[],parts=[bytes.slice(0,head)];
  for(const [type,offset,length] of meta){
    const w=WIDTH[type]??1,raw=bytes.slice(head+offset,head+offset+length*w),tries=[[0]];
    if(images[raw.length])tries.push([3,...images[raw.length]],[4,...images[raw.length]]);
    if(w>1)tries.push([1,w]);
    if(type==='Int16Array'||type==='Int32Array')tries.push([2,w,0],...strides.map(s=>[2,w,s]));
    let best;
    for(const layout of tries){const out=encode(raw,layout),cost=size(out);if(!best||cost<best.cost)best={layout,out,cost};}
    plan.push([offset,best.out.length,best.layout]);parts.push(best.out);
  }
  const json=new TextEncoder().encode(JSON.stringify({head,total:bytes.length,plan}));
  const out=new Uint8Array(4+json.length+parts.reduce((a,p)=>a+p.length,0));
  new DataView(out.buffer).setUint32(0,json.length,true);out.set(json,4);
  let at=4+json.length;for(const p of parts){out.set(p,at);at+=p.length;}
  return out;
}
export function unsqueeze(bytes){
  const n=new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true);
  const {head,total,plan}=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+n)));
  const out=new Uint8Array(total);let at=4+n;
  out.set(bytes.subarray(at,at+head));at+=head;
  for(const [offset,length,layout] of plan){out.set(restore(bytes.slice(at,at+length),layout),head+offset);at+=length;}
  return out;
}
