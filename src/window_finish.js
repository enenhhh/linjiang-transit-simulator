// One-time daylight and emission bakes on the existing 256px atlases. The
// pattern depends only on the pane, never on the live simulation's random seed.
export function finishWindows(g,em,style){
  const dims={res:[12,14,40,34],brick:[16,16,32,34],glass:[3,8,58,50],curtain:[2,3,30,61]}[style];
  if(!dims)return;
  const residential=style==='res'||style==='brick',cols=style==='curtain'?8:4;
  const [ox,oy,w,h]=dims;
  for(let r=0;r<4;r++)for(let i=0;i<cols;i++){
    const x=ox+i*256/cols,y=oy+r*64,k=(i*17+r*11+i*r*3)%13;
    const grad=g.createLinearGradient(x,y,x,y+h);
    grad.addColorStop(0,'#0b1d2a88');grad.addColorStop(.137,'#1926313d');
    grad.addColorStop(.22,'#b2d6ee2a');grad.addColorStop(.63,'#f4ffff14');grad.addColorStop(1,'#1d2c3d42');
    g.fillStyle=grad;g.fillRect(x,y,w,h);
    if(k<5){
      const height=5+3*k;
      g.fillStyle='#f4e9cc43';g.fillRect(x,y,w,height);
      for(let f=3;f<height;f+=3){
        g.fillStyle='#18253744';g.fillRect(x,y+f,w,1);
        em.fillStyle='#00000047';em.fillRect(x,y+f,w,1);
      }
    }
    g.fillStyle='#13253965';g.fillRect(x,y,2,h);
    g.fillStyle='#f0fcff80';g.fillRect(x+w-1,y,1,h);
    if(residential){
      g.fillStyle='#232f3c48';g.fillRect(x-3,y+h+2,w+6,3);
      g.fillStyle='#eee8d8';g.fillRect(x-4,y+h,w+8,2);
      em.fillStyle='#000';em.fillRect(x+w/2-1,y,2,h);
      if(style==='res')em.fillRect(x,y+12,w,2);
      em.fillStyle='#00000066';em.fillRect(x,y+h-6,w,6);
    }else{
      g.fillStyle='#fff7ef48';g.fillRect(x,y+h-2,w,2);
      if(k%3===1){g.fillStyle='#f0ebce6b';g.fillRect(x+4,y+6,w*.53,1.5)}
    }
  }
}
