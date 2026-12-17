Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# SOCIAL

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| SOCIAL-01 | Friends require consent, private games hidden, close list restricted | apps/server/test/app/social.test.ts + apps/server/test/app/social-safety.test.ts | Relationships and visibility | Medium | G2 |
| SOCIAL-02 | Main room enrollment, group roles, invitations, close/reopen and moderation enforced | apps/server/test/app/api.test.ts + apps/server/src/app/groups.ts | Role cases | High | G2 |
| SOCIAL-03 | Chat membership, mentions, replies, sticker and reaction validation, filter and unread persistence work | apps/server/test/app/social-safety.test.ts + apps/server/src/app/social.ts + apps/server/src/gateway.ts | Channel and content checks | Medium | G2 |
| SOCIAL-04 | Only played hands and invitations can be posted by app, practice players and API | apps/mobile/test/compose.test.ts + apps/server/test/app/story-kinds.test.ts + apps/bots/src/crew.ts | Kinds per layer | Medium | G2 |
| SOCIAL-05 | Friends, close and group audience enforced on all reads, socket, removal and relationship changes | apps/server/test/app/story-audience.test.ts + apps/server/src/app/stories.ts | Route matrix | High | G2 |
| SOCIAL-06 | Day expiry independent of 5m sweep, max 12 pins, tray 30, feed 40, batches 50, poster-only viewers, one reaction/vote | apps/server/test/app/story-kinds.test.ts + apps/server/src/app/stories.ts | Bounds and exceptions | Medium | G2 |
| SOCIAL-07 | Rules required, 10 posts/hour, 20 active, reads 120/min, actions 30/min each and notifications spaced 10s | apps/server/test/app/story-kinds.test.ts + apps/server/src/config.ts + apps/server/src/gateway.ts | Counters and throttling | Medium | G2 |
| SOCIAL-08 | Block and unblock, report story/person/message and admin dismiss/remove/mute enforced | apps/server/test/app/social-safety.test.ts + apps/server/src/app/reports.ts | Moderation effects | High | G2 |
| SOCIAL-09 | Posting restriction honored on every creation path until reinstated | apps/server/src/app/stories.ts + apps/server/src/http.ts + apps/server/test/app/social-safety.test.ts | Guard coverage | High | G2 |
| SOCIAL-10 | Feed deduplicates friends’ games only, skips own, subscribes on screen and restricts other groups | apps/mobile/test/feed-wall.test.ts + apps/mobile/src/app/(main)/social.tsx | Selection and lifecycle | Medium | G2 |
| SOCIAL-11 | No Live product feature in routes, UI, protocol or bots | git grep -inw live -- apps packages/protocol | Feature vs ordinary live state | Medium | G2 |
| SOCIAL-12 | DMs friends only, story quotes audience-safe, send at most eight friends a code and optional story | apps/server/test/app/posted-hands.test.ts + apps/server/src/app/social.ts + apps/mobile/src/components/ShareHandSheet.tsx | Recipients and payload | High | G2 |
| SOCIAL-13 | Public profiles show mutual links and allowed pins without balances, avatar codes shape-checked | apps/server/src/app/profiles.ts + apps/server/test/app/social-safety.test.ts | Response fields | Medium | G2 |
