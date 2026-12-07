import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Copy,
  Lightbulb,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  CommunityFeedCategory,
  CommunityFeedItem,
  CommunityFeedSnapshot,
  buildLocalScheduledCommunityFeed,
  fetchPeopleFirstCommunityFeed,
  readCachedCommunityFeed,
} from '../lib/communityPeopleFeed';

const CATEGORY_TABS: Array<{ id: 'all' | CommunityFeedCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'daily_tip', label: 'Tips' },
  { id: 'weather_health', label: 'Health' },
  { id: 'digital_safety', label: 'Safety' },
  { id: 'festival_greeting', label: 'Festivals' },
];

function renderCategoryIcon(category: CommunityFeedCategory) {
  switch (category) {
    case 'weather_health':
      return <CloudSun className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8]" />;
    case 'digital_safety':
      return <ShieldCheck className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8]" />;
    case 'festival_greeting':
      return <Sparkles className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8]" />;
    default:
      return <Lightbulb className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8]" />;
  }
}

export function PeopleFirstUpdatesCard() {
  const [feed, setFeed] = useState<CommunityFeedSnapshot>(
    () => readCachedCommunityFeed() || buildLocalScheduledCommunityFeed(new Date())
  );
  const [expanded, setExpanded] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<'all' | CommunityFeedCategory>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchPeopleFirstCommunityFeed().then((snapshot) => {
      if (active) setFeed(snapshot);
    });
    return () => {
      active = false;
    };
  }, []);

  const visibleItems = useMemo(() => {
    if (selectedCategory === 'all') return feed.items;
    return feed.items.filter((item) => item.category === selectedCategory);
  }, [feed.items, selectedCategory]);

  const handleCopyItem = async (item: CommunityFeedItem) => {
    const shareText = `${item.title}\n${item.body}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
      }
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 1800);
    } catch {
      // Non-fatal clipboard denial
    }
  };

  return (
    <section
      aria-label="Daily People-First Updates"
      className="rounded-[22px] pk-marble-surface overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-sky-50/50 dark:hover:bg-[#202C33]/60 transition-colors"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-bold text-[#0C2D48] dark:text-[#E9EDEF] truncate">
              Daily People-First Updates
            </h2>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-sky-100/90 dark:bg-sky-900/50 text-[#0369A1] dark:text-[#7DD3FC] shrink-0">
              Auto · {feed.year}
            </span>
          </div>
          <p className="text-[12px] text-[#667781] dark:text-[#8696A0] truncate mt-0.5">
            Helpful daily tips, seasonal health alerts, digital safety &amp; greetings
          </p>
        </div>
        <span className="w-8 h-8 rounded-full bg-sky-50 dark:bg-[#202C33] text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 space-y-2.5 border-t border-white/70 dark:border-[#222E35] pt-2.5">
          {/* Category Filter Row */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {CATEGORY_TABS.map((tab) => {
              const isActive = selectedCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedCategory(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-[#0284C7] text-white shadow-xs'
                      : 'bg-sky-50/90 dark:bg-[#202C33] text-[#0369A1] dark:text-[#93C5FD] hover:bg-sky-100/90'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Scheduled People-First Cards */}
          <div className="space-y-2">
            {visibleItems.map((item) => (
              <article
                key={item.id}
                className="rounded-2xl bg-white/75 dark:bg-[#111B21]/75 border border-sky-100/90 dark:border-[#222E35] p-3 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-xl bg-sky-100/80 dark:bg-sky-950/60 flex items-center justify-center shrink-0">
                      {renderCategoryIcon(item.category)}
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[#0284C7] dark:text-[#38BDF8] block leading-none">
                        {item.badge}
                      </span>
                      <h3 className="text-[13px] font-semibold text-[#111B21] dark:text-[#E9EDEF] leading-snug mt-0.5">
                        {item.title}
                      </h3>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyItem(item)}
                    className="px-2 py-1 rounded-lg bg-sky-50 dark:bg-[#202C33] hover:bg-sky-100 text-[#0284C7] dark:text-[#38BDF8] text-[11px] font-semibold flex items-center gap-1 shrink-0 transition-colors"
                    title="Copy update to share in chat"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Share</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[12px] text-[#3B4A54] dark:text-[#AEBAC1] leading-relaxed">
                  {item.body}
                </p>
                {item.actionHint && (
                  <p className="text-[11px] font-medium text-[#0369A1] dark:text-[#7DD3FC]">
                    {item.actionHint}
                  </p>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
