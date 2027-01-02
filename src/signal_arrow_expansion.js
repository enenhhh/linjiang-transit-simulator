// 2027-01-02: exactly the 97 approved, read-only-audited visual approaches.
// This is a display allowlist only. No phase, red-right, or traffic rules.
import {getTurnExits} from './lane_rules.js';
export const ARROW_EXPANSION_0201=Object.freeze([
  Object.freeze([59,3321,'natural-left','left,right,uturn']),
  Object.freeze([75,11432,'natural-left','left,right,uturn']),
  Object.freeze([87,2265,'natural-left','left,right,uturn']),
  Object.freeze([93,3614,'natural-left','left,right,uturn']),
  Object.freeze([106,14509,'natural-left','left,right,uturn']),
  Object.freeze([125,11305,'natural-left','left,right,uturn']),
  Object.freeze([160,12201,'natural-left','left,right,uturn']),
  Object.freeze([283,12499,'natural-left','left,right,uturn']),
  Object.freeze([878,14439,'natural-left','left,right,uturn']),
  Object.freeze([959,2211,'natural-left','left,right,uturn']),
  Object.freeze([1082,9455,'natural-left','left,right,uturn']),
  Object.freeze([1161,13319,'natural-left','left,right,uturn']),
  Object.freeze([1460,3257,'natural-left','left,right,uturn']),
  Object.freeze([1525,4846,'natural-left','left,right,uturn']),
  Object.freeze([1644,12563,'natural-left','left,right,uturn']),
  Object.freeze([1656,9102,'natural-left','left,right,uturn']),
  Object.freeze([1685,11164,'natural-left','left,right,uturn']),
  Object.freeze([1981,10133,'natural-left','left,right,uturn']),
  Object.freeze([2015,15309,'natural-left','left,right,uturn']),
  Object.freeze([2045,11756,'natural-left','left,right,uturn']),
  Object.freeze([2173,9803,'natural-left','left,right,uturn']),
  Object.freeze([2189,13715,'natural-left','left,right,uturn']),
  Object.freeze([2413,12086,'natural-left','left,right,uturn']),
  Object.freeze([2419,11845,'natural-left','left,right,uturn']),
  Object.freeze([2442,12162,'natural-left','left,right,uturn']),
  Object.freeze([2505,11160,'natural-left','left,right,uturn']),
  Object.freeze([2545,8744,'natural-left','left,right,uturn']),
  Object.freeze([3166,1491,'natural-left','left,right,uturn']),
  Object.freeze([3314,13993,'natural-left','left,right,uturn']),
  Object.freeze([4013,2144,'natural-left','left,right,uturn']),
  Object.freeze([4031,14160,'natural-left','left,right,uturn']),
  Object.freeze([4085,9479,'natural-left','left,right,uturn']),
  Object.freeze([4497,2341,'natural-left','left,right,uturn']),
  Object.freeze([4533,2356,'natural-left','left,right,uturn']),
  Object.freeze([4684,11161,'natural-left','left,right,uturn']),
  Object.freeze([4740,2475,'natural-left','left,right,uturn']),
  Object.freeze([4767,2489,'natural-left','left,right,uturn']),
  Object.freeze([4805,2594,'natural-left','left,right,uturn']),
  Object.freeze([5020,2695,'natural-left','left,right,uturn']),
  Object.freeze([5030,11044,'natural-left','left,right,uturn']),
  Object.freeze([5235,10283,'natural-left','left,right,uturn']),
  Object.freeze([5259,2928,'natural-left','left,right,uturn']),
  Object.freeze([5307,14383,'natural-left','left,right,uturn']),
  Object.freeze([5507,11317,'natural-left','left,right,uturn']),
  Object.freeze([5754,9664,'natural-left','left,right,uturn']),
  Object.freeze([5815,14426,'natural-left','left,right,uturn']),
  Object.freeze([5986,11469,'natural-left','left,right,uturn']),
  Object.freeze([6111,10170,'natural-left','left,right,uturn']),
  Object.freeze([6137,3491,'natural-left','left,right,uturn']),
  Object.freeze([6182,14482,'natural-left','left,right,uturn']),
  Object.freeze([6364,14497,'natural-left','left,right,uturn']),
  Object.freeze([6486,14537,'natural-left','left,right,uturn']),
  Object.freeze([6845,10908,'natural-left','left,right,uturn']),
  Object.freeze([7154,14811,'natural-left','left,right,uturn']),
  Object.freeze([7506,9310,'natural-left','left,right,uturn']),
  Object.freeze([7555,10126,'natural-left','left,right,uturn']),
  Object.freeze([7652,4665,'natural-left','left,right,uturn']),
  Object.freeze([7656,14906,'natural-left','left,right,uturn']),
  Object.freeze([7786,11132,'natural-left','left,right,uturn']),
  Object.freeze([7821,4634,'natural-left','left,right,uturn']),
  Object.freeze([8157,4775,'natural-left','left,right,uturn']),
  Object.freeze([8598,15089,'natural-left','left,right,uturn']),
  Object.freeze([8603,9714,'natural-left','left,right,uturn']),
  Object.freeze([8699,5536,'natural-left','left,right,uturn']),
  Object.freeze([8807,5636,'natural-left','left,right,uturn']),
  Object.freeze([9611,15157,'natural-left','left,right,uturn']),
  Object.freeze([10111,6197,'natural-left','left,right,uturn']),
  Object.freeze([10296,11810,'natural-left','left,right,uturn']),
  Object.freeze([10506,11322,'natural-left','left,right,uturn']),
  Object.freeze([10968,15353,'natural-left','left,right,uturn']),
  Object.freeze([11216,6997,'natural-left','left,right,uturn']),
  Object.freeze([11234,6941,'natural-left','left,right,uturn']),
  Object.freeze([11631,15439,'natural-left','left,right,uturn']),
  Object.freeze([11691,7348,'natural-left','left,right,uturn']),
  Object.freeze([11724,10676,'natural-left','left,right,uturn']),
  Object.freeze([12869,7979,'natural-left','left,right,uturn']),
  Object.freeze([12954,8143,'natural-left','left,right,uturn']),
  Object.freeze([13249,8296,'natural-left','left,right,uturn']),
  Object.freeze([13420,10386,'natural-left','left,right,uturn']),
  Object.freeze([13518,8414,'natural-left','left,right,uturn']),
  Object.freeze([13688,15884,'natural-left','left,right,uturn']),
  Object.freeze([13729,15862,'natural-left','left,right,uturn']),
  Object.freeze([99,12228,'ped-right-ban','right,straight,uturn']),
  Object.freeze([150,76,'ped-right-ban','right,straight,uturn']),
  Object.freeze([270,143,'ped-right-ban','right,straight,uturn']),
  Object.freeze([272,12394,'ped-right-ban','right,straight,uturn']),
  Object.freeze([373,217,'ped-right-ban','right,straight,uturn']),
  Object.freeze([647,341,'ped-right-ban','right,straight,uturn']),
  Object.freeze([652,11865,'ped-right-ban','right,straight,uturn']),
  Object.freeze([1081,13287,'ped-right-ban','right,straight,uturn']),
  Object.freeze([1108,13302,'ped-right-ban','right,straight,uturn']),
  Object.freeze([1201,518,'ped-right-ban','right,straight,uturn']),
  Object.freeze([1217,13336,'ped-right-ban','right,straight,uturn']),
  Object.freeze([1378,564,'ped-right-ban','right,straight,uturn']),
  Object.freeze([1921,13597,'ped-right-ban','right,straight,uturn']),
  Object.freeze([2111,847,'ped-right-ban','right,straight,uturn']),
  Object.freeze([2149,863,'ped-right-ban','right,straight,uturn']),
]);

