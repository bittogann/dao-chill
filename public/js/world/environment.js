// Ánh sáng, sương mù, bầu trời gradient, mây trôi và mặt biển.
import * as THREE from 'three';
import { mat, mergeByMaterial, mesh, seeded } from './helpers.js';
import { skyAt } from '../../../shared/sky.js';

const FOG_COLOR = '#c4eee4';
const SUN_DIRECTION = new THREE.Vector3(0.55, 0.68, 0.42).normalize();


/** Bầu trời cho chế độ chụp ảnh. Chỉ đổi màu và ánh sáng, không đụng tới thế giới. */
export const MOODS = {
  day: {
    label: 'Ban ngày', top: '#4fb2f5', middle: '#9adcf7', horizon: FOG_COLOR, glow: '#fff0bd', sun: [0.55, 0.68, 0.42],
    hemiSky: '#87CEEB', hemiGround: '#FFE4B5', hemi: 1.2, ambientColor: '#ffd9a8', ambient: 0.38,
    sunColor: '#FFF5E4', sunPower: 3.3, tint: '#ffffff', stars: 0, fog: 0.0078, cloud: '#ffffff', cloudGlow: '#9fb9c4',
  },
  dawn: {
    label: 'Bình minh', top: '#8fa8e8', middle: '#f3b7c9', horizon: '#ffd9c2', glow: '#fff0d0', sun: [-0.7, 0.22, 0.3],
    hemiSky: '#b9c4f0', hemiGround: '#ffe0cc', hemi: 1.0, ambientColor: '#ffd0c0', ambient: 0.4,
    sunColor: '#ffd6b8', sunPower: 2.4, tint: '#fff0f2', stars: 0, fog: 0.0085, cloud: '#ffe6ee', cloudGlow: '#d9a5b8',
  },
  sunset: {
    label: 'Hoàng hôn', top: '#5b4b9a', middle: '#e98a7a', horizon: '#ffb27a', glow: '#ffd27a', sun: [0.75, 0.2, 0.4],
    hemiSky: '#c9a6d6', hemiGround: '#ffcf99', hemi: 0.9, ambientColor: '#ffb07a', ambient: 0.45,
    sunColor: '#ffb36b', sunPower: 2.6, tint: '#ffc8c0', stars: 0, fog: 0.0085, cloud: '#ffd2c0', cloudGlow: '#c0707a',
  },
  night: {
    label: 'Ban đêm', top: '#060b24', middle: '#14224f', horizon: '#27386b', glow: '#bcd0ff', sun: [-0.4, 0.55, -0.5],
    hemiSky: '#3a4f9a', hemiGround: '#1c2347', hemi: 0.75, ambientColor: '#5568b0', ambient: 0.38,
    sunColor: '#9db6ff', sunPower: 1.2, tint: '#4a5c9a', stars: 1, fog: 0.0085, cloud: '#4a5688', cloudGlow: '#1a2244',
  },
};

function createSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color('#4fb2f5') },
      uMiddle: { value: new THREE.Color('#9adcf7') },
      uHorizon: { value: new THREE.Color(FOG_COLOR) },
      uGlow: { value: new THREE.Color('#fff0bd') },
      uSun: { value: SUN_DIRECTION.clone() },
      uStars: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uTop, uMiddle, uHorizon, uGlow, uSun;
      uniform float uStars;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 color = mix(uHorizon, uMiddle, smoothstep(0.02, 0.22, h));
        color = mix(color, uTop, smoothstep(0.2, 0.75, h));
        float sun = max(dot(d, uSun), 0.0);
        color = mix(color, uGlow, pow(sun, 8.0) * 0.55 + (1.0 - smoothstep(0.0, 0.14, h)) * 0.28);
        color += uGlow * smoothstep(0.9985, 0.9993, sun);
        if (uStars > 0.0) {
          vec3 cell = floor(d * 420.0);
          float r = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          color += vec3(1.0, 0.97, 0.9) * smoothstep(0.9965, 1.0, r) * uStars * smoothstep(0.12, 0.45, d.y);
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(320, 32, 20), material);
}

function createClouds() {
  const random = seeded(7);
  const clouds = new THREE.Group();
  const white = mat('#ffffff', { emissive: '#9fb9c4', fog: false });
  const puff = new THREE.SphereGeometry(1, 12, 9);
  for (let i = 0; i < 11; i += 1) {
    const cloud = new THREE.Group();
    for (let j = 0; j < 6; j += 1) {
      const size = 2.6 + random() * 3.2 - Math.abs(j - 2.5) * 0.5;
      const part = mesh(puff, white, (j - 2.5) * 3.4, random() * 1.4, (random() - 0.5) * 3);
      part.scale.set(size * 1.15, size * 0.72, size);
      cloud.add(part);
    }
    const angle = (i / 11) * Math.PI * 2 + random() * 0.4;
    const radius = 150 + random() * 70;
    cloud.position.set(Math.cos(angle) * radius, 34 + random() * 42, Math.sin(angle) * radius);
    cloud.rotation.y = -angle + Math.PI / 2;
    const merged = mergeByMaterial(cloud);
    merged.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    clouds.add(merged);
  }
  clouds.userData.material = white;
  return clouds;
}

