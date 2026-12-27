// 只渲染离线验过的真实步行指引；数据由 tools/bake_bus_metro_guides.mjs 生成。
import {BUS_METRO_GUIDES} from '../generated_bus_metro_guides.js';
import {entranceIdentity} from './entrance_sign.js';
import {getMetroLayout} from './layout.js';

export function busEntranceGuide(city,st){
  const r=BUS_METRO_GUIDES[st.id];
  if(!r||r[0]!==st.metro||!st.lines?.length)return null;
  const S=city.metro.stations[r[0]], i=S?.entrances.findIndex(e=>e.label===r[1])??-1;
  if(i<0||S.entrances[i].closed||getMetroLayout(city).stationLayout(S.id).entrances[i]?.closed)return null;
  return {...entranceIdentity(S,S.entrances[i],city.metro.lines),label:r[1],dist:r[2],next:{x:r[3],z:r[4]}};
}
