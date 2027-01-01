import type { User } from './types';

/** A voice connection. A user can have more than one connection. */
export type VoiceRosterMember = {
  socketId: string;
  userId: string;
  user?: User;
  muted: boolean;
  deafened: boolean;
  video: boolean;
  screenSharing: boolean;
};

/** Only channels the watcher is permitted to view are included. */
export type VoiceRoster = Record<string, VoiceRosterMember[]>;
