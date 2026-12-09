/**
 * Platform logo. For now Tracksnare works with Apple Music only, so the only mark shown is
 * Apple's official icon, unmodified (as Apple's guidelines ask). Other platforms show no logo.
 */
import { PLATFORM_LABEL, type Platform } from '../lib/types';

export function PlatformLogo({ p, size = 22 }: { p: Platform; size?: number }) {
  if (p !== 'apple') return null;
  return <img className="p-logo" src="/brand/apple-music-icon.svg" width={size} height={size} alt={PLATFORM_LABEL[p]} />;
}
