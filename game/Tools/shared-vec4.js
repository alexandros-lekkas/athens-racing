// Three clones a ShaderLib array with slice(), preserving its vectors. Attach
// the shared block to the first vector so all those copies use one snapshot.
// Only for blocks that stay constant throughout a single renderer.render().
export function shareVec4(vectors){
 const values=new Float32Array(vectors.length*4);
 const bits=new Uint32Array(values.buffer),previous=new Uint32Array(bits.length);
 vectors[0].sharedVec4={
  pass:-1,version:0,values,
  refresh(pass){
   if(this.pass===pass)return;
   this.pass=pass;
   for(let i=0;i<vectors.length;i++)vectors[i].toArray(values,4*i);
   for(let i=0;i<bits.length;i++)if(bits[i]!==previous[i]){
    previous.set(bits);
    this.version++;
    break;
   }
  }
 };
}
