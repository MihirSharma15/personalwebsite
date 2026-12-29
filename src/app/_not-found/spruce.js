import { makeLeafRenderer, makeLeaves } from './leaves.js';

// One character per needle cluster. The center column is the trunk.
const tree = String.raw`                                |
                                !
                              , i/
                               \|,
                               .Y|/
                               /|\
                              x/%+i
                              /+Y%\
                             x/+W*xi
                             '/+W%\,
                             /xM|+\
                            /,X,##   *
                             /x/|X&\+\
                             W# |\Xx.*\
                           /: %WNW#Wx\
                          / x##;I'#\ M*
                           x&;: l%Y :,
                           j+ *MXN x+
                             xM#I#x\
                            %%+^x! #
                        *   ;*WWN#M+
                        xj: ,@%i*N#%N
                         //M/%'@&YM%#+x\
                         ^% x//M|&#x#  .
                          ^  K%%Mi%i&&x\ \
                           x %jM#%x x\Nx+
                        ,  M*M@M!&%M&x+  ;
                      +/+&K KMxM!#%W' %.
                      jMxi,j^+xMl Yx  ;
                       ^     * %WWM'
                          M %MWM*x#xx
                        / MM&M,#MXx&#X M%:
                       + +Mxx**W#MxN#*%,Xx+
                        % /&'i@WNX%i%\\xW%:\
                        ' x %KWMl#xM&.+#:x x
                   / *  W K%%#*+|%%*:&%X'; x
                   x x#M MM@/ x|| ''   W%x\
                    x&i;@x%^  #MM MiM  '  ,
                   /jx  j+   @iKlNNMM M
                        x +%%+@@%N+\%xWx i  x .
                        %/ #M&@&l#xW#XN#i\\X+\x
                  /   +WKMMWMi*@|'Y,'%x&x:\i!..
                  +/^M&Mxx*:#:%#+  * ! X
                  , x/ +   x %*+%  *   ,
                   ^  +      W#x++##+X
                         W WW&M&NM,#W %N     M  \
                    *#*W, Mi#W;&!xW##,M\M\#N #xx+
               ';   WM///MMK## %x x&'X  x:. # \
               /xxKW+@ %,W'+XiM#N+x!  &     i
               ;  Wj # ::: K@MKWIX XM x
                  +i:  % M%:#;%#I%W'xxW%x
                  /##WKKWW* i*#|* W :#: X
                +/K 'WM#M'   + #W#**x;  *#xW\*
                 ,/  :i/%  MM&WK%ix%&%  ##+x+NW#
                 i  M*&%MMWMM#M#XMx%\NW&NW#:'XM xx\
                x@ #%%W* %+^*KK%lW###x   x.!  *   ;
            x / W W:M:+#M%#KW#/+MXN##X   ;
             / @    X^ M#K#/#x#WN&.*&:MN%N
            , x    ///&M ***#&MKlXN# XN&  ##xi
                   : K * *@#MK ;%x+%&X\, \\;WN XM  x
                     '#% & +@M MNWW#Y%MM\ ' xNN %  +
                 /ix MM %^ XM M,|*##*%;%&    %:& x\
                 +x%@# MY %* W**N%ii#+NX; *   ;!  x
                +;**'x # MMKM##W|##%##%#NXW %
                    i ^W+@&&#MMWx* #xWx&%&Mx+# M
                   MWM&i/K@M +MW#!%*x*x xN+#;'NX#x
                  K: Wx/W+x,MKM@** %xxW.*  ';  X#%W\\+
           :: MM@W%  :+ %K&W*MMxx&&W,x WWX # # '. !;;\
           ///x@^*xi @#KMjxK#W #|&#%# N  #W#&#\\+
           :  +:xW&&W +#@ @Wi*##|XY%%#NM#i  ,x *
           M+ K@KKK+x/Ki#WW#x xI||%xx&!W%&%  M
        /; WK&;' +i%/%#M^xX    l|| Y'+X% ;i&## i    %
       + +@' j    *  /  ;x     #M|  ' :'x   &##W#X& %
        +/                     lM!          xXY x, M Mxx
                               |MI           x!.!  '& :'+
                               |MI
                               |#I
                               |MI
                               |#|
                               |#I
                               |M|
                               |M|
`.trimEnd().split('\n');

// One tip per major bough, listed from the crown down. Coordinates are
// [height on the trunk, reach to the side, tip height] in the ASCII grid.
const boughs = [
  [76, -2, 79], [75, 3, 77], [73, -4, 74], [71, 5, 73],
  [69, -5, 69], [68, 5, 68], [66, -4, 65], [63, 7, 62],
  [61, -8, 62], [60, 9, 58], [58, -10, 56], [55, 6, 54],
  [54, -6, 53], [51, 11, 50], [49, -13, 47], [47, 10, 45],
  [45, -9, 43], [44, 14, 42], [42, -14, 40], [39, 8, 40],
  [37, -16, 34], [36, 16, 35], [34, -11, 30], [32, 17, 29],
  [30, -18, 26], [27, 14, 25], [25, -15, 21], [24, 19, 20],
  [20, -20, 17], [18, 21, 15], [16, -23, 11], [14, 22, 9]
];

const mono = 'px ui-monospace, Menlo, Consolas, monospace';
const height = tree.length - 1;
const { sin, cos, abs, min, max } = Math;

