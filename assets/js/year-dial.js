/* 年份表盘：刻度排在一段圆弧上，正中一根朱砂指针，转动刻度盘来选年份。
   支持拖动（带惯性吸附）、滚轮、点选与方向键。只负责交互与呈现，
   选定后通过 onChange 把值交给调用方。 */
(function(root) {
  var MINOR_PER_STEP = 4;   // 相邻两项之间的细刻度数
  var OVERSCAN = 3;         // 两端多画几格空刻度，表盘不会戛然而止
  var RUBBER = 0.32;        // 拖出两端时的阻尼

  function YearDial(el, options) {
    var doc = el.ownerDocument;
    var win = doc.defaultView;
    var onChange = (options && options.onChange) || function() {};
    var items = [];
    var marks = [];
    var pos = 0;
    var target = 0;
    var committed = -1;
    var frame = 0;
    var width = 0;
    var spacing = 0;
    var radius = 0;
    var baseline = 0;
    var drag = null;
    var wheelBuffer = 0;
    var wheelTimer = 0;

    el.classList.add('year-dial');
    el.innerHTML = '<svg class="year-dial__arc" aria-hidden="true"><path></path></svg>' +
      '<div class="year-dial__track" aria-hidden="true"></div>' +
      '<span class="year-dial__needle" aria-hidden="true"></span>';
    var arc = el.querySelector('.year-dial__arc');
    var track = el.querySelector('.year-dial__track');
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');

    function clampIndex(value) {
      return Math.max(0, Math.min(items.length - 1, value));
    }

    function measure() {
      width = el.clientWidth;
      baseline = el.clientHeight - 14;
      spacing = width / 3.6;
      radius = width * 1.7;
      // 基线圆弧：圆心在表盘正下方，与刻度使用同一个半径。
      var half = width / 2;
      var drop = radius - Math.sqrt(radius * radius - half * half);
      arc.setAttribute('viewBox', '0 0 ' + width + ' ' + el.clientHeight);
      arc.firstChild.setAttribute('d', 'M0 ' + (baseline + drop) + ' A' + radius + ' ' + radius + ' 0 0 1 ' + width + ' ' + (baseline + drop));
    }

    function build() {
      var html = [];
      for (var step = -OVERSCAN * MINOR_PER_STEP; step <= (items.length - 1 + OVERSCAN) * MINOR_PER_STEP; step += 1) {
        var unit = step / MINOR_PER_STEP;
        var index = step % MINOR_PER_STEP === 0 ? unit : -1;
        var real = index >= 0 && index < items.length;
        html.push('<span class="year-dial__mark' + (real ? ' is-major' : '') + '" data-unit="' + unit + '">' +
          '<i></i>' + (real ? '<b data-index="' + index + '"' + (/^\d+$/.test(items[index].label) ? '' : ' class="is-word"') + '>' + items[index].label + '</b>' : '') + '</span>');
      }
      track.innerHTML = html.join('');
      marks = Array.prototype.map.call(track.children, function(node) {
        return { node: node, unit: Number(node.dataset.unit), label: node.querySelector('b') };
      });
    }

    // 刻度沿圆弧排布：弧长换算成圆心角，越靠两端越低、越斜、越淡。
    function layout() {
      var half = width / 2;
      var nearest = Math.round(clampIndex(pos));
      for (var i = 0; i < marks.length; i += 1) {
        var mark = marks[i];
        var angle = (mark.unit - pos) * spacing / radius;
        var x = radius * Math.sin(angle);
        var y = radius * (1 - Math.cos(angle));
        // 中间一半宽度完全清晰，向两端渐隐。
        var fade = Math.max(0, Math.min(1, (half - Math.abs(x)) / (half * 0.5)));
        mark.node.style.transform = 'translate(' + (half + x).toFixed(2) + 'px,' + (baseline + y).toFixed(2) + 'px) rotate(' + angle.toFixed(4) + 'rad)';
        mark.node.style.opacity = (fade * fade * (3 - 2 * fade)).toFixed(3);
        if (mark.label) mark.label.classList.toggle('is-current', mark.unit === nearest);
      }
      var item = items[nearest];
      if (item) el.setAttribute('aria-valuetext', item.text);
      el.setAttribute('aria-valuenow', String(nearest));
    }

    function settle() {
      var index = Math.round(clampIndex(target));
      if (index === committed) return;
      committed = index;
      el.setAttribute('aria-valuenow', String(index));
      onChange(items[index].value);
    }

    function tick() {
      var gap = target - pos;
      if (Math.abs(gap) < 0.002) {
        pos = target;
        frame = 0;
        layout();
        settle();
        return;
      }
      pos += gap * 0.2;
      layout();
      frame = win.requestAnimationFrame(tick);
    }

    function goTo(index, animate) {
      target = clampIndex(Math.round(index));
      win.cancelAnimationFrame(frame);
      frame = 0;
      if (animate === false) {
        pos = target;
        layout();
        settle();
        return;
      }
      frame = win.requestAnimationFrame(tick);
    }

    function rubberBand(value) {
      var max = items.length - 1;
      if (value < 0) return value * RUBBER;
      if (value > max) return max + (value - max) * RUBBER;
      return value;
    }

    el.addEventListener('pointerdown', function(event) {
      if (event.button > 0 || items.length < 2) return;
      win.cancelAnimationFrame(frame);
      frame = 0;
      drag = { id: event.pointerId, x: event.clientX, start: pos, last: event.clientX, time: event.timeStamp, velocity: 0, moved: false };
      el.setPointerCapture(event.pointerId);
      el.classList.add('is-dragging');
    });

    el.addEventListener('pointermove', function(event) {
      if (!drag || event.pointerId !== drag.id) return;
      var dx = event.clientX - drag.x;
      if (Math.abs(dx) > 4) drag.moved = true;
      var elapsed = Math.max(1, event.timeStamp - drag.time);
      drag.velocity = (event.clientX - drag.last) / elapsed;
      drag.last = event.clientX;
      drag.time = event.timeStamp;
      pos = rubberBand(drag.start - dx / spacing);
      layout();
    });

    function release(event) {
      if (!drag || event.pointerId !== drag.id) return;
      var state = drag;
      drag = null;
      el.classList.remove('is-dragging');
      if (!state.moved) {
        // 没拖动就是点选：点到哪个年份就转到哪个。
        var hit = doc.elementFromPoint(event.clientX, event.clientY);
        var label = hit && hit.closest ? hit.closest('.year-dial__mark b') : null;
        goTo(label ? Number(label.dataset.index) : pos);
        return;
      }
      // 快速拨动时顺着速度再滑一段；慢慢拖动则停在最近的刻度。
      var fling = Math.abs(state.velocity) > 0.5 ? state.velocity * 90 / spacing : 0;
      goTo(pos - fling);
    }

    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);

    el.addEventListener('wheel', function(event) {
      if (items.length < 2) return;
      event.preventDefault();
      wheelBuffer += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      win.clearTimeout(wheelTimer);
      wheelTimer = win.setTimeout(function() { wheelBuffer = 0; }, 180);
      if (Math.abs(wheelBuffer) < 40) return;
      goTo(target + (wheelBuffer > 0 ? 1 : -1));
      wheelBuffer = 0;
    }, { passive: false });

    el.addEventListener('keydown', function(event) {
      var moves = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
      if (event.key === 'Home') goTo(0);
      else if (event.key === 'End') goTo(items.length - 1);
      else if (moves[event.key]) goTo(target + moves[event.key]);
      else return;
      event.preventDefault();
    });

    win.addEventListener('resize', function() {
      if (!items.length) return;
      measure();
      layout();
    });

    return {
      setItems: function(list) {
        items = list.slice();
        el.setAttribute('aria-valuemin', '0');
        el.setAttribute('aria-valuemax', String(Math.max(0, items.length - 1)));
        measure();
        build();
        layout();
      },
      // 外部改值（如 URL 恢复）时直接对准，不触发 onChange。
      setValue: function(value, animate) {
        var index = items.findIndex(function(item) { return item.value === value; });
        if (index < 0) return;
        committed = index;
        if (animate) {
          goTo(index);
        } else {
          win.cancelAnimationFrame(frame);
          frame = 0;
          pos = target = index;
          layout();
        }
      }
    };
  }

  root.YearDial = YearDial;
})(window);
