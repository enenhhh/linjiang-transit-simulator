// 临江街头第二批车身画稿。各个图形在本地 Canvas 绘制；没有远程图片、电话或真实商标。
// 长版有品牌和一行说明，门侧/车尾只保留品牌，窄面和车顶段只用图案。
export function drawCityWrap(c, skin, role, w, h, paint) {
  const { rect, dot, path, wave, title, pose, star } = paint;
  const { id, name, caption, color:base, accent } = skin;
  const hero = role === 'hero', ribbon = role === 'ribbon', art = role === 'art';
  const emblem = hero || art, white = '#fffefa', cream = '#fff3ca';
  const oval = (x,y,rx,ry,color,angle=0) => {
    c.beginPath();c.ellipse(x,y,rx,ry,angle,0,2*Math.PI);
    c.fillStyle=color;c.fill();
  };
  const arc = (x,y,r,a,b,color,width) => {
    c.beginPath();c.arc(x,y,r,a,b);c.strokeStyle=color;c.lineWidth=width;c.stroke();
  };
  const gradient = (a,b) => {
    const g = c.createLinearGradient(0,0,0,h);
    g.addColorStop(0,a);g.addColorStop(1,b);rect(0,0,w,h,g);
  };
  function wordmark(ink, strip, text, { serif=false, left=0, tilt=0, size=91, shadow }={}) {
    if (ribbon || art) return;
    const x = hero ? w*.5+left : w*.5;
    const y = hero ? 60 : 76;
    const px = hero ? size : role==='tail' ? 57 : 74;
    const max = hero ? 490 : w-47;
    c.save();c.translate(x,y);c.transform(1,0,tilt,1,0,0);
    if (shadow) title(name,4,5,px,shadow,max,serif);
    title(name,0,0,px,ink,max,serif);c.restore();
    if (hero) {
      const width = Math.max(253, caption.length*24+34);
      if (strip) {
        rect(x-width/2,107,width,36,strip);
        for(const s of [-1,1]) dot(x+s*width/2,125,18,strip);
      }
      title(caption,x,124,24,text,width-4);
    }
  }
  function stripes(color,y,steps,span,shear,width) {
    for(let i=-1;i<=steps;i++){
      const x=i*span;
      path(color,[x,y,x+width,y,x+width+shear,h,x+shear,h]);
    }
  }
  // 平行稻穗，供糯米酒和麦田面包房的两种画稿使用。
  function stalk(x,y,angle,color) {
    c.save();c.translate(x,y);c.rotate(angle);
    path(color,[0,42,0,-58],3);
    for(let i=0;i<6;i++){
      const n=19-i*13;
      for(const s of [-1,1])oval(10*s,n,5,12,color,-s*.85);
    }
    oval(0,-57,5,11,color);c.restore();
  }

  if (id==='dental') {
    // 冰青白底，牙冠和弯成微笑的护理弧线，不用医疗十字标志。
    const sky='#e9fffc', blue='#05557c';
    rect(0,0,w,h,sky);
    if (ribbon) {
      wave('#66e5d4',28,64,26,w);wave(base,59,48,0,w);
      for(let i=0;i<w;i+=194)star(i+41,51,17,white);
    } else {
      if(emblem) {
        oval(0,0,184,213,accent);oval(5,12,162,182,base);
        oval(w+22,174,197,190,accent);oval(w+48,175,190,171,base);
        pose(88,82,1,()=>{
          c.beginPath();c.moveTo(0,-52);
          c.bezierCurveTo(-44,-74,-65,-45,-43,-1);
          c.bezierCurveTo(-36,15,-31,61,-17,58);
          c.bezierCurveTo(-5,58,-14,16,0,16);
          c.bezierCurveTo(14,16,7,58,19,58);
          c.bezierCurveTo(33,59,34,23,43,3);
          c.bezierCurveTo(63,-41,48,-72,0,-52);
          c.fillStyle=white;c.fill();
          for(const a of [-18,18])dot(a,-22,5,blue);
          arc(0,-25,23,.64,2.5,base,5);
        });
        star(140,24,13,white);star(32,99,12,accent);
        arc(w-76,48,59,.25,2.91,white,12);
        for(const x of [w-101,w-52])dot(x,40,9,white);
        star(w-28,113,15,accent);
      } else {
        rect(0,0,w,13,accent);rect(0,h-15,w,15,base);
      }
      wordmark(blue,base,white,{size:79});
    }
  } else if (id==='lantern') {
    const vermilion='#db3225', ink='#7a101c';
    gradient(ink,vermilion);
    for(let i=0;i<w;i+=88) {
      const y=ribbon?44:145;
      for(let j=1;j<4;j++)arc(i,y,j*13,Math.PI,Math.PI*2,'#eb6c3c',3);
    }
    rect(0,8,w,3,accent);rect(0,h-10,w,3,accent);
    function lamp() {
      rect(-2,-151,4,121,accent);
      dot(0,-50,9,accent);
      oval(0,-3,64,46,accent);oval(0,-3,60,42,vermilion);
      for(const rx of [46,28,10]) {
        c.beginPath();c.ellipse(0,-3,rx,43,0,0,2*Math.PI);
        c.strokeStyle='#ffac45';c.lineWidth=3;c.stroke();
      }
      for(const y of [-49,37]){
        rect(-28,y,56,8,ink);rect(-21,y,42,5,accent);
      }
      path(cream,[0,-33,28,-3,0,26,-28,-3]);
      title('福',0,-6,31,ink,32,true);
      for(let i=-2;i<3;i++)rect(i*4-1,46,3,24-i*i,accent);
    }
    if (ribbon) for(let x=42;x<w;x+=170)pose(x,36,.54,lamp);
    if (emblem) {
      for(const s of [-1,1]) {
        const a=s<0?0:w;
        pose(a-s*94,73,1.08,lamp);
        pose(a-s*169,34,.42,lamp);
        star(a-s*25,103,13,cream);star(a-s*167,98,8,cream);
      }
    }
    wordmark('#ffe392',ink,cream,{serif:true,shadow:ink});
  } else if (id==='rice') {
    // 老字号产品陈列：稻穗、月轮、瓷瓶。无劝饮语或驾驶情境。
    const parchment='#fff1d3', gold='#be8031', dark='#421731';
    rect(0,0,w,h,parchment);
    if (ribbon) {
      rect(0,0,w,h,base);rect(0,12,w,5,accent);rect(0,71,w,5,accent);
      for(let x=17;x<w;x+=49)oval(x,44,15,6,accent,-.56);
    } else {
      rect(0,5,w,3,gold);rect(0,h-10,w,4,gold);
      if (emblem) {
        dot(93,75,64,'#e8bb70');dot(93,75,58,'#f9d28e');
        for (let i=-1;i<=1;i++) stalk(86+i*27,97,i*.54-.26,base);
        path(gold,[26,123,73,138,165,123,126,136,59,136]);
        dot(w-91,80,76,accent);
        for (let i=-1;i<=1;i+=2)stalk(w-86+i*50,82,i*.35,gold);
        pose(w-91,80,1,()=>{
          path(dark,[-18,-63,18,-63,18,-25,45,-3,38,56,26,65,-26,65,-38,56,-45,-3,-18,-25]);
          path(white,[-14,-57,14,-57,14,-20,40,-1,33,53,24,59,-24,59,-33,53,-40,-1,-14,-20]);
          rect(-24,-69,48,19,base);rect(-24,-56,48,4,gold);
          rect(-14,-41,28,8,base);rect(10,-41,12,37,base);
          dot(0,21,29,gold);dot(0,21,25,base);
          title('酒',0,18,33,cream,39,true);
        });
      }
      wordmark(base,base,parchment,{serif:true,size:93});
    }
  } else if (id==='milk') {
    const midnight='#11366b', coral='#ffac98';
    gradient('#80d9f6','#effcff');
    wave('#7ac770',h*.75,h*.6,19,w);
    wave('#3f956f',h*.90,h*.34,131,w);
    if (ribbon) {
      for(let x=0;x<w;x+=265) {
        oval(x,27,33,14,white);dot(x+17,20,15,white);oval(x+34,29,30,12,white);
      }
    } else if (emblem) {
      pose(94,81,1,()=>{
        for(const s of [-1,1]){
          oval(s*63,-17,33,15,midnight,-s*.31);
          path('#ffcb6e',[s*22,-35,s*56,-68,s*52,-33]);
        }
        oval(0,0,62,58,white);oval(-28,-12,29,35,midnight,.28);
        for(const s of [-1,1]) {
          dot(s*26,-8,10,white);dot(s*26,-8,7,midnight);dot(s*26-2,-11,2.8,white);
        }
        oval(0,34,46,27,coral);
        for(const s of [-1,1])oval(s*19,31,5,7,midnight);
      });
      pose(w-105,84,1,()=>{
        c.rotate(.10);
        path(white,[-41,-34,-17,-67,35,-67,49,-40,49,61,-41,61]);
        rect(-18,-71,52,12,midnight);
        rect(-41,-34,90,72,base);
        rect(17,-34,32,72,midnight);
        rect(-41,49,90,6,base);
        title('鲜',-12,-13,29,white,38);title('奶',-12,16,29,white,38);
        oval(31,3,9,16,white);
      });
    }
    wordmark(midnight,white,midnight,{size:88});
  } else if (id==='lotus') {
    gradient('#063e40',base);
    for(let i=0;i<w;i+=87) {
      oval(i,8,37,9,'#288468');oval(i+28,h-9,30,6,'#50a381');
    }
    function blossom() {
      for (const level of [0,1]) for (const side of [-1,1]) for(let i=3;i>=0;i--) {
        const a=side*i*.43, size=level?36:49, t=level?1:1.35;
        oval(Math.sin(a)*size,17+level*11-Math.cos(a)*size*.58,14*t,size*.82,
          level?'#ffa9a5':i%2?'#fa7288':'#fff1d5',a);
      }
      oval(0,25,24,9,'#ffcf59');
    }
    if (ribbon)for(let x=69;x<w;x+=254)pose(x,55,.53,blossom);
    if (emblem) {
      oval(103,121,98,20,'#379e73');pose(96,91,1,blossom);
      pose(w-101,91,1,()=>{
        oval(0,43,88,12,'#e7b476');
        path(cream,[-68,-18,68,-18,52,16,29,42,-29,42,-52,16]);
        oval(0,-18,68,13,white);oval(0,-18,57,8,'#d8ac47');
        oval(-12,-18,23,4,'#377955',.11);
        for(const x of [-21,0,21]) {
          c.beginPath();c.moveTo(x,-39);c.bezierCurveTo(x+22,-55,x-22,-61,x,-80);
          c.strokeStyle='#9cd4ad';c.lineWidth=4;c.stroke();
        }
        oval(0,8,12,6,base,-.43);
      });
    }
    wordmark(cream,null,accent,{serif:true});
  } else if (id==='bread') {
    const butter='#ffdb6f', brown='#6e2c19';
    rect(0,0,w,h,butter);
    for(let i=0;i<w;i+=48) {
      const top=ribbon?0:h-26;
      rect(i,top,23,26,'#dc5a23');rect(i+24,top+12,24,14,'#f99b39');
      if(ribbon)rect(i+24,top+26,24,27,cream);
    }
    if (ribbon)rect(0,h-16,w,16,brown);
    if (emblem) {
      pose(104,69,1,()=>{
        c.rotate(-.42);
        oval(0,0,91,49,brown);oval(0,0,86,44,'#e7801e');oval(-2,-8,80,34,'#f6a538');
        for(let i=-1;i<=1;i++)oval(i*38,-9,7,26,cream,-.37);
        for(let i=0;i<10;i++)oval((i*71)%130-67,(i*37)%24+2,3,1.9,'#ffd574');
      });
      for(let i=-1;i<=1;i++)stalk(w-102+i*34,79,i*.52,brown);
    }
    wordmark(brown,null,base,{size:85,serif:true});
  } else if (id==='aquarium') {
    const sea='#0555b4', light='#72f3ec';
    gradient(sea,'#11286f');
    wave('#0e78c9',h*.78,h*.5,74,w);
    wave('#20bdd0',h*.94,h*.4,0,w);
    for (let i=0;i<w/17;i++) {
      const x=(i*117+19)%w, y=(i*67+20)%h;
      if (!ribbon && !art && x>155 && x<w-155)continue;
      arc(x,y,i%5+2,0,Math.PI*2,'#55bede',1.7);
    }
    function fish() {
      oval(0,0,21,9,cream);path(cream,[14,0,31,-12,31,12]);dot(-11,-1,2,sea);
    }
    if (ribbon)for(let x=40;x<w;x+=155)pose(x,x%2?25:51,.89,fish);
    if (emblem) {
      pose(91,85,.92,()=>{
        path(light,[37,10,76,-7,66,-47,90,-25,115,-42,98,-9,82,-7,59,30,21,48]);
        oval(-13,0,72,51,light);oval(-18,20,64,30,cream);
        dot(-55,-12,6,base);path('#188ad2',[-4,3,35,9,31,30]);
        arc(-16,-39,25,Math.PI,Math.PI*1.6,white,5);arc(-63,-44,22,-1,0,white,5);
      });
      for(const [i,[x,y]] of [[76,38],[151,66],[73,103],[112,130]].entries())pose(w-x,y,i===1?1.3:.84,fish);
    }
    wordmark(white,null,light,{size:88,shadow:'#0c277b'});
  } else if (id==='opera') {
    const red='#e74838', dark='#191332';
    gradient(dark,base);
    if (ribbon) {
      for(let i=0;i<w;i+=80){
        arc(i,0,38,0,Math.PI,'#f5ad5d',7);dot(i,55,6,accent);
      }
    } else if (emblem) {
      for(let i=0;i<6;i++){
        const x=i*17;
        path(i%2?'#8a234b':'#cf3158',[x,0,x+26,0,x-31,h,x-56,h]);
        path(i%2?'#8a234b':'#cf3158',[w-x,0,w-x-26,0,w-x+31,h,w-x+56,h]);
      }
      pose(103,81,1,()=>{
        oval(0,-6,63,70,cream);oval(0,-4,58,67,red);
        for(const s of [-1,1]) {
          path(white,[s*4,-30,s*26,-57,s*48,-45,s*36,-25,s*45,7,s*22,30,s*7,15]);
          path(dark,[s*2,7,s*15,-18,s*45,-28,s*34,2,s*16,-1,s*6,16]);
          path(white,[s*15,-9,s*35,-14,s*27,-6]);
          path(dark,[s*9,-22,s*32,-48,s*25,-31]);
          path(dark,[s*6,22,s*26,25,s*44,4,s*31,31,s*8,34]);
        }
        path(dark,[-20,40,0,36,20,40,0,52]);dot(0,-45,7,accent);
      });
      pose(w-105,130,1,()=>{
        for(let i=7;i>=-7;i--){
          c.save();c.rotate(i*.133);
          path(i%2?cream:accent,[0,0,-12,-113,11,-113]);path(red,[0,0,-9,-94,9,-94]);
          path(dark,[0,0,-7,-92,7,-92]);path(accent,[0,0,0,-77],2);c.restore();
        }
        dot(0,0,11,accent);
      });
    }
    wordmark('#ffd677',null,cream,{serif:true});
  } else if (id==='cycle') {
    const lime=accent;
    rect(0,0,w,h,lime);
    if (ribbon) {
      stripes(base,0,16,132,-61,86);
    } else if (emblem) {
      pose(102,74,1,()=>{
        for(const x of [-49,51]) {
          arc(x,30,36,0,Math.PI*2,base,9);dot(x,30,6,base);
        }
        path(base,[-49,30,-17,-13,1,30,-49,30,1,30,31,-17,-17,-13],5);
        path(base,[51,30,27,-27,4,-29],6);
        path(base,[-10,-53,14,-47,-15,-14,-26,-21,-12,-49]);
        path(base,[-24,-19,8,-4,-1,31],11);
        path(base,[-2,-45,16,-20,38,-23],8);
        dot(24,-54,14,base);oval(19,-60,22,8,white,.22);
      });
      for(let i=0;i<3;i++){
        const x=w-161+50*i;
        path(base,[x,22,x+30,22,x+63,80,x+30,138,x,138,x+33,80]);
      }
    }
    wordmark(base,base,lime,{size:90,tilt:-.15});
  } else if (id==='courier') {
    const orange='#ff6635';
    rect(0,0,w,h,base);
    if (ribbon) {
      for(let i=0;i<3;i++)rect(i*180,10+i*21,w-320,10,i===1?white:orange);
    } else {
      for(let i=0;i<3;i++)rect(0,h-19+7*i,w,4,i===1?white:orange);
      if (emblem) {
        pose(94,72,1,()=>{
          path(orange,[-85,-16,-32,-5,4,-45,84,-14,66,15,18,37,-41,33]);
          path(white,[-60,42,-20,12,-53,-5,20,7,-23,24]);
          path(white,[-16,-27,-55,-62,35,-45]);
          dot(47,-12,8,white);dot(49,-12,4,base);
        });
        pose(w-105,79,1,()=>{
          rect(-91,-44,114,77,white);
          path(orange,[27,-28,61,-28,87,-3,87,33,27,33]);
          path(white,[35,-21,56,-21,76,1,35,1]);
          for(let i=0;i<3;i++)rect(-91,-19+i*13,78-i*16,7,orange);
          for(const x of [-54,53]){
            dot(x,36,22,base);dot(x,36,17,white);dot(x,36,9,base);
          }
        });
      }
      wordmark(white,orange,white,{size:92,tilt:-.18});
    }
  } else if (id==='home') {
    const cocoa='#603324', clay='#db6735', pale='#fff0d6';
    rect(0,0,w,h,pale);
    if (ribbon) {
      for(let i=0;i<w;i+=144) {
        rect(i,0,94,h,'#d6a065');rect(i+97,0,30,h,base);
      }
    } else {
      rect(0,h-17,w,17,'#eac08b');
      if (emblem) {
        pose(104,86,1,()=>{
          dot(0,-12,72,'#f8c77d');
          rect(-69,-30,138,68,clay);
          for(const s of [-1,1]) {
            rect(s*35-32,-34,64,47,'#f2874f');
            rect(s*74-11,-9,22,52,base);
            rect(s*61-5,42,10,13,cocoa);
          }
          rect(-72,10,144,21,accent);rect(-67,32,134,11,base);
          path('#266058',[-66,-7,-43,-25,-25,0,-50,13]);
        });
        pose(w-140,88,1,()=>{
          rect(-4,-91,6,52,base);dot(0,-14,12,'#eeac4a');
          path(cocoa,[-35,-19,-14,-57,14,-57,35,-19]);
          rect(73,-31,5,62,base);
          for(let i=0;i<3;i++)for(const s of [-1,1])oval(75+s*16,-36+i*22,23,9,'#286b5c',s*-.67);
          path(clay,[45,20,102,20,94,54,54,54]);
        });
      }
      wordmark(cocoa,null,base,{serif:true,size:87});
    }
  } else if (id==='mall') {
    const pink='#dc166b';
    gradient(base,pink);
    if (ribbon) {
      for(let x=10;x<w;x+=105) {
        dot(x+40,45,32,accent);star(x+40,45,21,pink);
      }
    } else if(emblem) {
      function bag(x,y,angle,paper,ink){
        c.save();c.translate(x,y);c.rotate(angle);
        arc(0,-37,19,Math.PI,Math.PI*2,white,6);
        path(paper,[-40,-38,40,-38,49,44,-49,44]);
        star(0,0,25,ink);c.restore();
      }
      bag(58,90,-.27,'#ffa5b8',base);bag(122,83,.15,accent,pink);
      for(let i=0;i<16;i++) {
        const a=i*Math.PI/8;
        const point=(t,r)=>[w-96+Math.cos(t)*r,80+Math.sin(t)*r];
        path(accent,[...point(a,48),...point(a+.196,76),...point(a+.393,48)]);
      }
      dot(w-96,80,56,accent);dot(w-96,80,47,pink);title('惠',w-96,76,67,white,68);
      star(w-177,34,17,white);star(25,23,11,white);
    }
    wordmark(white,accent,base,{size:94,tilt:-.045,shadow:'#81204a'});
  }
}
