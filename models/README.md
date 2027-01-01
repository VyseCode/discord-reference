# MongoDB schema contracts

All models use MongoDB ObjectIds for references and have createdAt and updatedAt timestamps.

- User: username, email, passwordHash (excluded from default queries), passwordChangedAt, displayName, avatar, banner, status, customStatus, bio, settings
- Guild: name, description, icon, banner, ownerId, memberIds, roleIds, defaultRoleId
- Channel: guildId (nullable), parentId, name, type, topic, position, recipientIds, permissionOverwrites
- Message: channelId, authorId, content, attachments [{url,name,contentType,size}], replyToId, editedAt, pinned
- Relationship: userId, recipientId, type (pending, friend, blocked). Directed unique pair.
- Role: guildId, name, color, permissions (string array), position, memberIds
- Invite: code, guildId, creatorId, expiresAt, maxUses, uses
- Reaction: messageId, userId, emoji. Unique triple.
- ReadState: userId, channelId, lastReadMessageId, mentionCount
- VoiceState: userId, channelId, guildId, muted, deafened, video, screenSharing
- Session: userId, tokenHash, expiresAt
- Notification: userId, channelId, messageId, type, read

Message pagination should use createdAt and _id as a stable descending cursor. For large deployments, membership should be moved to a separate collection to avoid unbounded guild documents.
