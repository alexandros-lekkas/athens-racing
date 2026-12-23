import * as T from 'three';
import source from './day-clouds-map.js';

// The fair-weather clouds the sky shader reads (Tools/aegean.js): R cover,
// G light, B cirrus, azimuth by sine of elevation. A clear sky until the
// picture is decoded, which takes a few milliseconds off the main thread.
export function dayClouds(){
  const map=new T.Texture();
  map.colorSpace=T.NoColorSpace;map.format=T.RGBAFormat;
  map.wrapS=T.RepeatWrapping;map.wrapT=T.ClampToEdgeWrapping;
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.anisotropy=2;
  if(typeof Image==='undefined')return map;
  const picture=new Image();
  picture.onload=()=>{map.image=picture;map.needsUpdate=true;};
  picture.src=source;
  return map;
}
