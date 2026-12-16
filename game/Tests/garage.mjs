// Garage lane units: the profile store (versioned, corrupt-tolerant, seeded
// from existing runs), goals and unlocks, and the number plate filter.
// Usage: node Tests/garage.mjs
import assert from 'node:assert/strict';
import {driverProfile,readProfile,PROFILE_KEY,GOALS,medalFor} from '../Tools/profile.js';
import {plateText,plateGreek,cleanLook,DEFAULT_LOOK,PARTS as CORE,LIVERIES} from '../Tools/car-look.js';
const PARTS={...CORE,livery:LIVERIES};
import {rude} from '../Tools/leaderboard/worker.js';
import {wireLook,readWire,roomLooks} from '../Tools/car-look.js';
import {lookOK} from '../Tools/peer-room.js';
import {ROOM_PAINTS as ROOM,Z4_PAINTS,Z4_WHEELS,Z4_CALIPERS,Z4_WHEEL_DESIGNS} from '../Tools/z4-paints.js';
import {TINTS} from '../Tools/car-look.js';
const HEX=Object.fromEntries(Z4_PAINTS.map(p=>[p.id,p.hex]));

const memory=(data={})=>{const m=new Map(Object.entries(data));return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),map:m};};
globalThis.performance??={now:()=>Date.now()};

// Plates: Greek-Latin shared letters, digits, one gap, eight characters, no rude words.
assert.equal(plateText('ika 1234'),'IKA 1234');
assert.equal(plateText('ΙΚΑ-1234'),'IKA 1234');
assert.equal(plateText('  zh   99 '),'ZH 99');
assert.equal(plateText('ABC123'),null,'C is not on Greek plates');
assert.equal(plateText('ΑΘΗ1'),null,'Θ is not on Greek plates');
assert.equal(plateText('123456789'),null,'nine characters');
assert.equal(plateText(''),'');
assert.equal(plateText('μαλακ',rude),null);
assert.equal(plateText(42),null);
assert.equal(plateGreek('PEH 2026'),'ΡΕΗ 2026');

// Looks: unknown parts and plates fall back.
assert.deepEqual(cleanLook({paint:'nope',finish:'matte',plate:'<b>'}),DEFAULT_LOOK,'a paint keeps its own finish');
assert.equal(cleanLook({paint:'frozen-grey'}).finish,'matte');assert.equal(cleanLook({paint:'alpine-white'}).finish,'solid');
assert.deepEqual(cleanLook(null),DEFAULT_LOOK);
// Every goal gives parts that exist; every part's first entry is free.
for(const g of GOALS)for(const [part,id] of g.gives)assert.ok(PARTS[part].some(x=>x.id===id),g.id+' '+part+':'+id);
for(const [part,list] of Object.entries(PARTS))assert.ok(!GOALS.some(g=>g.gives.some(([p,id])=>p===part&&id===list[0].id)),part+' default is free');

// Corrupt or foreign data reads as a fresh profile, field by field.
for(const raw of [null,'{',JSON.stringify([1,2]),'"text"',JSON.stringify({totals:{runs:-3,distance:'far',clean:9},medals:{gold:'x'},seen:[5,'nope'],look:{paint:'san-francisco-red',plate:'ΑΘ'}})]){
 const p=readProfile(raw);
 assert.ok(p.totals.runs>=0&&Number.isFinite(p.totals.distance)&&p.totals.clean<=p.totals.runs,String(raw));
 assert.deepEqual(p.seen,[]);
}
assert.equal(readProfile(JSON.stringify({look:{paint:'san-francisco-red'}})).look.paint,'san-francisco-red');

