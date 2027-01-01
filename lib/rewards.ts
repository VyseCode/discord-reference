export type RewardSlot = 'badge' | 'banner' | 'membership';

export type RewardItem = {
  id: string;
  name: string;
  description: string;
  slot: RewardSlot;
  price: number;
  color?: string;
  gradient?: string;
  includedOnly?: boolean;
};

// Prices are virtual credits earned from community quests.
export const REWARD_ITEMS: RewardItem[] = [
  { id: 'spark-badge', name: 'Spark', description: 'A bright badge for your profile.', slot: 'badge', price: 50, color: '#f8bc54' },
  { id: 'orbit-badge', name: 'Orbit', description: 'A cool blue community badge.', slot: 'badge', price: 100, color: '#76a9ff' },
  { id: 'sunset-banner', name: 'Sunset', description: 'Warm colors for your profile banner.', slot: 'banner', price: 100, gradient: 'linear-gradient(120deg, #e65b86, #f4a259)' },
  { id: 'aurora-banner', name: 'Aurora', description: 'A vivid green and violet profile banner.', slot: 'banner', price: 150, gradient: 'linear-gradient(120deg, #2baf91, #7758d9)' },
  { id: 'community-plus', name: 'Community Plus', description: 'Permanent virtual membership with an exclusive profile badge.', slot: 'membership', price: 250 },
  { id: 'plus-badge', name: 'Plus Member', description: 'Included with Community Plus.', slot: 'badge', price: 0, color: '#bc99ff', includedOnly: true },
];

export function rewardItem(id?: string | null): RewardItem | undefined {
  return REWARD_ITEMS.find(item => item.id === id);
}

export const REWARD_QUESTS = [
  { id: 'first-message', name: 'Say hello', description: 'Send your first message.', metric: 'messages', goal: 1, credits: 50 },
  { id: 'ten-messages', name: 'Conversation starter', description: 'Send 10 messages.', metric: 'messages', goal: 10, credits: 75 },
  { id: 'fifty-messages', name: 'Conversation regular', description: 'Send 50 messages.', metric: 'messages', goal: 50, credits: 150 },
  { id: 'first-friend', name: 'Make a connection', description: 'Have an accepted friend connection.', metric: 'friends', goal: 1, credits: 75 },
  { id: 'first-server', name: 'Community builder', description: 'Create a server.', metric: 'servers', goal: 1, credits: 100 },
] as const;

export type RewardAccount = {
  balance: number;
  claims: string[];
  owned: string[];
  equippedBadge: string | null;
  equippedBanner: string | null;
};
export type QuestProgress = (typeof REWARD_QUESTS)[number] & { progress: number; claimed: boolean };
export type RewardsResponse = { account: RewardAccount; quests: QuestProgress[]; items: RewardItem[] };
