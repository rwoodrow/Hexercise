/*
 * Creepy crawly bugs: an inactivity indicator.
 *
 * After BUG_IDLE_SECONDS with no typing, bugs crawl out from under the banner,
 * one more every BUG_INTERVAL_SECONDS. Click a bug to squash it, or pick up the
 * net and click bugs to put them in the jar. Once every bug is dealt with,
 * typing stops the infestation and the net and jar go away.
 *
 * Testing: add ?bugs=5 to the URL to use 5 seconds for both timings.
 */
(function () {
    'use strict';

    // ---- Adjustable settings ------------------------------------------------
    var BUG_IDLE_SECONDS = 180;      // no typing for this long -> first bug
    var BUG_INTERVAL_SECONDS = 180;  // then another bug this often
    var MAX_BUGS = 30;               // never more than this many on screen
    var BUG_SPEED = [35, 70];        // pixels per second (min, max)
    var SCORE_KEY = 'hexercise.bugScore';
    // -------------------------------------------------------------------------

    var testParam = Number(new URLSearchParams(location.search).get('bugs'));
    if (testParam > 0) { BUG_IDLE_SECONDS = BUG_INTERVAL_SECONDS = testParam; }

    var COLOURS = [
        { body: '#5b3a1e', head: '#2e1c0d', leg: '#2e1c0d' },   // brown beetle
        { body: '#222222', head: '#111111', leg: '#111111' },   // black ant-ish
        { body: '#3f7d2c', head: '#24501a', leg: '#1d3b14' },   // green bug
        { body: '#b3261e', head: '#1a1a1a', leg: '#1a1a1a' }    // ladybird
    ];
    var SVG_NS = 'http://www.w3.org/2000/svg';

    var state = 'idle';
    var idleTimer = null, releaseTimer = null;
    var bugs = [];
    var netMode = false;
    var layer, smudgeLayer, dock, netBtn, jar, jarBugs, jarCount, scoreEl;
    var caughtThisTime = 0;
    var lastFrame = 0;

    // ---- Score (stored in this browser) -------------------------------------
    function loadScore() {
        try {
            var s = JSON.parse(localStorage.getItem(SCORE_KEY));
            if (s && typeof s.caught === 'number' && typeof s.squashed === 'number') return s;
        } catch (e) { /* storage unavailable */ }
        return { caught: 0, squashed: 0 };
    }
    function saveScore(s) {
        try { localStorage.setItem(SCORE_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
    }
    function bumpScore(field) {
        var s = loadScore();
        s[field] += 1;
        saveScore(s);
        showScore(s);
    }
    function showScore(s) {
        if (!scoreEl) return;
        if (s.caught + s.squashed === 0) { scoreEl.hidden = true; return; }
        scoreEl.hidden = false;
        scoreEl.querySelector('.bs-caught').textContent = s.caught;
        scoreEl.querySelector('.bs-squashed').textContent = s.squashed;
    }

    // ---- Geometry helpers ----------------------------------------------------
    function pageBounds() {
        var d = document.documentElement;
        return {
            w: d.clientWidth,
            h: Math.max(d.scrollHeight, window.innerHeight)
        };
    }
    function bannerRect() {
        var b = document.querySelector('.banner');
        if (!b) return null;
        var r = b.getBoundingClientRect();
        return { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY };
    }
    function rand(a, b) { return a + Math.random() * (b - a); }
    function angleTo(fromA, toA) {               // shortest signed difference
        var d = toA - fromA;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        return d;
    }

    // ---- Bug artwork (faces +x; rotated by heading) -------------------------
    function bugSVG(c, ladybird) {
        var legs = function (cls, pts) {
            return '<g class="legs ' + cls + '" stroke="' + c.leg + '" stroke-width="1.3" stroke-linecap="round" fill="none">' +
                pts.map(function (p) { return '<path d="' + p + '"/>'; }).join('') + '</g>';
        };
        // tripod gait: A = left-front, right-middle, left-back; B = the others
        var A = legs('legs-a', ['M5 -3 L9 -9 L12 -10', 'M1 3 L1 9 L-1 12', 'M-4 -4 L-9 -9 L-12 -9']);
        var B = legs('legs-b', ['M5 3 L9 9 L12 10', 'M1 -3 L1 -9 L-1 -12', 'M-4 4 L-9 9 L-12 9']);
        var spots = ladybird
            ? '<circle cx="-5" cy="-3" r="1.4" fill="#111"/><circle cx="-5" cy="3" r="1.4" fill="#111"/>' +
              '<circle cx="0" cy="-3.2" r="1.2" fill="#111"/><circle cx="0" cy="3.2" r="1.2" fill="#111"/>' +
              '<path d="M-11 0 L3 0" stroke="#111" stroke-width=".8"/>'
            : '<path d="M-10 0 L2 0" stroke="rgba(255,255,255,.18)" stroke-width=".8"/>';
        return '<svg viewBox="-16 -16 32 32" width="30" height="30" aria-hidden="true">' +
            A + B +
            '<path class="antenna" d="M11 -1.5 Q15 -4 16 -7 M11 1.5 Q15 4 16 7" stroke="' + c.leg + '" stroke-width=".9" fill="none"/>' +
            '<ellipse cx="-4" cy="0" rx="8" ry="6" fill="' + c.body + '"/>' +
            spots +
            '<ellipse cx="5" cy="0" rx="3.6" ry="4" fill="' + c.head + '"/>' +
            '<circle cx="9.5" cy="0" r="2.8" fill="' + c.head + '"/>' +
            '<ellipse cx="-6" cy="-2.5" rx="3" ry="1.4" fill="rgba(255,255,255,.22)"/>' +
            '</svg>';
    }

    // ---- Releasing and moving bugs ------------------------------------------
    function releaseBug() {
        if (bugs.length >= MAX_BUGS) return;
        var br = bannerRect();
        var bounds = pageBounds();
        var x = br ? rand(br.left + 60, br.right - 60) : rand(40, bounds.w - 40);
        var y = br ? br.bottom - 22 : -20;
        var ci = Math.floor(Math.random() * COLOURS.length);
        var el = document.createElement('div');
        el.className = 'bug';
        el.innerHTML = bugSVG(COLOURS[ci], ci === 3);
        el.style.setProperty('--gait', rand(0.12, 0.2).toFixed(2) + 's');
        var bug = {
            el: el, x: x, y: y,
            angle: Math.PI / 2 + rand(-0.4, 0.4),
            turn: 0,
            speed: rand(BUG_SPEED[0], BUG_SPEED[1]),
            pausedUntil: 0,
            emerging: true,
            colour: COLOURS[ci]
        };
        el.addEventListener('pointerdown', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            if (netMode) catchBug(bug); else squashBug(bug);
        });
        layer.appendChild(el);
        bugs.push(bug);
        place(bug);
    }

    function place(bug) {
        bug.el.style.transform = 'translate(' + bug.x.toFixed(1) + 'px,' + bug.y.toFixed(1) + 'px) rotate(' + bug.angle.toFixed(3) + 'rad)';
    }

    function step(now) {
        var dt = Math.min(0.05, (now - (lastFrame || now)) / 1000);
        lastFrame = now;
        if (bugs.length) {
            var bounds = pageBounds();
            var br = bannerRect();
            var margin = 30;
            bugs.forEach(function (bug) {
                var paused = now < bug.pausedUntil;
                bug.el.classList.toggle('still', paused);
                if (paused) return;

                // wandering: a turn rate that drifts randomly
                bug.turn += rand(-1, 1) * 6 * dt;
                bug.turn = Math.max(-2.2, Math.min(2.2, bug.turn));
                var steer = bug.turn;

                if (bug.emerging) {
                    steer = angleTo(bug.angle, Math.PI / 2) * 3;   // head straight down out of the banner
                    if (!br || bug.y > br.bottom + 25) bug.emerging = false;
                } else {
                    // keep away from the page edges
                    var target = null;
                    if (bug.x < margin) target = 0;
                    else if (bug.x > bounds.w - margin) target = Math.PI;
                    if (bug.y < margin) target = Math.PI / 2;
                    else if (bug.y > bounds.h - margin) target = -Math.PI / 2;
                    // and don't crawl back under the banner
                    if (br && bug.y < br.bottom + 15 && bug.x > br.left - 10 && bug.x < br.right + 10) target = Math.PI / 2;
                    if (target !== null) { steer = angleTo(bug.angle, target) * 4; bug.turn = 0; }
                    // now and then stop for a moment
                    if (Math.random() < 0.25 * dt) bug.pausedUntil = now + rand(400, 1800);
                }

                bug.angle += steer * dt;
                bug.x += Math.cos(bug.angle) * bug.speed * dt;
                bug.y += Math.sin(bug.angle) * bug.speed * dt;
                bug.x = Math.max(15, Math.min(bounds.w - 15, bug.x));
                bug.y = Math.max(br && bug.emerging ? br.top : 15, Math.min(bounds.h - 15, bug.y));
                place(bug);
            });
        }
        requestAnimationFrame(step);
    }

    function removeBug(bug) {
        var i = bugs.indexOf(bug);
        if (i >= 0) bugs.splice(i, 1);
    }

    // ---- Squash --------------------------------------------------------------
    function squashBug(bug) {
        removeBug(bug);
        bug.el.remove();
        var s = document.createElement('div');
        s.className = 'smudge';
        s.style.left = bug.x + 'px';
        s.style.top = bug.y + 'px';
        s.innerHTML = smudgeSVG(bug.colour);
        smudgeLayer.appendChild(s);
        bumpScore('squashed');
    }

    function smudgeSVG(c) {
        var pts = [];
        var n = 14;
        for (var i = 0; i < n; i++) {
            var a = (i / n) * Math.PI * 2;
            var r = rand(9, 16);
            pts.push((Math.cos(a) * r).toFixed(1) + ',' + (Math.sin(a) * r).toFixed(1));
        }
        var drops = '';
        for (var j = 0; j < 6; j++) {
            var da = rand(0, Math.PI * 2), dr = rand(18, 27);
            drops += '<circle cx="' + (Math.cos(da) * dr).toFixed(1) + '" cy="' + (Math.sin(da) * dr).toFixed(1) + '" r="' + rand(1, 3).toFixed(1) + '"/>';
        }
        var legBits = '';
        for (var k = 0; k < 4; k++) {
            var la = rand(0, Math.PI * 2);
            legBits += '<path d="M' + (Math.cos(la) * 10).toFixed(1) + ' ' + (Math.sin(la) * 10).toFixed(1) +
                ' l' + (Math.cos(la + 0.6) * 9).toFixed(1) + ' ' + (Math.sin(la + 0.6) * 9).toFixed(1) + '"/>';
        }
        return '<svg viewBox="-32 -32 64 64" width="64" height="64" aria-hidden="true">' +
            '<g fill="' + c.body + '" opacity=".72"><polygon points="' + pts.join(' ') + '"/>' + drops + '</g>' +
            '<g stroke="' + c.leg + '" stroke-width="1.2" stroke-linecap="round" fill="none" opacity=".8">' + legBits + '</g>' +
            '<ellipse cx="-2" cy="-2" rx="6" ry="4" fill="#c8c27a" opacity=".45"/>' +
            '</svg>';
    }

    // ---- Net and jar ---------------------------------------------------------
    function setNetMode(on) {
        netMode = on;
        document.body.classList.toggle('bug-net-mode', on);
        netBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    function catchBug(bug) {
        removeBug(bug);
        var from = bug.el.getBoundingClientRect();
        var to = jar.getBoundingClientRect();
        var flyer = bug.el;
        flyer.classList.add('flying');
        document.body.appendChild(flyer);
        flyer.style.transform = 'translate(' + from.left + 'px,' + from.top + 'px) rotate(' + bug.angle + 'rad)';
        flyer.getBoundingClientRect();   // commit start position before animating
        flyer.style.transform = 'translate(' + (to.left + to.width / 2 - 20) + 'px,' + (to.top + to.height * 0.55 - 20) + 'px) rotate(' + (bug.angle + 6) + 'rad) scale(.35)';
        var landed = false;
        function done() {
            if (landed) return;
            landed = true;
            flyer.remove();
            addToJar(bug.colour);
        }
        flyer.addEventListener('transitionend', done);
        setTimeout(done, 900);   // in case transitionend never fires (e.g. background tab)
        bumpScore('caught');
    }

    function addToJar(c) {
        caughtThisTime += 1;
        jarCount.textContent = caughtThisTime;
        var dot = document.createElementNS(SVG_NS, 'ellipse');
        dot.setAttribute('cx', rand(17, 39).toFixed(1));
        dot.setAttribute('cy', rand(36, 60).toFixed(1));
        dot.setAttribute('rx', '3');
        dot.setAttribute('ry', '2');
        dot.setAttribute('fill', c.body);
        dot.setAttribute('transform', 'rotate(' + Math.round(rand(0, 180)) + ' ' + dot.getAttribute('cx') + ' ' + dot.getAttribute('cy') + ')');
        jarBugs.appendChild(dot);
        jar.classList.remove('jiggle');
        void jar.offsetWidth;
        jar.classList.add('jiggle');
    }

    // ---- Infestation lifecycle ----------------------------------------------
    function startIdleTimer() {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(startInfestation, BUG_IDLE_SECONDS * 1000);
    }

    function startInfestation() {
        state = 'infested';
        caughtThisTime = 0;
        jarCount.textContent = '0';
        jarBugs.textContent = '';
        dock.hidden = false;
        releaseBug();
        releaseTimer = setInterval(releaseBug, BUG_INTERVAL_SECONDS * 1000);
    }

    function endInfestation() {
        state = 'idle';
        clearInterval(releaseTimer);
        setNetMode(false);
        dock.hidden = true;
        Array.prototype.forEach.call(smudgeLayer.children, function (s) {
            s.classList.add('fade');
            setTimeout(function () { s.remove(); }, 3000);
        });
        startIdleTimer();
    }

    function onKey() {
        if (state === 'idle') startIdleTimer();
        else if (bugs.length === 0) endInfestation();   // only once every bug is dealt with
    }

    // ---- Set up ------------------------------------------------------------
    function buildDock() {
        dock = document.createElement('div');
        dock.className = 'bug-dock';
        dock.hidden = true;
        dock.innerHTML =
            '<button type="button" class="bug-net" aria-pressed="false" title="Pick up the net, then click bugs to catch them">' +
              '<svg viewBox="0 0 56 56" width="52" height="52" aria-hidden="true">' +
                '<path d="M30 30 L52 52" stroke="#8a5a2b" stroke-width="4" stroke-linecap="round"/>' +
                '<circle cx="20" cy="20" r="15" fill="rgba(255,255,255,.6)" stroke="#555" stroke-width="2.5"/>' +
                '<g stroke="#999" stroke-width=".8"><path d="M8 12 L32 28 M6 20 L28 34 M12 8 L34 22 M20 5 L36 16"/>' +
                '<path d="M8 28 L28 6 M12 33 L33 10 M19 35 L35 17"/></g>' +
              '</svg><span>Net</span></button>' +
            '<div class="bug-jar" title="Bugs caught">' +
              '<svg viewBox="0 0 56 72" width="56" height="72" aria-hidden="true">' +
                '<rect x="12" y="4" width="32" height="9" rx="2" fill="#7a7a7a"/>' +
                '<path d="M14 13 h28 v6 q8 4 8 14 v28 q0 8 -8 8 h-28 q-8 0 -8 -8 v-28 q0 -10 8 -14 z" fill="rgba(190,225,240,.45)" stroke="#5f8fa3" stroke-width="2"/>' +
                '<g class="jar-bugs"></g>' +
                '<path d="M12 30 v26" stroke="rgba(255,255,255,.8)" stroke-width="3" stroke-linecap="round"/>' +
              '</svg><span class="jar-count">0</span></div>';
        document.body.appendChild(dock);
        netBtn = dock.querySelector('.bug-net');
        jar = dock.querySelector('.bug-jar');
        jarBugs = dock.querySelector('.jar-bugs');
        jarCount = dock.querySelector('.jar-count');
        netBtn.addEventListener('click', function () { setNetMode(!netMode); });
    }

    function buildScore() {
        var host = document.querySelector('.intro') || document.querySelector('.panel');
        if (!host) return;
        scoreEl = document.createElement('div');
        scoreEl.className = 'bug-score';
        scoreEl.hidden = true;
        scoreEl.innerHTML = 'Bug score: <b class="bs-caught">0</b> caught &middot; <b class="bs-squashed">0</b> smudged';
        host.appendChild(scoreEl);
    }

    function init() {
        smudgeLayer = document.createElement('div');
        smudgeLayer.className = 'smudge-layer';
        layer = document.createElement('div');
        layer.className = 'bug-layer';
        document.body.appendChild(smudgeLayer);
        document.body.appendChild(layer);
        buildDock();
        buildScore();
        showScore(loadScore());
        // capture phase so key handlers elsewhere in the app can't hide typing from us
        window.addEventListener('keydown', onKey, true);
        startIdleTimer();
        requestAnimationFrame(step);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
