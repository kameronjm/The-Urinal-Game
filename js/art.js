/*
 * The Urinal Game: every picture on the LCD.
 *
 * Deadpan cartoon. People are built from parts (hat, top, trousers, whatever
 * they brought in with them), baked once into a sprite and kept, so drawing a
 * full row of them costs a few thousand pixel writes and nothing else.
 *
 * Part alphabet: '.' see-through, '_' rubs out what is underneath, '#' ink,
 * '0'-'3' shades, 'Y' and 'B' the accents, any other letter is a fabric from the
 * map handed to stamp(). A fabric is a shade or a pattern (x, y) => shade.
 */
(function (UG) {
  'use strict';

  var BLANK = 0;
  var LIGHT = 1;
  var DARK = 2;
  var INK = 3;
  var YELLOW = 4;
  var BLUE = 5;
  var NONE = 9;

  // Same numbers as js/engine.js.
  var BIG = 2;
  var BROKEN = 3;
  var TALKER = 4;

  // ------------------------------------------------------------------- cels

  function Cel(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h).fill(NONE);
  }

  function stamp(cel, rows, x, y, map, flip) {
    for (var j = 0; j < rows.length; j++) {
      var row = rows[j];
      var py = y + j;
      if (py < 0 || py >= cel.h) continue;
      for (var i = 0; i < row.length; i++) {
        var c = row[i];
        if (c === '.' || c === ' ') continue;
        var px = x + (flip ? row.length - 1 - i : i);
        if (px < 0 || px >= cel.w) continue;
        var s = c === '#' ? INK : c === '_' ? NONE : c >= '0' && c <= '3' ? +c :
          c === 'Y' ? YELLOW : c === 'B' ? BLUE : map ? map[c] : undefined;
        if (typeof s === 'function') s = s(px, py);
        if (s === undefined) continue;
        cel.px[py * cel.w + px] = s;
      }
    }
  }

  // Turn a cel into rows that Lcd.sprite can draw, trimmed to what is used.
  function bake(cel) {
    var x0 = cel.w, x1 = 0, y0 = cel.h, y1 = 0, x, y;
    for (y = 0; y < cel.h; y++) {
      for (x = 0; x < cel.w; x++) {
        if (cel.px[y * cel.w + x] === NONE) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    var rows = [];
    for (y = y0; y <= y1; y++) {
      var s = '';
      for (x = x0; x <= x1; x++) {
        var v = cel.px[y * cel.w + x];
        s += v === NONE ? '.' : v === YELLOW ? 'Y' : v === BLUE ? 'B' : v;
      }
      rows.push(s);
    }
    return { rows: rows, x: x0, y: y0 };
  }

  // Everybody baked so far, by what they are and what they wore. Drop the lot
  // when it gets long; the few on screen are rebuilt in a millisecond.
  function Wardrobe(make) {
    this.make = make;
    this.kept = [];
    this.count = 0;
  }
  Wardrobe.prototype.get = function (key) {
    var it = this.kept[key];
    if (it) return it;
    if (++this.count > 80) { this.kept = []; this.count = 1; }
    return (this.kept[key] = this.make(key));
  };

  // Arms and legs that bend: a square brush dragged from joint to joint.
  function limb(cel, ax, ay, bx, by, size, shade) {
    var n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1)) * 2;
    for (var s = 0; s <= n; s++) {
      var x = Math.round(ax + (bx - ax) * s / n - size / 2);
      var y = Math.round(ay + (by - ay) * s / n - size / 2);
      for (var j = 0; j < size; j++) {
        for (var i = 0; i < size; i++) {
          if (x + i < 0 || x + i >= cel.w || y + j < 0 || y + j >= cel.h) continue;
          cel.px[(y + j) * cel.w + x + i] = typeof shade === 'function' ? shade(x + i, y + j) : shade;
        }
      }
    }
  }

  // Ink round everything on the layer, then lay it over the picture. No line
  // where it meets the shade `into`: that is the same piece of cloth.
  function inkOver(dst, src, into) {
    var w = src.w;
    for (var y = 0; y < src.h; y++) {
      for (var x = 0; x < w; x++) {
        var k = y * w + x;
        if (src.px[k] !== NONE) { dst.px[k] = src.px[k]; continue; }
        if (into !== undefined && dst.px[k] === into) continue;
        if ((x > 0 && src.px[k - 1] !== NONE) || (x < w - 1 && src.px[k + 1] !== NONE) ||
            (y > 0 && src.px[k - w] !== NONE) || (y < src.h - 1 && src.px[k + w] !== NONE)) dst.px[k] = INK;
      }
    }
  }

  // ---------------------------------------------------------------- patterns

  function hoops(a, b, size) {
    return function (x, y) { return Math.floor(y / size) & 1 ? a : b; };
  }
  function pinstripe(a, b, gap) {
    return function (x) { return x % gap === 0 ? a : b; };
  }
  function weave(rows) {
    return function (x, y) { return +rows[y % rows.length][x % rows[0].length]; };
  }
  var FLANNEL = weave(['33122', '33122', '11011', '22122', '22122']);
  var TARTAN = weave(['332332', '332332', '221221', '332332', '332332', '221221']);
  var CHECK = weave(['3300', '3300', '0033', '0033']);
  var DOTS = weave(['3000', '0000', '0030', '0000']);
  var ALOHA = weave(['0300000', '3230030', '0300000', '0000300', '0003230', '3000300', '0000000']);
  var CHECKED = weave(['0020', '0020', '2222', '0020']);

  // ------------------------------------------------------------------- heads
  // 21 wide, centre column 10. The last three rows are neck; the bottom one
  // tucks into the collar. h hair, i strands, k skin, c and d hat and trim.

  var NECK = [
    '......#kkkkkkk#......',
    '......#kkkkkkk#......',
    '......#kkkkkkk#......'
  ];
  var NAPE = [
    '...#kkhhhhhhhhhkk#...',
    '...#kkhhhhhhhhhkk#...',
    '....##hhhhhhhhh##....',
    '......#hhhhhhh#......'
  ].concat(NECK);

  var HEADS = {
    short: [
      '.......#######.......',
      '.....##hhhhhhh##.....',
      '.....#hhhhhhhhh#.....',
      '.....#hiihhhhhh#.....',
      '.....#hihhhhhhh#.....',
      '....##hhhhhhhhh##....'
    ].concat(NAPE),
    part: [
      '......########.......',
      '.....#hihhhhhh##.....',
      '.....#hihhhhhhh#.....',
      '.....#hhihhhhhh#.....',
      '.....#hhhhhhhhh#.....',
      '....##hhhhhhhhh##....',
      '...#kkhhhhhhhhhkk#...',
      '...#kkkhhhhhhhkkk#...',
      '....##khhhhhhhk##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    ring: [
      '.......#######.......',
      '.....##kkkkkkk##.....',
      '.....#kk00kkkkk#.....',
      '.....#k0kkkkkkk#.....',
      '.....#kkkkkkkkk#.....',
      '....##hkkkkkkkh##....',
      '...#kkhhkkkkkhhkk#...',
      '...#kkhhhhhhhhhkk#...',
      '....##hhhhhhhhh##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    buzz: [
      '.......#######.......',
      '.....##sssssss##.....',
      '.....#sssssssss#.....',
      '.....#sssssssss#.....',
      '.....#sssssssss#.....',
      '....##sssssssss##....',
      '...#kkssssssssskk#...',
      '...#kkssssssssskk#...',
      '....##sssssssss##....',
      '......#sssssss#......'
    ].concat(NECK),
    tufts: [
      '.......#######.......',
      '.....##kkkkkkk##.....',
      '.....#kk00kkkkk#.....',
      '.....#k0kkkkkkk#.....',
      '..##.#kkkkkkkkk#.##..',
      '.#hh##hkkkkkkkh##hh#.',
      '.#hhhhhhkkkkkhhhhhh#.',
      '..#hkkhhhhhhhhhkkh#..',
      '...###hhhhhhhhh###...',
      '......#hhhhhhh#......'
    ].concat(NECK),
    afro: [
      '......###.####.......',
      '....##hhh#hhhh##.....',
      '...#hhhhhhhhhhhhh#...',
      '..#hhihhhihhhihhhh#..',
      '..#hhhhhhhhhhhhhhh#..',
      '.#hhihhhihhhihhhihh#.',
      '.#hhhhhhhhhhhhhhhhh#.',
      '.#ihhhihhhihhhihhhi#.',
      '.#hhhhhhhhhhhhhhhhh#.',
      '..#hhihhhihhhihhhh#..',
      '..#hhhhhhhhhhhhhhh#..',
      '...##hhhhhhhhhhh##...',
      '.....##kkkkkkk##.....',
      '......#kkkkkkk#......',
      '......#kkkkkkk#......'
    ],
    mohawk: [
      '.........#.#.........',
      '........#h#h#........',
      '........#hhh#........',
      '........#hhh#........',
      '.......##hhh##.......',
      '.....##s#hhh#s##.....',
      '.....#ss#hhh#ss#.....',
      '.....#ss#hhh#ss#.....',
      '.....#ss#hhh#ss#.....',
      '....##ss#hhh#ss##....',
      '...#kkss#hhh#sskk#...',
      '...#kkss#hhh#sskk#...',
      '....##ss#hhh#ss##....',
      '......#s#hhh#s#......',
      '......#kk###kk#......',
      '......#kkkkkkk#......',
      '......#kkkkkkk#......'
    ],
    long: [
      '.......#######.......',
      '.....##hhhihhh##.....',
      '.....#hhhhihhhh#.....',
      '....#hhhhhihhhhh#....',
      '....#hhhhiiihhhh#....',
      '....#hhhihhhihhh#....',
      '...#hhhhhhhhhihhh#...',
      '...#hhihhhhhhihhh#...',
      '...#hhihhhhhhhihh#...',
      '...#hihhhhihhhihh#...',
      '...#hihhhhihhhhih#...',
      '..#hhihhhhihhhhihh#..',
      '..#hhihhhihhhhhihh#..',
      '..#hhhihhihhhhihhh#..',
      '..#hhhihhhihhhihhh#..',
      '...#hhihhhihhhhhh#...',
      '...#hh#hhhhhh#hhh#...',
      '....##.#hhh##.###....',
      '........###..........'
    ],
    bun: [
      '........#####........',
      '.......#hhhhh#.......',
      '.......#hhihh#.......',
      '........#000#........',
      '......###hhh###......',
      '.....#hhihhhihh#.....',
      '.....#hihhhhhih#.....',
      '.....#hihhhhhih#.....',
      '....##hhhhhhhhh##....',
      '...#kk#hhhhhhh#kk#...',
      '...#kkk#hhhhh#kkk#...',
      '....##kkk###kkk##....',
      '......#kkkkkkk#......'
    ].concat(NECK),
    messy: [
      '......#...#..#.......',
      '....##h#.#h##h#.#....',
      '.....#hh#hhhhhh#h#...',
      '....##hhhhhhhhhhh#...',
      '...#hhhihhhihhhh#....',
      '....#hihhhhhhhih#....',
      '....##hhhhhhhhh##....'
    ].concat(NAPE),
    cap: [
      '.........###.........',
      '.......##c#c##.......',
      '.....##ccc#ccc##.....',
      '.....#cccc#cccc#.....',
      '.....#cccc#cccc#.....',
      '.....#ccc###ccc#.....',
      '....##cc#hhh#cc##....',
      '...#k#cc#hhh#cc#k#...',
      '...#k###########k#...',
      '....##hhhhhhhhh##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    capback: [
      '.......#######.......',
      '.....##ccccccc##.....',
      '.....#cccCCCccc#.....',
      '.....#cccCCCccc#.....',
      '.....#ccccccccc#.....',
      '....#############....',
      '...##ddddddddddd##...',
      '...#ddddddddddddd#...',
      '...#ddddddddddddd#...',
      '....#############....',
      '......#kkkkkkk#......'
    ].concat(NECK),
    beanie: [
      '........#####........',
      '.......#00000#.......',
      '.......#00000#.......',
      '.......#######.......',
      '.....##ccccccc##.....',
      '.....#ccccccccc#.....',
      '.....#ccccccccc#.....',
      '....#############....',
      '....#ddddddddddd#....',
      '....#ddddddddddd#....',
      '....#############....',
      '...#kkhhhhhhhhhkk#...',
      '....##hhhhhhhhh##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    stetson: [
      '.......##...##.......',
      '......#cc###cc#......',
      '......#ccccccc#......',
      '......#ccccccc#......',
      '......#ddddddd#......',
      '##....#ddddddd#....##',
      '#c#####ccccccc#####c#',
      '#ccccccccccccccccccc#',
      '.##ccccccccccccccc##.',
      '...###############...',
      '...#kkhhhhhhhhhkk#...',
      '....##hhhhhhhhh##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    fedora: [
      '.......###.##........',
      '......#ccc#cc#.......',
      '......#ccccccc#......',
      '......#ccccccc#......',
      '......#ddddddd#......',
      '..#####ddddddd#####..',
      '.#ccccccccccccccccc#.',
      '..#################..',
      '...#kkhhhhhhhhhkk#...',
      '....##hhhhhhhhh##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    straw: [
      '......#########......',
      '......#ccccccc#......',
      '......#ccccccc#......',
      '......#ddddddd#......',
      '.######ddddddd######.',
      '#ccccccccccccccccccc#',
      '#ccccccccccccccccccc#',
      '.###################.',
      '...#kkhhhhhhhhhkk#...',
      '....##hhhhhhhhh##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    toque: [
      '......##.###.##......',
      '....##00#000#00##....',
      '...#0000000000000#...',
      '...#0001000001000#...',
      '....#00100100100#....',
      '.....#010010010#.....',
      '.....###########.....',
      '.....#000000000#.....',
      '.....#000000000#.....',
      '....#############....',
      '...#kkhhhhhhhhhkk#...',
      '....##hhhhhhhhh##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    hardhat: [
      '.......#######.......',
      '.....##cc#c#cc##.....',
      '....#ccc#ccc#ccc#....',
      '....#ccc#ccc#ccc#....',
      '....#ccc#ccc#ccc#....',
      '..#################..',
      '..#ccccccccccccccc#..',
      '...###############...',
      '...#kkhhhhhhhhhkk#...',
      '....##hhhhhhhhh##....',
      '......#hhhhhhh#......'
    ].concat(NECK),
    hood: [
      '.........###.........',
      '.......##ccc##.......',
      '.....##ccccccc##.....',
      '.....#cccc#cccc#.....',
      '....#ccccc#ccccc#....',
      '....#ccccc#ccccc#....',
      '....#ccccc#ccccc#....',
      '....#ccccc#ccccc#....',
      '....#ccccccccccc#....',
      '....#ccccccccccc#....',
      '.....##ccccccc##.....',
      '......#########......',
      '......#kkkkkkk#......'
    ]
  };

  // -------------------------------------------------------------------- tops
  // 21 wide. The first 17 rows are collar to waist; jackets and coats carry
  // on down over the trousers. t torso, a sleeve, e forearm, k bare arm,
  // l the line between arm and back, m a seam.

  var TOPS = {
    sleeves: [
      '......#ccccccc#......',
      '....###ttttttt###....',
      '..##ttttttttttttt##..',
      '.#aatttttttttttttaa#.',
      '.#aatttttttttttttaa#.',
      '.#aaltttttttttttlaa#.',
      '.#aaltttttttttttlaa#.',
      '#aaaltttttttttttlaaa#',
      '#aaaltttttttttttlaaa#',
      '#eeeltttttttttttleee#',
      '#eeeltttttttttttleee#',
      '#eeeltttttttttttleee#',
      '#eee#ttttttttttt#eee#',
      '.#ee#ttttttttttt#ee#.',
      '..###ttttttttttt###..',
      '.....#ttttttttt#.....',
      '.....#ttttttttt#.....'
    ],
    tee: [
      '......#ccccccc#......',
      '....###ttttttt###....',
      '..##ttttttttttttt##..',
      '.#aatttttttttttttaa#.',
      '.#aatttttttttttttaa#.',
      '#aaaltttttttttttlaaa#',
      '#aaaltttttttttttlaaa#',
      '#####ttttttttttt#####',
      '.#kk#ttttttttttt#kk#.',
      '#kkk#ttttttttttt#kkk#',
      '#kkk#ttttttttttt#kkk#',
      '#kkk#ttttttttttt#kkk#',
      '#kkk#ttttttttttt#kkk#',
      '.#kk#ttttttttttt#kk#.',
      '..###ttttttttttt###..',
      '.....#ttttttttt#.....',
      '.....#ttttttttt#.....'
    ],
    tank: [
      '......#kkkkkkk#......',
      '....###tkkkkkt###....',
      '..##kkttkkkkkttkk##..',
      '.#kkk#tttkkkttt#kkk#.',
      '.#kkk#ttttttttt#kkk#.',
      '#kkk#ttttttttttt#kkk#',
      '#kkk#ttttttttttt#kkk#',
      '#kkk#ttttttttttt#kkk#',
      '.#kk#ttttttttttt#kk#.',
      '#kkk#ttttttttttt#kkk#',
      '#kkk#ttttttttttt#kkk#',
      '#kkk#ttttttttttt#kkk#',
      '#kkk#ttttttttttt#kkk#',
      '.#kk#ttttttttttt#kk#.',
      '..###ttttttttttt###..',
      '.....#ttttttttt#.....',
      '.....#ttttttttt#.....'
    ],
    jacket: [
      '......#ccccccc#......',
      '....###ttttttt###....',
      '.###ttttttttttttt###.',
      '#aaatttttttttttttaaa#',
      '#aaatttttttttttttaaa#',
      '#aaaltttttmtttttlaaa#',
      '#aaaltttttmtttttlaaa#',
      '#aaaltttttmtttttlaaa#',
      '#aaaltttttmtttttlaaa#',
      '#aaaltttttmtttttlaaa#',
      '#aaaltttttmtttttlaaa#',
      '#aaaltttttmtttttlaaa#',
      '#aaa#tttttmttttt#aaa#',
      '.#aa#tttttmttttt#aa#.',
      '..###tttttmttttt###..',
      '....#tttttmttttt#....',
      '....#tttttmttttt#....',
      '....#tttttmttttt#....',
      '....#tttttmttttt#....',
      '....#ttttt#ttttt#....',
      '....#ttttt#ttttt#....',
      '....######.######....'
    ],
    coat: [
      '......#ccccccc#......',
      '....###ccccccc###....',
      '..##ttttttttttttt##..',
      '.#aatttttttttttttaa#.',
      '.#aatttttttttttttaa#.',
      '.#aaltttttttttttlaa#.',
      '#aaaluuuuuuuuuuulaaa#',
      '#aaaltttttttttttlaaa#',
      '#aaaltttttttttttlaaa#',
      '#aaaltttttttttttlaaa#',
      '#aaaltttttttttttlaaa#',
      '#aaaltttttttttttlaaa#',
      '#aaa#yyyyyyyyyyy#aaa#',
      '.#aa#yyyyyyyyyyy#aa#.',
      '..###ttttttttttt###..',
      '....#ttttttttttt#....',
      '....#ttttttttttt#....',
      '...#ttttttttttttt#...',
      '...#ttttttttttttt#...',
      '...#ttttttttttttt#...',
      '...#ttttttutttttt#...',
      '...#ttttttutttttt#...',
      '..#tttttttuttttttt#..',
      '..#tttttttuttttttt#..',
      '..#tttttttuttttttt#..',
      '..#tttttttuttttttt#..',
      '..#tttttttuttttttt#..',
      '..#tttttttuttttttt#..',
      '..#tttttttuttttttt#..',
      '..#################..'
    ],
    puffer: [
      '.....#ccccccccc#.....',
      '....#############....',
      '..##ttttttttttttt##..',
      '.#ttttttttttttttttt#.',
      '#ttttttttttttttttttt#',
      '#uuuuuuuuuuuuuuuuuuu#',
      '.#tt#ttttttttttt#tt#.',
      '#ttt#ttttttttttt#ttt#',
      '#ttt#ttttttttttt#ttt#',
      '#uuu#uuuuuuuuuuu#uuu#',
      '.#tt#ttttttttttt#tt#.',
      '#ttt#ttttttttttt#ttt#',
      '#ttt#ttttttttttt#ttt#',
      '.###uuuuuuuuuuuuu###.',
      '...#ttttttttttttt#...',
      '...#ttttttttttttt#...',
      '....#############....'
    ]
  };

  // ------------------------------------------------------------------- legs
  // 21 wide, belt to sole.

  var LEGS = {
    trousers: [
      '.....#bbbbbbbbb#.....',
      '.....#ppppppppp#.....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '....#ppppqqqpppp#....',
      '....#pppp#.#pppp#....',
      '....#pppp#.#pppp#....',
      '....#pppp#.#pppp#....',
      '...#pppp#...#pppp#...',
      '...#pppp#...#pppp#...',
      '...#pppp#...#pppp#...',
      '...#pppp#...#pppp#...',
      '...#pppp#...#pppp#...',
      '...######...######...',
      '..#ffff#.....#ffff#..',
      '..#ffff#.....#ffff#..',
      '.#fffff#.....#fffff#.',
      '.#######.....#######.'
    ],
    shorts: [
      '.....#bbbbbbbbb#.....',
      '.....#ppppppppp#.....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '...#ppppppqpppppp#...',
      '...#ppppppqpppppp#...',
      '...#pppppp#pppppp#...',
      '...#pppppp#pppppp#...',
      '...###############...',
      '....#kkk#...#kkk#....',
      '....#kkk#...#kkk#....',
      '...#kkkk#...#kkkk#...',
      '...#kkkk#...#kkkk#...',
      '...#ssss#...#ssss#...',
      '...#SSSS#...#SSSS#...',
      '....#sss#...#sss#....',
      '...#####.....#####...',
      '..#ffff#.....#ffff#..',
      '.#fffff#.....#fffff#.',
      '.#######.....#######.'
    ],
    baggy: [
      '.....#bbbbbbbbb#.....',
      '....#ppppppppppp#....',
      '....#ppppppppppp#....',
      '...#ppppppppppppp#...',
      '...#ppppppqpppppp#...',
      '...#ppppppqpppppp#...',
      '...#ppppppqpppppp#...',
      '...#ppppppqpppppp#...',
      '...#ppppppqpppppp#...',
      '...#ppppp###ppppp#...',
      '...#ppppp#.#ppppp#...',
      '...#ppppp#.#ppppp#...',
      '..#pppppp#.#pppppp#..',
      '..#pppppp#.#pppppp#..',
      '..#pppppp#.#pppppp#..',
      '..#pppppp#.#pppppp#..',
      '..#pppppp#.#pppppp#..',
      '..########.########..',
      '..#fffff#...#fffff#..',
      '.#ffffff#...#ffffff#.',
      '.########...########.'
    ],
    bow: [
      '.....#bbbbbbbbb#.....',
      '.....#ppppppppp#.....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '...#ppppppqpppppp#...',
      '...#pppppqqqppppp#...',
      '...#ppppp#.#ppppp#...',
      '..#ppppp#...#ppppp#..',
      '..#pppp#.....#pppp#..',
      '..#pppp#.....#pppp#..',
      '.#pppp#.......#pppp#.',
      '.#pppp#.......#pppp#.',
      '.#pppp#.......#pppp#.',
      '.#pppp#.......#pppp#.',
      '.######.......######.',
      '..#fff#.......#fff#..',
      '..#ffff#.....#ffff#..',
      '..#ffff#.....#ffff#..',
      '..#ffff#.....#ffff#..',
      '..#fffff#...#fffff#..',
      '..######.....######..'
    ],
    crossed: [
      '.....#bbbbbbbbb#.....',
      '.....#ppppppppp#.....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '....#pppppqppppp#....',
      '....#ppppppqpppp#....',
      '....#ppppppqppp#.....',
      '.....#ppppp#ppp#.....',
      '.....#ppppp#pp#......',
      '......#ppppp#p#......',
      '......#ppppp##.......',
      '......##pppp#........',
      '.....#pp#pppp#.......',
      '.....#pp#pppp#.......',
      '.....#ppp#ppp#.......',
      '.....##########......',
      '....#fff#fffff#......',
      '....#fff#ffff#.......',
      '...#ffff##ff#........',
      '...######.##.........'
    ],
    skinny: [
      '.....#bbbbbbbbb#.....',
      '.....#ppppppppp#.....',
      '.....#ppppqpppp#.....',
      '.....#ppppqpppp#.....',
      '.....#ppppqpppp#.....',
      '.....#ppppqpppp#.....',
      '.....#pppqqqppp#.....',
      '.....#ppp#.#ppp#.....',
      '.....#ppp#.#ppp#.....',
      '.....#ppp#.#ppp#.....',
      '....#ppp#...#ppp#....',
      '....#ppp#...#ppp#....',
      '....#ppp#...#ppp#....',
      '....#ppp#...#ppp#....',
      '...#####.....#####...',
      '...#fff#.....#fff#...',
      '...#fff#.....#fff#...',
      '...#fff#.....#fff#...',
      '..#ffff#.....#ffff#..',
      '..#ffff#.....#ffff#..',
      '..######.....######..'
    ]
  };

  // ------------------------------------------------------ arms doing things
  // For the right arm; flipped for the left. Drawn from 12 rows above the
  // collar, starting at column 13 of the 21.

  var ARM_PHONE = [
    '............',
    '......#####.',
    '......#000#.',
    '......#030#.',
    '......#000#.',
    '......#030#.',
    '......#030#.',
    '......#000#.',
    '.....#kkkk#.',
    '.....#kkkk#.',
    '......#kk#..',
    '......#ee#..',
    '......#ee#..',
    '......#ee#..',
    '..##..#ee#..',
    '..ta##eee#..',
    '..taaaeee#..',
    '..ltaaaee#__',
    '..tlaaae#___',
    '..tl####____',
    '..tt#_______',
    '..tt#_______',
    '..tt#_______',
    '..tt#_______',
    '..tt#_______',
    '..tt#_______',
    '..tt#_______'
  ];

  // Chunky 5x7 numerals: urinal plaques and football shirts.
  var DIGITS = [
    ['.###.', '##.##', '##.##', '##.##', '##.##', '##.##', '.###.'],
    ['.##..', '###..', '.##..', '.##..', '.##..', '.##..', '####.'],
    ['####.', '...##', '...##', '.###.', '##...', '##...', '#####'],
    ['####.', '...##', '...##', '.###.', '...##', '...##', '####.'],
    ['##.##', '##.##', '##.##', '#####', '...##', '...##', '...##'],
    ['#####', '##...', '##...', '####.', '...##', '...##', '####.'],
    ['.###.', '##...', '##...', '####.', '##.##', '##.##', '.###.'],
    ['#####', '...##', '...##', '..##.', '..##.', '.##..', '.##..'],
    ['.###.', '##.##', '##.##', '.###.', '##.##', '##.##', '.###.'],
    ['.###.', '##.##', '##.##', '.####', '...##', '...##', '.###.']
  ];

  // ------------------------------------------------------------ odds and ends

  var BRIEFCASE = [
    '...####...',
    '..##..##..',
    '##########',
    '#22222222#',
    '#22200222#',
    '#33300333#',
    '#22222222#',
    '#22222222#',
    '##########'
  ];
  var SUITCASE = [
    '..#####..',
    '..#...#..',
    '..#...#..',
    '..#...#..',
    '..#...#..',
    '#########',
    '#x#xxx#x#',
    '#x#xxx#x#',
    '#x#xxx#x#',
    '#x#xxx#x#',
    '#x#xxx#x#',
    '#x#xxx#x#',
    '#########',
    '.##...##.'
  ];
  var BACKPACK = [
    '.....#####.....',
    '...###...###...',
    '..#ddddddddd#..',
    '.#ddddddddddd#.',
    '#ddddddddddddd#',
    '#ddddddddddddd#',
    '#d###########d#',
    '#ddddddddddddd#',
    '#dd#########dd#',
    '#dd#0000000#dd#',
    '#dd#0000000#dd#',
    '#dd#0000000#dd#',
    '#dd#########dd#',
    '#ddddddddddddd#',
    '.#############.'
  ];
  var BRACES = [
    '..bb.......bb..',
    '...bb.....bb...',
    '....bb...bb....',
    '.....bb.bb.....',
    '......bbb......',
    '......bbb......',
    '.....bb.bb.....',
    '....bb...bb....',
    '...bb.....bb...',
    '...bb.....bb...'
  ];
  var CANE = [
    '.####.',
    '#....#',
    '#....#',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....',
    '#.....'
  ];
  var HIVIS = [
    '..vv.......vv..',
    '..vvv.....vvv..',
    '...vvv...vvv...',
    '....vvv.vvv....',
    '.....vvvvv.....',
    '......vvv......',
    '.....vvvvv.....',
    '....vvv.vvv....',
    '...vvv...vvv...',
    '..vvvvvvvvvvv..',
    '..vvvvvvvvvvv..'
  ];
  var SCARF = [
    '..#############..',
    '.#xxxxxxxxxxxxx#.',
    '.#xxxxxxxxxxxxx#.',
    '.#xxxxxxxxxxxxx#.',
    '..#############..',
    '........#xxxx#...',
    '........#xxxx#...',
    '........#xxxx#...',
    '........#xxxx#...',
    '........#xxxx#...',
    '........#XXXX#...',
    '........#xxxx#...',
    '........#XXXX#...',
    '........#xxxx#...',
    '........######...',
    '........#.#.#....'
  ];
  var DATES = [
    '0..0..0',
    '00000.0',
    '0.00000',
    '0..0..0',
    '.......',
    '.......',
    '00.0000',
    '.......',
    '00.000.',
    '.......',
    '00.0000'
  ];
  var SKULL = [
    '..000..',
    '.00000.',
    '0#000#0',
    '0##0##0',
    '.00#00.',
    '..000..',
    '..0#0..'
  ];
  var YOKE = [
    '...yyyyyyyyy...',
    '.yyyyyyyyyyyyy.',
    '.yyyyyyyyyyyyy.',
    '.yyyyyy.yyyyyy.',
    '..yyyy...yyyy..',
    '...yy.....yy...'
  ];
  var CANS = [ // headphones
    '......#########......',
    '.....#.........#.....',
    '....#...........#....',
    '....#...........#....',
    '....#...........#....',
    '..###...........###..',
    '.####...........####.',
    '.#0##...........##0#.',
    '.#0##...........##0#.',
    '.####...........####.',
    '..###...........###..'
  ];
  var BEARD = [
    '...#hh.......hh#...',
    '...#hhh.....hhh#...',
    '....#hh.....hh#....',
    '.....##.....##.....'
  ];
  var PILLOW = [
    '..##...........##..',
    '.#xx#.........#xx#.',
    '.#xxx#########xxx#.',
    '.#xxxxxxxxxxxxxxx#.',
    '..#xxxxxxxxxxxxx#..',
    '...#############...'
  ];
  var GUITAR = [
    '...............####...',
    '..............#dddd#..',
    '.............##dddd##.',
    '..............#dddd#..',
    '.............##ddd##..',
    '..............#dd#....',
    '..............#dd#....',
    '.............#dd#.....',
    '.............#dd#.....',
    '............#dd#......',
    '............#dd#......',
    '...........#dd#.......',
    '...........#dd#.......',
    '..........#dd#........',
    '..........#dd#........',
    '....######dd#.........',
    '...#gggggdd#g#........',
    '...#gggg###gg#........',
    '...#ggg#####g#........',
    '....#gg#####g#........',
    '....#ggg###g#.........',
    '...#gggggggg#.........',
    '..#gggggggggg##.......',
    '.#gggggggggggg#.......',
    '.#ggg######ggg#.......',
    '.#gggggggggggg#.......',
    '.#gggggggggggg#.......',
    '..#gggggggggg#........',
    '...##########.........'
  ];
  var APRON = [ // strings and a bow
    '00000000000',
    '###########',
    '###########',
    '...##.##...',
    '..#00#00#..',
    '..#00#00#..',
    '...##.##...',
    '....#.#....',
    '...#...#...',
    '...#...#...'
  ];
  // ---------------------------------------------------------------- the cast

  var CW = 41;         // cel for a regular guy
  var CH = 66;
  var CX = 10;         // left edge of a 21-wide part, so its middle is 20

  // Twenty regulars. look % 20 says which one; the rest of it, v, says what he
  // put on today. `r` is the recipe: head, top, legs, what is on his back and
  // what is on the floor beside him. `g` is the fabric for each letter.
  function recipe(look) {
    var v = Math.floor(look / 20);
    function pick(list, salt) { return list[(v * 7 + salt * 5 + (v >> 2)) % list.length]; }

    var skin = pick([BLANK, LIGHT, BLANK, LIGHT, DARK, BLANK, LIGHT], 1);
    var hair = skin === DARK ? INK : pick([INK, DARK, INK, LIGHT, DARK], 2);
    var g = {
      h: hair, i: hair === DARK ? INK : DARK, k: skin, s: skin === LIGHT ? DARK : LIGHT, S: INK,
      c: BLANK, C: INK, d: DARK, t: BLANK, a: BLANK, e: BLANK, l: INK, m: INK, b: INK,
      p: DARK, q: INK, f: INK, x: LIGHT, X: INK, v: BLANK, y: DARK, u: DARK, g: LIGHT
    };
    var r = {
      g: g, head: 'short', top: 'sleeves', legs: 'trousers', tall: pick([0, 1, -1, 2, 0], 3),
      arm: '', flip: (v & 1) === 1, sink: 0, over: false, back: [], floor: null, beside: 12
    };
    function shirt(shade, seams) {
      g.t = g.a = g.e = shade;
      g.l = g.m = seams === undefined ? INK : seams;
    }
    // Never the same shade as the shirt, or he turns into a shadow.
    function trousers(list) {
      g.p = pick(list, 6);
      if (g.p === g.t) g.p = g.t === LIGHT ? INK : LIGHT;
      g.q = g.p === INK ? DARK : INK;
    }

    switch (look % 20) {
      case 0: // off to a meeting
        r.head = pick(['part', 'ring', 'short'], 4);
        r.top = 'jacket';
        shirt(pick([INK, DARK, INK], 5), pick([LIGHT, INK, LIGHT], 5));
        g.p = g.t;
        g.q = g.t === INK ? DARK : INK;
        r.tall = pick([1, 2, 1], 3);
        r.floor = BRIEFCASE;
        break;
      case 1: // five-a-side
        r.head = pick(['capback', 'short', 'messy'], 4);
        r.top = 'tee';
        r.legs = 'shorts';
        shirt(pick([BLANK, INK, DARK], 5));
        trousers([INK, LIGHT]);
        g.a = g.t === BLANK ? INK : BLANK;
        g.c = DARK;
        g.C = BLANK;
        g.d = INK;
        g.f = g.s = BLANK;
        r.number = pick([7, 10, 9, 4, 3], 6);
        break;
      case 2: // came in on a horse, or says so
        r.head = 'stetson';
        r.legs = 'bow';
        shirt(pick([LIGHT, BLANK, DARK], 5));
        trousers([DARK, LIGHT, DARK]);
        g.c = pick([LIGHT, DARK, BLANK], 6);
        g.d = INK;
        g.y = pick([DARK, INK, INK], 5);
        r.back.push([YOKE, 3, 1]);
        break;
      case 3: // has the tour shirt
        r.head = 'long';
        r.over = true;
        r.top = 'tee';
        r.legs = 'skinny';
        shirt(INK, LIGHT);
        trousers([LIGHT, DARK, BLANK]);
        g.c = INK;
        g.f = pick([BLANK, INK], 6);
        r.back.push([DATES, 7, 5]);
        break;
      case 4: // somebody's dad
        r.head = pick(['ring', 'buzz', 'short'], 4);
        r.top = 'tee';
        r.legs = 'shorts';
        g.t = g.a = pick([hoops(BLANK, DARK, 2), hoops(LIGHT, INK, 2), hoops(BLANK, INK, 3)], 5);
        trousers([LIGHT, BLANK]);
        g.c = g.f = DARK;
        break;
      case 5: // three lectures behind
        r.head = pick(['cap', 'messy', 'bun'], 4);
        shirt(pick([LIGHT, BLANK, DARK], 5));
        trousers([DARK, LIGHT, INK]);
        g.c = r.head === 'cap' ? INK : g.t;
        g.C = r.head === 'cap' ? BLANK : INK;
        g.d = pick([DARK, INK, DARK], 6);
        g.f = BLANK;
        r.back.push([BACKPACK, 3, 3]);
        break;
      case 6: // remembers when this was all one trough
        r.head = pick(['tufts', 'ring'], 4);
        r.sink = 1;
        r.tall = -3;
        r.high = true;
        g.h = g.k === LIGHT ? BLANK : LIGHT;
        shirt(BLANK);
        trousers([LIGHT, DARK]);
        r.back.push([BRACES, 3, 1]);
        r.floor = CANE;
        r.beside = 20;
        break;
      case 7: // chops his own firewood
        r.head = 'beanie';
        r.beard = true;
        shirt(FLANNEL);
        trousers([INK, DARK]);
        g.c = pick([DARK, INK], 5);
        g.d = pick([LIGHT, BLANK], 5);
        g.f = DARK;
        break;
      case 8: // never off holiday
        r.head = 'straw';
        r.top = 'tee';
        r.legs = 'shorts';
        shirt(ALOHA);
        trousers([DARK, LIGHT, INK]);
        g.c = g.f = LIGHT;
        g.d = INK;
        break;
      case 9: // not dead
        r.head = 'mohawk';
        r.legs = 'skinny';
        shirt(INK, LIGHT);
        g.s = g.k === LIGHT ? BLANK : LIGHT;
        g.h = pick([INK, DARK, INK], 4);
        g.c = INK;
        g.p = TARTAN;
        r.back.push([SKULL, 7, 6]);
        break;
      case 10: // the soup is on its own for a minute
        r.head = 'toque';
        shirt(BLANK);
        g.c = INK;
        g.e = LIGHT;
        g.p = CHECK;
        r.back.push([APRON, 5, 14]);
        break;
      case 11: // did not hear you
        r.head = pick(['hood', 'short'], 4);
        r.cans = r.head === 'short';
        r.legs = 'baggy';
        shirt(pick([DARK, LIGHT, INK], 5), pick([INK, INK, LIGHT], 5));
        trousers([BLANK, INK, LIGHT]);
        g.c = g.t;
        g.f = BLANK;
        break;
      case 12: // holding the wall up
        r.head = pick(['short', 'messy', 'cap'], 4);
        r.arm = 'wall';
        r.over = true;
        r.sink = 1;
        r.legs = v % 3 ? 'crossed' : 'trousers';
        shirt(pick([hoops(INK, LIGHT, 3), DARK, LIGHT], 5));
        trousers([INK, LIGHT, DARK]);
        g.C = g.d = INK;
        g.c = r.head === 'cap' ? DARK : BLANK;
        g.f = BLANK;
        break;
      case 13: // on site
        r.head = 'hardhat';
        shirt(DARK);
        trousers([LIGHT, INK]);
        g.a = g.e = pick([FLANNEL, BLANK], 5);
        g.c = pick([BLANK, LIGHT], 4);
        r.back.push([HIVIS, 3, 2]);
        break;
      case 14: // feels the cold
        g.p = INK;
        g.q = DARK;
        if (v & 1) {
          r.head = 'beanie';
          r.top = 'puffer';
          shirt(pick([BLANK, LIGHT, DARK], 6));
          g.u = g.t === DARK ? INK : DARK;
          g.c = INK;
          g.d = pick([LIGHT, BLANK], 5);
        } else {
          r.head = pick(['part', 'ring', 'short'], 4);
          r.top = 'coat';
          shirt(pick([DARK, INK], 6));
          g.u = g.l = g.t === INK ? LIGHT : INK;
          g.c = g.y = g.t;
          g.x = BLANK;
          r.back.push([SCARF, 2, -3]);
        }
        break;
      case 15: // reading
        r.head = pick(['short', 'cap', 'buzz'], 4);
        r.arm = 'phone';
        r.top = 'tee';
        shirt(pick([LIGHT, DARK, DOTS], 5));
        trousers([INK, DARK, INK]);
        g.e = g.k;
        g.f = BLANK;
        if (r.head === 'cap') g.c = INK;
        break;
      case 16: // on a case
        r.head = 'fedora';
        r.top = 'coat';
        shirt(pick([LIGHT, BLANK], 5));
        g.c = pick([DARK, LIGHT], 6);
        g.d = g.p = INK;
        g.q = DARK;
        break;
      case 17: // 1974
        r.head = 'afro';
        r.top = pick(['tank', 'sleeves'], 5);
        r.legs = 'baggy';
        shirt(r.top === 'tank' ? BLANK : hoops(INK, BLANK, 3));
        trousers([INK, DARK]);
        g.h = pick([INK, INK, DARK], 6);
        g.i = g.h === INK ? DARK : INK;
        g.f = BLANK;
        if (g.k === BLANK) g.k = LIGHT;
        break;
      case 18: // has a connection
        r.head = 'messy';
        if (g.h !== INK) g.h = DARK;
        shirt(pinstripe(DARK, BLANK, 3));
        g.p = g.t;
        g.f = LIGHT;
        g.x = BLANK;
        r.back.push([PILLOW, 1, -4]);
        r.floor = SUITCASE;
        break;
      default: // soundcheck
        r.head = pick(['bun', 'beanie', 'short'], 4);
        r.legs = 'skinny';
        shirt(pick([BLANK, INK, DARK], 5), pick([INK, LIGHT, INK], 5));
        trousers([INK, DARK]);
        if (r.head === 'beanie') g.c = DARK;
        g.f = BLANK;
        g.g = g.t === INK ? BLANK : LIGHT;
        r.back.push([GUITAR, 2, -14]);
    }
    return r;
  }

  function stretch(rows, at, by) {
    var out = rows.slice();
    while (by > 0) { out.splice(at, 0, out[at]); by--; }
    while (by < 0) { out.splice(at, 1); by++; }
    return out;
  }

  // Forearm on the wall, forehead on the forearm. It has been a long day.
  function lean(cel, neck, g, side) {
    for (var y = neck + 5; y < neck + 15; y++) {
      for (var x = 6; x <= 10; x++) cel.px[y * CW + 20 + side * x] = x === 6 && y < neck + 14 ? INK : NONE;
    }
    var arm = new Cel(CW, CH);
    limb(arm, 20 + side * 8, neck + 5, 20 + side * 11, neck - 3, 5, g.a);
    limb(arm, 20 + side * 11, neck - 4, 20 + side * 9, neck - 10, 5, g.a);
    limb(arm, 20 + side * 9, neck - 11, 20 - side * 5, neck - 11.5, 4, g.a);
    limb(arm, 20 - side * 6, neck - 11.5, 20 - side * 10, neck - 11, 4, g.k);
    inkOver(cel, arm);
    for (y = -13; y <= -10; y += 1) cel.px[(neck + y) * CW + 20 - side * 7] = INK; // cuff
    cel.px[(neck - 11) * CW + 20 - side * 11] = INK; // fingers
    cel.px[(neck - 11) * CW + 20 - side * 12] = INK;
  }

  function makeGuy(look) {
    var r = recipe(look);
    var g = r.g;
    var body = new Cel(CW, CH);
    var head = new Cel(CW, CH);
    var legs = stretch(LEGS[r.legs], 13, r.tall);
    var hip = CH - legs.length;
    var neck = hip - 17;
    var i;
    stamp(body, legs, CX, hip, g);
    stamp(body, TOPS[r.top], CX, neck, g);
    if (r.high) { // trousers up to here
      stamp(body, ['#bbbbbbbbbbb#', '#ppppppppppp#', '#ppppppppppp#'], CX + 4, neck + 11, g);
      stamp(body, ['#ppppppppp#', '#ppppppppp#', '#ppppppppp#'], CX + 5, neck + 14, g);
    }
    if (r.number) {
      var digits = String(r.number);
      g.n = g.t === BLANK ? INK : BLANK;
      for (i = 0; i < digits.length; i++) {
        stamp(body, DIGITS[+digits[i]].map(inkless), CX + 11 - digits.length * 3 + i * 6, neck + 5, g);
      }
    }
    for (i = 0; i < r.back.length; i++) stamp(body, r.back[i][0], CX + r.back[i][1], neck + r.back[i][2], g);
    if (r.arm === 'wall') lean(body, neck, g, r.flip ? -1 : 1);
    if (r.arm === 'phone') stamp(body, ARM_PHONE, CX + (r.flip ? -4 : 13), neck - 12, g, r.flip);
    if (r.floor) stamp(body, r.floor, CX + r.beside, CH - r.floor.length, g);

    var H = HEADS[r.head];
    var top = neck + 1 - H.length + r.sink;
    stamp(head, H, CX, top, g);
    if (r.cans) stamp(head, CANS, CX, top - 1, g);
    if (r.beard) stamp(head, BEARD, CX + 1, top + H.length - 6, g);
    return { body: bake(body), head: bake(head), over: r.over, mid: 20 };
  }
  // Shirt numbers are printed in n, not in ink.
  function inkless(row) { return row.replace(/#/g, 'n'); }

  // -------------------------------------------------------------- The Big Guy
  // 31 wide, centre column 15, and wider still when his column has the room.

  var BIG_HEAD = [
    '...........#########...........',
    '.........##sssssssss##.........',
    '.........#sssssssssss#.........',
    '.........#sssssssssss#.........',
    '.........#sssssssssss#.........',
    '........##sssssssssss##........',
    '.......#kkssssssssssskk#.......',
    '.......#kkssssssssssskk#.......',
    '........##sssssssssss##........',
    '.........#kkkkkkkkkkk#.........',
    '.........##kkkkkkkkk##.........',
    '.........#kkkkkkkkkkk#.........',
    '.........#kkkkkkkkkkk#.........'
  ];
  var BIG_MULLET = [
    '...........#########...........',
    '.........##hhhhhhhhh##.........',
    '.........#hhhhhhhhhhh#.........',
    '.........#hhihhhhhhhh#.........',
    '.........#hihhhhhhhhh#.........',
    '........##hhhhhhhhhhh##........',
    '.......#kkhhhhhhhhhhhkk#.......',
    '.......#kkhhhhhhhhhhhkk#.......',
    '........##hhhihhhihhh##........',
    '.........#hhhihhhihhh#.........',
    '.........#hhihhihhihh#.........',
    '.........#hhihhihhihh#.........',
    '..........#hihh#hhih#..........',
    '...........##.#.#.##...........'
  ];
  var BIG_BANDANA = [ // and a plait
    '...........#########...........',
    '.........##ddddddddd##.........',
    '.........#dd0ddd0ddd0#.........',
    '.........#ddddddddddd#.........',
    '.........#0ddd0ddd0dd#.........',
    '........##ddddddddddd##........',
    '.......#kk###########kk#.......',
    '.......#kk#hhhhhhhhh#kk#.......',
    '........##khhhhhhhhhk##........',
    '.........#kkhhhhhhhkk#.........',
    '.........#kkk#hhh#kkk#.........',
    '.........#kkk#hhh#kkk#.........',
    '.........#kkk#####kkk#.........',
    '.............#hhh#.............',
    '.............#hhh#.............',
    '.............#####.............',
    '.............#hhh#.............',
    '..............#h#..............',
    '...............#...............'
  ];
  var BIG_TOP = [
    '.......###ttttttttttt###.......',
    '....###ttttttttttttttttt###....',
    '..##ttttttttttttttttttttttt##..',
    '.#aaattttttttttttttttttttaaaa#.',
    '#aaaatttttttttttttttttttttaaaa#',
    '#aaaatttttttttttttttttttttaaaa#',
    '#aaaaltttttttttttttttttttlaaaa#',
    '#aaaaltttttttttttttttttttlaaaa#',
    '#aaaaltttttttttttttttttttlaaaa#',
    '#aaaaltttttttttttttttttttlaaaa#',
    '#######ttttttttttttttttt#######',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '.#kkk#ttttttttttttttttttt#kkk#.',
    '..####ttttttttttttttttttt####..',
    '.....#ttttttttttttttttttt#.....',
    '.....#ttttttttttttttttttt#.....',
    '.....#ttttttttttttttttttt#.....'
  ];
  var BIG_LEGS = [
    '.....#bbbbbbbbbbbbbbbbbbb#.....',
    '.....#ppppppppppppppppppp#.....',
    '....#ppppppppppqpppppppppp#....',
    '....#ppppppppppqpppppppppp#....',
    '....#ppppppppppqpppppppppp#....',
    '....#ppppppppppqpppppppppp#....',
    '....#pppppppppqqqppppppppp#....',
    '....#ppppppppp#.#ppppppppp#....',
    '....#ppppppppp#.#ppppppppp#....',
    '....#ppppppppp#.#ppppppppp#....',
    '...#ppppppppp#...#ppppppppp#...',
    '...#ppppppppp#...#ppppppppp#...',
    '...#ppppppppp#...#ppppppppp#...',
    '...#ppppppppp#...#ppppppppp#...',
    '...###########...###########...',
    '..#ffffffffff#...#ffffffffff#..',
    '..#ffffffffff#...#ffffffffff#..',
    '.#fffffffffff#...#fffffffffff#.',
    '.#############...#############.'
  ];

  function widen(rows, by) {
    if (!by) return rows;
    return rows.map(function (r) {
      return by < 0 ? r.slice(0, 10) + r.slice(11, 20) + r.slice(21) :
        r.slice(0, 10) + r[10].repeat(by) + r.slice(10, 20) + r[20].repeat(by) + r.slice(20);
    });
  }

  // 3x5 lettering baked into a cel, for shirts.
  var STENCIL = { A: '25755', C: '34443', D: '65556', E: '74647', R: '65655', V: '55552', W: '55775' };
  function print(cel, str, cx, y, shade) {
    var x = cx - (str.length * 4 - 1 >> 1);
    for (var c = 0; c < str.length; c++) {
      for (var j = 0; j < 5; j++) {
        for (var i = 0; i < 3; i++) {
          if (+STENCIL[str[c]][j] & (4 >> i)) cel.px[(y + j) * cel.w + x + c * 4 + i] = shade;
        }
      }
    }
  }

  var BIG_VEST = [
    '.......###kkkkkkkkkkk###.......',
    '....###tttkkkkkkkkkkkttt###....',
    '..##kkktttttttttttttttttkkk##..',
    '.#kkkk#ttttttttttttttttt#kkkk#.',
    '#kkkkk#ttttttttttttttttt#kkkkk#',
    '#kkkkk#ttttttttttttttttt#kkkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#'
  ];
  var BIG_TANK = [
    '.......###kkkkkkkkkkk###.......',
    '....###kkktkkkkkkkkktkkk###....',
    '..##kkkkktttkkkkkkktttkkkkk##..',
    '.#kkkkkk#tttkkkkkkkttt#kkkkkk#.',
    '#kkkkkk#tttttkkkkkttttt#kkkkkk#',
    '#kkkkkk#ttttttttttttttt#kkkkkk#',
    '#kkkkk#ttttttttttttttttt#kkkkk#',
    '#kkkkk#ttttttttttttttttt#kkkkk#',
    '#kkkkk#ttttttttttttttttt#kkkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#',
    '#kkkk#ttttttttttttttttttt#kkkk#'
  ];
  var HEART = ['#.#', '###', '.#.'];
  var MOM = [
    '0...0.000.0...0',
    '00.00.0.0.00.00',
    '0.0.0.0.0.0.0.0',
    '0...0.0.0.0...0',
    '0...0.000.0...0'
  ];

  function makeBig(look, by) {
    var W = 47;
    var mid = 23;
    var x = mid - 15 - by;
    var body = new Cel(W, CH);
    var head = new Cel(W, CH);
    var v = Math.floor(look / 6);
    var skin = [LIGHT, BLANK, DARK, LIGHT, BLANK][v % 5];
    var hair = v % 2 ? DARK : INK;
    var g = {
      s: skin === LIGHT ? DARK : skin === DARK ? INK : LIGHT, k: skin, h: hair, i: hair === INK ? DARK : INK,
      t: INK, a: INK, l: DARK, m: INK, b: INK, d: DARK, p: DARK, q: INK, f: INK
    };
    var hat = BIG_HEAD;
    var drop = 0;
    var vest = null;
    var word = '';
    switch (look % 6) {
      case 0:
        word = 'CREW';
        break;
      case 1: // loves his mother
        vest = BIG_VEST;
        hat = BIG_BANDANA;
        drop = 6;
        g.h = v % 2 ? LIGHT : DARK;
        break;
      case 2:
        vest = BIG_TANK;
        hat = BIG_MULLET;
        g.t = BLANK;
        g.l = g.p = INK;
        g.q = DARK;
        break;
      case 3: // that is his name
        word = 'DAVE';
        g.p = LIGHT;
        g.f = BLANK;
        break;
      case 4:
        hat = BIG_MULLET;
        g.t = g.a = FLANNEL;
        g.l = g.p = INK;
        g.q = DARK;
        break;
      default:
        g.t = g.a = hoops(INK, BLANK, 4);
        g.l = INK;
        g.f = BLANK;
    }
    var hip = CH - BIG_LEGS.length;
    var neck = hip - BIG_TOP.length;
    stamp(body, widen(BIG_LEGS, by), x, hip, g);
    stamp(body, widen(BIG_TOP, by), x, neck, g);
    if (vest) {
      stamp(body, widen(vest, by), x, neck, g);
      stamp(body, HEART, x + 2, neck + 7, g);
    }
    if (vest === BIG_VEST) stamp(body, MOM, mid - 7, neck + 10);
    if (word) print(body, word, mid, neck + 7, BLANK);
    stamp(head, hat, mid - 15, neck + 2 - hat.length + drop, g);
    return { body: bake(body), head: bake(head), over: hat !== BIG_HEAD, mid: mid };
  }

  function makeTalker(look) {
    var W = 47;
    var mid = 20;
    var x = mid - 10;
    var v = Math.floor(look / 5);
    var hair = [INK, DARK, BLANK, INK, LIGHT][v % 5];
    var skin = [BLANK, LIGHT, BLANK, DARK, LIGHT][v % 5];
    var g = { h: hair, k: skin, w: v % 3 === 1 ? skin : hair === BLANK ? LIGHT : hair, c: BLANK, b: INK, f: INK };
    var top = 'sleeves';
    function wear(shade, seams, trousers) {
      g.t = g.a = g.e = shade;
      g.l = g.m = seams;
      g.p = trousers;
      g.q = trousers === INK ? DARK : INK;
    }
    switch (look % 5) {
      case 0: // sells things
        wear(CHECKED, INK, DARK);
        top = 'jacket';
        break;
      case 1:
        wear(hoops(BLANK, DARK, 2), INK, LIGHT);
        break;
      case 2:
        wear(INK, LIGHT, INK);
        top = 'jacket';
        break;
      case 3:
        wear(ALOHA, INK, INK);
        g.e = g.k;
        break;
      default:
        wear(DARK, INK, LIGHT);
        g.c = LIGHT;
    }
    var legs = stretch(LEGS.trousers, 12, -3);
    var hip = CH - legs.length;
    var neck = hip - 17;
    var arms = [];
    var heads = [];
    for (var k = 0; k < 2; k++) {
      var cel = new Cel(W, CH);
      stamp(cel, legs, x, hip, g);
      stamp(cel, TOPS[top], x, neck, g);
      if (k) stamp(cel, ARM_OPEN, x + 13, neck, g);
      else stamp(cel, ARM_POINT, x + 13, neck - 7, g);
      arms.push(bake(cel));
      cel = new Cel(W, CH);
      g.o = k ? INK : g.k;
      stamp(cel, CHAT_HEAD, x + 2, neck + 2 - CHAT_HEAD.length, g);
      heads.push(bake(cel));
    }
    return { arms: arms, heads: heads, mid: mid };
  }

  // --------------------------------------------------------------- The Talker
  // His head is turned (facing right here), he has a hand in the air and he is
  // nowhere near the end of the story. w is the moustache, o the mouth.

  var CHAT_HEAD = [
    '....#######......',
    '..##hhhhhhh##....',
    '.#hhhhhhhhhhh#...',
    '.#hhhhhhhhhhhh#..',
    '.#hhhhhhkkkkkk#..',
    '.#hhhhkkkk###k#..',
    '.#hhkkhkkkkkkk##.',
    '.#hhk#hkkkk#kkkk#',
    '..#hkkkkkkk#kkkk#',
    '..##kkkkkkwwwww#.',
    '....#kkkkwoooow..',
    '....#kkkkk###o#..',
    '....#kkkkkkoo#...',
    '....#kkkkkkkk#...',
    '....#kkk#####....'
  ];
  var ARM_POINT = [ // "so I said to him"
    '...........#.#.#...',
    '..........#k#k#k#..',
    '..........#kkkkk#..',
    '...........#kkkk#..',
    '............#kk#...',
    '............#ee#...',
    '............#ee#...',
    '..ta##.....#eee#...',
    '..taaa##..#eee#....',
    '..laaaaa##eee#.....',
    '..tlaaaaeeee#______',
    '..ttlaaaeee#_______',
    '..tt#aaaee#________',
    '..tt#.####_________',
    '..tt#______________',
    '..tt#______________',
    '..tt#______________',
    '..tt#______________'
  ];
  var ARM_OPEN = [ // "and what does he do"
    '..ta##.............',
    '..taaa##...........',
    '..laaaaa#...#.#.#..',
    '..tlaaaaee#k#k#k#..',
    '..ttlaaeeeekkkkkk#.',
    '..tt#aeeeee#kkkk#..',
    '..tt#.#####.####...',
    '..tt#______________',
    '..tt#______________',
    '..tt#______________',
    '..tt#______________'
  ];

  // --------------------------------------------------------------- the player
  // Built from joints when he walks and from parts when he stands.

  // A rim of paper, so he stays readable walking in front of a crowd.
  function halo(cel) {
    var w = cel.w;
    var was = cel.px.slice();
    for (var y = 0; y < cel.h; y++) {
      for (var x = 0; x < w; x++) {
        var k = y * w + x;
        if (was[k] !== NONE) continue;
        if ((x > 0 && was[k - 1] !== NONE) || (x < w - 1 && was[k + 1] !== NONE) ||
            (y > 0 && was[k - w] !== NONE) || (y < cel.h - 1 && was[k + w] !== NONE)) cel.px[k] = BLANK;
      }
    }
    return cel;
  }

  var YOU = {
    h: INK, i: DARK, k: BLANK, c: YELLOW, t: YELLOW, a: YELLOW, l: INK, b: INK, p: DARK, q: INK, f: BLANK
  };

  var YOU_BACK = [
    '...........##........',
    '..........#h#........',
    '.......#####h#.......',
    '.....##hhhhhhh##.....',
    '.....#hhhhhhhhh#.....',
    '.....#hiihhhhhh#.....',
    '.....#hihhhhhhh#.....',
    '....##hhhhhhhhh##....'
  ].concat(NAPE);
  var YOU_BLISS = [ // looking at the ceiling: all crown, no neck
    '.......#######.......',
    '.....##hhhhhhh##.....',
    '.....#hhhhhhhhh#.....',
    '....#hhhhhhhhhhh#....',
    '....#hhhhhhhhhhh#....',
    '...##hhhiiihhhhh##...',
    '..#k#hhihhhihhhh#k#..',
    '..#k#hhihhhhhhhh#k#..',
    '...##hhhhhhhhhhh##...',
    '....##hhhhhhhhh##....',
    '......##hhhhh##......',
    '.......##h#h#........',
    '.........#.#.........'
  ];
  var YOU_SIDE = [
    '...##............',
    '..#h#............',
    '..#hh#####.......',
    '...#hhhhhh###....',
    '..#hhhhhhhhhh#...',
    '.#hhhhhhhhhhhh#..',
    '.#hhhhhhkkkkkk#..',
    '.#hhhkkkkkk#kk#..',
    '.#hhk#kkkkk#kkk#.',
    '.#hhkkkkkkkkkkk#.',
    '..#hhkkkkkkkkk#..',
    '...##kkkkkk##k#..',
    '.....#kkkkkkk#...',
    '.....#kkkk###....',
    '.....#kkkk#......',
    '.....#kkkk#......'
  ];
  var YOU_TRUNK = [
    '....#YYYY#..',
    '..##YYYYYY#.',
    '.#YYYYYYYY#.',
    '#YYYYYYYYYY#',
    '#YYYYYYYYYY#',
    '#YYYYYYYYYY#',
    '#YYYYYYYYYY#',
    '#YYYYYYYYYY#',
    '#YYYYYYYYYY#',
    '#YYYYYYYYYY#',
    '#YYYYYYYYYY#',
    '#YYYYYYYYYY#',
    '.#YYYYYYYYY#',
    '.#YYYYYYYYY#',
    '.#YYYYYYYYY#',
    '.###########'
  ];
  var YOU_REST = [ // hands in pockets
    '......#ccccccc#......',
    '....###ttttttt###....',
    '..##ttttttttttttt##..',
    '.#aatttttttttttttaa#.',
    '.#aatttttttttttttaa#.',
    '#aaaltttttttttttlaaa#',
    '#aaaltttttttttttlaaa#',
    '#####ttttttttttt#####',
    '#kkk#ttttttttttt#kkk#',
    '#kkk#ttttttttttt#kkk#',
    '#kkk#ttttttttttt#kkk#',
    '#kkk#ttttttttttt#kkk#',
    '.#kk#ttttttttttt#kk#.',
    '.#kk##ttttttttt##kk#.',
    '..#kk#ttttttttt#kk#..',
    '...#k#ttttttttt#k#...',
    '....##ttttttttt##....'
  ];
  var YOU_DROOP = [ // arms hanging, shoulders gone
    '......#ccccccc#......',
    '.....##ttttttt##.....',
    '...##ttttttttttt##...',
    '..#attttttttttttta#..',
    '.#aatttttttttttttaa#.',
    '.#aaltttttttttttlaa#.',
    '.#aaltttttttttttlaa#.',
    '.#aaltttttttttttlaa#.',
    '.####ttttttttttt####.',
    '.#kk#ttttttttttt#kk#.',
    '.#kk#ttttttttttt#kk#.',
    '.#kk#ttttttttttt#kk#.',
    '.#kk#ttttttttttt#kk#.',
    '.#kk##ttttttttt##kk#.',
    '.#kkk#ttttttttt#kkk#.',
    '.#kkk#ttttttttt#kkk#.',
    '..###.#ttttttt#.###..'
  ];
  var YOU_CROSS = [ // knees together
    '.....#bbbbbbbbb#.....',
    '.....#ppppppppp#.....',
    '....#ppppppppppp#....',
    '....#pppppqppppp#....',
    '....#pppppqppppp#....',
    '.....#ppppqpppp#.....',
    '.....#ppppqpppp#.....',
    '......#pppqppp#......',
    '......#pppqppp#......',
    '......#pppqppp#......',
    '.....#pppp#pppp#.....',
    '.....#ppp#.#ppp#.....',
    '....#ppp#...#ppp#....',
    '....#ppp#...#ppp#....',
    '...#ppp#.....#ppp#...',
    '...#####.....#####...',
    '...#ffff#...#ffff#...',
    '...#fffff#.#fffff#...',
    '...#######.#######...'
  ];

  // Thigh and shin of each leg, in degrees from straight down, forward positive.
  var STEPS = [
    [30, 14, -18, -34],
    [22, 0, -14, -52],
    [6, -6, 18, -40],
    [-8, -14, 34, -8]
  ];

  var PW = 41;
  var RAD = Math.PI / 180;

  // Head, trunk and what they are made of, the near and the far leg, the sleeve.
  var WALKS = [
    { side: YOU_SIDE, trunk: YOU_TRUNK, map: YOU, near: DARK, far: INK, sleeve: YELLOW },
    { side: UG.jake.side, trunk: UG.jake.trunk, map: UG.jake.map, near: LIGHT, far: DARK, sleeve: BLUE }
  ];

  function makeWalk(key) { // eight steps of yours, then eight of Jake's
    var who = WALKS[key >> 3];
    var k = key & 7;
    var s = STEPS[k & 3];
    var near = k < 4 ? [s[0], s[1]] : [s[2], s[3]];
    var far = k < 4 ? [s[2], s[3]] : [s[0], s[1]];
    var hipX = 20;
    function joints(a) {
      var kx = hipX + Math.sin(a[0] * RAD) * 9;
      var ky = Math.cos(a[0] * RAD) * 9;
      var ax = kx + Math.sin(a[1] * RAD) * 9;
      var ay = ky + Math.cos(a[1] * RAD) * 9;
      return { kx: kx, ky: ky, ax: ax, ay: ay, tx: ax + Math.cos(a[1] * RAD) * 4, ty: ay - Math.sin(a[1] * RAD) * 4 };
    }
    var n = joints(near);
    var f = joints(far);
    var hipY = CH - 3 - Math.max(n.ay, n.ty, f.ay, f.ty); // whichever foot is lower is on the floor
    var body = new Cel(PW, CH);
    function leg(j, shade) {
      var c = new Cel(PW, CH);
      limb(c, j.ax, hipY + j.ay + 0.5, j.tx, hipY + j.ty + 0.5, 3, BLANK);
      inkOver(body, c);
      c = new Cel(PW, CH);
      limb(c, hipX, hipY, j.kx, hipY + j.ky, 5, shade);
      limb(c, j.kx, hipY + j.ky, j.ax, hipY + j.ay - 2, 4, shade);
      inkOver(body, c);
    }
    var neck = Math.round(hipY) - 17;
    var swing = Math.cos(k / 8 * Math.PI * 2) * 30;
    function arm(angle) {
      var c = new Cel(PW, CH);
      var ex = hipX + Math.sin(angle * RAD) * 7;
      var ey = neck + 4 + Math.cos(angle * RAD) * 7;
      var b = angle + 28;
      limb(c, ex, ey, ex + Math.sin(b * RAD) * 6, ey + Math.cos(b * RAD) * 6, 3, BLANK);
      inkOver(body, c);
      c = new Cel(PW, CH); // the sleeve melts into the shirt
      limb(c, hipX, neck + 5, hipX + (ex - hipX) * 0.7, neck + 5 + (ey - neck - 5) * 0.7, 4, who.sleeve);
      inkOver(body, c, who.sleeve);
    }
    arm(swing);
    leg(f, who.far);
    leg(n, who.near);
    stamp(body, who.trunk, hipX - 6, neck + 1, who.map);
    arm(-swing);
    var head = new Cel(PW, CH);
    stamp(head, who.side, hipX - 7, neck + 4 - who.side.length, who.map);
    return { body: bake(halo(body)), head: bake(halo(head)) };
  }

  function makeStand(mood) {
    var body = new Cel(PW, CH);
    var head = new Cel(PW, CH);
    var legs = mood === 'urgent' ? YOU_CROSS : stretch(LEGS.trousers, 13, -1);
    var top = mood === 'calm' ? YOU_REST : mood === 'shame' ? YOU_DROOP : TOPS.tee;
    var hip = CH - legs.length;
    var neck = hip - 17;
    stamp(body, legs, 10, hip, YOU);
    stamp(body, top, 10, neck, YOU);
    // Head down for shame, thrown back for relief.
    var rows = mood === 'relief' ? YOU_BLISS : YOU_BACK;
    var sink = mood === 'shame' ? 4 : mood === 'urgent' ? 2 : 1;
    stamp(head, rows, 10, neck + 1 - rows.length + sink, YOU);
    return { body: bake(halo(body)), head: bake(halo(head)), over: mood === 'relief' };
  }

  // -------------------------------------------------------------------- Jake
  // The only one in here who faces the room. js/jake-art.js has his parts.

  var GRIN = 0, BLINK = 1, WAVE = 2, STRAIN = 4, SAD = 5, CHAT = 6, ALONE = 8;
  var FACE = [null, 'blink', null, null, 'strain', 'sad'];

  function makeJake(pose) {
    var J = UG.jake;
    var body = new Cel(PW, CH);
    var head = new Cel(PW, CH);
    var legs = pose === STRAIN ? YOU_CROSS : stretch(LEGS.trousers, 13, -1);
    var hip = CH - legs.length;
    var neck = hip - 17;
    stamp(body, legs, 10, hip, J.map);
    stamp(body, pose < CHAT ? J.top : TOPS.sleeves, 10, neck, J.map);
    if (pose === WAVE || pose === WAVE + 1) stamp(body, J.wave[pose - WAVE], 23, neck - 12, J.map);
    var rows = pose < CHAT ? J.front : pose < ALONE ? J.chat[pose - CHAT] : J.back;
    var x = pose < CHAT || pose === ALONE ? 10 : 12;
    var top = neck + 2 - rows.length + (pose === ALONE ? 4 : 0);
    stamp(head, rows, x, top, J.map);
    (J.faces[FACE[pose]] || []).forEach(function (part) { stamp(head, part[0], x + part[1], top + part[2], J.map); });
    return { body: bake(halo(body)), head: bake(halo(head)), over: pose !== ALONE };
  }

  // Waves hello to a room full of backs.
  function jakePose(state, t) {
    if (state.step) return state.mood === 'shame' ? ALONE : CHAT + (Math.floor(t / 130) % 5 === 2 ? 0 : 1);
    if (state.mood === 'urgent') return STRAIN;
    if (state.mood === 'shame') return SAD;
    var beat = t % 5200;
    if (beat > 700 && beat < 2300) return WAVE + (Math.floor(beat / 200) & 1);
    return beat % 2600 < 130 ? BLINK : GRIN;
  }

  // His portrait: still sad, or else hardly ever quiet. 0 is a picture that does not move.
  function drawPortrait(lcd, sad, t) {
    var J = UG.jake;
    var beat = t % 5200;
    var look = sad ? 'sad' : beat > 5060 || (beat > 2700 && beat < 2840) ? 'blink' :
      t && beat < 1700 && Math.floor(beat / 130) % 5 !== 2 ? 'talk' : '';
    lcd.sprite(J.portrait, 0, 0);
    (J.looks[look] || []).forEach(function (part) { lcd.sprite(part[0], part[1], part[2]); });
  }

  // ------------------------------------------------------------- the plumbing
  // w porcelain, x y z the hollow from top to bottom, o the drain.

  var URINAL = [
    '......###......',
    '.....#111#.....',
    '.....#111####..',
    '......#1#......',
    '......#1#......',
    '.....#####.....',
    '...#########...',
    '..#wwwwwwwww#..',
    '.#www#####www#.',
    '.#ww#xxxxx#ww#.',
    '.#w#xxxxxxx#w#.',
    '.#w#xxxxxxx#w#.',
    '#ww#xxxxxxx#ww#',
    '#ww#yxxxxxy#ww#',
    '#ww#yyyyyyy#ww#',
    '#ww#yyyyyyy#ww#',
    '#ww#yyyyyyy#ww#',
    '#ww#zyyyyyz#ww#',
    '#ww#zzzzzzz#ww#',
    '#ww#zzooozz#ww#',
    '#ww#zzooozz#ww#',
    '#www#zzzzz#www#',
    '#wwww#####wwww#',
    '#wwwwwwwwwwwww#',
    '.#wwwwwwwwwww#.',
    '.##wwwwwwwww##.',
    '...##wwwww##...',
    '.....#####.....'
  ];
  // A bin bag, two strips of tape and somebody's handwriting.
  var BAG = [
    '........###........',
    '......##2#2##......',
    '.....####2####.....',
    '...#############...',
    '..###############..',
    '.###2#########2###.',
    '.##2###########2##.',
    '###################',
    '##2#############2##',
    '###################',
    '###################',
    '###################',
    '###################',
    '###################',
    '###################',
    '##2#############2##',
    '##2#############2##',
    '.##2###########2##.',
    '.###2####2####2###.',
    '.########2########.',
    '..######2########..',
    '...####.####.###...'
  ];
  // Three letters: The Big Guy next door hides the fourth.
  var NOTICE = [
    '###############',
    '#0000000000000#',
    '#0330033303300#',
    '#0303003003030#',
    '#0330003003300#',
    '#0303003003000#',
    '#0303033303000#',
    '#0000000000000#',
    '###############'
  ];
  var MAN_SIGN = [
    '..###..',
    '..###..',
    '..###..',
    '.......',
    '.#####.',
    '#######',
    '#.###.#',
    '#.###.#',
    '#.###.#',
    '..###..',
    '..#.#..',
    '..#.#..',
    '..#.#..'
  ];
  var INKED = { map: { '#': INK } };
  var WHITED = { map: { '#': BLANK } };

  function makeUrinal(broken) {
    // Tape sticks to the bag and stops short of its edge.
    function tape(k) {
      if (k <= 9 * 23 || bag[k - 1] === NONE || bag[k + 1] === NONE || bag[k - 23] === NONE || bag[k + 23] === NONE) return;
      cel.px[k] = BLANK;
    }
    var cel = new Cel(23, 30);
    stamp(cel, URINAL, 4, 0, { w: BLANK, x: DARK, y: LIGHT, z: BLANK, o: DARK });
    if (broken) {
      stamp(cel, BAG, 2, 6);
      var bag = cel.px.slice();
      for (var x = 3; x < 20; x++) {
        for (var d = -2; d <= 2; d++) {
          var rise = Math.round((x - 11) * 1.1);
          tape((17 + rise + d) * 23 + x);
          tape((17 - rise + d) * 23 + x);
        }
      }
      stamp(cel, NOTICE, 4, 13);
    }
    return bake(cel);
  }

  // -------------------------------------------------------------------- decor
  // Hung on the wall above the numbers, one thing to a column, so whatever is
  // over the selected column flips cleanly with it.

  var CLOCK = [
    '....#####....',
    '..##00300##..',
    '.#000000000#.',
    '.#000000000#.',
    '#00000000000#',
    '#00000000000#',
    '#30000300003#',
    '#00000000000#',
    '#00000000000#',
    '.#000000000#.',
    '.#000000000#.',
    '..##00300##..',
    '....#####....'
  ];
  var DARTS = [
    '......#####....###.',
    '....###000###..####',
    '...##0000000###..##',
    '..#0002222200##...#',
    '.##002222222#0##...',
    '.#002220002#200#...',
    '##02220000#2220##..',
    '#002200###002200#..',
    '#002200###002200#..',
    '#002200###002200#..',
    '##0222000002220##..',
    '.#0022200022200#...',
    '.##00222222200##...',
    '..#00022222000#....',
    '...##0000000##.....',
    '....###000###......',
    '......#####........'
  ];
  var FAN = [
    '#################',
    '#000000000000000#',
    '#000003333300000#',
    '#000331222133000#',
    '#003112222211300#',
    '#003111222111300#',
    '#032211121112230#',
    '#032222131222230#',
    '#032221333122230#',
    '#032222131222230#',
    '#032211121112230#',
    '#003111222111300#',
    '#003112222211300#',
    '#000331222133000#',
    '#000003333300000#',
    '#000000000000000#',
    '#################'
  ];
  var BULB = [ // bare, and on its way out
    '.......#.......',
    '.......#.......',
    '.......#.......',
    '.......#.......',
    '......###......',
    '......###......',
    '.....#0#0#.....',
    '.2..#00#00#..2.',
    '..2.#00#00#.2..',
    '....#00000#....',
    '....#00000#....',
    '.....#000#.....',
    '...2..###..2...',
    '..2.........2..',
    '......2.2......',
    '......2.2......'
  ];
  var BEER = [
    '...00.000.00......',
    '..00000000000.....',
    '..00000000000.....',
    '..0.0..0..0.0000..',
    '..0.0..0..0.0..0..',
    '..0.0..0..0.0..0..',
    '..0.0..0..0.0..0..',
    '..0.0..0..0.0000..',
    '..0.0..0..0.0.....',
    '..00000000000.....'
  ];
  var PLANE = [
    '......0........',
    '......00.......',
    '.......00......',
    '0......000.....',
    '00.....0000....',
    '00000000000000.',
    '000000000000000',
    '00.....0000....',
    '0......000.....',
    '.......00......',
    '......00.......',
    '......0........'
  ];
  var PINE = [
    '.......#.......',
    '.......#.......',
    '......###......',
    '.......#.......',
    '......#1#......',
    '.....#111#.....',
    '....#11111#....',
    '....##111##....',
    '....#11111#....',
    '...#1111111#...',
    '...##11111##...',
    '...#1111111#...',
    '..#111111111#..',
    '..###########..',
    '......#1#......',
    '......###......'
  ];
  var PEAK = [
    '...................',
    '...................',
    '......#............',
    '.....#0#......#....',
    '....#000#....#2#...',
    '....#0#0#...#222#..',
    '...###.###.#22222#.',
    '..#########2222222#',
    '.##########22222222',
    '###########22222222'
  ];
  var NIGHT = [
    '#######################',
    '#000000000000000000000#',
    '#033333333303333333330#',
    '#033333333303300033330#',
    '#030333333303333000330#',
    '#033333033303333300330#',
    '#033333333303333300330#',
    '#033333333303333000330#',
    '#033303333303300033330#',
    '#033333333303333333330#',
    '#000000000000000000000#',
    '#033333333303333333330#',
    '#033033333303333303330#',
    '#033333333303333333330#',
    '#033333322203322233330#',
    '#032223322203322222230#',
    '#022222222202222222220#',
    '#000000000000000000000#',
    '#######################'
  ];

  // Hands point along one of the twelve hours.
  var HOUR_X = [0, 0.5, 0.87, 1, 0.87, 0.5, 0, -0.5, -0.87, -1, -0.87, -0.5];
  function hand(lcd, x, y, at, len) {
    for (var k = 1; k <= len; k++) lcd.set(x + Math.round(HOUR_X[at] * k), y - Math.round(HOUR_X[(at + 3) % 12] * k), INK);
  }
  function clock(hour, min) {
    return { w: 13, h: 13, draw: function (lcd, x, y) {
      lcd.sprite(CLOCK, x, y, INKED);
      hand(lcd, x + 6, y + 6, hour, 2);
      hand(lcd, x + 6, y + 6, min, 4);
    } };
  }
  // Lines of tiny capitals, ink on paper or paper on ink.
  function sign(lines, dark, art) {
    var w = 0;
    var top = art ? art.length + 2 : 0;
    lines.forEach(function (s) { w = Math.max(w, s.length * 4 + 5); });
    if (art) w = Math.max(w, art[0].length + 4);
    var h = lines.length * 6 + 5 + top;
    return { w: w, h: h, draw: function (lcd, x, y) {
      lcd.rect(x, y, w, h, INK);
      if (!dark) lcd.rect(x + 1, y + 1, w - 2, h - 2, BLANK);
      if (art) lcd.sprite(art, x + ((w - art[0].length) >> 1), y + 2, INKED);
      for (var i = 0; i < lines.length; i++) {
        lcd.text(lines[i], x + ((w - lines[i].length * 4 + 1) >> 1), y + 3 + top + i * 6, dark ? BLANK : INK);
      }
    } };
  }
  function hang(art, cord) { // cord: it dangles from the ceiling
    return { w: art[0].length, h: art.length, cord: cord, draw: function (lcd, x, y) { lcd.sprite(art, x, y, INKED); } };
  }
  // Something shorter to put up when the wall is.
  function or(thing, small) { thing.small = small; return thing; }

  // What hangs in each venue, over columns spread from the first to the last.
  var DECOR = {
    classic: [
      or(sign(['WASH', 'YOUR', 'HANDS']), sign(['WASH'])),
      clock(10, 2),
      hang(FAN)
    ],
    diner: [
      or(sign(['PIE 2', 'EGG 1', 'JOE 1'], true), sign(['PIE 2'], true)),
      clock(1, 6),
      or(sign(['EAT', 'HERE'], true), sign(['EAT'], true))
    ],
    office: [
      sign(['TEAM'], false, PEAK),
      clock(5, 11),
      or(sign(['NO', 'CALLS']), sign(['QUIET']))
    ],
    bar: [
      hang(DARTS),
      or(sign(['BEER'], true, BEER), sign(['BEER'], true)),
      or(sign(['LIVE', 'MUSIC', 'SORRY']), sign(['LIVE']))
    ],
    gas: [
      or(sign(['LAST', 'CLEAN', '1997']), sign(['1997'])),
      hang(BULB, true),
      hang(PINE)
    ],
    airport: [
      or(sign(['OSLO', 'LIMA', 'ROME'], true), sign(['OSLO'], true)),
      or(sign(['LATE', 'LATE', 'LATE'], true), sign(['LATE'], true)),
      sign([], true, PLANE)
    ],
    stadium: [
      or(sign(['HOME', '2'], true), sign(['HOME 2'], true)),
      clock(3, 0),
      or(sign(['AWAY', '3'], true), sign(['AWAY 3'], true))
    ],
    overtime: [
      hang(NIGHT),
      clock(3, 10),
      or(sign(['OPEN', 'LATE'], true), sign(['LATE'], true))
    ]
  };

  // ---------------------------------------------------------------- the title
  // The U is plumbed in and the I is you, standing where you always stand.

  var BIG_U = [
    '.........######.........',
    '.........######.........',
    '.........###########....',
    '.........######.........',
    '..........####..........',
    '..........####..........',
    '..........####..........',
    '########.######.########',
    '########.######.########',
    '##00000###2222###00000##',
    '##00000#22222222#00000##',
    '##00000#22222222#00000##',
    '##00000#22222222#00000##',
    '##00000#22222222#00000##',
    '##00000#22222222#00000##',
    '##00000#12222221#00000##',
    '##00000#11111111#00000##',
    '##00000#11111111#00000##',
    '##00000#11111111#00000##',
    '##00000#11111111#00000##',
    '##00000#01111110#00000##',
    '##00000#00022000#00000##',
    '##000000#002200#000000##',
    '##0000000######0000000##',
    '##00000000000000000000##',
    '##00000000000000000000##',
    '###000000000000000000###',
    '.##000000000000000000##.',
    '.###0000000000000000###.',
    '..###00000000000000###..',
    '...####0000000000####...',
    '....################....',
    '......############......'
  ];
  var BIG_R = [
    '###################...',
    '#####################.',
    '#####################.',
    '######################',
    '######################',
    '######################',
    '########......########',
    '########......########',
    '########......########',
    '########......########',
    '########......########',
    '######################',
    '######################',
    '#####################.',
    '####################..',
    '###################...',
    '####################..',
    '########.###########..',
    '########..##########..',
    '########..###########.',
    '########...##########.',
    '########...##########.',
    '########....##########',
    '########....##########',
    '########.....#########',
    '########.....#########'
  ];
  var BIG_N = [
    '########........########',
    '#########.......########',
    '#########.......########',
    '##########......########',
    '###########.....########',
    '###########.....########',
    '############....########',
    '#############...########',
    '#############...########',
    '##############..########',
    '###############.########',
    '###############.########',
    '########################',
    '########################',
    '########.###############',
    '########.###############',
    '########..##############',
    '########...#############',
    '########...#############',
    '########....############',
    '########.....###########',
    '########.....###########',
    '########......##########',
    '########.......#########',
    '########.......#########',
    '########........########'
  ];
  var BIG_A = [
    '.......##########.......',
    '.......##########.......',
    '......############......',
    '......############......',
    '......############......',
    '.....##############.....',
    '.....######..######.....',
    '.....######..######.....',
    '....#######..#######....',
    '....######....######....',
    '....######....######....',
    '...#######....#######...',
    '...#######....#######...',
    '...######......######...',
    '..####################..',
    '..####################..',
    '..####################..',
    '.######################.',
    '.######################.',
    '.######################.',
    '########........########',
    '########........########',
    '########........########',
    '########........########',
    '########........########',
    '########........########'
  ];
  var BIG_L = [
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '########...........',
    '###################',
    '###################',
    '###################',
    '###################',
    '###################',
    '###################',
    '###################'
  ];
  var BIG_I = [
    '..........##.....',
    '.....######......',
    '....#########....',
    '....#########....',
    '....#########....',
    '...###########...',
    '..#0#########0#..',
    '..#0#########0#..',
    '...###########...',
    '......#000#......',
    '....###YYY###....',
    '..##YYYYYYYYY##..',
    '.#YYYYYYYYYYYYY#.',
    '#YYYYYYYYYYYYYYY#',
    '#YYY#YYYYYYY#YYY#',
    '#YYY#YYYYYYY#YYY#',
    '#####YYYYYYY#####',
    '#00##YYYYYYY##00#',
    '#00##YYYYYYY##00#',
    '#00##YYYYYYY##00#',
    '.####YYYYYYY####.',
    '....#########....',
    '....#########....',
    '....####.####....',
    '....####.####....',
    '...####...####...',
    '...####...####...',
    '...####...####...',
    '..#####...#####..',
    '.######...######.'
  ];
  var MID = {
    T: ['#########', '#########', '#########', '...###...', '...###...', '...###...', '...###...', '...###...', '...###...'],
    H: ['###...###', '###...###', '###...###', '#########', '#########', '#########', '###...###', '###...###', '###...###'],
    E: ['########', '########', '###.....', '#######.', '#######.', '###.....', '###.....', '########', '########'],
    G: ['.#######.', '#########', '###...###', '###......', '###..####', '###..####', '###...###', '#########', '.#######.'],
    A: ['..#####..', '.#######.', '###...###', '###...###', '#########', '#########', '###...###', '###...###', '###...###'],
    M: ['###.....###', '####...####', '#####.#####', '###########', '###.###.###', '###..#..###', '###.....###', '###.....###', '###.....###']
  };
  // Letter, how far down it starts, and the shadow it throws.
  function letter(rows, y) {
    return { rows: rows, y: y, shadow: rows.map(function (row) { return row.replace(/[^.]/g, '1'); }) };
  }
  var URINAL_WORD = [
    letter(BIG_U, 0), letter(BIG_R, 7), letter(BIG_I, 3), letter(BIG_N, 7), letter(BIG_A, 7), letter(BIG_L, 7)
  ];

  function letters(lcd, str, x, y, gap, opts) {
    for (var i = 0; i < str.length; i++) {
      var g = MID[str[i]];
      if (opts) lcd.sprite(g, x, y, opts);
      x += g[0].length + gap;
    }
    return x - gap;
  }

  // Returns where the word ended. Its feet are 33 rows below y.
  function urinalWord(lcd, x, y, gap, draw) {
    for (var i = 0; i < URINAL_WORD.length; i++) {
      var it = URINAL_WORD[i];
      if (draw) {
        lcd.sprite(it.shadow, x + 2, y + it.y + 1);
        lcd.sprite(it.rows, x, y + it.y, INKED);
      }
      x += it.rows[0].length + gap;
    }
    return x - gap;
  }

  // A strip of floor tiles.
  function lino(lcd, x, y, w, rows) {
    var n = Math.floor(w / 5);
    x += (w - n * 5) >> 1;
    for (var k = 0; k < n; k++) {
      for (var r = 0; r < rows; r++) {
        if (!((k + r) & 1)) lcd.rect(x + k * 5, y + r * 3, 5, 3, BLANK);
      }
    }
  }

  var ONE_LINE_W = 246;

  function titleHeight(maxW) { return maxW >= ONE_LINE_W ? 42 : 51; }

  function drawTitle(lcd, cx, y, maxW) {
    var w, x;
    cx = Math.round(cx);
    y = Math.round(y);
    if (maxW >= ONE_LINE_W) {
      var the = letters(lcd, 'THE', 0, 0, 2);
      var word = urinalWord(lcd, 0, 0, 3);
      w = the + word + letters(lcd, 'GAME', 0, 0, 2) + 16;
      x = cx - (w >> 1);
      letters(lcd, 'THE', x, y + 24, 2, INKED);
      urinalWord(lcd, x + the + 8, y, 3, true);
      letters(lcd, 'GAME', x + the + word + 16, y + 24, 2, INKED);
      lcd.rect(x, y + 34, w, 8, INK);
      lino(lcd, x + 1, y + 35, w - 2, 2);
      return;
    }
    var gap = maxW >= 162 ? 5 : 3;
    w = urinalWord(lcd, 0, 0, gap);
    x = cx - (w >> 1);
    letters(lcd, 'THE', x + 25, y, 2, INKED);
    urinalWord(lcd, x, y + 4, gap, true);
    lcd.rect(x, y + 38, w, 13, INK);
    var game = letters(lcd, 'GAME', 0, 0, 5);
    var side = (w - game >> 1) - 6;
    letters(lcd, 'GAME', cx - (game >> 1), y + 40, 5, WHITED);
    lino(lcd, x + 2, y + 40, side, 3);
    lino(lcd, x + w - 2 - side, y + 40, side, 3);
  }

  // --------------------------------------------------------------- the scene

  var NUMBER_UP = 69;  // top of a number plaque, measured up from the feet

  /*
   * Where everything goes in a w x h picture of n urinals. Set `title` on the
   * result to leave the wall bare for the lettering.
   */
  function layout(w, h, n, door) {
    var margin = 2;
    var span = w - margin * 2;
    var cells = [];
    for (var i = 0; i <= n; i++) {
      var x0 = margin + Math.floor(span * i / (n + 1));
      var x1 = margin + Math.floor(span * (i + 1) / (n + 1));
      cells.push({ x: x0, w: x1 - x0, cx: x0 + ((x1 - x0) >> 1) });
    }
    var doorCol = door === 'L' ? cells.shift() : cells.pop();
    var extra = Math.max(0, h - 78);
    var floorY = h - 10 - Math.round(extra * 0.4);
    return {
      w: w, h: h, n: n, door: door, cols: cells, doorCol: doorCol,
      floorY: floorY,
      feetY: floorY + 4 + Math.round(extra * 0.05),
      walkY: h - 2 - Math.round(extra * 0.05)
    };
  }

  function drawRoom(lcd, L, venue) {
    var w = L.w;
    var fy = L.floorY;
    var fh = L.h - fy;
    var by = L.feetY - NUMBER_UP + 3; // the stripe the numbers sit on
    var i, j, x;

    lcd.rect(0, 0, w, fy, BLANK);
    if (L.title) {
      // Nothing. The lettering goes on this wall.
    } else if (venue === 'diner') {
      for (x = 0; x < w; x += 6) { lcd.rect(x, by - 1, 3, 3, INK); lcd.rect(x + 3, by + 2, 3, 3, INK); }
    } else if (venue === 'office') {
      lcd.rect(0, by, w, 1, DARK); lcd.rect(0, by + 4, w, 1, DARK);
    } else if (venue === 'bar') {
      lcd.rect(0, by, w, 5, DARK);
      for (x = 4; x < w; x += 10) lcd.rect(x, by + 6, 1, fy - by - 6, LIGHT);
    } else if (venue === 'gas') {
      lcd.rect(0, by - 1, w, 4, DARK); lcd.rect(0, by + 4, w, 1, DARK);
    } else if (venue === 'airport') {
      lcd.rect(0, by + 2, w, 1, INK);
    } else if (venue === 'stadium') {
      lcd.rect(0, by - 1, w, 2, DARK); lcd.rect(0, by + 4, w, 2, DARK);
    } else if (venue === 'overtime') {
      lcd.rect(0, 0, w, by + 5, LIGHT);
    } else {
      lcd.rect(0, by, w, 5, LIGHT);
    }

    lcd.rect(0, fy, w, fh, LIGHT);
    if (venue === 'diner') checks(lcd, L);
    else if (venue === 'bar') {
      for (j = 4, i = 0; j < fh; j += 4 + i, i++) lcd.rect(0, fy + j, w, 1, DARK);
    } else if (venue === 'gas' || venue === 'stadium') {
      lcd.rect(0, fy + 6 + (fh >> 2), w, 1, BLANK);
      for (i = 0; i < 9; i++) lcd.rect((i * 53 + 11) % w, fy + 3 + (i * 17) % Math.max(1, fh - 4), 3, 1, DARK);
    } else if (venue === 'office') {
      for (j = 4; j < fh; j += 5) for (x = (j % 2) * 9 + 3; x < w; x += 18) lcd.rect(x, fy + j, 3, 1, BLANK);
    } else tiles(lcd, L);
    lcd.rect(0, fy, w, 1, INK);

    if (!L.title) hangDecor(lcd, L, venue, by - 3);
  }

  // Big square tiles running away from us.
  function tiles(lcd, L) {
    var fh = L.h - L.floorY;
    var mid = L.w / 2;
    var i, j;
    for (j = 5, i = 0; j < fh; j += 6 + i * 2, i++) lcd.rect(0, L.floorY + j, L.w, 1, BLANK);
    var reach = Math.ceil(mid / 26);
    for (i = -reach; i < reach; i++) {
      var off = (i + 0.5) * 26;
      var was = Math.round(mid + off);
      for (j = 1; j < fh; j++) {
        var now = Math.round(mid + off * (1 + j * 0.022));
        lcd.rect(Math.min(was, now), L.floorY + j, Math.max(1, Math.abs(now - was)), 1, BLANK);
        was = now;
      }
    }
  }

  function checks(lcd, L) {
    var fh = L.h - L.floorY;
    var mid = L.w / 2;
    var edge = 5;
    var row = 0;
    for (var j = 1; j < fh; j++) {
      if (j >= edge) { row++; edge += 5 + row * 2; }
      var cell = 12 * (1 + j * 0.022);
      var reach = Math.ceil(mid / cell) + 1;
      for (var i = -reach; i < reach; i++) {
        if ((i + row) & 1) continue;
        var x = Math.round(mid + i * cell);
        lcd.rect(x, L.floorY + j, Math.round(mid + (i + 1) * cell) - x, 1, BLANK);
      }
    }
  }

  function hangDecor(lcd, L, venue, room) {
    var list = DECOR[venue] || DECOR.classic;
    var top = 0;
    var i, j, x;
    if (room > 40) { // tall room: bring the ceiling down and light it
      top = (room - 28) >> 1;
      lcd.rect(0, 0, L.w, top, LIGHT);
      lcd.rect(0, top - 1, L.w, 1, INK);
      for (i = 1; i < L.n && venue !== 'gas'; i += 2) { // they have the one bulb
        x = L.cols[i].x;
        lcd.rect(x - 10, top, 21, 4, INK);
        lcd.rect(x - 9, top + 1, 19, 2, BLANK);
      }
      top += 2;
    }
    if (venue === 'stadium' && room > 11) { // bunting
      lcd.rect(0, top, L.w, 1, INK);
      for (i = 0, x = 3; x < L.w - 8; x += 9, i++) {
        for (j = 0; j < 5; j++) lcd.rect(x + j, top + 1 + j, 7 - j * 2 > 0 ? 7 - j * 2 : 1, 1, i & 1 ? DARK : INK);
      }
      top += 6;
    }
    // Clear of the exit sign at whichever end that is.
    var from = L.door === 'L' ? L.cols[0].x + 2 : 2;
    var to = L.door === 'L' ? L.w - 2 : L.doorCol.x - 2;
    for (i = 0; i < list.length; i++) {
      var d = list[i];
      if (d.h > room - top - 3) d = d.small;
      if (!d || d.h > room - top - 3) continue;
      var c = L.cols[Math.round((L.n - 1) * i / (list.length - 1))];
      x = Math.max(from, Math.min(to - d.w, c.cx - (d.w >> 1)));
      j = top + 1 + ((room - top - d.h) >> 1);
      if (d.cord) lcd.rect(x + (d.w >> 1), top, 1, j - top, INK);
      d.draw(lcd, x, j);
    }
  }

  /*
   * The way out. It opens away from us, so the leaf swings into a dark
   * corridor on its outside hinges and gets narrower as it goes.
   */
  function drawDoor(lcd, L, open) {
    var D = L.doorCol;
    var w = Math.min(D.w - 4, 23);
    var x = D.cx - (w >> 1);
    var h = 56;
    var y = L.floorY - h;
    var left = L.door === 'L'; // hinges on the outside wall
    var i;
    lcd.rect(x - 2, y - 2, w + 4, h + 2, INK);
    lcd.rect(x - 1, y - 1, w + 2, h + 1, BLANK);
    lcd.rect(x, y, w, h, INK);
    open = Math.max(0, Math.min(1, open || 0));
    if (open < 0.04) {
      lcd.rect(x + 1, y + 1, w - 2, h - 1, LIGHT);
      lcd.rect(D.cx - 5, y + 5, 11, 17, INK);
      lcd.rect(D.cx - 4, y + 6, 9, 15, BLANK);
      lcd.sprite(MAN_SIGN, D.cx - 3, y + 7, INKED);
      i = left ? x + w - 6 : x + 2;
      lcd.rect(i, y + 27, 4, 9, INK);
      lcd.rect(i + 1, y + 28, 2, 7, BLANK);
      lcd.rect(x + 1, y + h - 8, w - 2, 1, INK);
      lcd.rect(x + 1, y + h - 7, w - 2, 7, BLANK);
    } else {
      var lw = Math.round((w - 2) * (1 - open * 0.58));
      var gap = w - 2 - lw;
      var gx = left ? x + 1 + lw : x + 1;
      lcd.rect(gx, y + h - 10, gap, 1, DARK);
      lcd.rect(gx, y + h - 9, gap, 9, LIGHT);
      // The leaf, foreshortened: the far edge is the shorter one.
      for (i = 0; i < lw; i++) {
        var px = left ? x + 1 + i : x + w - 2 - i;
        var top = 1 + Math.round(i / lw * open * 6);
        var foot = Math.round(i / lw * open * 4);
        lcd.rect(px, y + top, 1, h - top - foot, i === lw - 1 ? INK : LIGHT);
        if (i < lw - 1) {
          lcd.set(px, y + h - foot - 8, INK);
          lcd.rect(px, y + h - foot - 7, 1, 7, BLANK);
        }
        if (i > lw * 0.25 && i < lw * 0.7) lcd.rect(px, y + 9 + top, 1, 13, i > lw * 0.4 && i < lw * 0.58 ? INK : BLANK);
        if (open > 0.1) lcd.set(px, y + top - 1, INK);
      }
      i = left ? x + lw - 2 : x + w - 1 - lw + 1;
      lcd.rect(i, y + 28, 2, 7, INK);
    }
    if (L.title) return;
    lcd.rect(D.cx - 10, y - 13, 21, 11, BLANK);
    lcd.rect(D.cx - 9, y - 12, 19, 9, INK);
    lcd.text('EXIT', D.cx - 7, y - 10, BLANK);
  }

  function drawUrinal(lcd, L, i, kind) {
    var c = L.cols[i];
    var y = L.feetY - NUMBER_UP;
    if (!L.title) {
      lcd.rect(c.cx - 5, y - 1, 11, 13, BLANK);
      lcd.rect(c.cx - 3, y, 7, 11, INK);
      lcd.rect(c.cx - 4, y + 1, 9, 9, INK);
      lcd.sprite(DIGITS[(i + 1) % 10], c.cx - 2, y + 2, WHITED);
    }
    var s = plumbing.get(kind === BROKEN ? 1 : 0);
    put(lcd, s, c.cx - 11, L.feetY - 43);
    if (kind === BROKEN) {
      lcd.rect(c.cx - 5, L.floorY + 2, 11, 5, BLANK); // and a puddle
      lcd.rect(c.cx - 8, L.floorY + 3, 17, 3, BLANK);
      lcd.rect(c.cx - 3, L.floorY + 4, 4, 1, LIGHT);
    }
  }

  function shadow(lcd, cx, y, half) {
    lcd.rect(cx - half - 1, y - 1, half * 2 + 3, 1, DARK);
    lcd.rect(cx - half + 1, y, half * 2 - 1, 1, DARK);
  }

  // Nobody loses an elbow to the edge of the screen.
  function keepIn(L, s, x) {
    var slack = L.w - x - s.x - s.rows[0].length;
    return x + s.x < 0 ? -s.x : slack < 0 ? x + slack : x;
  }

  function put(lcd, s, x, y) { lcd.sprite(s.rows, x + s.x, y + s.y); }
  // The same, mirrored about the cel's own column `mid`.
  function putFlipped(lcd, s, x, y, mid) {
    lcd.sprite(s.rows, x + 2 * mid - s.x - s.rows[0].length + 1, y + s.y, FLIP);
  }
  var FLIP = { flip: true };

  // Something said out loud: the box around cx, the tail at tx.
  function bubble(lcd, str, cx, tx, y, right) {
    var w = str.length * 4 + 4;
    var x = Math.max(1, Math.min(lcd.w - w - 1, cx - (w >> 1)));
    lcd.rect(x + 1, y, w - 2, 10, INK);
    lcd.rect(x, y + 1, w, 8, INK);
    lcd.rect(x + 1, y + 1, w - 2, 8, BLANK);
    lcd.text(str, x + 2 + ((w - 4 - str.length * 4 + 1) >> 1), y + 2, INK);
    lcd.sprite(TAIL, tx, y + 9, right ? null : FLIP);
  }
  var TAIL = ['30003', '.3003', '..303', '...3.'];

  var plumbing = new Wardrobe(function (key) { return makeUrinal(key === 1); });
  var regulars = new Wardrobe(makeGuy);
  var talkers = new Wardrobe(makeTalker);
  var bigs = new Wardrobe(function (key) { return makeBig(key >> 2, (key & 3) - 1); });
  var walkers = new Wardrobe(makeWalk);
  var standers = new Wardrobe(function (key) { return makeStand(MOODS[key]); });
  var MOODS = ['calm', 'urgent', 'relief', 'shame'];
  var jakes = new Wardrobe(makeJake);

  /*
   * `jake` says on which side of him Jake has turned up: 1 right, -1 left, and
   * `since` how many ms ago. 0 is a picture that does not move.
   */
  function drawGuy(lcd, L, i, kind, look, t, jake, since) {
    var c = L.cols[i];
    var y = L.feetY - CH;
    var s;
    t = t || 0;
    if (kind === TALKER) {
      s = talkers.get(look);
      shadow(lcd, c.cx, L.feetY, 9);
      // Talks to whoever is there; the ends of the row only have one side.
      var right = jake ? jake > 0 : i === 0 || (i < L.n - 1 && ((Math.floor(t / 3600) + look) & 1) === 0);
      var draw = right ? put : putFlipped;
      draw(lcd, s.arms[Math.floor(t / 900) & 1], c.cx - s.mid, y, s.mid);
      draw(lcd, s.heads[Math.floor(t / 130) % 5 === 2 ? 0 : 1], c.cx - s.mid, y, s.mid);
      bubble(lcd, c.w >= 23 ? 'BLA BLA' : 'BLA', c.cx + (right ? 3 : -2), c.cx + (right ? 8 : -12), L.feetY - 58, right);
      return;
    }
    // Everybody else keeps still, bar a glance sideways or a slow nod.
    var beat = (t + look * 677) % 6500;
    var dx = beat < 700 ? (look & 1 ? 1 : -1) : 0;
    var dy = beat > 3300 && beat < 3700 ? 1 : 0;
    if (kind === BIG) {
      s = bigs.get(look * 4 + 1 + (c.w < 22 ? -1 : Math.max(0, Math.min(2, (c.w - 26) >> 1))));
      dx = 0; // he does not look round
    } else s = regulars.get(look);
    var x = keepIn(L, s.body, c.cx - s.mid);
    shadow(lcd, x + s.mid, L.feetY, kind === BIG ? 14 : 9);
    if (jake) { cringe(lcd, L, s, x, y, kind === BIG, jake, since || 0); return; }
    if (!s.over) put(lcd, s.head, x + dx, y + dy);
    put(lcd, s.body, x, y);
    if (s.over) put(lcd, s.head, x + dx, y + dy);
  }

  // We only see his back, so all of him has to say it: he goes stiff, then he
  // pulls his head in, leans away as far as the wall lets him, and sweats.
  function cringe(lcd, L, s, x, y, big, jake, t) {
    var left = x + Math.min(s.body.x, s.head.x);
    var right = L.w - x - Math.max(s.body.x + s.body.rows[0].length, s.head.x + s.head.rows[0].length);
    var room = Math.max(0, Math.min(8, jake > 0 ? left : right));
    var gone = t ? Math.max(0, Math.min(1, (t - 300) / 120)) : 1;
    var by = -jake * room * gone;
    if (t && (t < 300 || big) && Math.floor(t / 45) & 1) x += jake; // the shakes
    var dy = gone ? room < 5 ? 5 : 4 : 1; // no room: then down
    tilt(lcd, s.head, x, y + dy, by);
    tilt(lcd, s.body, x, y, by);
    var cx = x + s.mid + Math.round(by);
    var top = y + s.head.y + dy;
    if (gone) sweat(lcd, L, cx, top + 4, big ? 11 : 7, jake, t, big ? 6 : 3);
    if (t < 800) lcd.sprite(HELP, cx - 4, Math.max(25, top - 13) - (t && t < 60 ? 3 : 0)); // clear of the banner
  }

  // Lean on his heels: the higher up, the further over.
  function tilt(lcd, s, x, y, by) {
    s.rows.forEach(function (row, j) {
      lcd.sprite([row], x + s.x + Math.round(by * (CH - s.y - j) / CH), y + s.y + j);
    });
  }

  // Fat drops in an arc of three, on the side that Jake is not on.
  function sweat(lcd, L, cx, y, half, jake, t, n) {
    for (var k = 0; k < n; k++) {
      var low = k > 2;
      var d = (Math.floor(t / 45) + k * 6 + (low ? 3 : 0)) % 18;
      var x = jake > 0 ? cx - half - d - 7 : cx + half + d;
      lcd.sprite(SPLASH, Math.max(0, Math.min(L.w - 7, x)), y + Math.round((d - 4) * (d - 4) / 5) + (low ? 15 : 0), jake > 0 ? FLIP : null);
    }
  }

  var SPLASH = ['....000', '...0030', '..00330', '.003330', '0033330', '0303330', '0300330', '0033300', '.00000.'];
  var HELP = [
    '000000000',
    '033333330',
    '033333330',
    '033333330',
    '033333330',
    '003333300',
    '.0333330.',
    '.0333330.',
    '.0033300.',
    '.0033300.',
    '.0000000.',
    '.0333330.',
    '.0333330.',
    '.0333330.',
    '.0000000.'
  ];
  var DROP = ['...3', '..33', '.303', '3003', '3003', '.33.'];
  var NOTE = ['..33333', '..33333', '..3...3', '..3...3', '333.333', '333.333'];
  var CLOUD = [
    '....3333......',
    '..33333333.33.',
    '.3333333333333',
    '33333333333333',
    '33333333333333',
    '.333333333333.'
  ];

  /*
   * You, or Jake if `state` says so. He leans over to the guy on side -1 or 1;
   * 2 is one on either side, and he takes turns. `since` is for how long.
   */
  function drawPlayer(lcd, cx, feetY, state) {
    var t = state.t || 0;
    var mood = state.mood || 'calm';
    var side = !state.step ? 0 : state.side === 2 ? (Math.floor(state.since / 1400) & 1 ? -1 : 1) : state.side;
    cx = Math.round(cx);
    var column = cx;
    if (state.jake && side && state.side !== 2 && mood !== 'shame') cx += side * 3;
    feetY = Math.round(feetY);
    var x = cx - 20;
    var y = feetY - CH;
    var s;
    var headY = y;
    shadow(lcd, cx, feetY, 9);
    if (state.walking) {
      var k = Math.floor(t / (mood === 'urgent' ? 42 : 55)) & 7;
      s = walkers.get(k + (state.jake ? 8 : 0));
      if (mood === 'shame') headY += 2;
      if (state.dir < 0) { putFlipped(lcd, s.body, x, y, 20); putFlipped(lcd, s.head, x, headY, 20); }
      else { put(lcd, s.body, x, y); put(lcd, s.head, x, headY); }
    } else if (state.jake) {
      s = jakes.get(jakePose(state, t));
      if (mood === 'urgent') x += Math.floor(t / 90) & 1;
      if (!s.over) put(lcd, s.head, x, y);
      put(lcd, s.body, x, y);
      if (s.over && side < 0) putFlipped(lcd, s.head, x - 2, y, 20);
      else if (s.over) put(lcd, s.head, x + (side > 0 ? 2 : 0), y);
      if (state.words && side) bubble(lcd, state.words, column, cx + (side > 0 ? 1 : -5), feetY - 78, side > 0);
    } else {
      s = standers.get(Math.max(0, MOODS.indexOf(mood)));
      var glance = Math.floor(t / 450) % 9; // up the row, down the row
      var dx = mood !== 'calm' ? 0 : glance === 3 ? -1 : glance === 5 ? 1 : 0;
      if (mood === 'urgent') x += Math.floor(t / 90) & 1;
      if (!s.over) put(lcd, s.head, x + dx, y);
      put(lcd, s.body, x, y);
      if (s.over) put(lcd, s.head, x, y);
    }
    var top = headY + s.head.y;
    if (mood === 'urgent') {
      var d = Math.floor(t / 160) % 3;
      lcd.sprite(DROP, cx - 14 - d, top + d * 2, FLIP);
      lcd.sprite(DROP, cx + 11 + d, top - 1 + d * 2);
    } else if (mood === 'relief' && !state.jake) {
      var up = Math.floor(t / 80) % 16;
      lcd.sprite(NOTE, cx + 8 + (up >> 2 & 1), top + 6 - up);
    } else if (mood === 'shame') { // his own weather
      lcd.sprite(CLOUD, cx - 7, top - 10);
      for (var r = 0; r < 4; r++) {
        lcd.rect(cx - 5 + r * 4 - (r & 1), top - 3 + (Math.floor(t / 110) + r * 2) % 4, 1, 2, INK);
      }
    }
  }

  UG.art = {
    layout: layout,
    drawRoom: drawRoom,
    drawDoor: drawDoor,
    drawUrinal: drawUrinal,
    drawGuy: drawGuy,
    drawPlayer: drawPlayer,
    drawPortrait: drawPortrait,
    drawTitle: drawTitle,
    titleHeight: titleHeight
  };
})(window.UG = window.UG || {});
