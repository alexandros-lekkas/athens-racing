// Edge bleed for cut-out atlases, without canvas filters.
//
// Tools/course-flora.js used to spread each cell's colour into its
// transparent texels by drawing the atlas through CSS blur(16px), blur(6px)
// and blur(2px) filters, three times each, then the sharp atlas on top, and
// keeping the sharp alpha. On a software canvas that is about 3 s of the
// load. This computes the same thing on the pixels: a Gaussian of each
// standard deviation (three box passes, as Skia approximates it, zero
// outside the canvas) of the premultiplied atlas, composited "source over"
// three times per radius, then the sharp atlas over that; colour is
// un-premultiplied and the sharp alpha kept. Only the colour of transparent
// and part-transparent texels differs from the input, and it only shows in
// the mip levels at cut-out edges.
//   rgba   Uint8ClampedArray or Uint8Array, width*height*4, straight alpha
// Returns a new Uint8Array.
export function bleed(rgba,width,height,radii=[16,6,2],repeats=3){
  const n=width*height,src=new Float32Array(n*4);
  for(let i=0;i<n;i++){
    const a=rgba[i*4+3]/255;
    src[i*4]=rgba[i*4]*a;src[i*4+1]=rgba[i*4+1]*a;src[i*4+2]=rgba[i*4+2]*a;src[i*4+3]=a*255;
  }
  const acc=new Float32Array(n*4),blur=new Float32Array(n*4),tmp=new Float32Array(n*4);
  for(const sigma of radii){
    blur.set(src);
    for(const size of boxes(sigma)){boxH(blur,tmp,width,height,size);boxV(tmp,blur,width,height,size);}
    for(let i=0;i<n*4;i+=4){
      const k=1-blur[i+3]/255;
      let r=acc[i],g=acc[i+1],b=acc[i+2],a=acc[i+3];
      for(let j=0;j<repeats;j++){r=blur[i]+r*k;g=blur[i+1]+g*k;b=blur[i+2]+b*k;a=blur[i+3]+a*k;}
      acc[i]=r;acc[i+1]=g;acc[i+2]=b;acc[i+3]=a;
    }
  }
  const out=new Uint8Array(n*4);
  for(let i=0;i<n*4;i+=4){
    const k=1-src[i+3]/255;
    const r=src[i]+acc[i]*k,g=src[i+1]+acc[i+1]*k,b=src[i+2]+acc[i+2]*k,a=src[i+3]+acc[i+3]*k;
    const u=a>0?255/a:0;
    out[i]=Math.min(255,Math.round(r*u));out[i+1]=Math.min(255,Math.round(g*u));out[i+2]=Math.min(255,Math.round(b*u));
    out[i+3]=rgba[i+3];
  }
  return out;
}
// Three box widths whose passes approximate a Gaussian of `sigma`
// (Kovesi, "Fast almost-Gaussian filtering", 2010).
function boxes(sigma){
  const ideal=Math.sqrt(12*sigma*sigma/3+1);
  let lo=Math.floor(ideal);if(lo%2===0)lo--;
  const hi=lo+2,m=Math.round((12*sigma*sigma-3*lo*lo-12*lo-9)/(-4*lo-4));
  return [0,1,2].map(i=>i<m?lo:hi);
}
function boxH(a,o,w,h,size){
  const r=(size-1)>>1,s=1/size;
  for(let y=0;y<h;y++){
    const row=y*w*4;
    let s0=0,s1=0,s2=0,s3=0;
    for(let x=0;x<=r&&x<w;x++){const i=row+x*4;s0+=a[i];s1+=a[i+1];s2+=a[i+2];s3+=a[i+3];}
    for(let x=0;x<w;x++){
      const i=row+x*4;
      o[i]=s0*s;o[i+1]=s1*s;o[i+2]=s2*s;o[i+3]=s3*s;
      const add=x+r+1,drop=x-r;
      if(add<w){const j=row+add*4;s0+=a[j];s1+=a[j+1];s2+=a[j+2];s3+=a[j+3];}
      if(drop>=0){const j=row+drop*4;s0-=a[j];s1-=a[j+1];s2-=a[j+2];s3-=a[j+3];}
    }
  }
}
// Rows in memory order with one running sum per column and channel.
function boxV(a,o,w,h,size){
  const r=(size-1)>>1,s=1/size,stride=w*4,sum=new Float64Array(stride);
  for(let y=0;y<=r&&y<h;y++){const row=y*stride;for(let i=0;i<stride;i++)sum[i]+=a[row+i];}
  for(let y=0;y<h;y++){
    const row=y*stride;
    for(let i=0;i<stride;i++)o[row+i]=sum[i]*s;
    const add=y+r+1,drop=y-r;
    if(add<h){const j=add*stride;for(let i=0;i<stride;i++)sum[i]+=a[j+i];}
    if(drop>=0){const j=drop*stride;for(let i=0;i<stride;i++)sum[i]-=a[j+i];}
  }
}
