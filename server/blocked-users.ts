import { Relationship } from '../models';

/** A block hides the blocked author's messages from the blocker in shared groups. */
export async function blockedAuthors(viewerId: string): Promise<string[]> {
  const rows: any[] = await Relationship.find({ userId: viewerId, type: 'blocked' }).select('recipientId').lean();
  return rows.map(row => String(row.recipientId));
}

/** Resolve a single author's blocked viewers in one query for realtime fanout. */
export async function viewersBlockingAuthor(authorId: string, viewerIds: string[]): Promise<Set<string>> {
  if (!viewerIds.length) return new Set();
  const rows: any[] = await Relationship.find({
    userId: { $in: viewerIds }, recipientId: authorId, type: 'blocked',
  }).select('userId').lean();
  return new Set(rows.map(row => String(row.userId)));
}
