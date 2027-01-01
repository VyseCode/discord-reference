import type { Bootstrap, Relationship } from './types';

export type FriendshipStatus = 'friend' | 'incoming' | 'outgoing' | 'blocked' | 'none' | 'self';

/** Find the relationship for this pair, ignoring unrelated or stale records. */
export function getRelationship(boot: Bootstrap | null, userId: string | undefined): Relationship | undefined {
  const selfId = boot?.user?._id;
  if (!boot || !selfId || !userId || selfId === userId) return undefined;
  const matches = [...boot.blocked, ...boot.friends, ...boot.incoming, ...boot.outgoing]
    .filter(r => (r.userId === selfId && r.recipientId === userId) ||
      (r.userId === userId && r.recipientId === selfId));
  // A block takes precedence if a stale friendship is also present.
  return matches.find(r => r.type === 'blocked') ||
    matches.find(r => r.type === 'friend') ||
    matches.find(r => r.type === 'pending');
}

/** Resolve direction using the actual endpoints, not the array or display name. */
export function getFriendshipStatus(boot: Bootstrap | null, userId: string | undefined): FriendshipStatus {
  if (!boot?.user?._id || !userId) return 'none';
  if (boot.user._id === userId) return 'self';
  const relationship = getRelationship(boot, userId);
  if (!relationship) return 'none';
  if (relationship.type === 'blocked') return 'blocked';
  if (relationship.type === 'friend') return 'friend';
  return relationship.recipientId === boot.user._id ? 'incoming' : 'outgoing';
}
