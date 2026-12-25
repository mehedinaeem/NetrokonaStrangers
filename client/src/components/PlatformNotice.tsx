import {
  DEFAULT_COMMUNITY_RULES,
  DEFAULT_COMMUNITY_RULES_BN,
} from '@nazrul-stranger/shared';
import { useCopy } from '../lib/i18n';
import { type PublicPlatform } from '../lib/usePlatform';
export function PlatformNotice({
  platform: p,
  compact = false,
}: {
  platform: PublicPlatform | null;
  compact?: boolean;
}) {
  const t = useCopy();
  if (!p || (compact && !p.maintenance && !p.announcement)) return null;
  return (
    <aside className="retention-notice">
      <strong>
        {p.maintenance
          ? t(
              'Chat matching is temporarily paused.',
              'নতুন আলাপ সাময়িক বন্ধ আছে।',
            )
          : t('Community notice', 'কমিউনিটির নোটিশ')}
      </strong>
      {p.announcement && <p>{p.announcement}</p>}
      {!compact && (
        <p>
          {p.communityRules === DEFAULT_COMMUNITY_RULES
            ? t(DEFAULT_COMMUNITY_RULES, DEFAULT_COMMUNITY_RULES_BN)
            : p.communityRules}
        </p>
      )}
    </aside>
  );
}
