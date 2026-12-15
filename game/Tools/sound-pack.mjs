// Embed processed clips only. The retired Content/engine/tyres.json includes
// a CC BY source and must stay out of the CC0 build.
import fs from 'node:fs';
import path from 'node:path';
export function soundData(dir = 'Content/engine') {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const worldDir = path.join(dir, '../world-sound');
  const bank = JSON.parse(fs.readFileSync(path.join(worldDir, 'manifest.json'), 'utf8'));
  if (bank.sampleRate !== manifest.sampleRate) throw Error('Mismatched audio sample rates');
  const files = {};
  const strip = ({file, rpm, load, samples, pad, name, cycles}) => ({file, rpm, load, samples, pad, name, cycles});
  for (const [folder, items] of [[dir, manifest.loops], [worldDir, bank.loops]]) {
    for (const {file} of items) {
      if (files[file]) throw Error('Duplicate audio file ' + file);
      files[file] = fs.readFileSync(path.join(folder, file)).toString('base64');
    }
  }
  const world = Object.fromEntries(bank.loops.map(l => [l.name, strip(l)]));
  return {sampleRate: manifest.sampleRate, loops: manifest.loops.map(strip),
    tyres: {roll: world.roll, squeal: world.squeal}, world, files};
}
export const soundJs = dir => 'window.engineLoops=' + JSON.stringify(soundData(dir)) + ';';
export const soundScript = dir => '<script>' + soundJs(dir) + '</script>';
