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

export function makeSpruce(ctx, w, h) {
  const step = Math.min(.46 * h / tree.length, w / 51);
  const needles = [];
  tree.forEach((row, j) => {
    [...row].forEach((char, i) => {
      if (char === ' ') return;
      const x = (i - 32) * .91;
      const y = tree.length - j;
      const reach = Math.min(1, Math.abs(x) / (3 + j * .29));
      const color = 'MWK@#'.includes(char) ? '#152e25' : '%&X|'.includes(char) ? '#264638' : '#46604b';
      needles.push({ char, x, y, reach, color });
    });
  });

  return {
    width: Math.min(w, Math.ceil(step * 58)),
    draw(time) {
      ctx.font = 'bold ' + step * 1.94 + 'px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const wind = 1.15 + 1.65 * Math.sin(time * 1.24) + .63 * Math.sin(time * 2.3);
      for (const { char, x, y, reach, color } of needles) {
        const sway = wind * (y / tree.length) ** 2;
        const gust = Math.sin(time * 2.5 + y * .27 - x * .23) * reach;
        ctx.fillStyle = color;
        ctx.fillText(char, w / 2 + step * (x + sway + .49 * gust), h + step - step * (y + .46 * gust));
      }
    }
  };
}
