// Original vector artwork. node tools/ai-poster.mjs [output.svg]
// The PNG is a 2x rendering of this source. No network or image assets.
import fs from 'node:fs';
const navy='#0c2843', dark='#0c2038', teal='#007f78', mint='#48efc4', ivory='#fff9e9', yellow='#ffbd46', white='#ffffff';
let a=[],seed=102,rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
const put=s=>a.push(s);
const r=(x,y,w,h,f,rx=0)=>put(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${f}"/>`);
const e=(x,y,u,v,f)=>put(`<ellipse cx="${x}" cy="${y}" rx="${u}" ry="${v}" fill="${f}"/>`);
const circ=(x,y,u,f)=>e(x,y,u,u,f);
const path=(d,f='none',c='none',w=1)=>put(`<path d="${d}" fill="${f}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`);
const poly=(points,f)=>put(`<polygon points="${points}" fill="${f}"/>`);
const ln=(x,y,u,v,c,w)=>path(`M${x},${y}L${u},${v}`,'none',c,w);
const text=(x,y,s,z,c,b=700,m='start',extra='')=>put(`<text x="${x}" y="${y}" font-weight="${b}" text-anchor="${m}" font-size="${z}" fill="${c}" ${extra}>${s}</text>`);
const g=(t,o=1)=>put(`<g transform="${t}" opacity="${o}">`),end=()=>put('</g>');
const grad=(name,top,bot)=>put(`<linearGradient id="${name}" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="${top}"/><stop offset="1" stop-color="${bot}"/></linearGradient>`);
put('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600" viewBox="0 0 1200 1600" font-family="Noto Sans CJK SC, Microsoft YaHei, PingFang SC, sans-serif"><title>临江公共交通模拟器 · 这趟车，AI 来开</title><defs>');
grad('sky','#8ae2ec','#fff5d0');grad('river','#53bfc8','#b4e8dd');grad('street','#57768a','#233e5b');grad('glass','#143854','#32728a');grad('cab','#214f69','#0e304c');grad('skin','#ffffff','#c0dfde');grad('paint','#1cc19e','#008779');put('</defs>');
r(0,0,1200,710,'url(#sky)');circ(945,454,159,'#fff5c1');circ(945,454,131,'#ffcf70');
function cloud(x,y,s){g(`translate(${x} ${y}) scale(${s})`,.8);path('M0 0 Q20 -22 58 -20 Q66 -60 121 -49 Q155 -117 232 -77 Q254 -64 264 -41 Q307 -50 329 -23 Q375 -23 394 0Z','#fffdf2');end()}
cloud(-184,353,1.16);cloud(985,319,.85);cloud(390,476,.58);cloud(704,421,.56)
path('M0 519 L91 474L152 492L237 456L299 481L380 470 L440 508 L566 449 L615 475 L698 440 L743 473 L815 458 L929 522 L1008 490 L1066 505 L1200 422 V693H0Z','#9fd0c4')
for(let layer=0;layer<2;layer++){
 let x=-10;while(x<1200){
 let w=23+rand()*58, h=45+rand()*115+(x<400?rand()*85:0),y=672-h+layer*16;
 if(x>275 && x<640){y-=90;h+=90} const f=layer?['#679eae','#78b2bc','#4e8ca7'][Math.floor(rand()*3)]:'#9bc6c8';
 r(x,y,w,h,f);r(x+w*.69,y,w*.31,h,layer?'#50849a':'#83b3be');if(h>140)r(x+w*.17,y-12,w*.45,12,f)
 for(let t=y+9;t<662;t+=13)r(x+4,t,w*.52,4,layer?'#abd7da':'#cbdfd5')
 x+=w+rand()*9}
}
r(0,656,1200,156,'url(#river)')
for(let i=0;i<90;i++){const x=rand()*1200,y=661+rand()*113;r(x,y,rand()*80+6,rand()*4+1,i%3?'#9ce0d9':'#fcf1c2',2)}
// Twin-pylon cable bridge.
for (let [x,y,k] of [[722,429,.7],[1004,350,1]]) {
 for(let j=1;j<10;j++){ln(x,y+j*11,x-j*21*k,606,ivory,2.8);ln(x,y+j*11,x+j*21*k,606,ivory,2.8)}
 poly([[x-12*k,y],[x+3*k,y],[x+21*k,674],[x-27*k,674]],'#fffbea')
 poly([[x+3*k,y],[x+10*k,y+6],[x+35*k,674],[x+21*k,674]],'#81a9ac')
}
r(507,604,693,12,'#fcf4d2');r(507,616,693,10,'#507d91')
for(let i=0;i<4;i++)r(563+i*173,626,12,40,'#6994a5')
function tree(x,y,s){g(`translate(${x} ${y}) scale(${s})`);path('M-7 0 L-4 -130 L6 -130 L9 0Z','#705b45');ln(1,-49,-36,-95,'#705b45',6);circ(-32,-118,42,'#1d856e');circ(16,-131,52,'#329e70');circ(-16,-164,49,'#64b668');circ(-33,-169,31,'#a0d263');circ(30,-105,23,'#157b69');end()}
for(let i=0;i<7;i++)tree(-15+i*86,774,.72+rand()*.48);tree(1151,770,1.3);tree(1230,770,1.8);
r(0,773,1200,442,'url(#street)');poly('0,750 1200,750 1200,787 0,821','#f6e5be');poly('0,821 1200,787 1200,800 0,842','#a7babe')
for(let j=0;j<11;j++)ln(j*125,742,j*125,762,'#447480',5);ln(0,739,1200,739,'#618f9d',9)
poly('0,917 704,1207 652,1207 0,936','#faf9dd');poly('0,883 779,1167 782,1175 0,888','#ffd263')
for(let j=0;j<6;j++){const x=726+j*106,y=1165-j*39;poly([[x,y],[x+53,y-19],[x+260,y+88],[x+201,y+112]],'#d8eae5')}
// Sky signature and game title.
g('translate(63 48)');r(0,0,57,57,navy,15);r(12,8,33,37,mint,6);r(16,16,25,14,navy,3);r(17,40,5,8,mint,2);r(35,40,5,8,mint,2);circ(20,36,2.5,navy);circ(37,36,2.5,navy);end()
text(139,92,'临江公共交通模拟器',35,navy,700)
text(1131,90,'乘坐模式',26,navy,700,'end')
ln(902,80,994,80,teal,4);circ(902,80,7,teal);circ(994,80,7,teal)
text(55,242,'这趟车，',124,navy,900,'start','stroke="#0c2843" stroke-width="3"')
text(535,242,'AI 来开',124,teal,900,'start','stroke="#007f78" stroke-width="3"')
path('M63 332Q306 308 547 321','none','#ffcb54',25)
text(63,331,'挑个靠窗的座位，跟着 102 路逛临江。',43,navy,700)
for(let [x,y,s] of [[135,436,1],[199,401,.75],[515,426,.63]]){g(`translate(${x} ${y}) scale(${s})`);path('M0 0 Q13 -4 23 11 Q31 -3 48 -5','none','#1c6670',4);end()}
// Pole stop and painted kerb.
r(77,560,12,285,navy);r(46,557,74,136,ivory,12);r(46,557,74,62,teal,10);text(83,599,'102',30,white,700,'middle')
for(let i=0;i<4;i++){circ(61,632+i*14,3,teal);r(70,630+i*14,35,4,navy)}
poly('165,917 696,1132 1148,991 607,884','#18324b');poly('120,906 673,1114 1081,990 533,893','#0c233a')
// Side of bus in a projective local frame.
const S=(u,v)=>[139+610*u,679-73*u+v*(216+244*u)]
function panel(u,v,w,h,f){poly([S(u,v),S(u+w,v),S(u+w,v+h),S(u,v+h)],f)}
poly('139,679 341,642 929,601 1057,631 749,606','#e4f7ef')
panel(0,0,1,1,'url(#skin)');panel(0,.69,1,.31,'url(#paint)');panel(0,.967,1,.033,'#01655c');panel(0,.09,1,.53,navy)
for(let j=0;j<8;j++){
 const x=.012+j*.123;panel(x,.125,.114,.445,'url(#glass)');panel(x,.132,.114,.035,'#58a0af');panel(x,.355,.114,.01,'#80baba')
 if(j===2||j===6)continue;
 panel(x+.018,.205,.005,.33,'#eaba53')
 for(let k=0;k<2;k++){let [X,Y]=S(x+.04+k*.049,.398+rand()*.05),s=.65+x*.7
 g(`translate(${X} ${Y}) scale(${s})`);e(0,0,10,13,'#f2bf89');path('M-11 6Q-16 -16 0 -15Q12 -14 11 -5L-2 -5L-6 7Z',navy);path('M-13 15Q-5 8 6 13Q13 16 15 35H-18Z',k?'#6bc5bf':'#6493b3');end()}
}
for(let j of [2,6]){let x=.012+j*.123;panel(x,.112,.114,.83,dark);for(let k=0;k<2;k++){const u=x+.006+k*.055;panel(u,.15,.046,.713,'#19415b');panel(u+.008,.31,.004,.43,yellow);panel(u,.6,.046,.013,'#598395');panel(u,.824,.046,.036,'#559098')}}
poly([S(0,.63),S(.22,.67),S(.24,.725),S(.45,.7),S(.7,.65),S(.75,.69),S(.5,.75),S(.25,.79),S(0,.67)],'#3fc9aa')
for(let x of [.05,.186,.42,.755]){panel(x,.872,.031,.021,yellow)}
for(let i=0;i<7;i++) panel(.011,.73+i*.021,.075,.008,'#015958')
g('matrix(1 .197 0 1 377 907)');text(0,0,'临 江 公 交',22,white,700);end()
function wheel(x,y,s){g(`translate(${x} ${y}) skewY(12) scale(${s})`);e(0,-7,54,71,'#021a2d');e(11,1,48,64,'#081825');e(0,1,47,63,navy);e(-1,1,31,43,'#95b4bd');e(1,2,24,34,'#406377');e(0,0,13,19,'#c7e0df');for(let i=0;i<8;i++)e(18*Math.sin(i*.785),26*Math.cos(i*.785),2.6,3.8,'#132d46');end()}
wheel(243,922,.69);wheel(558,1016,1.07)
// Front fascia, dot-matrix LED and windshield.
path('M746 607Q765 578 818 586L1020 609Q1066 615 1068 669L1083 952Q1086 981 1062 991L768 1080Q745 1084 742 1050Z','url(#skin)')
path('M743 660Q743 604 786 604L1020 627Q1052 630 1054 670L1066 868Q1067 883 1047 887L749 945Z',dark)
path('M762 696L1040 704L1051 870L760 920Z','url(#cab)')
poly('760,696 908,700 807,911 760,919','#306079');poly('923,701 956,701 858,903 825,908','#396d84')
g('matrix(1 .046 0 1 771 674)');text(0,0,'102',54,yellow,900);text(113,-4,'翡翠名苑西',26,'#ffce70',700);end()
ln(780,724,780,863,yellow,6);ln(813,724,813,863,yellow,6);ln(776,723,850,723,yellow,5)
path('M924 879Q920 823 941 807L992 803Q1017 805 1019 861Z','#4b9fc1')
r(956,781,20,32,'#d59265',5);e(966,769,23,31,'#f2be89')
path('M943 779 Q927 742 954 737 Q991 728 992 759 L972 753 L949 761 L950 782Z',dark)
circ(969,770,2.3,navy);circ(985,768,2.3,navy);path('M974 785Q979 787 983 782','none','#81493d',2)
path('M940 809L968 825L993 802L978 818L968 834Z',ivory)
path('M953 860Q994 821 1025 858','none',dark,9);ln(937,841,962,851,'#f7bf8c',11)
poly('761,884 1053,843 1054,870 760,920','#152c40')
for(let x of [795,916]){ln(x,906-(x-795)*.18,x+55,844-(x-795)*.18,dark,5);ln(x-15,851-(x-795)*.18,x+97,838-(x-795)*.18,dark,5)}
path('M743 954L1079 893L1082 960Q1082 980 1060 987L768 1074Q743 1081 743 1053Z','#059c85')
poly('744,1025 1081,938 1080,966 745,1063','#037268');poly('744,1019 1080,934 1079,944 745,1033','#6fe6be')
for(let [x,y,scale] of [[755,961,1],[1009,907,.77]]){g(`translate(${x} ${y}) skewY(-12) scale(${scale})`);r(0,0,74,43,navy,10);r(6,6,62,10,ivory,4);circ(19,29,8,white);circ(39,29,8,white);r(53,22,14,12,yellow,3);end()}
g('translate(882 991) skewY(-14)');r(0,0,67,26,'#98eabe',4);text(34,20,'LJ·102',15,navy,700,'middle');end()
path('M757 696L709 687Q689 686 687 706V735M1052 696L1094 695V727','none',dark,10)
r(669,707,32,72,navy,9);r(675,712,21,59,'#356078',7);r(1081,709,27,58,navy,7)
path('M105 939 L661 1152Q688 1163 724 1150L1132 1004','none',mint,5)
for(let [x,y] of [[105,939],[1132,1004],[709,1154]]){e(x,y,21,11,teal);e(x,y,15,7,mint);e(x,y,6,3,ivory)}
// One continuous route with three illustrated actions.
r(0,1190,1200,410,navy);r(0,1190,1200,7,mint)
text(66,1261,'坐在车上，看看 AI 司机怎么开',34,ivory,700)
ln(78,1381,1122,1381,teal,6)
function auto(x,y,k){g(`translate(${x} ${y}) scale(${k})`);r(-26,-19,52,39,mint,8);r(-20,-14,40,17,navy,4);r(-21,16,9,11,mint,3);r(12,16,9,11,mint,3);circ(-15,11,3,navy);circ(15,11,3,navy);end()}
for(let j=0;j<3;j++){
 const x=208+j*392;g(`translate(${x} 1381)`);circ(0,0,67,mint);circ(0,0,61,navy)
 if(j===0){auto(-21,10,.85);auto(22,-12,.64);ln(-26,-24,-4,-24,yellow,4);ln(-14,-33,-4,-33,yellow,4)}
 if(j===1){circ(7,-32,9,yellow);path('M-17 -7L0 -20L15 -5L27 -5M0 -19L-8 8L10 20L12 33M-8 8L-27 30','none',mint,8);ln(-36,41,34,41,yellow,4)}
 if(j===2){auto(-9,3,.88);ln(27,-25,27,30,mint,5);circ(27,-25,12,yellow)}
 text(0,129,['跟车控速','路口礼让','自动停靠'][j],37,ivory,700,'middle')
 text(0,174,['前车慢下来，公交也收油','转弯看路口，过街先让人','靠站停稳，再开门迎客'][j],24,'#b1d6de',500,'middle');end()
}
put('</svg>');fs.writeFileSync(process.argv[2]||'ai-poster.svg',a.join('\n'));
