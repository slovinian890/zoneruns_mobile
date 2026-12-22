import { Skia } from '@shopify/react-native-skia';

/**
 * Brings one still sprite to life. Every heartbeat it works out which source
 * pixel each art pixel should show: chest up on an inhale, wing columns up and
 * down on a beat, jelly rippling sideways. All moves land on whole art pixels,
 * so it reads as hand-drawn sprite frames instead of a rubbery warp.
 *
 * Coordinates are art pixels, (0, 0) at the sprite's top left.
 */
export const heroShader = Skia.RuntimeEffect.Make(`
uniform shader image;
uniform float2 size;
uniform float centerX;
uniform float core;
uniform float time;
uniform float breathe;
uniform float flap;
uniform float flapSpeed;
uniform float fold;
uniform float sway;
uniform float wobble;
uniform float outline;
uniform float flash;
uniform float locked;
uniform float3 accent;

float snap(float v) { return floor(v + 0.5); }

half4 artPixel(float2 p) {
  if (p.x < 0.0 || p.y < 0.0 || p.x >= size.x || p.y >= size.y) return half4(0.0);
  return image.eval(floor(p) + 0.5);
}

half4 posed(float2 p) {
  float up = clamp(1.0 - p.y / size.y, 0.0, 1.0);
  float side = p.x - centerX;
  float reach = max(max(centerX, size.x - centerX) - core, 1.0);
  float outward = clamp((abs(side) - core) / reach, 0.0, 1.0);
  float beat = sin(time * flapSpeed - outward * 1.4);

  float2 from = p;
  from.y += snap(breathe * (0.5 + 0.5 * sin(time * 2.2)) * smoothstep(0.08, 0.5, up));
  from.y += snap(flap * beat * pow(outward, 1.3) * smoothstep(0.02, 0.25, up));
  if (abs(side) > core) {
    from.x = centerX + sign(side) * (core + (abs(side) - core) * (1.0 + fold * (0.5 + 0.5 * beat)));
  }
  from.x -= snap(sway * sin(time * 1.4 + up * 1.6) * up * up);
  from.x -= snap(wobble * sin(time * 5.0 + up * 6.0) * up);
  return artPixel(from);
}

half4 main(float2 pos) {
  float2 cell = floor(pos) + 0.5;
  half4 color = posed(cell);

  if (color.a < 0.5) {
    if (outline <= 0.0) return half4(0.0);
    float edge = max(
      max(posed(cell + float2(1.0, 0.0)).a, posed(cell - float2(1.0, 0.0)).a),
      max(posed(cell + float2(0.0, 1.0)).a, posed(cell - float2(0.0, 1.0)).a));
    return half4(half3(accent), 1.0) * half(edge * outline);
  }

  float light = dot(float3(color.rgb), float3(0.3, 0.59, 0.11));
  float3 silhouette = float3(0.07, 0.07, 0.085) + accent * light * 0.1;
  float3 lit = mix(float3(color.rgb), silhouette, locked);
  return half4(half3(mix(lit, float3(1.0), flash)), 1.0);
}
`);
