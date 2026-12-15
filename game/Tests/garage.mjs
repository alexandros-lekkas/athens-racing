// Garage lane units: the profile store (versioned, corrupt-tolerant, seeded
// from existing runs), goals and unlocks, and the number plate filter.
// Usage: node Tests/garage.mjs
import assert from 'node:assert/strict';
import {driverProfile,readProfile,PROFILE_KEY,GOALS,medalFor} from '../Tools/profile.js';
import {plateText,plateGreek,cleanLook,DEFAULT_LOOK,PARTS as CORE,LIVERIES} from '../Tools/car-look.js';
const PARTS={...CORE,livery:LIVERIES};
import {rude} from '../Tools/leaderboard/worker.js';
import {wireLook,readWire,roomLooks} from '../Tools/car-look.js';
import {lookOK,PAINTS as ROOM} from '../Tools/peer-room.js';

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
assert.deepEqual(cleanLook({paint:'nope',finish:'matte',plate:'<b>'}),{...DEFAULT_LOOK,finish:'matte'});
assert.deepEqual(cleanLook(null),DEFAULT_LOOK);
// Every goal gives parts that exist; every part's first entry is free.
for(const g of GOALS)for(const [part,id] of g.gives)assert.ok(PARTS[part].some(x=>x.id===id),g.id+' '+part+':'+id);
for(const [part,list] of Object.entries(PARTS))assert.ok(!GOALS.some(g=>g.gives.some(([p,id])=>p===part&&id===list[0].id)),part+' default is free');

// Corrupt or foreign data reads as a fresh profile, field by field.
for(const raw of [null,'{',JSON.stringify([1,2]),'"text"',JSON.stringify({totals:{runs:-3,distance:'far',clean:9},medals:{gold:'x'},seen:[5,'nope'],look:{paint:'crimson',plate:'ΑΘ'}})]){
 const p=readProfile(raw);
 assert.ok(p.totals.runs>=0&&Number.isFinite(p.totals.distance)&&p.totals.clean<=p.totals.runs,String(raw));
 assert.deepEqual(p.seen,[]);
}
assert.equal(readProfile(JSON.stringify({look:{paint:'crimson'}})).look.paint,'crimson');

// Seeding: a returning player keeps their best, medals and runs; nothing old is announced.
{
 const store=memory({'vouliagmeni.lomvarda.v1.10307':JSON.stringify([110,230,350.2]),
  'vouliagmeni.history.v1.10307':JSON.stringify([{time:400,date:1,impacts:2,hits:4},{time:350.2,date:2,impacts:0,hits:0},{time:500,date:3,valid:false,impacts:0,hits:0}])});
 const pr=driverProfile(store);
 assert.equal(pr.best,350.2);
 assert.deepEqual(Object.keys(pr.medals).sort(),['bronze','silver']);
 assert.equal(pr.totals.runs,3);assert.equal(pr.totals.clean,1);assert.equal(pr.totals.distance,30900);
 assert.ok(pr.unlocked('finish','metallic'),'bronze gives metallic');
 assert.ok(!pr.unlocked('finish','matte'),'gold not yet');
 assert.deepEqual(pr.check(),[],'nothing new to announce');
 assert.ok(JSON.parse(store.getItem(PROFILE_KEY)).seeded);
 // A gold run: medals, unlocks and one announcement each.
 const heard=[];pr.onUnlock(g=>heard.push(...g.map(x=>x.id)));
 const done=pr.record({mode:'trial',time:330,counts:true,clean:true});
 assert.deepEqual(done.map(g=>g.id),['gold']);assert.deepEqual(heard,['gold']);
 assert.equal(pr.best,330);assert.ok(pr.unlocked('finish','matte'));
 assert.deepEqual(pr.record({mode:'trial',time:330,counts:true,clean:false}),[],'announced once');
 // Locked parts never stick; free ones do.
 assert.deepEqual(pr.setLook({paint:'lime',finish:'matte',wheels:'gold',plate:'ika 1',livery:'twin',stripe:'lime'}),{...DEFAULT_LOOK,finish:'matte',plate:'IKA 1'});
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
 assert.equal(again.totals.runs,pr.totals.runs);assert.equal(again.look.finish,'matte');assert.ok(again.totals.distance>=50000);
}
// A stored look with a locked part loads with the default part.
assert.equal(driverProfile(memory({[PROFILE_KEY]:JSON.stringify({v:1,seeded:true,look:{paint:'lime',calipers:'black'}})})).look.paint,'obsidian');
assert.equal(driverProfile(memory({[PROFILE_KEY]:JSON.stringify({v:1,seeded:true,look:{paint:'lime',calipers:'black'}})})).look.calipers,'black');
// No storage at all still works.
{const pr=driverProfile(null);pr.record({time:300,counts:true,clean:true});assert.equal(pr.best,300);assert.equal(medalFor(300),'author');}
// Rooms: the wire keeps part ids only; the host relays known short strings.
assert.deepEqual(wireLook({paint:'crimson',plate:'ika 1',livery:'side'}),{p:'crimson',f:'solid',w:'ferric',c:'blue',t:'clear',n:'IKA 1',l:'side',a:'marble',b:'crimson'});
assert.equal(readWire({l:'twin',a:'lime'}).livery,'twin');
assert.deepEqual(lookOK({p:'crimson',x:'evil',n:'A'.repeat(40),w:3}),{p:'crimson'});
assert.equal(lookOK('crimson'),undefined);assert.equal(lookOK([1]),undefined);
assert.equal(readWire({p:'nope',n:'μαλακ'},rude).paint,'obsidian');assert.equal(readWire({n:'μαλακ'},rude).plate,'');
// Same paint: the earlier driver keeps it; the later one and anyone without a look drive their room paint.
{
 const players=[{id:'h',paint:2,look:wireLook({paint:'aegean'})},{id:'g',paint:5,look:wireLook({paint:'aegean',wheels:'gold'})},
  {id:'o',paint:1},{id:'c',paint:7,look:wireLook({paint:'crimson'})}];
 const r=roomLooks(players,ROOM,rude);
 assert.equal(r.get('h').own,true);assert.equal(r.get('h').swatch,'#1b5aa3');
 assert.equal(r.get('g').own,false);assert.equal(r.get('g').swatch,ROOM[5]);assert.equal(r.get('g').look.wheels,'gold');
 assert.equal(r.get('o').own,false);assert.equal(r.get('o').swatch,ROOM[1]);
 assert.equal(r.get('c').own,true);
 assert.equal(new Set([...r.values()].map(e=>e.swatch)).size,4,'four distinct body colours');
 // Every client gets the same answer; when the first leaves, the second keeps their own paint.
 assert.deepEqual([...roomLooks(players.slice(1),ROOM,rude)].map(([id,e])=>[id,e.own]),[['g',true],['o',false],['c',true]]);
}
console.log('garage: profile, goals, plates and room looks ok');
