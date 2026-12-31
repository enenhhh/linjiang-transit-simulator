// Junction updates must not break the common dispatcher, including a reserved
// follow-on whose fare must start only after the preceding trip is settled.
// This tests the order/kerb ledger, not whole-city driving or pickup latency.
import assert from 'node:assert/strict';
import { Dispatch, tariff } from '../src/taxi/dispatch.js';
import { canStop } from '../src/taxi/roads.js';
const point=(x,i)=>({x,z:0,s:x,edge:i,dir:1,zone:'fixture',name:'P'+i});
const path=(a,b)=>({meters:Math.abs(b.x-a.x),seconds:Math.abs(b.x-a.x)/10,signals:0});
for(const kind of ['cab','eco']){
 const [start,a,b,c,e]=[0,100,3100,3190,4740].map(point);
 const D=new Dispatch({path});D.calendar=8*3600;
 const driver=D.register(start,kind),request=(a,b,rider)=>D.request({a,b,route:path(a,b),kind,rider,source:'driver'});
 const one=request(a,b,'first');assert(D.assign(D.choose(one)));assert.equal(one.state,'pickup');
 D.time=10;driver.pos=a;assert(D.arrive(driver));assert(D.board(driver));assert.equal(one.state,'riding');
 D.predict(driver,200);
 const two=request(c,e,'second'),q=D.choose(two);assert(q.pre);assert.equal(q.from,b);assert(D.assign(q));assert(!D.assign(q));
 D.move(driver,3000,300,10);assert.equal(two.state,'reserved');assert.equal(two.charge,0);assert.equal(two.meters,0);
 D.time=310;driver.pos=b;assert(D.drop(driver));assert(D.settle(driver));assert.equal(one.charge,tariff(kind,3000,0,8));
 assert.equal(driver.current,two);assert.equal(two.state,'pickup');assert.equal(two.meters,0);assert(D.check());
 D.time+=9;driver.pos=c;assert(D.arrive(driver));assert(D.board(driver));D.move(driver,1550,155,10);
 D.time+=155;driver.pos=e;assert(D.drop(driver));assert(D.settle(driver));assert(D.check());
 assert.equal(two.charge,tariff(kind,1550,0,8));assert.equal(D.summary().done,2);assert.equal(D.summary().completedLinks,1);
 assert.equal(D.active.size+D.riders.size+D.claims.size,0);console.log(kind, 'orders',D.summary().done,'links',D.summary().completedLinks,'paid km',D.stats.paid/1000);
}
for(const flag of ['tramMixed','busLane','ramp'])assert(!canStop({lanes:1,speedLimit:40,[flag]:true}));
console.log('PASS: two completed orders for each service, no early meter, duplicate claim, or stale kerb.');
