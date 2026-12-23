import * as THREE from "three";

export const NOISY_PCF = "float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;";
export const PCF_END = ") * 0.2;";
export const PCF_GRID = 1;
export const PCF_STEP = 0.5;

export const SMOOTH_PCF = `vec2 d = radius * ${PCF_STEP.toFixed(2)};
				shadow = 0.0;
				for ( int i = - ${PCF_GRID}; i <= ${PCF_GRID}; i ++ ) {
					for ( int j = - ${PCF_GRID}; j <= ${PCF_GRID}; j ++ ) {
						float w = ( ${PCF_GRID + 1}.0 - abs( float( i ) ) ) * ( ${PCF_GRID + 1}.0 - abs( float( j ) ) );
						shadow += w * texture( shadowMap, vec3( shadowCoord.xy + vec2( float( i ), float( j ) ) * d, shadowCoord.z ) );
					}
				}
				shadow /= ${((PCF_GRID + 1) ** 4).toFixed(1)};`;

export function smoothPcf(chunk: string): string {
  const at = chunk.indexOf(NOISY_PCF);
  if (at < 0) return chunk;
  const end = chunk.indexOf(PCF_END, at);
  if (end < 0) return chunk;
  return chunk.slice(0, at) + SMOOTH_PCF + chunk.slice(end + PCF_END.length);
}

export function useSmoothShadows(): void {
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  chunks.shadowmap_pars_fragment = smoothPcf(chunks.shadowmap_pars_fragment);
}
