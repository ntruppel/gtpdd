/* Lineup tracker page: draws the scoreboard, score tracker and lineup charts from window.GTPDD_HOOPS_GAME */
(function () {
  'use strict';

  /* '?preview' shows just the scoreboard and score tracker, sized for the link-preview screenshot */
  if (/[?&]preview\b/.test(window.location.search)) document.documentElement.classList.add('preview');

  var NS = 'http://www.w3.org/2000/svg';
  var GAME = window.GTPDD_HOOPS_GAME;
  var MANIFEST = window.GTPDD_HOOPS_GAMES || { years: [], games: {} };
  var ROOT = document.body.getAttribute('data-root') || '';
  var CURRENT = document.body.getAttribute('data-current') || '';
  var tip = document.getElementById('hl-tooltip');
  if (!GAME) return;

  var TEAMS = GAME.teams;
  var TECH_SIDE = TEAMS.away.tech ? 'away' : 'home';
  var OTHER_SIDE = TECH_SIDE === 'away' ? 'home' : 'away';

  var SHOT_NAMES = { '3PTR': '3-pointer', JUMPER: 'jumper', LAYUP: 'layup', DUNK: 'dunk', TIPIN: 'tip-in' };
  var STAT_NAMES = { AST: 'Assist', STL: 'Steal', BLK: 'Block', TO: 'Turnover' };

  /* ------------------------------------------------------------ helpers */
  function svgEl(name, attrs, parent) {
    var node = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(node);
    return node;
  }
  function svgText(parent, x, y, str, cls, anchor) {
    var t = svgEl('text', { x: x, y: y, class: cls || '' }, parent);
    if (anchor) t.setAttribute('text-anchor', anchor);
    t.textContent = str;
    return t;
  }
  function el(tag, cls, str, parent) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (str != null) node.textContent = str;
    if (parent) parent.appendChild(node);
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function signed(n) { return n > 0 ? '+' + n : String(n); }

  /* --------------------------------------------------------- game clock */
  /* The period a moment falls in; atEnd puts a period's final second in it rather than the next */
  function periodAt(t, atEnd) {
    var ps = GAME.periods;
    for (var i = ps.length - 1; i >= 0; i--) {
      if (atEnd ? t > ps[i].start : t >= ps[i].start) return ps[i];
    }
    return ps[0];
  }
  function mmss(secs) {
    secs = Math.max(0, Math.round(secs));
    return Math.floor(secs / 60) + ':' + ('0' + secs % 60).slice(-2);
  }
  function clockLeft(t, atEnd) {
    var p = periodAt(t, atEnd);
    return mmss(p.start + p.length - t);
  }
  function clockText(t, atEnd) { return periodAt(t, atEnd).label + ' ' + clockLeft(t, atEnd); }

  /* -------------------------------------------------------------- score */
  /* Score entries are [seconds, away, home, scoring side, play text], in game order */
  function scoreAt(t) {
    var s = GAME.scores, i = 0;
    while (i + 1 < s.length && s[i + 1][0] <= t) i++;
    return s[i];
  }
  function scoreText(entry) {
    return TEAMS.away.abbr + ' ' + entry[1] + ', ' + TEAMS.home.abbr + ' ' + entry[2];
  }
  function techMargin(entry) { return TECH_SIDE === 'away' ? entry[1] - entry[2] : entry[2] - entry[1]; }
  function sideScore(entry, side) { return side === 'away' ? entry[1] : entry[2]; }
  function onCourt(player, t) {
    return player.stints.some(function (s) { return s[0] <= t && (t < s[1] || (t === GAME.length && s[1] === t)); });
  }

  /* ------------------------------------------------------------ tooltip */
  function showTip(evt, title, rows) {
    clear(tip);
    el('div', 'tip-title', title, tip);
    (rows || []).forEach(function (r) { el('div', 'tip-row', r, tip); });
    tip.style.display = 'block';
    var x = evt.clientX + 14, y = evt.clientY + 14;
    tip.style.left = Math.max(6, Math.min(x, window.innerWidth - tip.offsetWidth - 10)) + 'px';
    tip.style.top = Math.min(y, window.innerHeight - tip.offsetHeight - 10) + 'px';
  }
  function hideTip() { tip.style.display = 'none'; }
  function hoverable(node, title, rows) {
    node.addEventListener('pointerenter', function (e) { showTip(e, title, rows); });
    node.addEventListener('pointermove', function (e) { showTip(e, title, rows); });
    node.addEventListener('pointerleave', hideTip);
  }

  /* ------------------------------------------------------------- cursor */
  /* Every chart and the scoreboard follow one shared moment in the game (null = the final) */
  var cursorListeners = [];
  function setCursor(t) { cursorListeners.forEach(function (fn) { fn(t); }); }
  /* Dragging across a chart's lead strip (y0..y1, null without one) moves the cursor; hovering a play jumps it there */
  function scrubbable(svg, x0, x1, y0, y1) {
    function move(e) {
      var pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      var p = pt.matrixTransform(svg.getScreenCTM().inverse());
      if (y0 != null && p.y >= y0 && p.y <= y1) {
        setCursor(p.x < x0 || p.x > x1 ? null : Math.round((p.x - x0) / (x1 - x0) * GAME.length));
      } else if (!(e.target.closest && e.target.closest('.marker'))) {
        // Off the strip and off any play: nothing to show
        setCursor(null);
      }
    }
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerdown', move);
    // A tap leaves the cursor where it landed; a mouse leaving the chart goes back to the final
    svg.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') setCursor(null); });
  }
  /* A vertical cursor line over a chart, spanning y0..y1 */
  function cursorLine(svg, xOf, y0, y1) {
    var line = svgEl('line', { class: 'cursor-line', y1: y0, y2: y1, visibility: 'hidden' }, svg);
    cursorListeners.push(function (t) {
      if (t == null) { line.setAttribute('visibility', 'hidden'); return; }
      line.setAttribute('x1', xOf(t)); line.setAttribute('x2', xOf(t));
      line.setAttribute('visibility', 'visible');
    });
  }

  /* --------------------------------------------------------- game strip */
  /* This game alone, as a strip entry, for when the manifest doesn't list it */
  function selfEntry() {
    var tech = TEAMS[TECH_SIDE], other = TEAMS[OTHER_SIDE];
    return { href: GAME.href, opponent: other.name, logo: other.logo, at: / at /.test(GAME.label) ? '@' : 'vs',
             day: GAME.label.split(' ').slice(0, 2).join(' '),
             result: tech.score > other.score ? 'W' : 'L', score: tech.score + '-' + other.score };
  }
  function gamesFor(y) {
    var list = MANIFEST.games[y] || [];
    return list.length || y !== GAME.season ? list : [selfEntry()];
  }

  /* The season stepper: its arrows jump to the latest game of the season before or after */
  function fillSeasons() {
    var label = document.getElementById('hl-season');
    // Pages built before the stepper existed don't have one
    if (!label) return;
    label.textContent = GAME.season;
    // Seasons run newest first, so the older one is next in the list
    var years = MANIFEST.years, i = years.indexOf(GAME.season);
    function wire(id, y, word) {
      var btn = document.getElementById(id);
      var built = y ? gamesFor(y).filter(function (g) { return g.href; }) : [];
      btn.disabled = !built.length;
      if (!built.length) return;
      btn.title = word + ' season: ' + y;
      btn.setAttribute('aria-label', btn.title);
      btn.addEventListener('click', function () { window.location.href = ROOT + built[built.length - 1].href; });
    }
    wire('hl-season-prev', i < 0 ? null : years[i + 1], 'Previous');
    wire('hl-season-next', i < 1 ? null : years[i - 1], 'Next');
  }

  /* The opponent strip: one tile per game, centered on this one, with arrows to page through */
  function fillStrip() {
    var track = document.getElementById('hl-strip');
    var prev = document.getElementById('hl-prev'), next = document.getElementById('hl-next');
    var current = null;
    // Pages built before the strip existed don't have one
    if (!track) return;
    gamesFor(GAME.season).forEach(function (g) {
      // Played games with a page are links; games still to come are grayed out and inert
      var upcoming = !g.score;
      var tile = el(g.href ? 'a' : 'div', 'tile' + (upcoming ? ' upcoming' : ''), null, track);
      if (g.href) tile.href = ROOT + g.href;
      if (g.href === CURRENT) { tile.classList.add('current'); tile.setAttribute('aria-current', 'page'); current = tile; }
      if (!g.href) tile.setAttribute('aria-disabled', 'true');
      tile.title = g.day + ' ' + (g.at === '@' ? 'at' : 'vs') + ' ' + g.opponent;
      el('span', 'tile-at', g.at, tile);
      // The logo, or the opponent's name when there isn't one
      var logo = el('span', 'tile-logo', null, tile);
      if (g.logo) {
        var img = el('img', null, null, logo);
        img.src = ROOT + g.logo;
        img.alt = g.opponent;
      } else {
        el('span', null, g.opponent, logo);
      }
      // The result and score once played, else the date and tip time
      var sub = el('span', 'tile-sub', null, tile);
      if (upcoming) {
        el('div', null, g.day, sub);
        el('div', null, g.time, sub);
      } else {
        el('b', g.result, g.result, sub);
        sub.appendChild(document.createTextNode(' ' + g.score));
      }
    });

    // Arrows page the strip by most of its width, and go dim at either end
    function updateArrows() {
      prev.disabled = track.scrollLeft <= 1;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 1;
    }
    prev.addEventListener('click', function () { track.scrollLeft -= track.clientWidth * 0.8; });
    next.addEventListener('click', function () { track.scrollLeft += track.clientWidth * 0.8; });
    track.addEventListener('scroll', updateArrows, { passive: true });
    window.addEventListener('resize', updateArrows);

    // Open centered on this game, jumping straight there rather than sliding
    if (current) {
      track.style.scrollBehavior = 'auto';
      track.scrollLeft = current.offsetLeft - (track.clientWidth - current.offsetWidth) / 2;
      track.style.scrollBehavior = '';
    }
    updateArrows();
  }

  /* --------------------------------------------------------- scoreboard */
  function teamLogo(team, cls) {
    if (!team.logo) return null;
    var img = el('img', cls);
    img.src = ROOT + team.logo;
    img.alt = '';
    return img;
  }
  function drawBoard() {
    var board = document.getElementById('hl-board');
    clear(board);
    var row = el('div', 'board-row', null, board);
    var refs = {};
    var ot = GAME.periods.length - GAME.periods.filter(function (p) { return !/OT/.test(p.label); }).length;
    var finalText = 'Final' + (ot ? '/' + (ot > 1 ? ot : '') + 'OT' : '');
    // The venue splits at its first comma, so the final reads date / arena / city
    var venue = GAME.venue || '', cut = venue.indexOf(', ');
    var finalDetail = [GAME.dateLabel].concat(cut < 0 ? [venue] : [venue.slice(0, cut), venue.slice(cut + 2)]);

    function teamBlock(side) {
      var team = TEAMS[side];
      var box = el('div', 'board-team ' + side, null, row);
      var logo = teamLogo(team, 'board-logo');
      if (logo) box.appendChild(logo);
      var names = el('div', 'board-name', null, box);
      el('div', 'name', team.name, names);
      el('div', 'sub', team.record, names);
      refs[side] = { score: el('div', 'board-score', String(team.score), box) };
    }
    teamBlock('away');
    var mid = el('div', 'board-mid', null, row);
    var status = el('div', 'status', finalText, mid);
    var detail = el('div', 'detail', null, mid);
    // Always the same height, so the scoreboard doesn't jump while scrubbing; a play's text may wrap on a phone
    function setDetail(lines, playLine) {
      clear(detail);
      lines.forEach(function (line, i) { if (line) el('div', i === playLine ? 'play' : null, line, detail).title = line; });
    }
    setDetail(finalDetail);
    teamBlock('home');

    // The trailing team's score is muted, at the final and while scrubbing
    function show(entry) {
      ['away', 'home'].forEach(function (side) {
        var mine = sideScore(entry, side), theirs = sideScore(entry, side === 'away' ? 'home' : 'away');
        refs[side].score.textContent = mine;
        refs[side].score.classList.toggle('trailing', mine < theirs);
      });
    }
    var finalEntry = [GAME.length, TEAMS.away.score, TEAMS.home.score];
    show(finalEntry);
    cursorListeners.push(function (t) {
      if (t == null) {
        status.textContent = finalText;
        setDetail(finalDetail);
        show(finalEntry);
        return;
      }
      var entry = scoreAt(t);
      status.textContent = t >= GAME.length ? finalText : clockText(t);
      // The latest basket: who scored it, then the play
      setDetail(entry[4] ? ['Last Score', TEAMS[entry[3]].name, entry[4]] : ['Tip-off'], 2);
      show(entry);
    });
  }

  /* ------------------------------------------------------ lineup charts */
  function eventTitle(e) {
    switch (e[1]) {
      case 'FG3': case 'FG2': return (e[2] ? 'Made ' : 'Missed ') + (SHOT_NAMES[e[3]] || e[3].toLowerCase());
      case 'FT': return e[3] === 1 ? (e[2] ? 'Made free throw' : 'Missed free throw')
                                   : 'Free throws: ' + e[2] + ' of ' + e[3];
      case 'REB': return (e[2] === 'OFF' ? 'Offensive' : e[2] === 'DEF' ? 'Defensive' : 'Dead-ball') + ' rebound';
      case 'PF': return ordinal(e[2]) + ' foul';
      default: return STAT_NAMES[e[1]] || e[1];
    }
  }

  /* Drawing priority on a stripe, least important first; anything not listed (assists) isn't drawn */
  var DRAW_ORDER = ['REB', 'STL', 'BLK', 'TO', 'FT', 'MISS', 'MADE', 'PF'];
  /* Free-throw pills' half width, and how far apart (in seconds) an and-one's basket, foul and free throw can be logged.
     A made lone free throw can't be a one-and-one's front end, so it's allowed to trail its basket by more. */
  var FT_HALF = 6.5, AND_ONE_SECS = 2, AND_ONE_MADE_SECS = 6;
  /* A play's marker type: field goals split into made and missed, everything else by its stat */
  function eventKind(e) {
    return e[1] === 'FG3' || e[1] === 'FG2' ? (e[2] ? 'MADE' : 'MISS') : e[1];
  }
  function drawRank(e) { return DRAW_ORDER.indexOf(eventKind(e)); }

  /* The marker toggles above the lineup rows, each with its marker drawn as an icon; titles explain the numbers */
  var EVENT_TOGGLES = [
    { kind: 'MADE', label: 'Made Shot', title: 'Made field goal, numbered 3 or 2; a +1 or +0 beside it is an and-one free throw, made or missed',
      icon: "<svg viewBox='0 0 20 20'><rect class='leg-bar' x='0' y='1' width='20' height='18'/><circle class='shot made' cx='10' cy='10' r='7.5'/><text class='shot-num made' x='10' y='10'>3</text></svg>" },
    { kind: 'MISS', label: 'Missed Shot', title: 'Missed field goal, numbered 3 or 2',
      icon: "<svg viewBox='0 0 20 20'><rect class='leg-bar' x='0' y='1' width='20' height='18'/><circle class='shot miss' cx='10' cy='10' r='7'/><text class='shot-num miss' x='10' y='10'>2</text></svg>" },
    { kind: 'FT', label: 'Free Throws', title: 'Free throws from one trip to the line: made over taken',
      icon: "<svg viewBox='0 0 17 24'><rect class='leg-bar' x='0' y='0' width='17' height='24'/><rect class='ft' x='2' y='1' width='13' height='22' rx='6.5'/><text class='ft-num' x='8.5' y='7'>2</text><line class='ft-bar' x1='5' x2='12' y1='12' y2='12'/><text class='ft-num' x='8.5' y='17.5'>3</text></svg>" },
    { kind: 'REB', label: 'Rebound', title: 'Rebound: hover one to see if it was offensive or defensive' },
    { kind: 'STL', label: 'Steal', title: 'Steal' },
    { kind: 'BLK', label: 'Block', title: 'Blocked shot' },
    { kind: 'TO', label: 'Turnover', title: 'Turnover' },
    { kind: 'PF', label: 'Foul', title: 'Personal foul, numbered with the foul count so far',
      icon: "<svg viewBox='0 0 20 20'><rect class='leg-bar' x='0' y='1' width='20' height='18'/><rect class='statline stat-PF' x='4.5' y='2' width='3' height='16'/><text class='foul-num' x='9' y='7'>2</text></svg>" }
  ];
  /* The plain stat lines share one icon shape in their own color */
  function statIcon(kind) {
    return "<svg viewBox='0 0 14 20'><rect class='leg-bar' x='0' y='1' width='14' height='18'/>" +
           "<rect class='statline stat-" + kind + "' x='5.5' y='2' width='3' height='16'/></svg>";
  }

  /* Shared by the lead chart and both lineup charts, so their time axes line up */
  var W = 1000, X0 = 8, X1 = 992;
  function xOf(t) { return X0 + t / GAME.length * (X1 - X0); }
  /* Each chart's labels pinned to the left edge, slid along as the charts scroll sideways on a phone */
  var pinnedGroups = [];

  /* Period breaks in solid black, so they never read as a substitution */
  function periodBreaks(svg, y0, y1) {
    GAME.periods.forEach(function (p, i) {
      if (i) svgEl('line', { class: 'break', x1: xOf(p.start), x2: xOf(p.start), y1: y0, y2: y1 }, svg);
    });
  }

  /* Scoring runs: a team scoring RUN_MIN or more while holding the other to RUN_SHARE of that, and RUN_CAP at most */
  var RUN_MIN = 8, RUN_SHARE = 0.25, RUN_CAP = 6;
  function findRuns() {
    // Each scoring play: when, who, and how many points
    var plays = [];
    GAME.scores.forEach(function (s, i) {
      if (i) plays.push({ t: s[0], side: s[3], pts: sideScore(s, s[3]) - sideScore(GAME.scores[i - 1], s[3]), i: i });
    });
    // From each basket, the run it starts with the biggest margin, if any; a run ends on one of its own baskets
    var found = [];
    plays.forEach(function (p, a) {
      var mine = 0, theirs = 0, best = null;
      for (var b = a; b < plays.length && theirs <= RUN_CAP; b++) {
        if (plays[b].side === p.side) mine += plays[b].pts; else theirs += plays[b].pts;
        if (plays[b].side === p.side && mine >= RUN_MIN && theirs <= Math.min(mine * RUN_SHARE, RUN_CAP)
            && (!best || mine - theirs > best.mine - best.theirs)) {
          best = { side: p.side, a: a, b: b, mine: mine, theirs: theirs };
        }
      }
      if (best) found.push(best);
    });
    // Biggest runs first, skipping any that overlap one already kept
    found.sort(function (x, y) { return (y.mine - y.theirs) - (x.mine - x.theirs) || (x.b - x.a) - (y.b - y.a); });
    var runs = [];
    found.forEach(function (r) {
      if (runs.every(function (k) { return r.b < k.a || r.a > k.b; })) runs.push(r);
    });
    return runs.map(function (r) {
      return { side: r.side, mine: r.mine, theirs: r.theirs, t0: plays[r.a].t, t1: plays[r.b].t,
               before: GAME.scores[plays[r.a].i - 1], after: GAME.scores[plays[r.b].i] };
    });
  }

  /* Dark text on light colors, white on dark */
  function textOn(hex) {
    var n = parseInt(hex.slice(1), 16);
    return 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255) > 150 ? '#0b0b0b' : '#fff';
  }

  /* Each run as a band in its team's second color: Tech's above the lead strip (R0), the opponent's below (R1) */
  function drawRuns(svg, R0, R1, LANE, S0, STRIP) {
    // Hovering a run shades its stretch of the lead strip
    var shade = svgEl('rect', { class: 'run-shade', y: S0, height: STRIP, visibility: 'hidden' }, svg);
    findRuns().forEach(function (r) {
      var team = TEAMS[r.side], color = team.accent || team.color;
      var label = r.mine + '-' + r.theirs;
      var x0 = xOf(r.t0), x1 = xOf(r.t1);
      // Short runs widen around their middle so the label always fits, staying inside the chart
      var w = Math.max(x1 - x0, label.length * 7 + 12);
      var left = Math.min(Math.max((x0 + x1 - w) / 2, X0), X1 - w);
      var y = r.side === TECH_SIDE ? R0 : R1;
      var g = svgEl('g', { class: 'marker run' }, svg);
      svgEl('rect', { x: left, y: y, width: w, height: LANE, rx: 4, fill: color }, g);
      svgText(g, left + w / 2, y + LANE / 2, label, 'run-label', 'middle').setAttribute('fill', textOn(color));
      hoverable(g, team.name + ' ' + label + ' run',
                [clockText(r.t0, true) + ' to ' + clockText(r.t1, true), scoreText(r.before) + ' → ' + scoreText(r.after)]);
      g.addEventListener('pointerenter', function () {
        shade.setAttribute('x', x0);
        shade.setAttribute('width', Math.max(2, x1 - x0));
        shade.setAttribute('fill', color);
        shade.setAttribute('visibility', 'visible');
      });
      g.addEventListener('pointerleave', function () { shade.setAttribute('visibility', 'hidden'); });
    });
  }

  /* The lead chart: Louisiana Tech's lead over the game, shaded in whichever team is ahead */
  function drawFlow(host) {
    var team = TEAMS[TECH_SIDE], opp = TEAMS[OTHER_SIDE];
    // Period names, Tech's run lane, the lead strip, then the opponent's run lane
    var HEAD = 24, LANE = 18, GAP = 4, STRIP = 110;
    var R0 = HEAD + 4, S0 = R0 + LANE + GAP, S1 = S0 + STRIP, R1 = S1 + GAP, H = R1 + LANE + 6;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'lineup', role: 'img',
      'aria-label': team.name + ' lead over the game' }, host);

    // Period names along the top
    GAME.periods.forEach(function (p) { svgText(svg, xOf(p.start + p.length / 2), 16, p.label, 'col-head', 'middle'); });
    var pinned = svgEl('g', { class: 'pinned' });

    // Tech's lead above the center line, the opponent's below, on a scale rounded to a tidy step
    var margins = GAME.scores.map(function (e) { return techMargin(e); });
    var maxAbs = Math.max(5, Math.max.apply(null, margins.map(Math.abs)));
    var step = maxAbs > 40 ? 20 : maxAbs > 20 ? 10 : 5;
    var top = Math.ceil(maxAbs / step) * step;
    function yOf(m) { return S0 + (top - m) / (2 * top) * STRIP; }

    for (var m = -top; m <= top; m += step) {
      svgEl('line', { class: m === 0 ? 'baseline' : 'gridline', x1: X0, x2: X1, y1: yOf(m), y2: yOf(m) }, svg);
    }
    var d = 'M' + xOf(0) + ' ' + yOf(0);
    GAME.scores.forEach(function (e, i) { if (i) d += ' H' + xOf(e[0]) + ' V' + yOf(margins[i]); });
    d += ' H' + xOf(GAME.length);
    var area = d + ' V' + yOf(0) + ' H' + xOf(0) + ' Z';
    var defs = svgEl('defs', {}, svg);
    var up = svgEl('clipPath', { id: 'hl-up' }, defs);
    svgEl('rect', { x: X0, y: S0, width: X1 - X0, height: yOf(0) - S0 }, up);
    var down = svgEl('clipPath', { id: 'hl-down' }, defs);
    svgEl('rect', { x: X0, y: yOf(0), width: X1 - X0, height: S1 - yOf(0) }, down);
    svgEl('path', { d: area, fill: team.color, 'fill-opacity': 0.8, 'clip-path': 'url(#hl-up)' }, svg);
    svgEl('path', { d: area, fill: opp.color, 'fill-opacity': 0.8, 'clip-path': 'url(#hl-down)' }, svg);
    drawRuns(svg, R0, R1, LANE, S0, STRIP);
    svgEl('path', { d: d, class: 'flow-line' }, svg);
    // Which team each half of the strip belongs to, at its outer gridline
    svgText(pinned, X0 + 4, yOf(top) + 13, team.abbr + ' +' + top, 'lead-label').setAttribute('fill', team.color);
    svgText(pinned, X0 + 4, yOf(-top) - 5, opp.abbr + ' +' + top, 'lead-label').setAttribute('fill', opp.color);
    periodBreaks(svg, HEAD, H);

    // The cursor: a line across the strip, with a dot and the lead beside it
    cursorLine(svg, xOf, HEAD, H);
    var dot = svgEl('circle', { class: 'cursor-dot', r: 4.5, visibility: 'hidden' }, svg);
    var leadText = svgText(svg, 0, 0, '', 'cursor-label');
    cursorListeners.push(function (t) {
      if (t == null) { dot.setAttribute('visibility', 'hidden'); leadText.textContent = ''; return; }
      var lead = techMargin(scoreAt(t));
      var x = xOf(t), ly = yOf(lead);
      dot.setAttribute('cx', x); dot.setAttribute('cy', ly);
      dot.setAttribute('visibility', 'visible');
      leadText.textContent = lead === 0 ? 'Tied' : (lead > 0 ? team.abbr : opp.abbr) + ' +' + Math.abs(lead);
      // Keep the label inside the strip, flipping to the left near the right edge
      var flip = x > X1 - 90;
      leadText.setAttribute('x', flip ? x - 8 : x + 8);
      leadText.setAttribute('text-anchor', flip ? 'end' : 'start');
      leadText.setAttribute('y', Math.max(S0 + 12, Math.min(S1 - 6, ly - 8)));
    });
    scrubbable(svg, X0, X1, S0, S1);

    // Pinned labels go on top of everything
    svg.appendChild(pinned);
    pinnedGroups.push(pinned);
    return svg;
  }

  /* One team's lineup chart: a name line over a full-width stripe for each player */
  function drawLineup(side, host) {
    var team = TEAMS[side];
    var opp = TEAMS[side === 'away' ? 'home' : 'away'];
    var starters = team.players.filter(function (p) { return p.starter; });
    var bench = team.players.filter(function (p) { return !p.starter; });
    var TOP = 4, LABEL = 26, ROW = 48;
    var H = TOP + LABEL * (bench.length ? 2 : 1) + ROW * team.players.length + 4;

    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'lineup', role: 'img',
      'aria-label': team.name + ': when each player was on the floor and what they did' }, host);
    // Names and labels that stay at the left edge while the chart scrolls sideways on a phone
    var pinned = svgEl('g', { class: 'pinned' });

    /* --- player rows --- */
    var y = TOP;
    function section(name, players) {
      svgText(pinned, X0, y + 18, name, 'section-label').setAttribute('fill', team.color);
      y += LABEL;
      players.forEach(playerRow);
    }
    function tspan(parent, str, cls) {
      var t = svgEl('tspan', { class: cls }, parent);
      t.textContent = str;
      return t;
    }

    // The other team's fouls, for spotting and-ones
    var oppFouls = [];
    opp.players.forEach(function (op) {
      op.events.forEach(function (e) { if (e[1] === 'PF') oppFouls.push(e[0]); });
    });

    function playerRow(p) {
      var barY = y + 18, barH = 24, midY = barY + barH / 2;

      // Number, name and points on the line above the stripe
      var label = svgEl('text', { x: X0, y: y + 13 }, pinned);
      tspan(label, p.num + '  ', 'p-num');
      tspan(label, p.name, 'p-name');
      tspan(label, '   ' + p.pts + ' pts', 'p-stat');

      // Bench time in gray, floor time in the team color
      svgEl('rect', { class: 'track', x: X0, y: barY, width: X1 - X0, height: barH }, svg);
      p.stints.forEach(function (s) {
        svgEl('rect', { x: xOf(s[0]), y: barY, width: Math.max(0.5, xOf(s[1]) - xOf(s[0])),
                        height: barH, fill: team.color }, svg);
      });

      // Each play's tooltip, and the cursor jumps to it so the lead strip and scoreboard follow
      function hoverPlay(node, e, extra) {
        hoverable(node, eventTitle(e), [p.name, clockText(e[0], true) + ' · ' + scoreText(scoreAt(e[0]))].concat(extra || []));
        node.addEventListener('pointerenter', function () { setCursor(e[0]); });
      }

      // And-ones: a lone free throw right after the player's own made basket, with the other team whistled for a foul
      var andOnes = [], andOneFts = [];
      p.events.forEach(function (ft) {
        if (ft[1] !== 'FT' || ft[3] !== 1) return;
        var window = ft[2] ? AND_ONE_MADE_SECS : AND_ONE_SECS, basket = null;
        p.events.forEach(function (e) {
          var gap = ft[0] - e[0];
          if ((e[1] === 'FG3' || e[1] === 'FG2') && e[2] && gap >= -AND_ONE_SECS && gap <= window
              && (!basket || Math.abs(gap) < Math.abs(ft[0] - basket[0]))) basket = e;
        });
        var fouled = basket && oppFouls.some(function (t) {
          return t >= Math.min(basket[0], ft[0]) - AND_ONE_SECS && t <= ft[0] + AND_ONE_SECS;
        });
        if (basket && fouled && andOnes.indexOf(basket) < 0) { andOnes.push(basket); andOneFts.push(ft); }
      });

      // Space each shot disc and free-throw pill takes up on the stripe: [center x, half width]
      var taken = p.events.filter(function (e) { return e[1] === 'FG3' || e[1] === 'FG2'; })
        .map(function (e) { return [xOf(e[0]), andOnes.indexOf(e) < 0 ? 7.5 : 10]; });
      // A free throw drawn into a shot or another free throw steps past it, right first, then left
      function freeSpot(x) {
        function hits(fx) { return taken.filter(function (o) { return Math.abs(o[0] - fx) < o[1] + FT_HALF + 1; }); }
        for (var dir = 1; dir >= -1; dir -= 2) {
          var fx = x;
          for (var i = 0; i < 6 && hits(fx).length; i++) {
            var edges = hits(fx).map(function (o) { return o[0] + dir * (o[1] + FT_HALF + 1); });
            fx = dir > 0 ? Math.max.apply(null, edges) : Math.min.apply(null, edges);
          }
          if (!hits(fx).length && fx > X0 + FT_HALF && fx < X1 - FT_HALF) { taken.push([fx, FT_HALF]); return fx; }
        }
        taken.push([x, FT_HALF]);
        return x;
      }
      // Free throws get their spots in time order, then the spots are handed out left to right, so they stay chronological
      var fts = p.events.filter(function (e) { return e[1] === 'FT' && andOneFts.indexOf(e) < 0; });
      var spots = fts.map(function (e) { return freeSpot(xOf(e[0])); }).sort(function (a, b) { return a - b; });

      // Plays drawn least important first, so the ones that matter most land on top
      p.events
        .filter(function (e) { return drawRank(e) >= 0 && andOneFts.indexOf(e) < 0; })
        .sort(function (a, b) { return drawRank(a) - drawRank(b) || a[0] - b[0]; })
        .forEach(function (e) {
          var t = e[0], x = xOf(t), extra = null;
          // Tagged with its type, so the marker toggles can hide it
          var g = svgEl('g', { class: 'marker ev-' + eventKind(e) }, svg);
          if (e[1] === 'FG3' || e[1] === 'FG2') {
            // A missed shot is filled with the stripe's own color, so nothing behind it shows through
            var off = onCourt(p, t) || onCourt(p, t - 1) ? '' : ' off';
            var disc = svgEl('circle', { class: 'shot ' + (e[2] ? 'made' : 'miss') + off, cx: x, cy: midY,
                                         r: e[2] ? 7.5 : 7 }, g);
            if (!e[2] && !off) disc.setAttribute('fill', team.color);
            var num = svgText(g, x, midY, e[1] === 'FG3' ? '3' : '2', 'shot-num ' + (e[2] ? 'made' : 'miss') + off);
            if (e[2]) num.setAttribute('fill', team.color);
            // An and-one's free throw rides on the basket as +1 (made) or +0 (missed)
            var ai = andOnes.indexOf(e);
            if (ai >= 0) {
              var made = andOneFts[ai][2];
              svgText(g, x + 5, barY + 3, '+' + made, 'andone').setAttribute('stroke', team.color);
              extra = ['And-one: free throw ' + (made ? 'made' : 'missed')];
            }
          } else if (e[1] === 'FT') {
            // A narrow pill with made over taken, like a fraction
            var fx = spots[fts.indexOf(e)];
            svgEl('rect', { class: 'ft', x: fx - FT_HALF, y: midY - 11, width: FT_HALF * 2, height: 22, rx: FT_HALF }, g);
            svgText(g, fx, midY - 5, String(e[2]), 'ft-num');
            svgEl('line', { class: 'ft-bar', x1: fx - 3.5, x2: fx + 3.5, y1: midY, y2: midY }, g);
            svgText(g, fx, midY + 5.5, String(e[3]), 'ft-num');
          } else {
            svgEl('rect', { class: 'hit', x: x - 4, y: barY, width: e[1] === 'PF' ? 16 : 8, height: barH }, g);
            svgEl('rect', { class: 'statline stat-' + e[1], x: x - 1.5, y: barY + 1, width: 3, height: barH - 2 }, g);
            // Fouls carry their number beside the line, so a player's second foul is easy to spot
            if (e[1] === 'PF') svgText(g, x + 3, barY + 8, String(e[2]), 'foul-num');
          }
          hoverPlay(g, e, extra);
        });

      svgEl('line', { class: 'rowline', x1: X0, x2: X1, y1: y + ROW - 0.5, y2: y + ROW - 0.5 }, svg);
      y += ROW;
    }

    section('STARTERS', starters);
    if (bench.length) section('BENCH', bench);

    periodBreaks(svg, 0, H);
    // The cursor line runs down every row; hovering a play moves it there
    cursorLine(svg, xOf, 0, H);
    scrubbable(svg, X0, X1, null, null);
    svg.appendChild(pinned);
    pinnedGroups.push(pinned);
  }

  /* The lead chart, with tabs under it to show either team's lineup */
  function drawLineups() {
    var host = document.getElementById('hl-lineup');
    clear(host);
    // One wide frame holds every chart, so they scroll sideways together on a phone
    var frame = el('div', 'flowframe', null, host);
    var flow = drawFlow(frame);
    // Team tabs and marker toggles share one row between the lead chart and the lineup rows
    var controls = el('div', 'lineup-controls', null, frame);
    var tabs = el('div', 'lineup-tabs', null, controls);
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Lineup');
    var toggles = el('div', 'ev-toggles', null, controls);
    toggles.setAttribute('role', 'group');
    toggles.setAttribute('aria-label', 'Plays shown');
    // Every marker type starts on; switching one off hides it on both teams' charts
    EVENT_TOGGLES.forEach(function (t) {
      var btn = el('button', 'ev-toggle', null, toggles);
      btn.type = 'button';
      btn.title = t.title;
      btn.setAttribute('aria-pressed', 'true');
      btn.innerHTML = t.icon || statIcon(t.kind);
      el('span', null, t.label, btn);
      btn.addEventListener('click', function () {
        var on = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', String(on));
        frame.classList.toggle('hide-' + t.kind, !on);
        hideTip();
      });
    });

    // A tab and a chart per team, Louisiana Tech first
    var views = {};
    [TECH_SIDE, OTHER_SIDE].forEach(function (side) {
      var team = TEAMS[side];
      var tab = el('button', 'lineup-tab', null, tabs);
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.style.setProperty('--team', team.color);
      var logo = teamLogo(team, '');
      if (logo) tab.appendChild(logo);
      el('span', null, team.name, tab);
      var panel = el('div', 'lineup-panel', null, frame);
      panel.setAttribute('role', 'tabpanel');
      drawLineup(side, panel);
      tab.addEventListener('click', function () { show(side); });
      views[side] = { tab: tab, panel: panel };
    });
    // Only the picked team's chart shows, and the toggle icons take on its color
    function show(side) {
      controls.style.setProperty('--team', TEAMS[side].color);
      Object.keys(views).forEach(function (s) {
        views[s].tab.classList.toggle('on', s === side);
        views[s].tab.setAttribute('aria-selected', String(s === side));
        views[s].panel.hidden = s !== side;
      });
    }
    show(TECH_SIDE);

    // Pinned labels slide right by however far the charts have scrolled; the lead chart always shows, so it sets the scale
    var pending = null;
    host.addEventListener('scroll', function () {
      if (pending) return;
      pending = window.requestAnimationFrame(function () {
        pending = null;
        var shift = (host.scrollLeft * W / flow.getBoundingClientRect().width).toFixed(1);
        pinnedGroups.forEach(function (g) { g.setAttribute('transform', 'translate(' + shift + ' 0)'); });
      });
    }, { passive: true });
  }

  /* --------------------------------------------------------- plus/minus */
  /* One table per team, best to worst, with a bar on a shared scale so the two teams compare */
  function drawPlusMinus() {
    var host = document.getElementById('hl-pm');
    clear(host);
    var all = TEAMS.away.players.concat(TEAMS.home.players);
    var maxAbs = Math.max(1, Math.max.apply(null, all.map(function (p) { return Math.abs(p.pm); })));

    [TECH_SIDE, OTHER_SIDE].forEach(function (side) {
      var team = TEAMS[side];
      var box = el('div', 'pmteam', null, host);
      var head = el('div', 'pmhead', null, box);
      var logo = teamLogo(team, '');
      if (logo) head.appendChild(logo);
      el('h3', null, team.name, head);

      var table = el('table', 'pm', null, box);
      var hr = el('tr', null, null, el('thead', null, null, table));
      el('th', null, 'Player', hr);
      el('th', 'num', 'MIN', hr);
      el('th', 'num', '+/-', hr);
      var barHead = el('th', 'bar', null, hr);
      barHead.setAttribute('aria-hidden', 'true');

      var tbody = el('tbody', null, null, table);
      team.players.slice()
        .sort(function (a, b) { return b.pm - a.pm || b.secs - a.secs; })
        .forEach(function (p) {
          var tr = el('tr', null, null, tbody);
          var name = el('td', 'player', null, tr);
          el('span', 'pnum', p.num, name);
          name.appendChild(document.createTextNode(p.name));
          el('td', 'num', mmss(p.secs), tr);
          el('td', 'num pmval' + (p.pm > 0 ? ' plus' : p.pm < 0 ? ' minus' : ''), signed(p.pm), tr);
          // Diverging bar: gains run right of center, losses left
          var cell = el('td', 'bar', null, tr);
          cell.setAttribute('aria-hidden', 'true');
          var track = el('div', 'pmtrack', null, cell);
          if (p.pm) {
            var fill = el('div', 'pmfill ' + (p.pm > 0 ? 'plus' : 'minus'), null, track);
            fill.style.width = (Math.abs(p.pm) / maxAbs * 50).toFixed(1) + '%';
          }
        });
    });
  }

  /* --------------------------------------------------------------- draw */
  fillSeasons();
  fillStrip();
  drawBoard();
  drawLineups();
  drawPlusMinus();
})();
