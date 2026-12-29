import { hardware } from './hardware';

// Match CSS perspective on the interactive display, including the extra
// 35 units of transparent canvas on each side of the hardware.
const distance = 1900;
const vertex = `
  attribute vec4 point;
  attribute vec3 normal;
  uniform vec2 tilt;
  varying vec4 local;
  varying vec4 surface;
  varying vec3 camera;
  void main() {
    vec2 c = cos(tilt), s = sin(tilt);
    mat3 rotation = mat3(c.y, 0., -s.y, s.y*s.x, c.x, c.y*s.x, s.y*c.x, -s.x, c.y*c.x);
    vec3 p = rotation * point.xyz;
    gl_Position = vec4(p.x / 385., -p.y / 222., -p.z / 500., 1. - p.z / ${distance}.);
    local = point;
    // Keep the cap's finish attached to the dial as the lighting changes.
    surface = vec4(rotation * normal, normal.z);
    camera = vec3(0., 0., ${distance}.) - p;
  }
`;

const fragment = `
  precision highp float;
  varying vec4 local;
  varying vec4 surface;
  varying vec3 camera;

  float grain(vec2 pixel) {
    vec3 p = fract(vec3(floor(pixel).xyx) * vec3(.1031,.1030,.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z) - .5;
  }

  void main() {
    vec3 n = normalize(surface.xyz);
    vec3 view = normalize(camera);
    vec3 r = reflect(-view, n);
    vec2 p = local.xy;
    float material = floor(local.w + .5);
    float diffuse = max(0.,dot(n,normalize(vec3(-.52,-.88,.54))));
    float softbox = pow(max(0.,dot(r,normalize(vec3(-.55,-.83,.28)))), 7.);
    float strip = pow(max(0.,dot(r,normalize(vec3(-.08,-.98,.12)))), 15.);
    float rim = pow(1.-abs(dot(n,view)),3.);
    float noise = grain(p * 1.45 + local.z);
    float light = .045 + .15*diffuse + .18*softbox + .21*strip + .078*rim;
    float alpha = 1.;

    if (material == 1.) {
      light = .025 + .02*diffuse;
    } else if (material == 2.) {
      // One continuous glass surface, with a transparent window onto the
      // real DOM picker. The knob casts its shadow across both surfaces.
      vec2 d = abs(p - vec2(-53.25,4.25)) - vec2(235.,137.5);
      float edge = length(max(d,0.)) + min(max(d.x,d.y),0.) - 8.75;
      float dial = length(p - vec2(262.,-39.));
      float key = length(p - vec2(254.,108.));
      float shadow = .48*(1.-smoothstep(76.,114.,dial))
                   + .25*(1.-smoothstep(25.,36.,key));
      float gloss = .036 * smoothstep(.33,.69,r.x*.79+r.y*.61);
      light = .093 - p.y*.00022 + gloss + .065*softbox + .075*strip;
      light *= 1. - shadow;
      float cover = smoothstep(-.68,.38,edge);
      alpha = mix(shadow+gloss, 1., cover);
      light = mix(gloss,light,cover);
    } else if (material == 3.) {
      light = .054 + .128*diffuse + .09*softbox + .12*strip;
    } else if (material >= 4.) {
      float key = step(4.5, material);
      float y = mix((p.y+49.)/94.,(p.y-106.)/31.,key);
      float top = smoothstep(.78, .99, surface.w);
      float cap = .146 + .105*diffuse - .026*y + .026*noise - key*.018;
      light = mix(.051 + .145*diffuse + .037*rim, cap, top)
            + .235*softbox + .26*strip;
    }
    gl_FragColor = vec4(light * vec3(.995,.985,1.) + vec3(.002,0.,.008)*alpha, alpha);
  }
`;

function renderer(canvas, gl) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const { vertices, indices } = hardware();
  function buffer(target, data) {
    const id = gl.createBuffer();
    gl.bindBuffer(target, id);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return id;
  }
  const positions = buffer(gl.ARRAY_BUFFER, vertices);
  const triangles = buffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  for (const [name, size, offset] of [
    ['point', 4, 0],
    ['normal', 3, 16],
  ]) {
    const index = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, 28, offset);
  }
  const tilt = gl.getUniformLocation(program, 'tilt');
  gl.enable(gl.DEPTH_TEST);
  gl.viewport(0, 0, canvas.width, canvas.height);
  return {
    draw(pitch, yaw) {
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(tilt, pitch, yaw);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    },
    dispose() {
      gl.deleteBuffer(positions);
      gl.deleteBuffer(triangles);
      gl.deleteProgram(program);
    },
  };
}

export function mountDevice(canvas, plane) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power' });
  let model = gl && renderer(canvas, gl);
  const device = canvas.parentElement;
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const touch = matchMedia('(pointer: coarse)');
  const degrees = Math.PI / 180;
  let x = 0,
    y = 0,
    targetX = 0,
    targetY = 0,
    frame = 0,
    last = 0;

  function draw() {
    const pitch = -60 * y * degrees;
    const yaw = 30 * x * degrees;
    model?.draw(pitch, yaw);
    // A small translation keeps the silhouette following the pointer even
    // as the nearer edge expands in perspective. FLIP owns transform.
    device.style.translate = `${x * 1.15}% ${y * 0.86}%`;
    plane.style.transform = `perspective(${distance / 7}cqw) rotateY(${yaw}rad) rotateX(${pitch}rad)`;
  }
  function animate(now) {
    frame = 0;
    const amount = 1 - Math.exp(-Math.min(64, Math.max(0, now - last)) / 92);
    last = now;
    x += (targetX - x) * amount;
    y += (targetY - y) * amount;
    if (Math.abs(targetX - x) + Math.abs(targetY - y) > 0.002) frame = requestAnimationFrame(animate);
    else {
      x = targetX;
      y = targetY;
    }
    draw();
  }
  function aim(nextX, nextY) {
    targetX = nextX;
    targetY = nextY;
    if (!frame && (x !== nextX || y !== nextY)) {
      last = performance.now();
      frame = requestAnimationFrame(animate);
    }
  }
  // Keep the picker easy to target, with the full turn at the window edges.
  function response(position) {
    const t = Math.max(-1, Math.min(1, 2 * position - 1));
    return t * (0.65 + 0.35 * t * t);
  }
  function move(event) {
    if (event.pointerType !== 'mouse' || !motion.matches) return;
    aim(response(event.clientX / innerWidth), response(event.clientY / innerHeight));
  }
  function center() {
    aim(0, 0);
  }
  function reset() {
    cancelAnimationFrame(frame);
    x = y = targetX = targetY = frame = 0;
    draw();
  }
  function lost(event) {
    event.preventDefault();
    model = null;
    delete canvas.dataset.ready;
  }
  function restore() {
    model = renderer(canvas, gl);
    draw();
    if (model) canvas.dataset.ready = '';
  }
  draw();
  if (model) canvas.dataset.ready = '';
  const events = [
    [window, 'pointermove', move],
    [window, 'blur', center],
    [document.documentElement, 'pointerleave', center],
    [motion, 'change', reset],
    [touch, 'change', reset],
    [canvas, 'webglcontextlost', lost],
    [canvas, 'webglcontextrestored', restore],
  ];
  for (const [node, type, fn] of events) node.addEventListener(type, fn);
  return () => {
    for (const [node, type, fn] of events) node.removeEventListener(type, fn);
    cancelAnimationFrame(frame);
    model?.dispose();
    delete canvas.dataset.ready;
    device.style.translate = '';
    plane.style.transform = '';
  };
}