function winterWood() {
  const wood = [];
  function twig(x, y, dx, dy, size) {
    const count = Math.ceil(Math.hypot(dx, dy) / (size * .49));
    const char = abs(dx) < .42 * abs(dy) ? '|' : abs(dy) < .47 * abs(dx) ? '-' : dx * dy > 0 ? '/' : '\\';
    for (let k = 0; k <= count; k++) {
      const t = k / count;
      wood.push({ x: x + t * dx, y: y + t * dy, char, size });
    }
  }
  boughs.forEach(([root, reach, tip], i) => {
    const side = Math.sign(reach);
    const length = abs(reach);
    const parts = 3 + Math.floor(length / 3);
    let x = 0, y = root;
    for (let j = 1; j <= parts; j++) {
      const t = j / parts;
      const nx = reach * t;
      const ny = root + (tip - root) * t - length * .1 * sin(Math.PI * t) + .45 * sin(i * 7 + j * 1.9);
      twig(x, y, nx - x, ny - y, t < .45 ? 1.55 : 1.22);
      x = nx;
      y = ny;
      if (j === 1 || j === parts) continue;
      const fork = min(4, length * .26) * (.72 + .3 * cos(j * 4 + i));
      const dx = side * fork * (.65 + .38 * sin(i * j));
      const dy = fork * (j % 3 ? 1 : -.8);
      twig(x, y, dx, dy, 1);
      if (fork > 1.5) twig(x + dx * .5, y + dy * .5, side * fork * .64, dy * .13, .85);
    }
  });
  return wood.sort((a, b) => a.size - b.size);
}

export function makeSpruce(ctx) {
  const wood = winterWood();
  const needles = [];
  tree.forEach((row, j) => {
    [...row].forEach((char, i) => {
      if (char === ' ') return;
      const trunk = j >= 70 && abs(i - 32) <= 1;
      const x = (i - 32) * .91;
      const y = height - j;
      const reach = min(1, abs(x) / (3 + j * .29));
      const color = 'MWK@#'.includes(char) ? '#152e25' : '%&X|'.includes(char) ? '#264638' : '#46604b';
      needles.push({ char, x, y, reach, color, trunk, delay: .08 + Math.random() * .31 });
    });
  });

  let w, h, step, pile, age, drawLeaves;
  function resize(width, viewHeight) {
    w = width;
    h = viewHeight;
    step = min(.46 * h / tree.length, w / 51);
    pile?.resize(w / (2 * step));
    return step;
  }

  function toggle() {
    if (pile && age < 1.2) return;
    drawLeaves ??= makeLeafRenderer(tree.join(''));
    pile = pile ? null : makeLeaves(w / (2 * step));
    for (const needle of needles) needle.released = false;
    age = 0;
  }

  function draw(time, dt, still) {
    ctx.clearRect(0, h / 2, w, h / 2);
    ctx.save();
    ctx.translate(w / 2, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const wind = 1.15 + 1.65 * sin(time * 1.24) + .63 * sin(time * 2.3);
    if (pile) age = still ? 2 : age + dt;
    // The lower trunk stays planted while the crown whips back and forth.
    const shake = pile && age < .8 ? 7 * sin(age * 32) * (1 - age / .8) ** 2 : 0;
    const bend = y => wind * (y / height) ** 2 + shake * (y / height);
    if (pile) {
      ctx.fillStyle = '#4f3926';
      let previousSize;
      for (const { x, y, char, size } of wood) {
        if (size !== previousSize) ctx.font = 'bold ' + step * size + mono;
        previousSize = size;
        ctx.fillText(char, step * (x + bend(y)), -step * y);
      }
      ctx.font = 'bold ' + step * 1.94 + mono;
      ctx.fillStyle = '#39291e';
      for (let y = 0; y <= height; y++) {
        const x = bend(y);
        ctx.fillText(y < 24 ? 'M#MNI'[y % 5] : '|', step * x, -step * y);
        if (y < 50) {
          const width = .91 * (1 - y / 52);
          ctx.fillText('|', step * (x - width), -step * y);
          ctx.fillText('|', step * (x + width), -step * y);
        }
      }
    }

    if (!pile || age - dt < .4 || still) {
      ctx.font = 'bold ' + step * 1.94 + mono;
      for (const needle of needles) {
        if (needle.released || (pile && needle.trunk)) continue;
        const { char, x, y, reach, color, delay } = needle;
        const gust = sin(time * 2.5 + y * .27 - x * .23) * reach;
        const px = x + bend(y) + .49 * gust;
        const py = y + .46 * gust + shake * x * .014;
        if (pile && age >= delay) {
          pile.release(char, px, py, still ? 0 : 37 * cos(age * 32) * (y / height));
          needle.released = true;
          continue;
        }
        ctx.fillStyle = pile && age > delay * .46 ? '#b86523' : color;
        ctx.fillText(char, px * step, -py * step);
      }
    }
    if (pile) {
      pile.advance(still ? 2 : dt);
      drawLeaves(ctx, step, pile.leaves);
    }
    ctx.restore();
  }

  return {
    draw, resize, toggle,
    get bare() { return Boolean(pile); },
    get active() { return pile && (age < 1.2 || pile.moving); },
    scatter(from, to, radius) {
      if (!pile) return;
      const local = point => ({ x: (point.x - w / 2) / step, y: (h - point.y) / step });
      pile.scatter(local(from), local(to), max(8, radius / step));
    }
  };
}