/** Đĩa biển dạng vành khuyên: lưới dày gần bờ, thưa dần ra xa. */
function seaGeometry() {
  const radii = [];
  for (let r = 20; r < 70; r += 0.9) radii.push(r);
  for (let r = 70, step = 2; r < 330; r += step, step *= 1.12) radii.push(r);
  const segments = 180;
  const positions = [];
  const index = [];
  for (const r of radii) {
    for (let s = 0; s <= segments; s += 1) {
      const a = (s / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
  }
  const row = segments + 1;
  for (let i = 0; i < radii.length - 1; i += 1) {
    for (let s = 0; s < segments; s += 1) {
      const a = i * row + s;
      index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return geometry;
}

function createSea() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uSea: { value: new THREE.Color('#00b4d8') },
        uDeep: { value: new THREE.Color('#0090c4') },
        uShallow: { value: new THREE.Color('#6fe3d6') },
        uSun: { value: SUN_DIRECTION.clone() },
        uTint: { value: new THREE.Color('#ffffff') },
      },
    ]),
    vertexShader: `
      #include <fog_pars_vertex>
      uniform float uTime;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      void main() {
        vec3 p = position;
        float a = p.x * 0.45 + uTime * 1.2;
        float b = p.z * 0.38 + uTime * 0.9;
        float c = (p.x + p.z) * 0.9 + uTime * 1.8;
        p.y += sin(a) * 0.07 + cos(b) * 0.06 + sin(c) * 0.022;
        float dx = cos(a) * 0.0315 + cos(c) * 0.0198;
        float dz = -sin(b) * 0.0228 + cos(c) * 0.0198;
        vNormalW = normalize(vec3(-dx * 2.2, 1.0, -dz * 2.2));
        vWorld = p;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec3 uSea, uDeep, uShallow, uSun, uTint;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      void main() {
        float d = length(vWorld.xz);
        float angle = atan(vWorld.z, vWorld.x);
        float shallow = 1.0 - smoothstep(28.0, 42.0, d);
        vec3 color = mix(uSea, uDeep, smoothstep(45.0, 130.0, d));
        color = mix(color, uShallow, shallow);
        vec3 n = normalize(vNormalW);
        vec3 view = normalize(cameraPosition - vWorld);
        color += (dot(n, uSun) - 0.68) * 0.22;
        float fresnel = pow(1.0 - max(dot(n, view), 0.0), 3.0);
        color = mix(color, vec3(0.72, 0.9, 0.95), fresnel * 0.35);
        float sparkle = pow(max(dot(reflect(-uSun, n), view), 0.0), 90.0);
        color += vec3(1.0, 0.92, 0.72) * sparkle * 0.9;
        color *= uTint;
        float alpha = mix(1.0, 0.34, shallow);

        float edge = 27.1 + sin(uTime * 0.8) * 0.4 + sin(angle * 17.0 + uTime) * 0.14 + sin(angle * 7.0) * 0.18;
        float foam = 1.0 - smoothstep(0.08, 0.42, abs(d - edge));
        float ring = 1.0 - smoothstep(0.03, 0.2, abs(d - edge - 1.5 - sin(uTime * 0.8 + 1.7) * 0.5));
        float broken = smoothstep(-0.2, 0.7, sin(angle * 31.0 - uTime * 0.5));
        float white = clamp(foam + ring * broken * 0.55, 0.0, 1.0);
        color = mix(color, vec3(1.0), white * 0.82);
        alpha = max(alpha, white * 0.9);

        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const sea = new THREE.Mesh(seaGeometry(), material);
  sea.renderOrder = 1;
  return sea;
}

export function createEnvironment(scene, { shadowSize }) {
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0078);

  const hemi = new THREE.HemisphereLight('#87CEEB', '#FFE4B5', 1.2);
  const ambient = new THREE.AmbientLight('#ffd9a8', 0.38); // Bù ấm để cát giữ đúng màu vàng kem
  scene.add(hemi, ambient);

  const sun = new THREE.DirectionalLight('#FFF5E4', 3.3);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(70);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 20, far: 130 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 4; // Viền bóng mềm
  scene.add(sun);

  const sky = createSky();
  const clouds = createClouds();
  const sea = createSea();
  scene.add(sky, clouds, sea);

  const sunDir = new THREE.Vector3();
  const sunB = new THREE.Vector3();
  const colorB = new THREE.Color();
  const grey = new THREE.Color();
  let override = null;
  let lastSky = -1;
  let current = skyAt(Date.now());

  /** Pha màu hai mốc, rồi xám dần theo độ dày mây; mưa làm tối và dày sương thêm. */
  function applySky(state) {
    current = state;
    const A = MOODS[state.from] ?? MOODS.day;
    const B = MOODS[state.to] ?? A;
    const t = state.t;
    const cloud = state.weather.cloud;
    const rain = state.weather.rain;
    const gray = 0.6 * cloud;
    const mixc = (target, key) => {
      target.set(A[key]).lerp(colorB.set(B[key]), t);
      const l = target.r * 0.3 + target.g * 0.59 + target.b * 0.11;
      grey.setRGB(l * 0.92 + 0.05, l * 0.96 + 0.06, l + 0.07);
      return target.lerp(grey, gray);
    };
    const num = (key) => A[key] + (B[key] - A[key]) * t;
    const u = sky.material.uniforms;
    mixc(u.uTop.value, 'top');
    mixc(u.uMiddle.value, 'middle');
    mixc(u.uHorizon.value, 'horizon');
    u.uGlow.value.set(A.glow).lerp(colorB.set(B.glow), t);
    u.uGlow.value.multiplyScalar(1 - 0.5 * cloud);
    u.uStars.value = num('stars') * (1 - 0.85 * cloud);
    sunDir.set(...A.sun).normalize().lerp(sunB.set(...B.sun).normalize(), t).normalize();
    if (sunDir.y < 0.14) { sunDir.y = 0.14; sunDir.normalize(); } // Mặt trời/trăng không xuống dưới đường chân trời để bóng đổ không dài vô hạn
    u.uSun.value.copy(sunDir);
    sea.material.uniforms.uSun.value.copy(sunDir);
    mixc(sea.material.uniforms.uTint.value, 'tint');
    sun.position.copy(sunDir).multiplyScalar(70);
    sun.color.set(A.sunColor).lerp(colorB.set(B.sunColor), t);
    sun.intensity = num('sunPower') * (1 - 0.6 * cloud);
    hemi.color.set(A.hemiSky).lerp(colorB.set(B.hemiSky), t);
    hemi.groundColor.set(A.hemiGround).lerp(colorB.set(B.hemiGround), t);
    hemi.intensity = num('hemi') * (1 - 0.15 * cloud);
    ambient.color.set(A.ambientColor).lerp(colorB.set(B.ambientColor), t);
    ambient.intensity = num('ambient');
    scene.fog.color.copy(u.uHorizon.value);
    scene.fog.density = num('fog') + 0.005 * cloud + 0.004 * rain;
    const cloudMat = clouds.userData.material;
    mixc(cloudMat.color, 'cloud');
    cloudMat.color.multiplyScalar(1 - 0.25 * cloud);
    mixc(cloudMat.emissive, 'cloudGlow');
  }

  return {
    /**
     * Ép một bầu trời cố định (chế độ chụp ảnh): day | dawn | sunset | night | cloudy | rain.
     * null: quay về tự động theo giờ trên đảo và thời tiết.
     */
    setMood(name) {
      if (name == null || name === 'auto') { override = null; lastSky = -1; return; }
      const base = name === 'cloudy' || name === 'rain' ? 'day' : MOODS[name] ? name : 'day';
      override = { from: base, to: base, t: 0, weather: { cloud: name === 'cloudy' ? 0.8 : name === 'rain' ? 1 : 0, rain: name === 'rain' ? 1 : 0, kind: name === 'rain' ? 'rain' : name === 'cloudy' ? 'cloudy' : 'clear', level: 0 }, phase: base, hour: 12 };
      applySky(override);
    },
    /** Bầu trời đang hiển thị: { phase, hour, weather } để phần khác (mưa, âm thanh, thông báo) dùng. */
    get sky() { return current; },
    /** Đổi chất lượng bóng đổ khi đang chạy: 0 = tắt, còn lại là kích thước bản đồ bóng. */
    setShadows(size) {
      sun.castShadow = size > 0;
      if (size > 0 && sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.set(size, size);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      clouds.visible = size > 0 || !clouds.userData.hideWhenLow;
    },
    update(time, dt, camera) {
      if (!override && time - lastSky > 0.4) { lastSky = time; applySky(skyAt(Date.now())); }
      sky.position.copy(camera.position);
      clouds.rotation.y += dt * 0.006;
      sea.material.uniforms.uTime.value = time;
    },
  };
}
