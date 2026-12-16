import type {
  Id, PollResult, PublicUser, PostStoryRequest, Profile, ReportRequest, SharedHand, SocialState, StoryFeed, StoryItem, StoryPost, StoryTray, StoryViewer,
} from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { api } from './api';
import { bigBlinds } from './storyPlay';

/**
 * Every call the social screens make, in one place: stories, reactions, replies, profiles, blocking
 * and reporting. The screens never build these paths themselves.
 */
/**
 * The tray is asked for by more than one thing on a screen (the row of faces, the tiles under it), and again
 * whenever the server says a story changed. Calls that land within a moment of each other share one answer,
 * so a busy evening does not run into the server's limit on reads.
 */
const TRAY_SHARED_MS = 2500;
let trayAsked = 0;
let trayAnswer: Promise<StoryTray> | null = null;
const forgetTray = (): void => { trayAnswer = null; };
function firstTrayPage(): Promise<StoryTray> {
  const now = Date.now();
  if (trayAnswer && now - trayAsked < TRAY_SHARED_MS) return trayAnswer;
  trayAsked = now;
  const answer = api<StoryTray>('GET', '/stories/tray');
  trayAnswer = answer;
  answer.catch(() => { if (trayAnswer === answer) trayAnswer = null; });
  return answer;
}

export const stories = {
  tray: (cursor?: string | null) => (cursor ? api<StoryTray>('GET', `/stories/tray?cursor=${encodeURIComponent(cursor)}`) : firstTrayPage()),
  /** The feed: friends' posts of the last day, newest first. */
  posts: () => api<StoryPost[]>('GET', '/stories/feed'),
  of: (userId: Id) => api<StoryFeed>('GET', `/stories/user/${userId}`),
  post: (request: PostStoryRequest) => api<StoryItem>('POST', '/stories', request).finally(forgetTray),
  remove: (storyId: Id) => api('DELETE', `/stories/${storyId}`).finally(forgetTray),
  seen: (ids: Id[]) => (ids.length > 0 ? api('POST', '/stories/views', { ids }).finally(forgetTray) : Promise.resolve(null)),
  react: (storyId: Id, emote: string | null) => (emote ? api('POST', `/stories/${storyId}/reaction`, { emote }) : api('DELETE', `/stories/${storyId}/reaction`)),
  reply: (storyId: Id, text: string) => api('POST', `/stories/${storyId}/reply`, { text }),
  vote: (storyId: Id, option: 0 | 1) => api<PollResult>('POST', `/stories/${storyId}/vote`, { option }),
  viewers: (storyId: Id) => api<StoryViewer[]>('GET', `/stories/${storyId}/viewers`),
  pin: (storyId: Id, on: boolean) => api(on ? 'PUT' : 'DELETE', `/stories/${storyId}/pin`),
};

export const people = {
  profile: (userId: Id) => api<Profile>('GET', `/people/${userId}`),
  blocked: () => api<PublicUser[]>('GET', '/blocks'),
  block: (userId: Id, on: boolean) => api(on ? 'PUT' : 'DELETE', `/blocks/${userId}`),
  closeFriend: (userId: Id, on: boolean) => api(on ? 'PUT' : 'DELETE', `/close-friends/${userId}`),
  report: (request: ReportRequest) => api('POST', '/reports', request),
};

export const mySocial = {
  state: () => api<SocialState>('GET', '/me/social'),
  acceptRules: () => api<SocialState>('POST', '/me/social-rules', {}),
};

/** A posted hand never changes, so each is fetched once however often its story is opened. */
const hands = new Map<Id, Promise<SharedHand>>();
export function storyHand(storyId: Id): Promise<SharedHand> {
  let hand = hands.get(storyId);
  if (!hand) {
    hand = api<SharedHand>('GET', `/stories/${storyId}/hand`);
    hands.set(storyId, hand);
    hand.catch(() => { if (hands.get(storyId) === hand) hands.delete(storyId); });
  }
  return hand;
}

/** How to write an amount of this hand: dollars, or big blinds when it was posted that way. */
export function moneyOf(hand: object): (amount: number, options?: { sign?: boolean }) => string {
  return inBigBlinds(hand) ? bigBlinds : dollars;
}
const dollars = (amount: number, options?: { sign?: boolean }): string => formatCents(amount, options);
/** True for a hand posted in big blinds: it has no stakes, table name or hand number to print. */
export function inBigBlinds(hand: object): boolean {
  return 'amounts' in hand && (hand as SharedHand).amounts === 'bb';
}

/** One line for a story, wherever it is shown small: a reply quote, a tile, a profile. */
export function storyLine(item: Pick<StoryItem, 'kind' | 'caption' | 'body'>): string {
  const body = item.body;
  if (body.kind === 'text' || body.kind === 'poll') return body.text;
  if (item.caption) return item.caption;
  if (body.kind === 'hand') return 'A hand';
  if (body.kind === 'recap') return `${body.hands} hands`;
  if (body.kind === 'live') return `At ${body.table.name}`;
  return body.table ? `Come play at ${body.table.name}` : body.group ? `Join ${body.group.name}` : 'An invite';
}
