import type { ChatSceneFile, ChatScenePhoto } from './chat-scene';
import someshwariMist from '../assets/netrokona/someshwari-mist.webp';
import someshwariMorning from '../assets/netrokona/someshwari-morning.webp';
import purbadhalaMist from '../assets/netrokona/purbadhala-mist.webp';
import bijoypur from '../assets/netrokona/bijoypur.webp';
import bijoypurLake from '../assets/netrokona/bijoypur-lake.webp';
import birishiri from '../assets/netrokona/birishiri.webp';
import durgapurGreen from '../assets/netrokona/durgapur-green.webp';
import kangshaPurbadhala from '../assets/netrokona/kangsha-purbadhala.webp';
import someshwariUpstream from '../assets/netrokona/someshwari-upstream.webp';
import mogra from '../assets/netrokona/mogra.webp';
import khaliajuriSunset from '../assets/netrokona/khaliajuri-sunset.webp';
import uchitpurSunset from '../assets/netrokona/uchitpur-sunset.webp';
import mohanganjTwilight from '../assets/netrokona/mohanganj-twilight.webp';
import netrokonaEvening from '../assets/netrokona/netrokona-evening.webp';
import mograEvening from '../assets/netrokona/mogra-evening.webp';
import durgapurDusk from '../assets/netrokona/durgapur-dusk.webp';
import moonlightPond from '../assets/netrokona/moonlight-pond.webp';
import moonlightPaddy from '../assets/netrokona/moonlight-paddy.webp';
import haorFallback from '../assets/scenes/haor.svg';
import nightFallback from '../assets/scenes/night.svg';

const CHAT_SCENE_ASSET_URLS: Readonly<Record<ChatSceneFile, string>> = {
  'someshwari-mist.webp': someshwariMist,
  'someshwari-morning.webp': someshwariMorning,
  'purbadhala-mist.webp': purbadhalaMist,
  'bijoypur.webp': bijoypur,
  'bijoypur-lake.webp': bijoypurLake,
  'birishiri.webp': birishiri,
  'durgapur-green.webp': durgapurGreen,
  'kangsha-purbadhala.webp': kangshaPurbadhala,
  'someshwari-upstream.webp': someshwariUpstream,
  'mogra.webp': mogra,
  'khaliajuri-sunset.webp': khaliajuriSunset,
  'uchitpur-sunset.webp': uchitpurSunset,
  'mohanganj-twilight.webp': mohanganjTwilight,
  'netrokona-evening.webp': netrokonaEvening,
  'mogra-evening.webp': mograEvening,
  'durgapur-dusk.webp': durgapurDusk,
  'moonlight-pond.webp': moonlightPond,
  'moonlight-paddy.webp': moonlightPaddy,
};

export const CHAT_SCENE_FALLBACK_URLS = {
  haor: haorFallback,
  night: nightFallback,
} as const;

export function chatScenePhotoUrl(photo: ChatScenePhoto): string {
  return CHAT_SCENE_ASSET_URLS[photo.file];
}

export function chatSceneFallbackUrl(photo: ChatScenePhoto): string {
  return CHAT_SCENE_FALLBACK_URLS[photo.fallback];
}
