// Puts the driver's figure (Art/figure.py) into Generated/hands.glb beside the
// hands, its two maps as WebP, replacing an earlier one.
// Run: node Art/figure-merge.mjs <figure.glb> [hands.glb]
import path from 'node:path';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTTextureWebP} from '@gltf-transform/extensions';
import {mergeDocuments,prune,unpartition} from '@gltf-transform/functions';
import sharp from 'sharp';

const [from,to=path.resolve(import.meta.dirname,'../Generated/hands.glb')]=process.argv.slice(2);
const NODES=['Figure','FigureFar','Limbs','LimbsFar','HandsFar'];
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS),doc=await io.read(to),root=doc.getRoot();
for(const n of root.listNodes())if(NODES.includes(n.getName())){n.getMesh()?.dispose();n.dispose();}
await doc.transform(prune({keepAttributes:true,keepLeaves:true}));
const scene=root.listScenes()[0],figure=await io.read(from);
mergeDocuments(doc,figure);
for(const s of root.listScenes())if(s!==scene){for(const n of s.listChildren())scene.addChild(n);s.dispose();}
doc.createExtension(EXTTextureWebP).setRequired(true);
for(const t of root.listTextures()){
 if(t.getMimeType()==='image/webp')continue;
 const folds=/Folds/.test(t.getName());
 t.setImage(new Uint8Array(await sharp(t.getImage()).webp({quality:folds?80:82,alphaQuality:70,smartSubsample:true,effort:6}).toBuffer())).setMimeType('image/webp');
 console.log(t.getName(),t.getImage().length,'bytes');
}
await doc.transform(unpartition());
await io.write(to,doc);
console.log(to,(await io.writeBinary(doc)).length,'bytes');