// Seeding: a returning player keeps their best, medals and runs; nothing old is announced.
{
 const store=memory({'vouliagmeni.lomvarda.v1.10307':JSON.stringify([110,230,350.2]),
  'vouliagmeni.history.v1.10307':JSON.stringify([{time:400,date:1,impacts:2,hits:4},{time:350.2,date:2,impacts:0,hits:0},{time:500,date:3,valid:false,impacts:0,hits:0}])});
 const pr=driverProfile(store);
 assert.equal(pr.best,350.2);
 assert.deepEqual(Object.keys(pr.medals).sort(),['bronze','silver']);
 assert.equal(pr.totals.runs,3);assert.equal(pr.totals.clean,1);assert.equal(pr.totals.distance,30900);
 assert.ok(pr.unlocked('paint','glacier-silver'),'bronze gives Glacier Silver');
 assert.ok(!pr.unlocked('paint','frozen-grey'),'gold not yet');
 assert.deepEqual(pr.check(),[],'nothing new to announce');
 assert.ok(JSON.parse(store.getItem(PROFILE_KEY)).seeded);
 // A gold time driven with automatic braking (feel lane) earns no medal and no best.
 assert.deepEqual(pr.record({mode:'trial',time:330,counts:true,clean:false,assists:'autobrake,steer'}),[]);
 assert.equal(pr.best,350.2);assert.ok(!pr.unlocked('paint','frozen-grey'));
 // A gold run: medals, unlocks and one announcement each.
 const heard=[];pr.onUnlock(g=>heard.push(...g.map(x=>x.id)));
 const done=pr.record({mode:'trial',time:330,counts:true,clean:true});
 assert.deepEqual(done.map(g=>g.id),['gold']);assert.deepEqual(heard,['gold']);
 assert.equal(pr.best,330);assert.ok(pr.unlocked('paint','frozen-grey'));
 assert.deepEqual(pr.record({mode:'trial',time:330,counts:true,clean:false}),[],'announced once');
 // Locked parts never stick; free ones do.
 assert.deepEqual(pr.setLook({paint:'frozen-deep-green',wheels:'reflex-silver',plate:'ika 1',livery:'twin',stripe:'frozen-deep-green'}),{...DEFAULT_LOOK,plate:'IKA 1'});
 pr.setLook({paint:'frozen-grey'});
 // A practice or sector run is not a run of the course; another mode keeps its own best and counts when it covers the course.
 const runs=pr.totals.runs,clean=pr.totals.clean;
 pr.record({mode:'practice',time:100,counts:false});
 pr.record({mode:'sector',time:100,counts:false,clean:true});
 assert.equal(pr.totals.runs,runs);
 pr.record({mode:'daily',time:300,counts:true,clean:true,course:true,extra:{seed:7}});
 assert.equal(pr.totals.runs,runs+1);assert.equal(pr.totals.clean,clean+1);
 assert.equal(pr.best,330);assert.equal(pr.results('daily').best,300);assert.deepEqual(pr.results('daily').extra,{seed:7});
 // Distance: 50 km unlocks Ionian once checked.
 pr.drive(20000);
 assert.ok(pr.check().some(g=>g.id==='km50'));
 pr.flush();
 const again=driverProfile(store);
 assert.equal(again.totals.runs,pr.totals.runs);assert.equal(again.look.paint,'frozen-grey');assert.equal(again.look.finish,'matte');assert.ok(again.totals.distance>=50000);
}
// A stored look with a locked part loads with the default part.
assert.equal(driverProfile(memory({[PROFILE_KEY]:JSON.stringify({v:1,seeded:true,look:{paint:'frozen-deep-green',calipers:'blue'}})})).look.paint,'black-sapphire');
assert.equal(driverProfile(memory({[PROFILE_KEY]:JSON.stringify({v:1,seeded:true,look:{paint:'frozen-deep-green',calipers:'blue'}})})).look.calipers,'blue');
// No storage at all still works.
{const pr=driverProfile(null);pr.record({time:300,counts:true,clean:true});assert.equal(pr.best,300);assert.equal(medalFor(300),'author');}
// Rooms: the wire keeps part ids only; the host relays known short strings.
assert.deepEqual(wireLook({paint:'san-francisco-red',plate:'ika 1',livery:'side'}),{p:'san-francisco-red',f:'metallic',w:'cerium-grey',c:'blue',t:'clear',n:'IKA 1',l:'side',a:'alpine-white',b:'san-francisco-red',d:'standard'});
assert.equal(readWire({l:'twin',a:'thundernight'}).livery,'twin');
assert.deepEqual(lookOK({p:'thundernight',x:'evil',n:'A'.repeat(40),w:3}),{p:'thundernight'});
assert.equal(lookOK('thundernight'),undefined);
// Every part id the palette uses survives the relay (the longest is 17 characters).
for(const l of [wireLook({paint:'san-francisco-red',wheels:'reflex-silver',livery:'centre',stripe:'frozen-deep-green',pin:'skyscraper-grey'})])assert.deepEqual(lookOK(l),l);
assert.ok(Z4_PAINTS.every(p=>p.id.length<=24));assert.equal(lookOK([1]),undefined);
assert.equal(readWire({p:'nope',n:'μαλακ'},rude).paint,'black-sapphire');assert.equal(readWire({n:'μαλακ'},rude).plate,'');
// Same paint: the earlier driver keeps it; the later one and anyone without a look drive their room paint.
{
 const players=[{id:'h',paint:2,look:wireLook({paint:'misano-blue'})},{id:'g',paint:5,look:wireLook({paint:'misano-blue',wheels:'gold-bronze'})},
  {id:'o',paint:1},{id:'c',paint:7,look:wireLook({paint:'san-francisco-red'})}];
 const r=roomLooks(players,ROOM,rude);
 assert.equal(r.get('h').own,true);assert.equal(r.get('h').swatch,HEX['misano-blue']);
 assert.equal(r.get('g').own,false);assert.equal(r.get('g').paint,ROOM[5].id);assert.equal(r.get('g').swatch,ROOM[5].hex);assert.equal(r.get('g').look.paint,ROOM[5].id);assert.equal(r.get('g').look.wheels,'cerium-grey','a retired rim takes the 800 M\'s own finish');
 assert.equal(r.get('o').own,false);assert.equal(r.get('o').swatch,ROOM[1].hex);assert.equal(r.get('o').look.finish,cleanLook({paint:ROOM[1].id}).finish,'a room paint comes in its own finish');
 assert.equal(r.get('c').own,true);
 assert.equal(new Set([...r.values()].map(e=>e.swatch)).size,4,'four distinct body colours');
 // Every client gets the same answer; when the first leaves, the second keeps their own paint.
 assert.deepEqual([...roomLooks(players.slice(1),ROOM,rude)].map(([id,e])=>[id,e.own]),[['g',true],['o',false],['c',true]]);
}
// A duplicate's assigned slot can be the next driver's chosen paint.
// Exercise every slot in a full room, including both chosen colours.
for(let slot=0;slot<ROOM.length;slot++){
 const players=ROOM.map((_,i)=>({id:i,paint:(i+slot)%ROOM.length}));
 players[0].look=wireLook({paint:'misano-blue'});
 players[1].look=wireLook({paint:'misano-blue',design:'799m',wheels:'jet-black'});
 players[2].look=wireLook({paint:'san-francisco-red',design:'798m',wheels:'orbit-grey'});
 const r=roomLooks(players,ROOM,rude);
 assert.equal(new Set([...r.values()].map(e=>e.swatch)).size,8);
 assert.equal(r.get(0).swatch,HEX['misano-blue']);
 assert.equal(r.get(2).swatch,HEX['san-francisco-red']);
 assert.equal(r.get(1).look.design,'799m');
 assert.equal(r.get(1).look.wheels,'jet-black');
}
// The palette: BMW names, unique ids, the room's eight paints distinct.
assert.equal(new Set(Z4_PAINTS.map(p=>p.id)).size,Z4_PAINTS.length);
assert.equal(new Set(ROOM.map(p=>p.id)).size,8);
assert.ok(ROOM.every(p=>Z4_PAINTS.includes(p)),'room paints are palette paints');
assert.ok(Z4_PAINTS.every(p=>['solid','metallic','frozen'].includes(p.finish)));
// Real specs only: every option is one BMW listed for the G29, and a look
// from an older save or client takes the nearest real option.
{
 const lists={paint:Z4_PAINTS,wheels:Z4_WHEELS,calipers:Z4_CALIPERS};
 for(const g of GOALS)for(const [part,id] of g.gives)if(lists[part])assert.ok(lists[part].some(x=>x.id===id),g.id+' gives '+id);
 assert.equal(GOALS.length,8);assert.ok(!GOALS.some(g=>g.id==='clean10'));
 assert.deepEqual(Z4_CALIPERS.map(c=>c.id),['blue','red']);
 assert.ok(!Z4_WHEELS.some(w=>['reflex-silver','gold-bronze'].includes(w.id)));
 assert.deepEqual(TINTS.map(t=>t.id),['clear']);
 assert.deepEqual(Z4_WHEEL_DESIGNS.find(d=>d.id==='standard').finishes,['cerium-grey','bicolour']);
 const old={paint:'thundernight',calipers:'gold',design:'standard',wheels:'jet-black',tint:'dark',livery:'twin'};
 assert.deepEqual(cleanLook(old),{...DEFAULT_LOOK,paint:'thundernight',calipers:'red',design:'standard',wheels:'bicolour',tint:'clear',livery:'twin'});
 assert.equal(cleanLook({calipers:'black'}).calipers,'blue');
 assert.equal(cleanLook({tint:'light'}).tint,'clear');
 for(const w of ['ferric-grey','orbit-grey','reflex-silver','gold-bronze'])assert.equal(cleanLook({design:'standard',wheels:w}).wheels,'cerium-grey',w);
 assert.equal(cleanLook({design:'798m',wheels:'orbit-grey'}).wheels,'orbit-grey','a real pairing stays');
 assert.equal(cleanLook({design:'799m',wheels:'reflex-silver'}).wheels,'bicolour');
 assert.equal(readWire({p:'misano-blue',c:'gold',w:'gold-bronze',t:'dark'}).calipers,'red','an older client\'s look in a room');
 // A version 1 save: the look moves to real options and the file is rewritten as version 2.
 const v1={v:1,seeded:true,totals:{distance:254300,runs:31,clean:12},best:312.8,medals:{bronze:1,silver:1,gold:1,author:1},
  seen:['first','bronze','clean3','km50','silver','clean10','km200','gold','author'],look:{...old,wheels:'reflex-silver'}};
 const store=memory({[PROFILE_KEY]:JSON.stringify(v1)});
 const pr=driverProfile(store);
 assert.deepEqual(pr.look,{...DEFAULT_LOOK,paint:'thundernight',calipers:'red',tint:'clear',livery:'twin'});
 const saved=JSON.parse(store.getItem(PROFILE_KEY));
 assert.equal(saved.v,2);assert.equal(saved.look.calipers,'red');assert.equal(saved.look.wheels,'cerium-grey');
 assert.ok(!saved.seen.includes('clean10'));assert.equal(pr.goals().length,8);
 assert.equal(pr.goals().filter(g=>g.done).length,8,'every remaining goal still done');
 for(const key of ['paint','wheels','calipers'])for(const x of lists[key])assert.ok(pr.unlocked(key,x.id),key+' '+x.id);
}
console.log('garage: profile, goals, plates, palette, room looks and real specs ok');
