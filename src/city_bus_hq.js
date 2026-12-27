// 两个错层玻璃翼、贯穿的调度竖井和一层通长雨棚。大体量直接并入既有
// 地标材质；幕墙格栅、门把手、铭牌只交给近景批次，不创建独立灯或材质。
import { hex } from './city_geo.js';
import { BUS_HQ_NAME, HQ_PLOT } from './bus_headquarters.js';

const wings = [
  { x: -8, z: -23, w: 28, d: 22, floors: 6, tint: '#50879f' },
  { x: 14, z: -25, w: 16, d: 18, floors: 4, tint: '#71a5b2' },
];
const pearl = hex('#ecede7'), mullion = hex('#adc2c9'), ink = hex('#18354d');
const navy = hex('#123d62'), aqua = hex('#0ba595'), lamp = hex('#ffe9b6');

export function busHeadquartersShell({ g, glass, lit, box, P, rot }) {
  box(g, 0, HQ_PLOT.z, 0, HQ_PLOT.hw * 2, .055, HQ_PLOT.hd * 2, hex('#c1c5c5'));
  box(g, 0, -23, .05, 52, 9.55, 28, pearl);
  box(glass, 0, -9, .08, 45, 4.5, .2, hex('#426a80'));
  box(g, 0, -9, 5.05, 39, 4.18, .65, navy);
  // 悬挑雨棚：保留中间步行通道，标牌不被前柱遮挡。
  box(g, 0, -6.95, 4.55, 47, .55, 4.9, ink);
  box(lit, 0, -4.48, 4.64, 46.9, .1, .08, lamp);
  for (const wing of wings) {
    const { x, z, w, d, floors, tint } = wing, h = 4 * floors;
    box(glass, x, z, 9.6, w, h, d, hex(tint));
    for (let i = 1; i <= floors; i++)
      box(g, x, z, 9.18 + i * 4, w + .52, .43, d + .52, pearl);
    box(g, x, z, 9.61 + h, w + 1.3, .39, d + 1.3, ink);
  }
  // 少数值班办公室的灯带随城市夜景一起点亮，均为单面片。
  for (const [wing, floor, bay] of [[0,0,3],[0,0,4],[0,1,9],[0,2,7],[0,4,1],[0,4,2],[0,5,10],[1,0,1],[1,2,4],[1,2,5]]) {
    const { x, z, w, d } = wings[wing];
    const [px, pz] = P(x - w / 2 + bay * 2 + 1, z + d / 2 + .03);
    lit.panel(px, 10.7 + floor * 4, pz, rot, 1.75, 1.76, [0, 0, 1, 1], lamp);
  }
  box(g, 5.3, -12.2, 9.6, 2.9, 24.4, 4, navy);
  box(g, 5.3, -10.17, 9.6, .55, 24.4, .2, aqua);
}

// 此处坐标与主体一致，向街道一侧为局部 +z。
export function busHeadquartersDetails({ box, sign }) {
  for (const { x, z, w, d, floors } of wings) {
    for (let j = -w / 2; j <= w / 2; j += 2)
      box(x + j, z + d / 2, 9.6, .15, floors * 4, .32, mullion);
    const side = Math.sign(x);
    for (let j = -d / 2; j < d / 2; j += 3)
      box(x + side * w / 2, z + j, 9.6, .32, floors * 4, .15, mullion);
  }
  // 通透门厅；双扇入口的把手、横梁及玻璃防撞条。
  for (let i = -7; i <= 7; i++) box(i * 3.2, -8.86, .08, .14, 4.47, .18, ink);
  box(0, -8.86, 3.07, 45, .16, .18, ink);
  box(0, -8.84, 1.24, 44.8, .14, .07, aqua);
  // 主入口处的金属门套、门垫和地砖分缝；没有额外台阶或独立碰撞体。
  box(0, -8.74, 3.05, 6.82, .3, .42, pearl);
  box(0, -7.99, .058, 6.55, .018, 1.61, hex('#405963'));
  const seam = hex('#8c9a9f');
  for (let j = -6; j <= 6; j++) box(j * 4.4, -2.6, .055, .043, .012, 12.68, seam);
  for (let j = 0; j < 3; j++) box(0, -6.3 + 4*j, .055, 58, .012, .05, seam);
  for (const k of [-1, 1]) {
    box(k * 3.2, -8.74, .08, .39, 2.97, .42, pearl);
    box(k * 1.65, -8.78, .08, .075, 3, .18, mullion);
    box(k * .21, -8.72, .82, .07, 1.05, .11, pearl);
    box(k * 21.8, -8.89, .06, 1.65, 4.49, .38, pearl);
    box(k * 20.9, -8.96, 5.16, 2.65, 3.96, .18, mullion);
    for (let j = 0; j < 5; j++)
      box(k * 20.9, -8.84, 5.49 + j * .72, 2.6, .16, .12, pearl);
  }
  sign(0, -8.60, 5.24, 38.5, 3.81, [BUS_HQ_NAME], drawBusHeadquartersSign);
  sign(-12.8, -8.68, 3.30, 6.8, 1.05, ['乘客服务中心', 'PASSENGER SERVICE'], drawDepartment);
  sign(12.8, -8.68, 3.30, 6.8, 1.05, ['运营调度中心', 'OPERATIONS CONTROL'], drawDepartment);
}

function drawDepartment(ctx, w, h, text) {
  ctx.fillStyle = '#123d62';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#43e0c5'; ctx.fillRect(8, 8, 7, h - 16);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 44px "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(text[0], w / 2, 28);
  ctx.fillStyle = '#b4dce8'; ctx.font = 'bold 18px Arial, sans-serif';
  ctx.fillText(text[1], w / 2, 64);
}

// 与其他地标共用图集。用简化换乘线及站点作标记，旁侧保留醒目的中文全称。
function drawBusHeadquartersSign(ctx, w, h) {
  ctx.save();
  ctx.scale(w / 1000, h / 100);
  ctx.fillStyle = '#123d62';
  ctx.fillRect(0, 0, 1000, 100);
  ctx.lineWidth = 11;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = '#43e0c5';
  ctx.beginPath();
  ctx.moveTo(29, 69); ctx.lineTo(49, 69); ctx.lineTo(77, 30); ctx.lineTo(98, 30);
  ctx.stroke();
  for (const [x, y] of [[29, 69], [98, 30]]) {
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#123d62';
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.font = 'bold 63px "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  for (let i = 0; i < BUS_HQ_NAME.length; i++) ctx.fillText(BUS_HQ_NAME[i], 169 + i * 78, 51);
  ctx.restore();
}