export function approvedArrowExpansion(city,system){
  const result=new Map();
  if(city.seed!==20261029)return result;
  const legal=(e,node)=>getTurnExits(city,e,e.b===node?1:-1);
  for(const [node,edge,bank,expected] of ARROW_EXPANSION_0201){
    const n=city.nodes[node],e=city.edges[edge],info=system.nodes.get(node);
    if(!n||!e||!info||!n.edges.includes(edge)||system.railArrowNodes.has(node)||system.naturalLeftHeads.has(node)||info.overlap||
      n.grade||n.outer||n.roundaboutId||n.bridgeHeadSignal||n.edges.length<3||n.edges.length>4||
      e.lanes<2||city.usableLength(e)<35||n.edges.some(id=>{const q=city.edges[id];return !q||q.removed||q.gradeSep||q.ramp||q.roundaboutRole||q.bridge||q.closed||q.brt;}))continue;
    const turns=new Set(legal(e,node).map(q=>q.turn));
    if([...turns].sort().join(',')!==expected)continue;
    if(bank==='natural-left'){
      const group=info.groups.get(edge);
      if(!group||info.pedOnlyB||!turns.has('left')||n.edges.some(id=>id!==edge&&info.groups.get(id)===group&&legal(city.edges[id],node).length))continue;
    }else if(bank==='ped-right-ban'){
      if(!info.pedOnlyB||turns.has('left')||!turns.has('right'))continue;
    }else continue;
    result.set(node,{edge,bank,turns});
  }
  return result;
}
