/* 动画按原图坐标合成，人物和环境共用 418 格显示精度。 */
(function () {
  var frame = document.getElementById('plateFrame');
  if (!frame) return;
  var art = frame.querySelector('.plate__art');
  var air = frame.querySelector('.plate__air').getContext('2d');
  var output = frame.querySelector('.plate__steam').getContext('2d');
  if (!air || !output || !art) return;
  var scene;
  output.imageSmoothingQuality = 'high';
  var SCALE = 3;

  // 远山和街屋只画一次，透过静态插图的窗格显示。
  var town = document.createElement('canvas');
  town.width = town.height = 418;
  var pen = town.getContext('2d');
  pen.beginPath();
  pen.arc(222, 103, 80, Math.PI, 2 * Math.PI);
  pen.lineTo(302, 216);
  pen.lineTo(142, 216);
  pen.clip();
  var sky = pen.createLinearGradient(0, 20, 0, 145);
  sky.addColorStop(0, '#a9adb1');
  sky.addColorStop(1, '#fffaf1');
  pen.fillStyle = sky;
  pen.fillRect(140, 20, 166, 200);
  for (var x = 142; x < 303; x++) {
    var top = Math.round(110 + 6 * Math.sin(x / 11) + 3 * Math.sin(x / 5));
    pen.fillStyle = '#b6b7ba';
    pen.fillRect(x, top, 1, 115);
    pen.fillStyle = '#a4a5aa';
    pen.fillRect(x, Math.round(129 + 7 * Math.sin(x / 14)), 1, 100);
  }
  function house(left, base, width, height, roof) {
    pen.fillStyle = '#ebe6dc';
    pen.fillRect(left, base, width, 216 - base);
    pen.fillStyle = roof;
    for (var i = 0; i < height; i++) {
      var inset = Math.floor(i * width / (2 * height));
      pen.fillRect(left + inset - 1, base - i, width - 2 * inset + 2, 1);
    }
    for (var y = base + 5; y < 211; y += 12) {
      for (var j = left + 3; j < left + width - 2; j += 7) pen.fillRect(j, y, 3, 6);
    }
  }
  house(145, 159, 28, 13, '#9d9589');
  house(178, 149, 13, 21, '#918678');
  house(190, 161, 25, 14, '#a69a8d');
  house(161, 179, 30, 17, '#897f75');
  house(135, 190, 27, 15, '#a09585');
  house(188, 195, 35, 17, '#8e8478');

  // 按实际横框扩展两侧，中心 418 格与原图始终对齐。
  var room = document.createElement('canvas');
  var ink = room.getContext('2d');
  var margin = 0;
  var clockX = 0;
  function furnish() {
    var bounds = frame.getBoundingClientRect();
    if (!bounds.height || !bounds.width) return;
    margin = Math.max(0, Math.round(209 * (bounds.width / bounds.height - 1)));
    room.width = air.canvas.width = 418 + margin * 2;
    room.height = 418;
    ink.translate(margin, 0);
    air.translate(margin, 0);
    clockX = 0;
    if (window.innerWidth <= 720) return;
    var edge = Math.min(80, margin);
    var dark = '#423e40', wood = '#a09a93', paper = '#fffdf9';
    function box(x, y, w, h, color) {
      ink.fillStyle = color;
      ink.fillRect(x, y, w, h);
    }
    function line(x, y, a, b, color, weight) {
      ink.beginPath();
      ink.moveTo(x, y);
      ink.lineTo(a, b);
      ink.lineWidth = weight || 1;
      ink.strokeStyle = color;
      ink.stroke();
    }
    function oval(x, y, w, h, color, angle) {
      ink.beginPath();
      ink.ellipse(x, y, w, h, angle || 0, 0, 2 * Math.PI);
      ink.fillStyle = color;
      ink.fill();
    }
    // 地板与沿墙木饰，边缘逐渐隐入纸面。
    var wash = ink.createLinearGradient(-edge, 0, 418 + edge, 0);
    wash.addColorStop(0, 'transparent');
    wash.addColorStop(0.15, '#908a86');
    wash.addColorStop(0.85, '#908a86');
    wash.addColorStop(1, 'transparent');
    ink.globalAlpha = 0.55;
    [248,252,343,347,352,360,372,389,410].forEach(function (y) {
      box(-edge, y, 418 + edge * 2, 1, wash);
    });
    for (var x = 10 - edge; x < 413 + edge; x += 20) line(x, 254, x, 342, '#c9c2bc');
    ink.globalAlpha = 1;
    oval(208, 395, 168, 12, '#cec7bf');
    oval(208, 395, 161, 10, paper);
    oval(208, 395, 153, 8, '#e1dbd4');

    // 木壳挂钟，上窄下长的摆窗留给活动的铜摆。
    clockX = 366 + Math.round(edge * 0.56);
    var c = clockX;
    box(c - 20, 61, 41, 78, dark);
    box(c - 17, 63, 35, 73, wood);
    box(c - 14, 80, 29, 52, paper);
    box(c - 24, 137, 49, 4, dark);
    box(c - 20, 142, 41, 2, wood);
    [30,28,25,23].forEach(function (r,i) { oval(c, 60, r, r, [dark,wood,dark,paper][i]); });
    for (var m = 0; m < 12; m++) {
      var a = m * Math.PI / 6;
      line(c+17*Math.cos(a),60+17*Math.sin(a),c+21*Math.cos(a),60+21*Math.sin(a),dark,2);
    }
    line(c,60,c-11,53,dark,3);
    line(c,60,c+14,50,dark,2);
    oval(c,60,2,2,dark);

    if (edge < 25) return;
    var right = 404 + edge;
    var left = 381;
    box(left, 173, right-left, 176, '#cdc7c0');
    [169,225,281,337].forEach(function (y, row) {
      box(left-3, y, right-left+6, 6, dark);
      box(left-2, y+1, right-left+4, 3, wood);
      if (!row) return;
      var book = row * 3;
      for (var i=left+5; i<right-9;) {
        var w = Math.min(right-i-4, [6,7,10,6,9,8,5][book%7]);
        var h = [32,32,41,37,43,43,28,36,39,32,45][book%11];
        box(i,y-h,w,h,[dark,'#85665e','#6e7476',wood,'#605a5c'][book%5]);
        box(i+1,y-h+4,w-2,1,paper);
        box(i+1,y-6,w-2,2,paper);
        if (w >= 8) box(i+2,y-h+9,w-4,7,'#e7daca');
        book++;
        i += w + 1;
      }
    });
    [left, right-3].forEach(function (x) { box(x,175,4,181,dark); });
    // 陶盆和枝叶。
    var pot = 24 - Math.round(edge * 0.55);
    oval(pot,359,32,4,'#b1aaa6');
    for (var b = 0; b < 5; b++) {
      var dx = (b-2)*14, dy = 96 - Math.abs(b-2)*19;
      line(pot,314,pot+dx,314-dy,'#524f4e',2);
      for (var k = 2; k <= 6; k++) {
        var side = k % 2 ? 1 : -1;
        var px = pot+dx*k/6, py = 310-dy*k/6;
        oval(px+side*6,py,5,12,k%3?'#515b57':'#848c85',side*0.83);
        line(px-side*2,py+8,px+side*12,py-6,'#d7d8cf');
      }
    }
    for (var j=0;j<44;j++) {
      var half = 23-Math.floor(j/6);
      box(pot-half,314+j,half*2,1,'#77645d');
      box(pot-half+3,314+j,half,1,'#ac9990');
    }
    box(pot-26,310,52,8,dark);
    box(pot-24,311,48,5,'#b8a298');
    box(pot-20,329,40,2,paper);
  }

  var halo = air.createRadialGradient(95, 105, 2, 95, 105, 56);
  halo.addColorStop(0, '#ffc374');
  halo.addColorStop(1, 'rgba(255,211,147,0)');
  function paint(t) {
    air.clearRect(-margin, 0, 418 + margin*2, 418);
    air.globalAlpha = 0.59;
    air.drawImage(room, -margin, 0);
    if (clockX) {
      var swing = 10 * Math.sin(Math.PI * t);
      var end = 121 - swing*swing/66;
      air.strokeStyle = '#443e40';
      air.lineWidth = 2;
      air.beginPath();
      air.moveTo(clockX,90);
      air.lineTo(clockX+swing,end);
      air.stroke();
      air.fillStyle = '#80604c';
      air.beginPath();
      air.arc(clockX+swing,end,6,0,2*Math.PI);
      air.fill();
      air.fillStyle = '#ffe2b1';
      air.fillRect(Math.round(clockX+swing)-3,Math.round(end)-3,4,3);
    }
    // 灯下缓慢翻转的秋叶。
    for (var leaf = 0; leaf < 3; leaf++) {
      var progress = (t / 6 + leaf / 3) % 1;
      var lx = Math.round(48 + leaf*28 + 17*Math.sin(t*Math.PI/3 + leaf*2));
      var ly = Math.round(104 + 112*progress);
      air.globalAlpha = 0.87*Math.sin(progress*Math.PI);
      air.fillStyle = ['#8c4233','#b27c50','#8e6651'][leaf];
      var tilt = Math.cos(2*Math.PI*t/3+leaf);
      for (var n=-4;n<=4;n++) {
        var radius = Math.round((4-Math.abs(n))*0.75);
        air.fillRect(lx+n,ly+Math.round(tilt*n)-radius,1,1+radius*2);
      }
    }
    air.globalAlpha = 0.47;
    air.drawImage(town, 0, 0);
    air.globalAlpha = 0.5 + 0.38 * Math.sin(t * Math.PI / 3);
    air.fillStyle = halo;
    air.fillRect(39, 49, 112, 112);
    for (var i = 0; i < 14; i++) {
      var phase = (t / (8 + i % 5) + i * 0.37) % 1;
      air.globalAlpha = 0.46 * Math.sin(phase * Math.PI);
      air.fillStyle = '#a2753c';
      var size = i % 3 ? 1 : 2;
      air.fillRect(Math.round(65 + i * 43 % 132 + 4 * Math.sin(t + i)),
        Math.round(185 - i * 23 % 90 - phase * 42), size, size);
    }

    paintFigure(t);
  }

  /* ──────────────────────────────────────────────
     人物与兔子：整张插图在原图分辨率上重画，
     呼吸只拉伸蒙版内的像素（腰线、桌面不动，越往上抬得越多），
     眨眼把上睫毛移下来、眼眶内补肤色。蒙版是二值的，接缝处不会出现半透明边。
     ────────────────────────────────────────────── */
  var BODIES = [
    // 智乃：窗框与拱窗之间、腰线以上，头顶最多抬 4 像素
    { poly: [[668,150],[828,150],[880,190],[893,240],[895,330],[895,735],[668,735]],
      anchor: 735, amp: 4, period: 4.4, phase: 0 },
    // 背部起伏约两个显示像素，前爪和桌面保持不动。
    { poly: [[124,712],[124,660],[150,610],[195,592],[245,592],[278,612],[299,640],[301,712]],
      anchor: 705, amp: 7, period: 5.6, phase: 0.35 }
  ];
  var EYES = [
    { erase: [[656,398],[663,395],[672,394],[684,396],[691,401],[695,410],[696,422],[693,429],[686,429],[677,425],[667,417],[658,409]],
      lash: [656, 394, 697, 409], shift: 14 },
    { erase: [[733,384],[740,381],[750,379],[766,379],[780,382],[792,385],[798,388],[793,394],[786,397],[779,404],[773,413],[766,420],[756,421],[748,418],[743,410],[739,400],[733,393]],
      lash: [733, 379, 799, 396], shift: 17 }
  ];
  // 长发：发根不动、越到发梢摆得越多，摆动沿发丝往下传。两处都在身体蒙版之外。
  var HAIRS = [
    // 右侧垂到椅面的长发
    { poly: [[880,330],[930,380],[975,450],[1000,520],[1012,600],[1016,700],[1010,790],[990,838],[940,842],[905,800],[895,700],[895,500],[882,400]],
      root: 330, tip: 840, amp: 6, phase: 0 },
    // 左脸旁垂到袖口的一缕
    { poly: [[668,240],[668,560],[650,604],[625,642],[600,642],[588,560],[586,420],[600,320],[630,250]],
      root: 240, tip: 645, amp: 4, phase: 0.18 }
  ];
  var HAIR_PERIOD = 6.2;
  var HAIR_EDGE = 12;
  var SKIN = '#faf9f8';
  var EYE_Y = 405;
  var CUP_Y = 540;
  // 一轮 26 秒里的眨眼时刻，其中两处连眨两下；每次眨眼三帧：半闭、全闭、半闭。
  var BLINKS = [1.2, 5.6, 5.9, 10.3, 14.1, 18.7, 19.0, 22.8];
  var BLINK_CYCLE = 26;
  var figureReady = false;

  function canvasOf(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return ctx;
  }

  function tracePath(ctx, points, dx, dy) {
    ctx.beginPath();
    points.forEach(function (p, i) {
      ctx[i ? 'lineTo' : 'moveTo'](p[0] - dx, p[1] - dy);
    });
    ctx.closePath();
  }

  function buildMask(points) {
    var xs = points.map(function (p) { return p[0]; });
    var ys = points.map(function (p) { return p[1]; });
    var x = Math.min.apply(null, xs), y = Math.min.apply(null, ys);
    var w = Math.max.apply(null, xs) - x, h = Math.max.apply(null, ys) - y;
    var ctx = canvasOf(w, h);
    tracePath(ctx, points, x, y);
    ctx.fill();
    // 抗锯齿边缘取整为全有或全无，拉伸层与原图在接缝处严丝合缝。
    var data = ctx.getImageData(0, 0, w, h);
    for (var i = 3; i < data.data.length; i += 4) data.data[i] = data.data[i] >= 128 ? 255 : 0;
    ctx.putImageData(data, 0, 0);
    return { canvas: ctx.canvas, x: x, y: y, w: w, h: h, work: canvasOf(w, h) };
  }

  function buildLash(box) {
    var w = box[2] - box[0], h = box[3] - box[1];
    var ctx = canvasOf(w, h);
    ctx.drawImage(art, box[0], box[1], w, h, 0, 0, w, h);
    // 只搬睫毛的深色像素，周围的肤色和发丝留在原处。
    var data = ctx.getImageData(0, 0, w, h);
    for (var i = 0; i < data.data.length; i += 4) {
      if (data.data[i] + data.data[i + 1] + data.data[i + 2] > 420) data.data[i + 3] = 0;
    }
    ctx.putImageData(data, 0, 0);
    // 同形状的肤色剪影，用来抹去原位置的睫毛而不碰压在上面的发丝。
    var cover = canvasOf(w, h);
    cover.drawImage(ctx.canvas, 0, 0);
    cover.globalCompositeOperation = 'source-in';
    cover.fillStyle = SKIN;
    cover.fillRect(0, 0, w, h);
    return { lash: ctx.canvas, cover: cover.canvas };
  }

  // 位移权重：蒙版内离边缘越远越接近 1，边缘处为 0，摆动的发丝与周围不留断口。
  function buildHair(hair) {
    var m = buildMask(hair.poly), w = m.w, h = m.h;
    var alpha = m.canvas.getContext('2d').getImageData(0, 0, w, h).data;
    var dist = new Float32Array(w * h);
    var far = 1e4, i, x, y;
    for (i = 0; i < w * h; i++) dist[i] = alpha[i * 4 + 3] ? far : 0;
    // 两遍倒角距离变换，求每个像素到蒙版边缘的近似距离。
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      if (!dist[i]) continue;
      var d = x && y ? dist[i - w - 1] + 1.4 : 0;
      if (y) d = Math.min(d, dist[i - w] + 1);
      if (x) d = Math.min(d, dist[i - 1] + 1);
      if (y && x < w - 1) d = Math.min(d, dist[i - w + 1] + 1.4);
      dist[i] = x && y && x < w - 1 ? d : 0;
    }
    for (y = h - 1; y >= 0; y--) for (x = w - 1; x >= 0; x--) {
      i = y * w + x;
      if (!dist[i]) continue;
      if (x < w - 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1);
      if (y < h - 1) dist[i] = Math.min(dist[i], dist[i + w] + 1);
      if (y < h - 1 && x < w - 1) dist[i] = Math.min(dist[i], dist[i + w + 1] + 1.4);
      if (y < h - 1 && x) dist[i] = Math.min(dist[i], dist[i + w - 1] + 1.4);
    }
    for (i = 0; i < w * h; i++) dist[i] = Math.min(1, dist[i] / HAIR_EDGE);
    var pick = canvasOf(w, h);
    pick.drawImage(art, m.x, m.y, w, h, 0, 0, w, h);
    hair.box = m;
    hair.weight = dist;
    hair.source = pick.getImageData(0, 0, w, h);
    hair.output = pick.createImageData(w, h);
  }

  function drawHair(hair, t) {
    var m = hair.box, w = m.w, h = m.h, weight = hair.weight;
    var src = hair.source.data, out = hair.output.data;
    for (var y = 0; y < h; y++) {
      var along = Math.max(0, Math.min(1, (m.y + y - hair.root) / (hair.tip - hair.root)));
      var sway = hair.amp * Math.pow(along, 1.3) *
        Math.sin(2 * Math.PI * (t / HAIR_PERIOD + hair.phase) - 1.8 * along);
      for (var x = 0; x < w; x++) {
        var i = y * w + x;
        var sx = x - Math.round(sway * weight[i]);
        if (sx < 0) sx = 0; else if (sx >= w) sx = w - 1;
        var from = (y * w + sx) * 4, to = i * 4;
        out[to] = src[from];
        out[to + 1] = src[from + 1];
        out[to + 2] = src[from + 2];
        out[to + 3] = src[from + 3];
      }
    }
    scene.putImageData(hair.output, m.x, m.y);
  }

  function prepareFigure() {
    if (figureReady || !art.naturalWidth) return;
    try {
      scene = canvasOf(art.naturalWidth, art.naturalHeight);
      BODIES.forEach(function (b) { b.mask = buildMask(b.poly); });
      EYES.forEach(function (e) { e.sprite = buildLash(e.lash); });
      HAIRS.forEach(buildHair);
    } catch (err) {
      return; // 取不到像素时保留原图，只是不动。
    }
    figureReady = true;
    sync();
  }

  function breath(body, t) {
    var u = (t / body.period + body.phase) % 1;
    return Math.round(body.amp * (0.5 - 0.5 * Math.cos(2 * Math.PI * u)));
  }

  // 拉伸后某一高度实际上移的像素数。
  function liftAt(body, lift, y) {
    return Math.round(lift * (body.anchor - y) / (body.anchor - body.mask.y));
  }

  function drawBody(body, lift) {
    if (!lift) return;
    var m = body.mask, work = m.work, above = body.anchor - m.y, below = m.y + m.h - body.anchor;
    work.clearRect(0, 0, m.w, m.h);
    work.drawImage(art, m.x, m.y, m.w, above, 0, -lift, m.w, above + lift);
    if (below > 0) work.drawImage(art, m.x, body.anchor, m.w, below, 0, above, m.w, below);
    work.globalCompositeOperation = 'destination-in';
    work.drawImage(m.canvas, 0, 0);
    work.globalCompositeOperation = 'source-over';
    // 先挖掉蒙版内的原图，再放入拉伸后的像素，不留重影。
    scene.globalCompositeOperation = 'destination-out';
    scene.drawImage(m.canvas, m.x, m.y);
    scene.globalCompositeOperation = 'source-over';
    scene.drawImage(work.canvas, m.x, m.y);
  }

  // 垂耳贴在桌面上，偶尔向外轻拨一下再慢慢收回。沿用已经画好呼吸的这一帧。
  var earPatch = canvasOf(84, 84);
  function twitchEar(t) {
    var phase = t % 23;
    var elapsed = phase < 16.7 ? phase - 3.3 : phase - 16.7;
    if (elapsed <= 0 || elapsed >= 0.7) return;
    var u = elapsed < 0.2 ? elapsed / 0.2 : (0.7 - elapsed) / 0.5;
    var offset = 5 * u * u * (3 - 2 * u);
    var x = 150, y = 642, w = earPatch.canvas.width, h = earPatch.canvas.height;
    var mid = w / 2;
    earPatch.clearRect(0, 0, w, h);
    earPatch.drawImage(scene.canvas, x, y, w, h, 0, 0, w, h);
    // 耳根和贴桌的下边缘不动，两侧逐渐收窄位移，避免整块平移露出接缝。
    for (var row = 0; row < h; row++) {
      var weight = Math.min(row / 65, (h - row) / 19);
      var shift = Math.round(offset * weight * weight);
      if (!shift) continue;
      scene.drawImage(earPatch.canvas, 0, row, mid, 1, x, y + row, mid - shift, 1);
      scene.drawImage(earPatch.canvas, mid, row, w - mid, 1, x + mid - shift, y + row, w - mid + shift, 1);
    }
  }

  function blinkLevel(t) {
    var at = t % BLINK_CYCLE;
    for (var i = 0; i < BLINKS.length; i++) {
      var step = Math.floor((at - BLINKS[i]) * 10 + 1e-6);
      if (step >= 0 && step < 3) return step === 1 ? 1 : 0.5;
    }
    return 0;
  }

  function drawEyes(level, lift) {
    if (!level) return;
    EYES.forEach(function (e) {
      var s = Math.round(e.shift * level);
      var mid = Math.round((e.lash[1] + e.lash[3]) / 2);
      scene.save();
      scene.translate(0, -lift);
      scene.drawImage(e.sprite.cover, e.lash[0], e.lash[1]);
      tracePath(scene, e.erase, 0, 0);
      scene.clip();
      scene.fillStyle = SKIN;
      // 眼眶内从睫毛带中线往下补肤色：半闭只到睫毛新位置，全闭盖住整个眼眶。
      scene.fillRect(e.lash[0], mid, e.lash[2] - e.lash[0], level < 1 ? e.lash[3] + s - mid : 60);
      scene.restore();
      scene.drawImage(e.sprite.lash, e.lash[0], e.lash[1] + s - lift);
    });
  }

  function drawSteam(t, lift) {
    scene.setTransform(SCALE, 0, 0, SCALE, 0, -lift);
    scene.fillStyle = '#513c29';
    for (var strand = 0; strand < 2; strand++) {
      for (var h = 0; h < 34; h++) {
        var u = (t / 3.6 + strand / 2 - h / 32 + 1) % 1;
        scene.globalAlpha = 0.58 * (1 - h / 34) * Math.pow(Math.sin(u * Math.PI), 2);
        var drift = Math.sin(h / 4 - 2 * t + strand) * (1 + h / 10);
        // 在下巴高度前向左散开，避开脸部轮廓。
        scene.fillRect(Math.round(231 + strand * 6 + drift - Math.min(h * 0.86, 21)), 175 - h, 3, 1);
      }
    }
    scene.globalAlpha = 1;
    scene.setTransform(1, 0, 0, 1, 0, 0);
  }

  function paintFigure(t) {
    if (!figureReady) return;
    var girl = BODIES[0];
    var lift = breath(girl, t);
    scene.imageSmoothingEnabled = false;
    scene.clearRect(0, 0, scene.canvas.width, scene.canvas.height);
    scene.drawImage(art, 0, 0);
    // 头发整块替换像素，先画；身体蒙版、眼睛和热气随后叠在上面。
    HAIRS.forEach(function (hair) { drawHair(hair, t); });
    BODIES.forEach(function (b, i) { drawBody(b, i ? breath(b, t) : lift); });
    twitchEar(t);
    drawEyes(blinkLevel(t), liftAt(girl, lift, EYE_Y));
    drawSteam(t, liftAt(girl, lift, CUP_Y));

    // 最后统一采样，保留眨眼和发丝的小幅位移，不让五官单独呈现高清线条。
    output.clearRect(0, 0, output.canvas.width, output.canvas.height);
    output.drawImage(scene.canvas, 0, 0, output.canvas.width, output.canvas.height);
    // 后台标签会暂停绘制，首帧成功写入后才能隐藏静态图。
    if (!frame.classList.contains('is-live')) frame.classList.add('is-live');
  }

  var visible = true;
  var timer;
  var tick = 0;
  function sync() {
    clearInterval(timer);
    if (!visible || document.hidden) return;
    paint(tick / 10);
    timer = setInterval(function () { paint(++tick / 10); }, 100);
  }
  function resize() {
    furnish();
    sync();
  }
  new ResizeObserver(resize).observe(frame);
  window.matchMedia('(max-width: 720px)').addEventListener('change', resize);
  document.addEventListener('visibilitychange', sync);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      sync();
    }).observe(frame);
  }
  resize();
  if (art.complete) prepareFigure();
  else art.addEventListener('load', prepareFigure);
})();

/* ──────────────────────────────────────────────
   卷首人物 —— 鼠标划过时的克制视差
   随指针在框内 ±6px 漂移并微微放大，离开复位。
   窗景、插图和蒸汽三层一起移动，保持像素对齐。
   ────────────────────────────────────────────── */
(function () {
  var frame = document.getElementById('plateFrame');
  if (!frame) return;
  var layers = frame.querySelectorAll('.plate__air, .plate__art, .plate__steam');
  var raf = null, dx = 0, dy = 0;

  function apply() {
    var value = 'translate(' + dx + 'px,' + dy + 'px) scale(1.015)';
    for (var i = 0; i < layers.length; i++) layers[i].style.transform = value;
    raf = null;
  }

  frame.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    var r = frame.getBoundingClientRect();
    dx = ((e.clientX - r.left) / r.width - 0.5) * 6;
    dy = ((e.clientY - r.top) / r.height - 0.5) * 6;
    if (!raf) raf = requestAnimationFrame(apply);
  });

  frame.addEventListener('pointerleave', function () {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    for (var i = 0; i < layers.length; i++) layers[i].style.transform = '';
  });
})();
