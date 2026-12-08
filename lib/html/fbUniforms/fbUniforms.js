/* Uniform Select: flip through helmets, logos, jerseys and pants to see Tech's record in each combination.
   The helmet and player are pixel art drawn here from simple shapes on a small grid; the logos are real
   logos pixelated by fbUniforms.py, drawn at a finer grid so they stay recognizable. */
(function () {
  'use strict';

  /* '?preview' shows just the screen, sized for the link-preview screenshot */
  if (/[?&]preview\b/.test(window.location.search)) document.documentElement.classList.add('preview');

  var DATA = window.GTPDD_UNIFORMS;
  if (!DATA) return;
  var GAMES = DATA.games;
  /* This script's own address: stickers and combo pages are found from it, so links work from any page */
  var HERE = (document.currentScript && document.currentScript.src) || window.location.href;
  function assetUrl(path) { return new URL(path, HERE).href; }
  /* The combination a combo page was built for, or '' on the main page */
  var PAGE_COMBO = (document.querySelector('main[data-combo]') || { dataset: {} }).dataset.combo || '';

  /* ------------------------------------------------------------- colors */
  /* Each color as [base, shade, highlight] for the sprites' 16-bit shading */
  var COLORS = {
    'White':         ['#eeeeea', '#bcc0c9', '#ffffff'],
    'Blue':          ['#0d3c9e', '#082766', '#3466cc'],
    'Red':           ['#d22f3c', '#8f1a25', '#f0636c'],
    'Columbia Blue': ['#75b1e8', '#4a82bd', '#aad3f6'],
    'Black':         ['#26262d', '#111116', '#4b4b57'],
    'Any':           ['#8a8f9a', '#61656f', '#b3b7c0'],
    'Gray':          ['#a9afba', '#6f7582', '#d4d8df'],
    'Charcoal':      ['#45474f', '#2a2b31', '#666975'],
    'Skin':          ['#a8704a', '#7a4c2e', '#c98e63'],
    'Dark':          ['#15161e']
  };
  var OUTLINE = '#0c0d16';
  /* Numbers and trim on each jersey, and the stripe down each pair of pants */
  var JERSEY_TRIM = { 'White': ['Blue', 'Red'], 'Blue': ['White', 'Red'], 'Red': ['White', 'Blue'],
                      'Columbia Blue': ['White', 'Blue'], 'Black': ['White', 'Red'], 'Any': ['White', 'Gray'] };
  var PANTS_STRIPE = { 'White': 'Blue', 'Blue': 'Red', 'Red': 'Blue', 'Black': 'Red', 'Columbia Blue': 'Blue', 'Any': 'Gray' };

  /* ---------------------------------------------------------- the pieces */
  function decalKey(g) { return g.hl + '|' + g.hv; }
  /* 'Red T', 'Patriotic T', 'Columbia Blue T', 'Script Tech' or 'Bulldog' */
  function logoName(logo, variant) {
    if (logo !== 'State T') return logo;
    return /T$/.test(variant) ? variant : variant + ' T';
  }
  /* Each row's options, most worn first, with 'Any' at the end */
  function options(keyOf, build, anyLabel) {
    var counts = {}, order = [];
    GAMES.forEach(function (g) {
      var k = keyOf(g);
      if (!(k in counts)) { counts[k] = 0; order.push(g); }
      counts[k]++;
    });
    var list = order.map(function (g) { var o = build(g); o.key = keyOf(g); o.n = counts[o.key]; return o; })
      .sort(function (a, b) { return b.n - a.n; });
    list.push({ key: '*', any: true, color: 'Any', label: anyLabel, detail: 'Every one', n: GAMES.length });
    return list;
  }
  var SHELLS = options(function (g) { return g.hs; }, function (g) {
    return { color: g.hs, label: g.hs + ' Helmet', detail: '' };
  }, 'Any Helmet');
  var DECALS = options(decalKey, function (g) {
    return { logo: g.hl, variant: g.hv, label: logoName(g.hl, g.hv), detail: '' };
  }, 'Any Logo');
  var JERSEYS = options(function (g) { return g.t; }, function (g) {
    return { color: g.t, label: g.t + ' Jersey', detail: '' };
  }, 'Any Jersey');
  var PANTS = options(function (g) { return g.p; }, function (g) {
    var plain = /no stripe/i.test(g.p);
    var color = g.p.replace(/\s*\(.*\)/, '');
    return { color: color, stripe: !plain, label: color + ' Pants', detail: plain ? 'No Stripe' : '' };
  }, 'Any Pants');
  var PIECES = { shell: SHELLS, decal: DECALS, jersey: JERSEYS, pants: PANTS };
  var PIECE_IDS = ['shell', 'decal', 'jersey', 'pants'];
  /* Each piece of a game's uniform, keyed as the options are */
  function wornBy(g) { return { shell: g.hs, decal: decalKey(g), jersey: g.t, pants: g.p }; }

  /* Every combination Tech has worn, most worn first, then most recent */
  var COMBOS = (function () {
    var byKey = {};
    GAMES.forEach(function (g, i) {
      var worn = wornBy(g), k = PIECE_IDS.map(function (id) { return worn[id]; }).join('#');
      var c = byKey[k] || (byKey[k] = Object.assign(worn, { n: 0, last: 0 }));
      c.n++;
      c.last = i;
    });
    return Object.keys(byKey).map(function (k) { return byKey[k]; })
      .sort(function (a, b) { return b.n - a.n || b.last - a.last; });
  })();
  /* Each worn combination's own page, by its pieces' keys; those pages carry its link-preview image */
  var COMBO_PAGES = {};
  Object.keys(DATA.combos || {}).forEach(function (slug) { COMBO_PAGES[DATA.combos[slug].join('#')] = slug; });
  function comboSlug(c) { return COMBO_PAGES[PIECE_IDS.map(function (id) { return c[id]; }).join('#')]; }
  // The rank of the combination worn in the most recent game, which the page opens on
  var LATEST = COMBOS.reduce(function (best, c, i) { return c.last > COMBOS[best].last ? i : best; }, 0);

  /* ------------------------------------------------------- pixel grids */
  /* A grid of part names; shapes fill it, then shading and outlines turn parts into colors */
  function Grid(w, h) { this.w = w; this.h = h; this.px = new Array(w * h).fill(null); }
  Grid.prototype.at = function (x, y) {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? null : this.px[y * this.w + x];
  };
  Grid.prototype.put = function (x, y, v) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = v;
  };
  /* Sets every pixel whose center is inside the shape; onlyEmpty leaves filled pixels alone */
  Grid.prototype.fill = function (inside, v, onlyEmpty) {
    for (var y = 0; y < this.h; y++) {
      for (var x = 0; x < this.w; x++) {
        if (inside(x + 0.5, y + 0.5) && !(onlyEmpty && this.at(x, y))) this.put(x, y, v);
      }
    }
  };
  /* Copies a small character map in, each character a part (or skipped when unmapped), at a whole-pixel scale */
  Grid.prototype.stamp = function (rows, ox, oy, map, scale) {
    scale = scale || 1;
    var self = this;
    rows.forEach(function (row, y) {
      for (var x = 0; x < row.length; x++) {
        var v = typeof map === 'function' ? map(row[x], x, y) : map[row[x]];
        if (!v) continue;
        for (var dy = 0; dy < scale; dy++) for (var dx = 0; dx < scale; dx++) self.put(ox + x * scale + dx, oy + y * scale + dy, v);
      }
    });
  };
  /* Rings everything drawn with a one-pixel border (a logo's outline) */
  Grid.prototype.ring = function (v) {
    var hits = [];
    for (var y = 0; y < this.h; y++) {
      for (var x = 0; x < this.w; x++) {
        if (this.at(x, y)) continue;
        for (var d = 0; d < 8; d++) {
          if (this.at(x + [1, -1, 0, 0, 1, 1, -1, -1][d], y + [0, 0, 1, -1, 1, -1, 1, -1][d])) { hits.push([x, y]); break; }
        }
      }
    }
    var self = this;
    hits.forEach(function (p) { self.put(p[0], p[1], v); });
  };

  /* Shapes, each a test of whether a point is inside */
  function ellipse(cx, cy, rx, ry) {
    return function (x, y) { var dx = (x - cx) / rx, dy = (y - cy) / ry; return dx * dx + dy * dy <= 1; };
  }
  function rect(x0, y0, x1, y1) { return function (x, y) { return x >= x0 && x < x1 && y >= y0 && y < y1; }; }
  function roundRect(x0, y0, x1, y1, r) {
    return function (x, y) {
      if (x < x0 || x >= x1 || y < y0 || y >= y1) return false;
      var cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
      return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r;
    };
  }
  function poly(pts) {
    return function (x, y) {
      var inside = false;
      for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
  }
  /* A line of the given width between two points */
  function segment(x0, y0, x1, y1, w) {
    return function (x, y) {
      var dx = x1 - x0, dy = y1 - y0, t = ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy);
      t = Math.max(0, Math.min(1, t));
      var px = x0 + t * dx - x, py = y0 + t * dy - y;
      return px * px + py * py <= w * w / 4;
    };
  }
  function both(a, b) { return function (x, y) { return a(x, y) && b(x, y); }; }
  function minus(a, b) { return function (x, y) { return a(x, y) && !b(x, y); }; }

  /* Paints a grid onto a canvas. palette[part] is {c: [base, shade, hi]} or {c: [color], flat: true};
     decals (logos, numbers) don't count as edges for the shading around them, a part's own light(x, y)
     picks its tones instead of its edges, and bare parts get no outline. A part ending '^' or '_' forces
     its highlight or shade. */
  function paint(grid, palette, label) {
    var canvas = document.createElement('canvas');
    canvas.width = grid.w;
    canvas.height = grid.h;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label);
    var ctx = canvas.getContext('2d');
    function family(v) { return v ? v.replace(/[\^_]$/, '') : null; }
    function edge(fam, x, y) {
      var n = family(grid.at(x, y));
      return n === null || (n !== fam && !(palette[n] && palette[n].decal));
    }
    function outlined(x, y) {
      var n = family(grid.at(x, y));
      return n !== null && !(palette[n] && palette[n].bare);
    }
    for (var y = 0; y < grid.h; y++) {
      for (var x = 0; x < grid.w; x++) {
        var v = grid.at(x, y);
        if (!v) {
          // Empty pixels touching the sprite become its outline
          if (outlined(x + 1, y) || outlined(x - 1, y) || outlined(x, y + 1) || outlined(x, y - 1)) {
            ctx.fillStyle = OUTLINE;
            ctx.fillRect(x, y, 1, 1);
          }
          continue;
        }
        var fam = family(v), spec = palette[fam];
        if (!spec) continue;
        var tone = 0;
        if (spec.flat) tone = 0;
        else if (/\^$/.test(v)) tone = 2;
        else if (/_$/.test(v)) tone = 1;
        else if (spec.light) tone = spec.light(x, y);
        // Lit from the top left: right and bottom edges in shade, left and top edges highlighted
        else if (edge(fam, x + 1, y) || edge(fam, x, y + 1) || edge(fam, x + 2, y)) tone = 1;
        else if (edge(fam, x - 1, y) || edge(fam, x, y - 1)) tone = 2;
        ctx.fillStyle = spec.c[tone] || spec.c[0];
        ctx.fillRect(x, y, 1, 1);
      }
    }
    return canvas;
  }
  function shaded(color) { return { c: COLORS[color] || COLORS.Any }; }
  function flat(hex, decal) { return { c: [hex], flat: true, decal: !!decal }; }
  function bare(hex) { return { c: [hex], flat: true, bare: true }; }

  /* ------------------------------------------------------------- logos */
  /* Logos are drawn a pixel per canvas pixel, finer than the helmet: still pixel art, but fine enough to recognize */
  /* Pixel-art stand-ins for logos without an image: 'b' blue, 'w' white, 'k' black, 'r' red, 'c' Columbia blue */
  var BULLDOG = [
    '..bb......bb..',
    '.bbbb....bbbb.',
    '.bbbbbbbbbbbb.',
    'bbbbbbbbbbbbbb',
    'bbwkbbbbbbkwbb',
    'bbbbbbbbbbbbbb',
    'bbbbwwwwwwbbbb',
    'bbbwwwkkwwwbbb',
    'bbbwkwwwwkwbbb',
    '.bbwwkkkkwwbb.',
    '..bbwwwwwwbb..',
    '...rrrrrrrr...',
    '...rrrrrrrr...'
  ];
  var QUESTION = [
    '.wwwww.',
    'ww...ww',
    '.....ww',
    '....ww.',
    '...ww..',
    '...ww..',
    '.......',
    '...ww..',
    '...ww..'
  ];
  /* 'Tech' in a slanted script with a swash under it, built from small letters */
  var SCRIPT_TECH = (function () {
    var letters = [
      ['ccccc', '..c..', '..c..', '..c..', '..c..', '..c..'],
      ['....', '....', '.cc.', 'cccc', 'c...', '.ccc'],
      ['....', '....', '.ccc', 'c...', 'c...', '.ccc'],
      ['c...', 'c...', 'ccc.', 'c..c', 'c..c', 'c..c']
    ];
    var rows = ['', '', '', '', '', ''];
    letters.forEach(function (l, i) { for (var y = 0; y < 6; y++) rows[y] += (i ? '.' : '') + l[y]; });
    rows.push('...' + new Array(rows[0].length - 2).join('c'));
    // Lean it: higher rows shift right
    return rows.map(function (r, y) { var shift = Math.round((rows.length - 1 - y) / 2.5); return new Array(shift + 1).join('.') + r; });
  })();
  /* Two-pixel jersey numbers */
  var DIGITS = {
    '1': ['..##..', '.###..', '..##..', '..##..', '..##..', '..##..', '..##..', '.####.'],
    '0': ['.####.', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
    '2': ['.####.', '##..##', '....##', '...##.', '..##..', '.##...', '##....', '######']
  };
  var JERSEY_NUMBER = '12';

  /* Grows a pixel map by a whole number */
  function grow(rows, k) {
    var out = [];
    rows.forEach(function (row) {
      var wide = row.split('').map(function (ch) { return new Array(k + 1).join(ch); }).join('');
      for (var i = 0; i < k; i++) out.push(wide);
    });
    return out;
  }
  /* A logo's pixel rows: the variant's own pixelated image (used as is), else the logo's (recolored for the variant),
     else the pixel-art stand-in */
  function logoArt(d) {
    var logos = DATA.logos || {};
    if (d.any) return { rows: grow(QUESTION, 4) };
    if (logos[d.logo + '|' + d.variant]) return { rows: logos[d.logo + '|' + d.variant].rows, exact: true };
    if (logos[d.logo]) return { rows: logos[d.logo].rows };
    return { rows: d.logo === 'Bulldog' ? grow(BULLDOG, 3) : d.logo === 'Script Tech' ? grow(SCRIPT_TECH, 2) : [] };
  }
  var LOGO_LETTERS = { r: 'Red', b: 'Blue', w: 'White', c: 'Columbia Blue', k: 'Dark', g: 'Gray' };
  /* One logo pixel's color: the State T's T takes the variant's color. Without its own art, the patriotic T is
     striped red and white and framed in navy, and its state gets stars */
  function logoColor(d, ch, x, y, exact) {
    var name = LOGO_LETTERS[ch];
    if (!name) return null;
    if (!d.any && !exact && d.logo === 'State T') {
      var patriotic = d.variant === 'Patriotic';
      if (ch === 'r') name = patriotic ? (Math.floor(y / 3) % 2 ? 'White' : 'Red')
                           : { 'White T': 'White', 'Columbia Blue': 'Columbia Blue' }[d.variant] || 'Red';
      if (ch === 'w' && patriotic) return COLORS.Blue[1];
      if (ch === 'b' && patriotic && y % 5 === 2 && (x + (Math.floor(y / 5) % 2) * 3) % 6 === 0) name = 'White';
    }
    return COLORS[name][0];
  }
  /* Draws a decal centered on (cx, cy) of a canvas at logo resolution, with a border two logo pixels wide */
  function drawDecal(ctx, d, cx, cy) {
    var art = logoArt(d), rows = art.rows;
    if (!rows.length) return;
    var pad = 2, w = rows[0].length + pad * 2, h = rows.length + pad * 2, g = new Grid(w, h);
    rows.forEach(function (row, y) {
      for (var x = 0; x < row.length; x++) g.put(x + pad, y + pad, logoColor(d, row[x], x, y, art.exact));
    });
    // Navy around the script, dark around the question mark, white around everything else, like the real decals
    var edge = d.any ? COLORS.Dark[0] : d.logo === 'Script Tech' ? COLORS.Blue[1] : COLORS.White[0];
    for (var i = 0; i < pad; i++) g.ring(edge);
    var ox = Math.round(cx - w / 2), oy = Math.round(cy - h / 2);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (!g.at(x, y)) continue;
        ctx.fillStyle = g.at(x, y);
        ctx.fillRect(ox + x, oy + y, 1, 1);
      }
    }
  }

  /* ------------------------------------------------------------ sprites */
  /* The helmet shell from the side, facing right, on a grid HELMET_PX canvas pixels apart; its logo goes on
     separately at the canvas's own resolution, so it's finer than the shell */
  var HELMET_PX = 2;
  function helmetSprite(shell) {
    var g = new Grid(75, 60), palette = {};
    var dome = both(ellipse(33, 30, 30, 27.5), rect(0, 0, 75, 53));
    var faceCut = poly([[48, 25], [66, 17.5], [75, 60], [46.5, 60]]);
    var cheek = poly([[31.5, 40.5], [49.5, 36], [54, 53], [33, 53]]);
    var shellShape = function (x, y) { return (dome(x, y) && !faceCut(x, y)) || cheek(x, y); };
    // The shell, cut away at the front where the face goes, with a cheek guard sweeping forward
    g.fill(shellShape, 'shell');
    // The face opening stays see-through, like the example's, so the facemask's thin bars stand out
    // A light bumper along the bottom edge
    g.fill(both(shellShape, rect(3, 50.6, 54, 52)), 'bumper');
    // The ear hole in its gray ring, the clips that hold the facemask, and a couple of screws
    g.fill(ellipse(39, 37, 3.6, 3.6), 'clip');
    g.fill(ellipse(39, 37, 2.2, 2.2), 'dark');
    g.fill(roundRect(46.5, 23.5, 51, 28, 1), 'clip');
    g.fill(roundRect(47.5, 46, 52, 50.5, 1), 'clip');
    g.fill(rect(41, 12, 43, 14), 'clip');
    g.fill(rect(22, 43, 24, 45), 'clip');
    // The facemask: thin bars from the clips out to a front upright, with a chin strap under it
    [segment(49.5, 25.5, 50.5, 51, 1.3), segment(50, 26.8, 68, 27.4, 1.3), segment(50.5, 38.5, 69.8, 38.5, 1.3),
     segment(51, 49.6, 68, 49.6, 1.3), segment(68, 27.4, 69.8, 38.5, 1.3), segment(69.8, 38.5, 68, 49.6, 1.3),
     segment(59, 27.2, 59.5, 49.6, 1.1)].forEach(function (bar) { g.fill(bar, 'mask'); });
    g.fill(segment(41.5, 40, 58, 54, 1.2), 'strap');
    // Smooth light from the upper left: a shine up top, the shell's color through the middle, shadow around the lower right
    var shine = ellipse(23, 14, 11, 5.5), lit = ellipse(29.5, 26.5, 29, 25.5);
    palette.shell = { c: COLORS[shell.any ? 'Any' : shell.color] || COLORS.Any,
                      light: function (x, y) { return shine(x + 0.5, y + 0.5) ? 2 : lit(x + 0.5, y + 0.5) ? 0 : 1; } };
    palette.dark = flat(COLORS.Dark[0]);
    palette.bumper = flat('#c6c9d1');
    palette.clip = shaded('Gray');
    palette.mask = bare(shell.color === 'Black' ? '#7b7f8a' : '#2a2b33');
    palette.strap = bare('#9aa0ab');
    return { grid: g, palette: palette };
  }
  /* The full helmet: the pixel-art shell blown up to canvas resolution, with its decal on the side */
  function helmetCanvas(shell, decal, label) {
    var s = helmetSprite(shell), base = paint(s.grid, s.palette, '');
    var c = document.createElement('canvas');
    c.width = s.grid.w * HELMET_PX;
    c.height = s.grid.h * HELMET_PX;
    var ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0, c.width, c.height);
    drawDecal(ctx, decal, 42, 49);
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', label);
    return c;
  }

  /* The player, standing facing out, in a helmet, jersey and pants */
  function playerSprite(shell, j, p) {
    var g = new Grid(40, 80), palette = {};
    var black = j.color === 'Black' || p.color === 'Black';
    // Cleats, socks and legs first, then the torso and arms over them, then the helmet
    g.fill(roundRect(10, 71, 19.5, 77.5, 2), 'cleat');
    g.fill(roundRect(20.5, 71, 30, 77.5, 2), 'cleat');
    g.fill(rect(12, 61, 19, 72), 'sock');
    g.fill(rect(21, 61, 28, 72), 'sock');
    g.fill(rect(11, 44, 29, 52), 'pants');
    g.fill(rect(11, 50, 19.5, 62.5), 'pants');
    g.fill(rect(20.5, 50, 29, 62.5), 'pants');
    if (p.stripe || p.any) {
      g.fill(rect(11, 45, 12.6, 62.5), 'stripe');
      g.fill(rect(27.4, 45, 29, 62.5), 'stripe');
    }
    g.fill(rect(11, 43, 29, 45), 'belt');
    // Arms and gloves
    g.fill(rect(5.5, 29, 9.5, 41), 'skin');
    g.fill(rect(30.5, 29, 34.5, 41), 'skin');
    g.fill(roundRect(5, 40, 10, 46, 1.6), 'glove');
    g.fill(roundRect(30, 40, 35, 46, 1.6), 'glove');
    // Jersey over the shoulder pads, with striped sleeves and a V collar
    g.fill(poly([[9, 21], [31, 21], [29.5, 44], [10.5, 44]]), 'jersey');
    g.fill(roundRect(5, 18, 35, 27, 4), 'jersey');
    g.fill(rect(4.5, 22, 10, 30), 'jersey');
    g.fill(rect(30, 22, 35.5, 30), 'jersey');
    g.fill(rect(4.5, 27, 10, 28.6), 'trim');
    g.fill(rect(30, 27, 35.5, 28.6), 'trim');
    g.fill(poly([[16, 18], [24, 18], [20, 23.5]]), 'trim');
    g.fill(poly([[17.6, 18], [22.4, 18], [20, 21.6]]), 'skin');
    // The number, or a question mark for any jersey
    if (j.any) g.stamp(QUESTION, 17, 26, { T: 'num' });
    else g.stamp(DIGITS[JERSEY_NUMBER[0]].map(function (r, y) { return r + '.' + DIGITS[JERSEY_NUMBER[1]][y]; }), 14, 26, { '#': 'num' });
    // Neck, then the helmet face-on: shell, the face behind the mask, and the mask's bars
    g.fill(rect(17, 15, 23, 19), 'skin');
    g.fill(ellipse(20, 9.5, 8, 9), 'shell');
    g.fill(rect(14, 9, 26, 17.5), 'skin');
    g.fill(rect(14, 9, 26, 11), 'dark');
    [rect(13.5, 11.4, 26.5, 12.6), rect(13.5, 14.4, 26.5, 15.6), rect(19.4, 11.4, 20.6, 18),
     rect(13.5, 9, 14.7, 17.5), rect(25.3, 9, 26.5, 17.5)].forEach(function (bar) { g.fill(bar, 'mask'); });
    g.fill(both(ellipse(17, 3.5, 3.2, 1.6), ellipse(20, 9.5, 8, 9)), 'shell^');

    var trim = JERSEY_TRIM[j.color] || JERSEY_TRIM.Any;
    palette.shell = shaded(shell.any ? 'Any' : shell.color);
    palette.mask = shaded(shell.color === 'Black' ? 'Charcoal' : 'Gray');
    palette.skin = shaded('Skin');
    palette.dark = flat(COLORS.Dark[0]);
    palette.jersey = shaded(j.color);
    palette.trim = shaded(trim[1]);
    palette.num = flat(COLORS[trim[0]][0], true);
    palette.pants = shaded(p.color);
    palette.stripe = shaded(PANTS_STRIPE[p.color] || 'Gray');
    palette.belt = flat(COLORS.Dark[0]);
    palette.sock = shaded(black ? 'Black' : 'White');
    palette.cleat = shaded(black ? 'Black' : 'White');
    palette.glove = shaded(black ? 'Black' : 'White');
    return { grid: g, palette: palette };
  }

  /* ---------------------------------------------------------- records */
  var state = { shell: 0, decal: 0, jersey: 0, pants: 0, row: 0 };
  function current() {
    var pick = {};
    PIECE_IDS.forEach(function (id) { pick[id] = PIECES[id][state[id]]; });
    return pick;
  }
  /* Every game whose uniform fits the pick, where 'Any' fits everything */
  function matches(pick) {
    return GAMES.filter(function (g) {
      var worn = wornBy(g);
      return PIECE_IDS.every(function (id) { return pick[id].any || worn[id] === pick[id].key; });
    });
  }
  /* The worn combination the pick is, by its rank, or -1 */
  function comboIndex(pick) {
    for (var i = 0; i < COMBOS.length; i++) {
      var c = COMBOS[i];
      if (PIECE_IDS.every(function (id) { return c[id] === pick[id].key; })) return i;
    }
    return -1;
  }
  function setCombo(i) {
    var c = COMBOS[(i + COMBOS.length) % COMBOS.length];
    PIECE_IDS.forEach(function (id) {
      state[id] = PIECES[id].findIndex(function (o) { return o.key === c[id]; });
    });
  }

  /* ------------------------------------------------------------- the menu */
  var ROWS = [
    { id: 'combo', name: 'Worn combo' },
    { id: 'shell', name: 'Helmet' },
    { id: 'decal', name: 'Logo' },
    { id: 'jersey', name: 'Jersey' },
    { id: 'pants', name: 'Pants' }
  ];
  var rowsEl = document.getElementById('uf-rows');
  var rowEls = ROWS.map(function (r, i) {
    var row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = "<button type='button' class='arrow' aria-label='Previous " + r.name + "'>&#9664;</button>" +
                    "<button type='button' class='pick'><span class='label'></span><span class='detail'></span></button>" +
                    "<button type='button' class='arrow' aria-label='Next " + r.name + "'>&#9654;</button>";
    var btns = row.querySelectorAll('button');
    btns[0].addEventListener('click', function () { state.row = i; step(i, -1); });
    btns[2].addEventListener('click', function () { state.row = i; step(i, 1); });
    // Clicking a piece's name toggles it to 'Any' and back; a click that ends a swipe doesn't count
    btns[1].addEventListener('click', function () {
      if (Date.now() - (row.swipedAt || 0) < 400) return;
      state.row = i;
      if (ROWS[i].id !== 'combo') toggleAny(ROWS[i].id);
      update();
    });
    swipeable(row, function (dir) { row.swipedAt = Date.now(); state.row = i; step(i, dir); });
    rowsEl.appendChild(row);
    return row;
  });

  /* Switches a piece to 'Any' (always last in its list), or back to what it was before */
  var beforeAny = {};
  function toggleAny(id) {
    var list = PIECES[id], any = list.length - 1;
    if (state[id] === any) {
      state[id] = id in beforeAny ? beforeAny[id] : 0;
    } else {
      beforeAny[id] = state[id];
      state[id] = any;
    }
  }

  /* Moves a row one option along, wrapping around; the combo row walks the worn combinations */
  function step(i, dir) {
    var id = ROWS[i].id;
    if (id === 'combo') {
      var at = comboIndex(current());
      setCombo(at < 0 ? (dir > 0 ? 0 : COMBOS.length - 1) : at + dir);
    } else {
      var list = PIECES[id];
      state[id] = (state[id] + dir + list.length) % list.length;
    }
    update();
  }

  /* A horizontal swipe on an element steps an option: left for the next, right for the previous */
  function swipeable(el, onStep) {
    var start = null;
    el.addEventListener('pointerdown', function (e) { start = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', function (e) {
      if (!start) return;
      var dx = e.clientX - start[0], dy = e.clientY - start[1];
      start = null;
      if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.5) onStep(dx < 0 ? 1 : -1);
    });
    el.addEventListener('pointercancel', function () { start = null; });
  }

  /* ------------------------------------------------------------ drawing */
  var helmetEl = document.getElementById('uf-helmet');
  var playerEl = document.getElementById('uf-player');
  var statsEl = document.getElementById('uf-stats');
  var tagEl = document.getElementById('uf-tag');
  var spanEl = document.getElementById('uf-span');
  var logEl = document.getElementById('uf-log');

  function describe(pick) {
    return PIECE_IDS.map(function (id) {
      var o = pick[id];
      return o.label + (o.detail && !o.any ? ' (' + o.detail + ')' : '');
    }).join(', ');
  }

  function update() {
    var pick = current();
    var combo = comboIndex(pick);
    var mixed = PIECE_IDS.some(function (id) { return pick[id].any; });

    // Menu labels, with the picked row lit up
    rowEls.forEach(function (row, i) {
      var id = ROWS[i].id, label, detail;
      if (id === 'combo') {
        label = combo >= 0 ? 'Combo ' + (combo + 1) + ' of ' + COMBOS.length : mixed ? 'Mixed' : 'Custom';
        detail = combo >= 0 ? COMBOS[combo].n + (COMBOS[combo].n === 1 ? ' game' : ' games')
                            : mixed ? 'Any piece' : 'Never worn';
      } else {
        label = pick[id].label;
        detail = pick[id].detail;
      }
      row.querySelector('.label').textContent = label;
      row.querySelector('.detail').textContent = detail || ' ';
      row.classList.toggle('active', i === state.row);
    });

    // The helmet and the player
    var ps = playerSprite(pick.shell, pick.jersey, pick.pants);
    helmetEl.replaceChildren(helmetCanvas(pick.shell, pick.decal, pick.shell.label + ' with the ' + pick.decal.label + ' logo'));
    playerEl.replaceChildren(paint(ps.grid, ps.palette, 'Player in ' + describe(pick)));

    // The record
    var games = matches(pick);
    var w = games.filter(function (g) { return g.r === 'W'; }).length;
    var l = games.filter(function (g) { return g.r === 'L'; }).length;
    var pct = w + l ? (w / (w + l)).toFixed(3).replace(/^0/, '') : '–';
    statsEl.innerHTML = '';
    [[w, 'WINS'], [l, 'LOSSES'], [pct, 'PCT']].forEach(function (s) {
      var box = document.createElement('div');
      box.className = 'stat';
      box.innerHTML = '<b></b><span></span>';
      box.querySelector('b').textContent = games.length ? s[0] : '–';
      box.querySelector('span').textContent = s[1];
      statsEl.appendChild(box);
    });
    tagEl.textContent = combo >= 0 ? 'COMBO #' + (combo + 1) : games.length ? 'MIXED' : 'NEVER WORN';
    tagEl.classList.toggle('never', !games.length);
    var years = games.map(function (g) { return g.y; });
    spanEl.textContent = games.length
      ? games.length + (games.length === 1 ? ' GAME' : ' GAMES') + ' • ' +
        (Math.min.apply(null, years) === Math.max.apply(null, years) ? years[0] : Math.min.apply(null, years) + '–' + Math.max.apply(null, years))
      : 'NEVER WORN, ' + GAMES[0].y + '\u2013' + GAMES[GAMES.length - 1].y;

    // Every game in it, newest first
    logEl.innerHTML = '';
    if (!games.length) {
      var li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'NO GAMES IN THIS COMBO. YET.';
      logEl.appendChild(li);
    }
    games.slice().reverse().forEach(function (g) {
      var li = document.createElement('li');
      li.innerHTML = "<span class='yr'></span><span class='opp'></span><b class='res'></b>";
      li.querySelector('.yr').textContent = g.y;
      li.querySelector('.opp').textContent = g.g;
      if (g.n) {
        var note = document.createElement('span');
        note.className = 'note';
        note.textContent = g.n.toUpperCase();
        li.querySelector('.opp').appendChild(note);
      }
      var res = li.querySelector('.res');
      res.textContent = g.r || '–';
      res.classList.add(g.r || 'T');
      logEl.appendChild(li);
    });

    // Keep the pick in the address, so it can be shared
    if (!document.documentElement.classList.contains('preview')) showAddress(combo);
    landed = false;
  }

  /* Shows a worn combo's own page (its preview shows it), else the main page with the pick in the hash, plus ?d=<build date> */
  var landed = true;
  function showAddress(combo) {
    var stamp = DATA.built ? '?d=' + DATA.built : '';
    var slug = combo >= 0 ? comboSlug(COMBOS[combo]) : null;
    var hash = '#h=' + state.shell + '&l=' + state.decal + '&j=' + state.jersey + '&p=' + state.pants;
    // Landing on the main page leaves it there until the pick changes, so sharing it as-is shares the main page
    var target = slug && !(landed && !PAGE_COMBO) ? assetUrl(DATA.links.combos + slug + '.html') + stamp
                                                  : assetUrl(DATA.links.page) + stamp + hash;
    if (window.location.href === target) return;
    try {
      window.history.replaceState(null, '', target);
    } catch (e) {
      // Opened from disk, the browser won't swap in another file's address, so just the hash changes
      if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    }
  }

  /* ----------------------------------------------------- the background */
  /* A tile of pixel noise in a band's color, for a grainy, printed feel */
  function noiseTile(base, spread, seed) {
    var c = document.createElement('canvas');
    c.width = c.height = 48;
    var ctx = c.getContext('2d'), rnd = rng(seed);
    var rgb = [1, 3, 5].map(function (i) { return parseInt(base.slice(i, i + 2), 16); });
    for (var y = 0; y < 48; y++) {
      for (var x = 0; x < 48; x++) {
        var d = (rnd() - 0.5) * spread;
        ctx.fillStyle = 'rgb(' + rgb.map(function (v) { return Math.max(0, Math.min(255, Math.round(v + d))); }).join(',') + ')';
        ctx.fillRect(x, y, 1, 1);
      }
    }
    return c.toDataURL();
  }
  /* A small seeded random number generator, so the torn edges and stickers land the same every time */
  function rng(seed) {
    return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  }

  /* Tears a band's inner edge into pixel steps */
  function tear(el, side, seed) {
    var r = el.getBoundingClientRect(), w = r.width, h = r.height, rnd = rng(seed), pts = [];
    var stepPx = 6, depth = 10;
    if (side === 'none') { el.style.clipPath = ''; return; }
    if (side === 'bottom') {
      pts.push('0 0', w + 'px 0');
      for (var x = w; x >= 0; x -= stepPx) {
        var dy = h - Math.round(rnd() * depth / 3) * 3;
        pts.push(x + 'px ' + dy + 'px', Math.max(0, x - stepPx) + 'px ' + dy + 'px');
      }
    } else {
      var edgeX = function () { var d = Math.round(rnd() * depth / 3) * 3; return side === 'right' ? w - d : d; };
      if (side === 'right') pts.push('0 0');
      for (var y = 0; y <= h; y += stepPx) {
        var ex = edgeX();
        pts.push(ex + 'px ' + y + 'px', ex + 'px ' + Math.min(h, y + stepPx) + 'px');
      }
      if (side === 'right') pts.push('0 ' + h + 'px');
      else pts.push(w + 'px ' + h + 'px', w + 'px 0');
    }
    el.style.clipPath = 'polygon(' + pts.join(',') + ')';
  }

  /* Stickers slapped along the top edge: Tech's vintage marks and the helmet logos, shuffled the same way every time */
  function stickers() {
    var host = document.getElementById('uf-stickers'), rnd = rng(2348), list = (DATA.stickers || []).slice();
    host.replaceChildren();
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1)), t = list[i];
      list[i] = list[j];
      list[j] = t;
    }
    list.forEach(function (s, i) {
      var img = document.createElement('img');
      img.src = assetUrl(s.src);
      img.alt = '';
      img.className = 'sticker';
      img.style.width = 'calc(' + s.w + 'px * var(--ss))';
      img.style.left = 'calc(' + ((i + 0.5) / list.length * 100).toFixed(1) + '% - ' + s.w + 'px * var(--ss) / 2)';
      img.style.top = Math.round(-14 + rnd() * 26) + 'px';
      img.style.zIndex = Math.floor(rnd() * 5);
      img.style.transform = 'rotate(' + Math.round((rnd() - 0.5) * 30) + 'deg)';
      host.appendChild(img);
    });
  }

  function decorate() {
    var blue = document.getElementById('uf-blue'), red = document.getElementById('uf-red');
    var paper = document.querySelector('.band.paper');
    blue.style.backgroundImage = 'url(' + noiseTile('#123d8f', 18, 11) + ')';
    red.style.backgroundImage = 'url(' + noiseTile('#b3262f', 22, 23) + ')';
    paper.style.backgroundImage = 'url(' + noiseTile('#e6dec6', 16, 37) + ')';
    function edges() {
      var stacked = blue.getBoundingClientRect().width > document.getElementById('uf-screen').getBoundingClientRect().width * 0.8;
      tear(blue, stacked ? 'bottom' : 'right', 5);
      tear(red, stacked ? 'bottom' : 'left', 9);
    }
    edges();
    window.addEventListener('resize', edges);
    stickers();
    // The team card's State T
    var tLogo = { logo: 'State T', variant: 'Red T' }, rows = logoArt(tLogo).rows, t = document.createElement('canvas');
    t.width = rows[0].length + 4;
    t.height = rows.length + 4;
    drawDecal(t.getContext('2d'), tLogo, t.width / 2, t.height / 2);
    t.setAttribute('role', 'img');
    t.setAttribute('aria-label', 'Louisiana Tech');
    document.getElementById('uf-logo').replaceChildren(t);
  }

  /* ------------------------------------------------------------ controls */
  document.getElementById('uf-reset').addEventListener('click', function () { setCombo(LATEST); state.row = 0; update(); });
  document.getElementById('uf-shuffle').addEventListener('click', function () {
    var at = comboIndex(current()), i;
    do { i = Math.floor(Math.random() * COMBOS.length); } while (COMBOS.length > 1 && i === at);
    setCombo(i);
    update();
  });
  // Swiping the helmet flips logos; swiping the player flips whichever row is picked
  swipeable(helmetEl, function (dir) { state.row = 2; step(2, dir); });
  swipeable(playerEl, function (dir) { step(state.row, dir); });
  // The arrow keys drive the menu while the screen is mostly in view; scrolled past it, they scroll the page again
  var screenInView = true;
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) { screenInView = entries[0].intersectionRatio >= 0.5; },
                             { threshold: [0, 0.5, 1] }).observe(document.getElementById('uf-screen'));
  }
  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var arrow = /^Arrow(Left|Right|Up|Down)$/.test(e.key);
    if (arrow && !screenInView) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      step(state.row, e.key === 'ArrowRight' ? 1 : -1);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      // Up and down move between menu rows instead of scrolling
      e.preventDefault();
      state.row = (state.row + (e.key === 'ArrowDown' ? 1 : -1) + ROWS.length) % ROWS.length;
      update();
      if (rowsEl.contains(document.activeElement)) rowEls[state.row].querySelector('.pick').focus();
    } else if (e.key === 'b' || e.key === 'B') {
      window.location.href = document.getElementById('uf-back').href;
    } else if (e.key === 'r' || e.key === 'R') {
      document.getElementById('uf-reset').click();
    } else if (e.key === 's' || e.key === 'S') {
      document.getElementById('uf-shuffle').click();
    }
  });

  /* --------------------------------------------------------------- start */
  // A shared link's pick, else this combo page's combination, else the most recently worn one (as the main preview shows)
  var shared = /^#h=(\d+)&l=(\d+)&j=(\d+)&p=(\d+)$/.exec(window.location.hash);
  var pageCombo = COMBOS.findIndex(function (c) { return PAGE_COMBO && comboSlug(c) === PAGE_COMBO; });
  if (shared && PIECE_IDS.every(function (id, i) { return +shared[i + 1] < PIECES[id].length; })) {
    PIECE_IDS.forEach(function (id, i) { state[id] = +shared[i + 1]; });
  } else {
    setCombo(pageCombo >= 0 ? pageCombo : LATEST);
  }
  decorate();
  update();
})();
