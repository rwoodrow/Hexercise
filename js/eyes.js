/*
 * Googly eyes in the g and c of the logo: appear after 90 s with no typing,
 * follow the mouse pointer, and hide again on any key press.
 * Testing: add ?idle=5 to the URL to use a 5 second delay.
 */
(function () {
  var svg = document.querySelector('.logo-eyes');
  if (!svg) return;
  var eyes = Array.prototype.slice.call(svg.querySelectorAll('.eye'));
  var param = Number(new URLSearchParams(location.search).get('idle'));
  var IDLE_MS = (param > 0 ? param : 90) * 1000;
  var PUPIL_R = 11, MARGIN = 3;
  var idleTimer = null, blinkTimer = null;
  var mouse = null;

  function wake() {
    svg.classList.add('awake');
    if (mouse) track(mouse.x, mouse.y);
    scheduleBlink();
  }
  function sleep() {
    svg.classList.remove('awake');
    clearTimeout(blinkTimer);
  }
  function resetIdle() {
    sleep();
    clearTimeout(idleTimer);
    idleTimer = setTimeout(wake, IDLE_MS);
  }
  function scheduleBlink() {
    clearTimeout(blinkTimer);
    blinkTimer = setTimeout(function () {
      eyes.forEach(function (e) { e.classList.add('blink'); });
      setTimeout(function () {
        eyes.forEach(function (e) { e.classList.remove('blink'); });
        if (svg.classList.contains('awake')) scheduleBlink();
      }, 140);
    }, 2500 + Math.random() * 4000);
  }

  // Move each pupil towards the pointer, kept inside its (rotated) eye ellipse.
  function track(clientX, clientY) {
    eyes.forEach(function (eye) {
      var sclera = eye.querySelector('.sclera');
      var group = eye.querySelector('.pupil-group');
      var ctm = sclera.getScreenCTM();
      if (!ctm) return;
      var pt = svg.createSVGPoint();
      pt.x = clientX; pt.y = clientY;
      var p = pt.matrixTransform(ctm.inverse());   // pointer in the eye's own coordinates
      var cx = +sclera.getAttribute('cx'), cy = +sclera.getAttribute('cy');
      var dx = p.x - cx, dy = p.y - cy;
      var dist = Math.hypot(dx, dy);
      if (dist < 0.001) { group.setAttribute('transform', ''); return; }
      var ax = +eye.dataset.rx - PUPIL_R - MARGIN, ay = +eye.dataset.ry - PUPIL_R - MARGIN;
      var ux = dx / dist, uy = dy / dist;
      // distance to the ellipse edge along this direction
      var edge = 1 / Math.sqrt((ux * ux) / (ax * ax) + (uy * uy) / (ay * ay));
      var travel = Math.min(dist, edge);
      group.setAttribute('transform', 'translate(' + (ux * travel).toFixed(2) + ' ' + (uy * travel).toFixed(2) + ')');
    });
  }

  document.addEventListener('mousemove', function (ev) {
    mouse = { x: ev.clientX, y: ev.clientY };
    if (svg.classList.contains('awake')) track(mouse.x, mouse.y);
  });
  window.addEventListener('keydown', resetIdle, true);
  resetIdle();
})();
