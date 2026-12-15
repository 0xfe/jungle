/** World-space surface pigments, refracted riverbeds and moving canopy reflections.
 * All evolving patterns use simulation seconds, so pause and replay also freeze the water. */

/** Embedded after shader uniforms. Both materials use this noise field. */
export const groundGLSL = `
float soilHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float soilNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(soilHash(i), soilHash(i + vec2(1,0)), f.x),
             mix(soilHash(i + vec2(0,1)), soilHash(i + vec2(1,1)), f.x), f.y);
}

// Pigment follows the signed shore field. No color or noise resets on tile boundaries.
vec3 groundColor(vec3 world, vec3 base, vec2 uv) {
  vec2 p = world.xy;
  float grain = soilNoise(p * 68.);
  float fleck = soilNoise(p * 24. + 1.2 * grain);
  float moss = soilNoise(p * 5.1 + .55 * fleck);
  float tufts = smoothstep(.32, .72, moss + .34 * (fleck - .5));
  float shore = uv.x + .018 * (moss - .5) + .012 * (fleck - .5);
  float green = smoothstep(.012, .064, shore);
  vec3 pebble = mix(vec3(.50,.40,.26), vec3(.84,.75,.48), .45 + .35 * moss + .2 * fleck);
  vec3 earth = mix(pebble, base, green);
  earth *= .79 + .22 * fleck + .16 * grain + .13 * tufts;
  earth += vec3(.075,.07,.016) * smoothstep(.66,.88, fleck) * green;
  // Fresh silt darkens in a thin wet ribbon just above the water.
  earth *= 1. - .26 * (1. - smoothstep(.0,.022, max(0.,shore))) - .12 * uWet;
  if (uv.x < 0.) {
    float depth = -world.z;
    vec2 q = p * 19. + vec2(1.2, -.95) * uTime;
    float caustic = sin(q.x + 2.2 * moss) + sin(1.4 * q.y - 3.6 * fleck) +
                     .56 * cos(dot(q, vec2(.62,-.77)) + uTime * 1.7);
    earth = mix(earth, mix(pebble * (.66 + .26 * fleck), vec3(.055,.31,.29), smoothstep(0.,.33,depth)), smoothstep(0.,.035,depth));
    earth += vec3(.25,.36,.25) * (1. - smoothstep(.04,.26,abs(caustic))) *
             smoothstep(.0,.025, depth) * (1. - smoothstep(.08,.35,depth));
  }
  return earth;
}
`;

/** Sample the opaque color buffer once, then composite reflection, foam and glints.
 * The result includes transmitted light, so it is already opaque. The reflection
 * buffer is cleared to transparent black where it would show sky. */
export const waterGLSL = `
vec4 waterColor(vec3 world, vec3 normal, vec3 lit, vec2 uv, float shade) {
  float depth = max(uv.x,0.);
  vec2 current = normal.xy;
  float t = uTime;
  // Alternate two phase-shifted flow fields to keep changes of direction from
  // stretching ripples indefinitely at a bend. The weights vanish at each reset.
  vec2 p = world.xy;
  float phase = fract(t * .26), phase2 = fract(phase + .5);
  vec2 a = p - current * ((phase - .5) * 2.);
  vec2 b = p - current * ((phase2 - .5) * 2.);
  float n = mix(soilNoise(a * 6.5 + .24 * t), soilNoise(b * 6.5 - .24 * t),
                abs(2. * phase - 1.));
  float r = soilNoise(p * vec2(21.,26.) - .46 * t);
  vec2 waves = vec2(sin(dot(p,vec2(23.,-11.)) - t * 1.55 + n * 4.),
                    sin(dot(p,vec2(9.,15.)) + t * .97 + r * 3.));
  vec2 ripple = waves * .42 + vec2(n-.5, r-.5);
  vec2 coord = gl_FragCoord.xy / uSize;
  vec2 offset = ripple * (3. + uRain * 2.5) / uSize;
  float wet = smoothstep(0.,.035,depth);
  vec3 bed = texture(uRefraction, coord + offset * wet).rgb;
  vec4 canopy = texture(uReflection, coord + offset * 1.75).rgba;
  vec3 sky = mix(vec3(.65,.87,.94),vec3(.99,.58,.43),uDusk) * (1. - .28 * uRain);
  vec3 reflected = canopy.rgb + sky * (1. - canopy.a);
  float absorb = 1. - exp(-depth * 8.5);
  vec3 transmitted = mix(bed, lit * (.93 + .13 * n), .08 + .76 * absorb);
  vec3 color = mix(transmitted, reflected, (.14 + .24 * canopy.a + .06 * waves.y) * wet);
  float light = (.34 + .66 * shade) * (1. - .56 * uDusk - .39 * uRain);
  // Broken slivers of sunlight and froth close to the wetted edge.
  float crest = smoothstep(.88,1.02, n * .58 + r * .22 + .2 * waves.x + .14 * waves.y);
  float foam = (1. - smoothstep(.001,.009,abs(depth - .011 * r))) * smoothstep(.37,.78,n);
  color += vec3(.78,.94,.84) * light * (.53 * crest + .35 * foam);
  // Soften the first few millimetres, preserving the exact shore cut.
  return vec4(mix(bed, color, smoothstep(.0,.012,depth)),1.);
}
`;
