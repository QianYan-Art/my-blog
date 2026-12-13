/* 两层环境画布共用插图的 418 像素坐标。 */
(function () {
  var frame = document.getElementById('plateFrame');
  if (!frame) return;
  var air = frame.querySelector('.plate__air').getContext('2d');
  var steam = frame.querySelector('.plate__steam').getContext('2d');
  if (!air || !steam) return;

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

    steam.clearRect(196, 140, 50, 38);
    steam.fillStyle = '#513c29';
    for (var strand = 0; strand < 2; strand++) {
      for (var h = 0; h < 34; h++) {
        var u = (t / 3.6 + strand / 2 - h / 32 + 1) % 1;
        steam.globalAlpha = 0.58 * (1 - h / 34) * Math.pow(Math.sin(u * Math.PI), 2);
        var drift = Math.sin(h / 4 - 2 * t + strand) * (1 + h / 10);
        // 在下巴高度前向左散开，避开脸部轮廓。
        steam.fillRect(Math.round(231 + strand * 6 + drift - Math.min(h * 0.86, 21)), 175 - h, 3, 1);
      }
    }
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
