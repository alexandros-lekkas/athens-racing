// Inflates the bakes block off the main thread and puts its bytes back in
// their original order (Tools/squeeze.js). One message in, one out.
import {unsqueeze} from './squeeze.js';
self.onmessage=async({data:text})=>{try{
 const source=typeof text!=='string'?(await fetch(text.url)).body:typeof Uint8Array.fromBase64==='function'?new Blob([Uint8Array.fromBase64(text)]).stream():(await fetch('data:application/octet-stream;base64,'+text)).body;
 const bytes=unsqueeze(new Uint8Array(await new Response(source.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
 self.postMessage({buffer:bytes.buffer},[bytes.buffer]);
}catch(e){self.postMessage({error:String(e?.message??e)});}};
