// GLSL for the globe. All lighting is done in the Earth's object (Earth-fixed) frame, so the
// sun direction is the real subsolar vector and stays correct whatever the display rotation is.

export const earthVert = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() {
  vUv = uv;
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const earthFrag = /* glsl */ `
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uWater;
uniform vec3 uSun;      // unit, object space
uniform vec3 uCam;      // camera position, object space
uniform vec3 uRim;      // atmosphere colour (linear)
varying vec2 vUv;
varying vec3 vPos;

void main() {
  vec3 n = normalize(vPos);
  vec3 v = normalize(uCam - vPos);
  float ndl = dot(n, uSun);
  float dayMix = smoothstep(-0.10, 0.22, ndl);

  vec3 day = texture2D(uDay, vUv).rgb;
  float water = texture2D(uWater, vUv).r;

  // Grade: oceans towards a deep teal-blue, land slightly desaturated / cooled.
  vec3 ocean = day * vec3(0.30, 0.95, 1.05) + vec3(0.0, 0.010, 0.020);
  float lum = dot(day, vec3(0.2126, 0.7152, 0.0722));
  vec3 land = mix(vec3(lum), day, 0.82) * vec3(0.94, 0.99, 1.04);
  day = mix(land, ocean, water);

  float diffuse = max(ndl, 0.0);
  vec3 col = day * (0.015 + 1.35 * pow(diffuse, 0.85)) * dayMix;

  // Ocean specular (sun glint).
  vec3 h = normalize(uSun + v);
  float spec = pow(max(dot(n, h), 0.0), 70.0) * water * dayMix;
  col += vec3(1.0, 0.92, 0.80) * spec * 0.55;
  col += vec3(0.55, 0.75, 0.95) * pow(max(dot(n, h), 0.0), 8.0) * water * dayMix * 0.035;

  // City lights on the night side.
  vec3 lights = texture2D(uNight, vUv).rgb;
  lights = pow(lights, vec3(1.4)) * 2.2;
  float nightMix = 1.0 - smoothstep(-0.25, 0.08, ndl);
  col += lights * vec3(1.0, 0.78, 0.50) * nightMix;
  // Faint earthshine so the night hemisphere keeps some shape.
  col += day * 0.012 * (1.0 - dayMix) + vec3(0.0005, 0.0018, 0.0035) * (1.0 - dayMix);

  // Twilight band at the terminator.
  float tw = exp(-pow((ndl + 0.02) / 0.07, 2.0));
  col += vec3(0.45, 0.20, 0.08) * tw * 0.06;

  // Fresnel rim (atmosphere seen through the limb), stronger on the day side.
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float rimLight = smoothstep(-0.35, 0.55, ndl);
  col += uRim * fres * (0.08 + 1.1 * rimLight);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const atmoVert = /* glsl */ `
varying vec3 vN;     // view-space normal
varying vec3 vV;     // view-space position
varying vec3 vObjN;  // object-space normal
void main() {
  vObjN = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

export const atmoFrag = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uRim;
uniform vec3 uRimHot;
uniform float uLimb;   // -dot(n, view) at the Earth's limb for this shell radius
varying vec3 vN;
varying vec3 vV;
varying vec3 vObjN;
void main() {
  vec3 viewDir = normalize(-vV);
  float d = -dot(normalize(vN), viewDir);           // 0 at the shell edge, uLimb at the Earth's limb
  float x = clamp(d / uLimb, 0.0, 1.0);
  float glow = pow(x, 3.2);
  float sun = smoothstep(-0.45, 0.55, dot(vObjN, uSun));
  vec3 col = mix(uRim, uRimHot, pow(x, 6.0));
  col *= glow * (0.10 + 1.0 * sun) * 1.1;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export const pointsVert = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aSel;
uniform float uDpr;
varying vec3 vColor;
varying float vSel;
void main() {
  vColor = aColor;
  vSel = aSel;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uDpr;
  gl_Position = projectionMatrix * mv;
}
`;

export const markerFrag = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
varying float vSel;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.22, 0.10, d);
  float halo = exp(-d * d * 9.0) * 0.85;
  float ring = 0.0;
  if (vSel > 0.5) {
    float r = fract(uTime * 0.45);
    ring = smoothstep(0.06, 0.0, abs(d - (0.25 + r * 0.7))) * (1.0 - r) * 0.9;
  }
  vec3 col = vColor * (halo + ring) + vec3(1.0, 0.97, 0.9) * core;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export const starFrag = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  if (d > 1.0) discard;
  float a = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4(vColor * a * a, 1.0);
  #include <colorspace_fragment>
}
`;
